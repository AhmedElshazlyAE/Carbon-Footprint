"""
Plug-and-Play Vision-LLM & Grounded Carbon Assistant (Gemma / Gemini / Ollama).

Provides two integration points:
1. `analyze_room_lighting(image_bytes)`:
   Inspects ceiling fixtures vs. natural window daylight in the uploaded room photo.
   Uses Google GenAI (`google-genai` SDK) when `GEMINI_API_KEY` is set, or falls back
   to fast Pillow top-ceiling vs. side-window luminance heuristics.
2. `generate_assistant_reply(req)`:
   Answers Stage 4 (`Take Action`) user questions strictly grounded in the audited room's
   operational (`kgCO2e/yr`) and manufacturing (`kgCO2e` once) ledgers, lighting check,
   and ranked action plan. Supports `LLM_PROVIDER=gemini` (`google-genai`) or `ollama`.
"""

from __future__ import annotations

import io
import json
import os
from typing import Optional

import httpx
from PIL import Image

from .calculator import GRID_FACTOR, WORKDAYS_PER_YEAR
from .schemas import AssistantRequest, AssistantResponse, LightingAnalysis

LLM_PROVIDER = os.getenv("LLM_PROVIDER", "gemini").strip().lower()
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
LLM_MODEL = os.getenv("LLM_MODEL", "gemma-3-27b-it").strip()
VLM_MODEL = os.getenv("VLM_MODEL", "gemini-2.5-flash").strip()
OLLAMA_BASE_URL = os.getenv("OLLAMA_BASE_URL", "http://localhost:11434").rstrip("/")
OLLAMA_MODEL = os.getenv("OLLAMA_MODEL", "gemma3:4b").strip()


def _heuristic_lighting_check(image_bytes: bytes) -> LightingAnalysis:
    with Image.open(io.BytesIO(image_bytes)) as img:
        small = img.convert("RGB").resize((64, 40))
        pixels = list(small.getdata())

    top_bright = 0
    top_total = 0
    side_bright = 0
    side_total = 0
    for y in range(40):
        for x in range(64):
            r, g, b = pixels[y * 64 + x]
            luma = 0.299 * r + 0.587 * g + 0.114 * b
            if y < 10:
                top_total += 1
                if luma > 205:
                    top_bright += 1
            if 8 <= y < 30 and (x < 16 or x >= 48):
                side_total += 1
                if luma > 180:
                    side_bright += 1

    lights_on = (top_bright / max(1, top_total)) >= 0.08
    bright_window = (side_bright / max(1, side_total)) >= 0.16
    fixtures_count = 6
    watts = fixtures_count * 36 if lights_on else 0
    daylight_hours = 6 if bright_window else 4
    saved_kg = round(((watts * daylight_hours * WORKDAYS_PER_YEAR) / 1000.0) * GRID_FACTOR) if lights_on else 0

    if lights_on and bright_window:
        return LightingAnalysis(
            lights_on=True,
            window_daylight="bright",
            fixtures=f"{fixtures_count} overhead LED fixtures",
            watts=watts,
            daylight_hours=daylight_hours,
            annual_kg_saved=saved_kg,
            finding="Overhead ceiling lights are switched ON while bright natural daylight is entering from the windows.",
            action_title="Turn off ceiling lights in daylight",
            action_desc=f"Switch off {fixtures_count} overhead fixtures during sunny window hours ({daylight_hours} h/day)",
        )
    if lights_on:
        return LightingAnalysis(
            lights_on=True,
            window_daylight="moderate",
            fixtures=f"{fixtures_count} overhead LED fixtures",
            watts=watts,
            daylight_hours=daylight_hours,
            annual_kg_saved=saved_kg,
            finding="Ceiling lights are ON while usable daylight is available near the windows — opening blinds and dimming fixtures cuts lighting draw.",
            action_title="Dim overhead lights & use window daylight",
            action_desc=f"Reduce {fixtures_count} overhead fixtures during daytime hours ({daylight_hours} h/day)",
        )
    return LightingAnalysis(
        lights_on=False,
        window_daylight="bright",
        fixtures="Overhead lights OFF",
        watts=0,
        daylight_hours=0,
        annual_kg_saved=0,
        finding="Overhead ceiling lights appear OFF and natural window daylight is illuminating the room well.",
        action_title="",
        action_desc="",
    )


def analyze_room_lighting(image_bytes: bytes, mime_type: str = "image/jpeg") -> LightingAnalysis:
    if LLM_PROVIDER == "gemini" and GEMINI_API_KEY:
        try:
            from google import genai  # type: ignore
            from google.genai import types  # type: ignore

            client = genai.Client(api_key=GEMINI_API_KEY)
            prompt = (
                "Inspect this room photo for artificial ceiling lights and natural window daylight. "
                "Return strict JSON with keys: lights_on (bool), window_daylight ('bright'|'moderate'|'low'), "
                "fixtures_count (int 0..16), watts_per_fixture (int, default 36), daylight_hours (int 0..8), "
                "finding (1 concise sentence)."
            )
            resp = client.models.generate_content(
                model=VLM_MODEL,
                contents=[
                    types.Part.from_bytes(data=image_bytes, mime_type=mime_type),
                    prompt,
                ],
                config=types.GenerateContentConfig(response_mime_type="application/json"),
            )
            data = json.loads(resp.text or "{}")
            lights_on = bool(data.get("lights_on", False))
            count = max(0, int(data.get("fixtures_count", 6)))
            watts = count * int(data.get("watts_per_fixture", 36)) if lights_on else 0
            hours = max(0, int(data.get("daylight_hours", 6 if data.get("window_daylight") == "bright" else 4)))
            saved_kg = round(((watts * hours * WORKDAYS_PER_YEAR) / 1000.0) * GRID_FACTOR) if lights_on else 0
            return LightingAnalysis(
                lights_on=lights_on,
                window_daylight=data.get("window_daylight", "bright"),
                fixtures=f"{count} overhead LED fixtures" if lights_on else "Overhead lights OFF",
                watts=watts,
                daylight_hours=hours,
                annual_kg_saved=saved_kg,
                finding=str(data.get("finding") or "Analyzed ceiling lighting and window daylight."),
                action_title="Turn off ceiling lights in daylight" if lights_on else "",
                action_desc=f"Switch off {count} overhead fixtures during daylight hours ({hours} h/day)" if lights_on else "",
            )
        except Exception:
            pass

    return _heuristic_lighting_check(image_bytes)


