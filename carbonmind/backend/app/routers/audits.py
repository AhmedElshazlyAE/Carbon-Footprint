from __future__ import annotations

import json
import uuid
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from starlette.concurrency import run_in_threadpool

from app.config import BACKEND_ROOT
from app.dependencies import AppContainer, get_container
from app.schemas import (
    ActionPlanRequest,
    ActionPlanResponse,
    AssistantRequest,
    AssistantResponse,
    AuditSummary,
    CalculateRequest,
    CalculationResponse,
    CoordSpace,
    DetectionItem,
    DetectResponse,
    ImageMeta,
    LightingAnalysis,
    RecommendationItem,
    VerifiedItemInput,
    VerifyRequest,
    VerifyResponse,
)
from app.services.action_plan import build_action_plan
from app.services.carbon_engine import calculate_carbon_ledgers
from app.services.perception.lighting import analyze_room_lighting
from app.services.perception.postprocess import group_and_format_detections
from app.services.perception.preprocess import InvalidImageError, preprocess_room_image
from app.services.recommender import build_recommendations
from app.services.verification import process_verification

router = APIRouter(prefix="/audits", tags=["audits"])


def _load_sample_payload() -> dict[str, Any]:
    sample_path = BACKEND_ROOT / "data" / "sample_audits.json"
    return json.loads(sample_path.read_text(encoding="utf-8"))


def _try_locate_sample_photo(filename: str) -> str | None:
    demo_dir = BACKEND_ROOT.parent / "frontend" / "assets" / "demo-photos"
    candidate = demo_dir / Path(filename).name
    return str(candidate) if candidate.exists() else None


@router.get("/sample", response_model=DetectResponse)
def get_sample_audit(container: AppContainer = Depends(get_container)) -> DetectResponse:
    """
    4.1 GET /audits/sample — Initial Sample Room Session.
    Seeds the pre-populated sample audit into local storage so verify/calculate/action-plan/assistant
    calls work seamlessly right on page load.
    """
    raw = _load_sample_payload()
    audit_id = raw["audit_id"]
    detections = [DetectionItem.model_validate(d) for d in raw.get("detections", [])]
    lighting = LightingAnalysis.model_validate(raw["lighting"])
    recs = build_recommendations(detections, container.catalog, lighting=lighting)

    grid = container.settings.grid_factor_kg_per_kwh
    workdays = container.settings.workdays_per_year

    calculation = calculate_carbon_ledgers(
        audit_id=audit_id,
        items=detections,
        catalog=container.catalog,
        grid_factor=grid,
        workdays_per_year=workdays,
    )
    action_plan = build_action_plan(
        audit_id=audit_id,
        items=detections,
        actions=recs,
        catalog=container.catalog,
        grid_factor=grid,
        workdays_per_year=workdays,
    )

    sample_image_path = _try_locate_sample_photo(raw["filename"])
    if container.repository.get_audit(audit_id) is None:
        container.repository.create_audit(
            {
                "audit_id": audit_id,
                "filename": raw["filename"],
                "image_storage_path": sample_image_path,
                "image_width": raw["image"]["width"],
                "image_height": raw["image"]["height"],
                "detector_backend": "sample",
                "grid_region": container.settings.grid_region,
                "grid_factor_kg_per_kwh": grid,
                "workdays_per_year": workdays,
                "status": "detected",
                "detections": [d.model_dump() for d in detections],
                "verified_items": [d.model_dump() for d in detections],
                "lighting": lighting.model_dump(),
                "recommendations": [r.model_dump() for r in recs],
                "calculation": calculation.model_dump(),
                "action_plan": action_plan.model_dump(),
            }
        )

    return DetectResponse(
        audit_id=audit_id,
        demo_id=raw.get("demo_id"),
        filename=raw["filename"],
        photo_alt=raw.get("photo_alt", "Sample room audit"),
        object_pos=raw.get("object_pos", "50% 50%"),
        svg_par=raw.get("svg_par", "xMidYMid slice"),
        fallback_kind=raw.get("fallback_kind", "lab"),
        image=ImageMeta.model_validate(raw["image"]),
        detections=detections,
        lighting=lighting,
        recommendations=recs,
        calculation=calculation,
        action_plan=action_plan,
        detector_info={"backend": "sample", "ready": True},
    )


