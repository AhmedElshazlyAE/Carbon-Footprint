from __future__ import annotations

import os
import uuid
from typing import Dict

from dotenv import load_dotenv
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware

load_dotenv()

from .calculator import build_recommendations, calculate_ledgers, compute_action_plan
from .cv_detector import detect_equipment
from .llm_assistant import analyze_room_lighting, generate_assistant_reply
from .schemas import (
    ActionPlanResponse,
    AssistantRequest,
    AssistantResponse,
    AuditSessionResponse,
    BoundingBox,
    CalculateCarbonRequest,
    CalculationResponse,
    DetectionGroup,
    ImageMeta,
    LightingAnalysis,
    SaveActionPlanRequest,
    VerifyAuditRequest,
    VerifyAuditResponse,
)

app = FastAPI(
    title="CarbonMind API",
    version="1.0.0",
    description="Room-level CV equipment detection, separated operational/embodied carbon calculation, and grounded LLM advisor.",
)

cors_origins = [
    origin.strip()
    for origin in os.getenv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",")
    if origin.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_methods=["GET", "POST", "PUT", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization"],
)

# Lightweight in-memory store (swap with PostgreSQL / SQLite when adding persistence)
AUDIT_STORE: Dict[str, AuditSessionResponse] = {}


def _build_sample_session() -> AuditSessionResponse:
    audit_id = "aud_sample_lab_01"
    detections = [
        DetectionGroup(
            id="monitors", class_key="monitor", name="Monitors", category="Displays",
            qty=19, original_qty=19, watts=35, hours_per_day=8, embodied_per_unit_kg=280, confidence=0.94,
            boxes=[BoundingBox(x=160, y=105, w=45, h=51, conf=0.97, label_pos="bl")],
        ),
        DetectionGroup(
            id="cpus", class_key="cpu", name="Desktop CPUs", category="Workstations",
            qty=5, original_qty=5, watts=95, hours_per_day=8, embodied_per_unit_kg=310, confidence=0.90,
            boxes=[BoundingBox(x=179, y=189, w=36, h=31, conf=0.94, label_pos="tl")],
        ),
        DetectionGroup(
            id="keyboards", class_key="keyboard", name="Keyboards", category="Peripherals",
            qty=8, original_qty=8, watts=2, hours_per_day=8, embodied_per_unit_kg=18, confidence=0.92,
            boxes=[BoundingBox(x=139, y=151, w=40, h=22, conf=0.96, label_pos="bl")],
        ),
        DetectionGroup(
            id="mice", class_key="mouse", name="Mice", category="Peripherals",
            qty=6, original_qty=6, watts=1, hours_per_day=8, embodied_per_unit_kg=9, confidence=0.90,
            boxes=[BoundingBox(x=176, y=166, w=14, h=9, conf=0.94, label_pos="bl")],
        ),
        DetectionGroup(
            id="chairs", class_key="chair", name="Chairs", category="Furniture",
            qty=10, original_qty=10, watts=0, hours_per_day=0, embodied_per_unit_kg=45, confidence=0.92,
            boxes=[BoundingBox(x=72, y=127, w=42, h=82, conf=0.95, label_pos="bl")],
        ),
        DetectionGroup(
            id="flagged-monitor", class_key="monitor", name="Monitor?", category="Low score · check",
            qty=1, original_qty=1, watts=35, hours_per_day=8, embodied_per_unit_kg=280, confidence=0.62,
            flagged=True, flag_status="pending",
            boxes=[BoundingBox(x=61, y=91, w=13, h=21, conf=0.62, label_pos="tl")],
        ),
    ]
    lighting = LightingAnalysis(
        lights_on=True,
        window_daylight="bright",
        fixtures="8 recessed ceiling LED panels",
        watts=320,
        daylight_hours=6,
        annual_kg_saved=216,
        finding="Overhead ceiling LED panels are switched ON while bright natural daylight is streaming through the large left-wall windows.",
        action_title="Turn off ceiling lights in daylight",
        action_desc="Switch off 8 overhead LED panels during bright window hours (6 h/day)",
    )
    recs = build_recommendations(detections, lighting)
    calc = calculate_ledgers(audit_id, detections)
    plan = compute_action_plan(audit_id, detections, recs)
    session = AuditSessionResponse(
        audit_id=audit_id,
        filename="Lab_Room_01.jpg",
        image=ImageMeta(width=1376, height=768),
        detections=detections,
        lighting=lighting,
        recommendations=recs,
        calculation=calc,
        action_plan=plan,
    )
    AUDIT_STORE[audit_id] = session
    return session


@app.get("/health")
def health_check():
    return {"status": "ok", "cv_weights": os.getenv("CV_WEIGHTS_PATH", "./weights/best.pt")}


@app.get("/api/v1/audits/sample", response_model=AuditSessionResponse)
def get_sample_audit():
    return _build_sample_session()


@app.post("/api/v1/audits/detect", response_model=AuditSessionResponse)
async def detect_room(image: UploadFile = File(...)):
    if image.content_type and not image.content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="Unsupported file type. Upload a room photo (JPEG, PNG, or WebP).")

    raw_bytes = await image.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Uploaded image file is empty.")

    try:
        img_meta, detections = detect_equipment(raw_bytes)
        lighting = analyze_room_lighting(raw_bytes, mime_type=image.content_type or "image/jpeg")
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Could not process room image: {exc}") from exc

    audit_id = f"aud_{uuid.uuid4().hex[:8]}"
    recs = build_recommendations(detections, lighting)
    calc = calculate_ledgers(audit_id, detections)
    plan = compute_action_plan(audit_id, detections, recs)

    session = AuditSessionResponse(
        audit_id=audit_id,
        filename=image.filename or "Uploaded_Room.jpg",
        photo_alt=f"Uploaded room photo {image.filename or 'room.jpg'} with detected equipment",
        image=img_meta,
        detections=detections,
        lighting=lighting,
        recommendations=recs,
        calculation=calc,
        action_plan=plan,
    )
    AUDIT_STORE[audit_id] = session
    return session


@app.put("/api/v1/audits/{audit_id}/verify", response_model=VerifyAuditResponse)
def verify_audit(audit_id: str, payload: VerifyAuditRequest):
    verified_count = sum(
        it.qty for it in payload.items
        if it.flag_status not in ("pending", "rejected") and not it.merged_into_id
    )
    pending_flags = sum(1 for it in payload.items if it.flag_status == "pending")
    return VerifyAuditResponse(
        audit_id=audit_id,
        verified_count=verified_count,
        pending_flags=pending_flags,
        items=payload.items,
    )


@app.post("/api/v1/audits/{audit_id}/calculate", response_model=CalculationResponse)
def calculate_carbon(audit_id: str, payload: CalculateCarbonRequest):
    return calculate_ledgers(audit_id, payload.items)


@app.put("/api/v1/audits/{audit_id}/action-plan", response_model=ActionPlanResponse)
def save_action_plan(audit_id: str, payload: SaveActionPlanRequest):
    items = payload.items
    if not items and audit_id in AUDIT_STORE:
        items = AUDIT_STORE[audit_id].detections  # type: ignore
    return compute_action_plan(audit_id, items, payload.actions)


@app.post("/api/v1/audits/{audit_id}/assistant", response_model=AssistantResponse)
async def ask_assistant(audit_id: str, payload: AssistantRequest):
    return await generate_assistant_reply(audit_id, payload)