def _build_system_prompt(req: AssistantRequest) -> str:
    m = req.metrics
    items_summary = ", ".join(
        f"{it.name} (x{it.qty}, {it.watts}W, {it.hours_per_day}h/d, {it.embodied_per_unit_kg}kg build/unit)"
        for it in req.items if it.qty > 0 and it.flag_status not in ("pending", "rejected") and not it.merged_into_id
    ) or "None confirmed yet"
    recs_summary = "; ".join(
        f"{r.get('title')}: -{r.get('annual_kg_saved', 0)} kgCO2e/yr ({'applied' if r.get('applied') else 'not applied'})"
        for r in req.recommendations
    ) or "None"
    lighting_note = json.dumps(req.lighting) if req.lighting else "Not available"

    return (
        "You are Gemma, CarbonMind's concise room-carbon advisor calibrated for Egypt's grid (0.45 kgCO2e/kWh, 250 workdays/yr).\n"
        "STRICT RULES:\n"
        "1. Keep annual electricity (kgCO2e/yr) and one-time manufacturing (kgCO2e) strictly separate — never add them together as one number.\n"
        "2. Ground every number in the room facts below. Keep answers to 2-3 crisp sentences using **bold** around key figures.\n\n"
        f"Room file: {req.filename}\n"
        f"Confirmed equipment: {items_summary}\n"
        f"Operational electricity: {m.yearly_use_kg_co2e:,} kgCO2e/yr ({m.yearly_kwh:,} kWh/yr, {m.daily_kg_co2e} kgCO2e/day)\n"
        f"One-time manufacturing: {m.manufacturing_kg_co2e:,} kgCO2e ({m.years_equivalent} yrs equivalent)\n"
        f"Current action plan savings: -{m.saved_yearly_kg_co2e:,} kgCO2e/yr (-{m.saved_pct}%)\n"
        f"Photo lighting check: {lighting_note}\n"
        f"Available actions: {recs_summary}\n"
    )


def _fallback_grounded_reply(req: AssistantRequest) -> str:
    m = req.metrics
    q = req.question.lower()
    if any(tok in q for tok in ("light", "window", "daylight", "ceiling")) and req.lighting:
        saved = req.lighting.get("annual_kg_saved") or req.lighting.get("annualKgSaved") or 0
        finding = req.lighting.get("finding", "")
        if saved > 0:
            return f"{finding} Turning off overhead fixtures during bright window hours saves **−{int(saved):,} kgCO₂e/yr**."
        return f"{finding} No lighting reduction is needed right now."
    return (
        f"For **{req.filename}**, operational electricity is **{m.yearly_use_kg_co2e:,} kgCO₂e/yr** "
        f"({m.yearly_kwh:,} kWh/yr) and one-time manufacturing is **{m.manufacturing_kg_co2e:,} kgCO₂e** "
        f"({m.years_equivalent:.1f} years equivalent). Your active plan cuts **−{m.saved_yearly_kg_co2e:,} kgCO₂e/yr (−{m.saved_pct}%)**."
    )


async def generate_assistant_reply(audit_id: str, req: AssistantRequest) -> AssistantResponse:
    sys_prompt = _build_system_prompt(req)
    reply_text: Optional[str] = None

    if LLM_PROVIDER == "gemini" and GEMINI_API_KEY:
        try:
            from google import genai  # type: ignore

            client = genai.Client(api_key=GEMINI_API_KEY)
            convo = "\n".join(f"{t.role.upper()}: {t.content}" for t in req.history[-6:])
            full_prompt = f"{sys_prompt}\n{convo}\nUSER: {req.question}\nASSISTANT:"
            resp = client.models.generate_content(model=LLM_MODEL, contents=full_prompt)
            if resp and resp.text:
                reply_text = resp.text.strip()
        except Exception:
            reply_text = None

    elif LLM_PROVIDER == "ollama":
        try:
            messages = [{"role": "system", "content": sys_prompt}]
            messages.extend({"role": t.role, "content": t.content} for t in req.history[-6:])
            messages.append({"role": "user", "content": req.question})
            async with httpx.AsyncClient(timeout=45.0) as client:
                r = await client.post(
                    f"{OLLAMA_BASE_URL}/api/chat",
                    json={"model": OLLAMA_MODEL, "messages": messages, "stream": False},
                )
                r.raise_for_status()
                reply_text = r.json().get("message", {}).get("content", "").strip()
        except Exception:
            reply_text = None

    if not reply_text:
        reply_text = _fallback_grounded_reply(req)

    return AssistantResponse(audit_id=audit_id, reply_text=reply_text)