@router.post("/detect", response_model=DetectResponse)
async def detect_room(
    image: UploadFile = File(...),
    container: AppContainer = Depends(get_container),
) -> DetectResponse:
    """
    4.2 POST /audits/detect — Block 2 Perception Pipeline:
      1. Preprocess uploaded room image (EXIF fix, RGB 640x640 float32 + VLM JPEG)
      2. Run carbonmind_fusion_team_savedmodel (in worker threadpool)
      3. Run multimodal Gemini 3 Flash lighting/daylight check (with local CV fallback)
      4. Project boxes to 400x220 ViewBox, split < 0.70 into Human Check flags, group ALL classes
      5. Compute initial recommendations, carbon ledgers, and action plan; persist to repository
    """
    raw_bytes = await image.read()
    filename = image.filename or "room.jpg"

    try:
        pre = preprocess_room_image(
            image_bytes=raw_bytes,
            model_input_size=container.settings.model_input_size,
            max_upload_bytes=container.settings.max_upload_bytes,
        )
    except InvalidImageError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    if not container.detector.is_ready():
        info = container.detector.info()
        if container.detector.is_loading():
            elapsed = info.get("load_elapsed_sec", 0)
            raise HTTPException(
                status_code=503,
                detail=f"Vision model is still loading ({elapsed}s elapsed). Please wait a moment and retry.",
            )
        raise HTTPException(
            status_code=503,
            detail=(
                f"Object detector ({container.detector.backend_name}) is not ready: "
                f"{info.get('error', 'model unavailable')}. "
                "Verify TensorFlow is installed properly or set DETECTOR_BACKEND=mock for UI testing."
            ),
        )

    try:
        raw_detections = await run_in_threadpool(container.detector.detect, pre)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Model inference failed: {exc}") from exc

    lighting = await run_in_threadpool(
        analyze_room_lighting, pre, container.settings, container.llm_provider
    )

    detections = group_and_format_detections(
        raw_detections=raw_detections,
        img_w=pre.orig_width,
        img_h=pre.orig_height,
        catalog=container.catalog,
        flag_threshold=container.settings.flag_threshold,
    )

    audit_id = f"aud_{uuid.uuid4().hex[:10]}"
    grid = container.settings.grid_factor_kg_per_kwh
    workdays = container.settings.workdays_per_year

    recommendations = build_recommendations(detections, container.catalog, lighting=lighting)
    calculation = calculate_carbon_ledgers(
        audit_id=audit_id,
        items=detections,
        catalog=container.catalog,
        grid_factor=grid,
        workdays_per_year=workdays,
    )
    action_plan = build_action_plan(
        audit_id=audit_id,
        items=detections,
        actions=recommendations,
        catalog=container.catalog,
        grid_factor=grid,
        workdays_per_year=workdays,
    )

    storage_path = await run_in_threadpool(
        container.repository.save_image,
        audit_id,
        filename,
        pre.vlm_jpeg_bytes,
        "image/jpeg",
    )

    container.repository.create_audit(
        {
            "audit_id": audit_id,
            "filename": filename,
            "image_storage_path": storage_path,
            "image_width": pre.orig_width,
            "image_height": pre.orig_height,
            "detector_backend": container.detector.backend_name,
            "grid_region": container.settings.grid_region,
            "grid_factor_kg_per_kwh": grid,
            "workdays_per_year": workdays,
            "status": "detected",
            "detections": [d.model_dump() for d in detections],
            "verified_items": [d.model_dump() for d in detections],
            "lighting": lighting.model_dump(),
            "recommendations": [r.model_dump() for r in recommendations],
            "calculation": calculation.model_dump(),
            "action_plan": action_plan.model_dump(),
        }
    )

    return DetectResponse(
        audit_id=audit_id,
        filename=filename,
        photo_alt=f"Uploaded room photo {filename} with detected items outlined",
        image=ImageMeta(
            width=pre.orig_width,
            height=pre.orig_height,
            coord_space=CoordSpace(width=400, height=220),
        ),
        detections=detections,
        lighting=lighting,
        recommendations=recommendations,
        calculation=calculation,
        action_plan=action_plan,
        detector_info=container.detector.info(),
    )


@router.put("/{audit_id}/verify", response_model=VerifyResponse)
def verify_audit(
    audit_id: str,
    payload: VerifyRequest,
    container: AppContainer = Depends(get_container),
) -> VerifyResponse:
    """
    4.3 PUT /audits/{audit_id}/verify — Block 3 Human Check Gate.
    Persists confirmations/rejections of low-confidence flags and user qty/hours adjustments.
    """
    existing = container.repository.get_audit(audit_id)
    previous_items = existing.get("detections", []) if existing else []

    normalized, verified_count, pending_flags, feedback = process_verification(
        submitted_items=payload.items,
        previous_items=previous_items,
        catalog=container.catalog,
    )

    if existing is not None:
        container.repository.update_verification(
            audit_id=audit_id,
            verified_items=[it.model_dump() for it in normalized],
            feedback_entries=feedback,
        )

    return VerifyResponse(
        audit_id=audit_id,
        verified_count=verified_count,
        pending_flags=pending_flags,
        items=normalized,
    )


@router.post("/{audit_id}/calculate", response_model=CalculationResponse)
def calculate_audit_carbon(
    audit_id: str,
    payload: CalculateRequest,
    container: AppContainer = Depends(get_container),
) -> CalculationResponse:
    """
    4.4 POST /audits/{audit_id}/calculate — Block 4 · Step 5 Carbon Engine (exact math, E3).
    """
    result = calculate_carbon_ledgers(
        audit_id=audit_id,
        items=payload.items,
        catalog=container.catalog,
        grid_factor=container.settings.grid_factor_kg_per_kwh,
        workdays_per_year=container.settings.workdays_per_year,
        forecast_years=payload.forecast_years,
    )

    if container.repository.get_audit(audit_id) is not None:
        container.repository.update_calculation(audit_id, result.model_dump())

    return result


@router.put("/{audit_id}/action-plan", response_model=ActionPlanResponse)
def save_audit_action_plan(
    audit_id: str,
    payload: ActionPlanRequest,
    container: AppContainer = Depends(get_container),
) -> ActionPlanResponse:
    """
    4.5 PUT /audits/{audit_id}/action-plan — Block 5 · Step 8 Final Action Plan (saved to D6).
    """
    existing = container.repository.get_audit(audit_id)
    if payload.items is not None:
        items_for_calc = payload.items
    elif existing is not None:
        raw_items = existing.get("verified_items") or existing.get("detections") or []
        items_for_calc = [VerifiedItemInput.model_validate(it) for it in raw_items]
    else:
        items_for_calc = []

    plan = build_action_plan(
        audit_id=audit_id,
        items=items_for_calc,
        actions=payload.actions,
        catalog=container.catalog,
        grid_factor=container.settings.grid_factor_kg_per_kwh,
        workdays_per_year=container.settings.workdays_per_year,
    )

    if existing is not None:
        container.repository.update_action_plan(
            audit_id=audit_id,
            actions=[a.model_dump() for a in payload.actions],
            action_plan=plan.model_dump(),
        )

    return plan


@router.post("/{audit_id}/assistant", response_model=AssistantResponse)
async def ask_audit_assistant(
    audit_id: str,
    payload: AssistantRequest,
    container: AppContainer = Depends(get_container),
) -> AssistantResponse:
    """
    4.6 POST /audits/{audit_id}/assistant — Block 4 · Step 6 Grounded AI Assistant.
    Uses Gemini 3 Flash (multimodal: receives the stored room photo + Carbon Engine numbers only),
    with automatic zero-cost local deterministic fallback.
    """
    existing = container.repository.get_audit(audit_id)
    room_image_bytes: bytes | None = None
    if existing and existing.get("image_storage_path"):
        room_image_bytes = await run_in_threadpool(
            container.repository.load_image, existing["image_storage_path"]
        )

    reply_text, model_used = await run_in_threadpool(
        container.assistant.answer_question,
        payload,
        room_image_bytes,
        "image/jpeg",
    )

    if existing is not None:
        container.repository.append_chat_messages(
            audit_id=audit_id,
            user_question=payload.question,
            assistant_reply=reply_text,
            model_used=model_used,
        )

    return AssistantResponse(
        audit_id=audit_id,
        reply_text=reply_text,
        model_used=model_used,
    )


@router.get("", response_model=list[AuditSummary])
def list_past_audits(
    limit: int = Query(default=25, ge=1, le=100),
    container: AppContainer = Depends(get_container),
) -> list[AuditSummary]:
    """D6 History: lists saved past room audits newest first."""
    return [AuditSummary.model_validate(row) for row in container.repository.list_audits(limit=limit)]


@router.get("/{audit_id}")
def get_past_audit(
    audit_id: str,
    container: AppContainer = Depends(get_container),
) -> dict[str, Any]:
    """D6 History: reloads a full saved audit record by audit_id."""
    record = container.repository.get_audit(audit_id)
    if record is None:
        raise HTTPException(status_code=404, detail=f"Audit '{audit_id}' not found.")
    return record
