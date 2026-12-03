from __future__ import annotations

import logging
from typing import Literal

import numpy as np
from PIL import Image

from app.config import Settings
from app.schemas import LightingAnalysis
from app.services.llm.base import BaseLLMProvider
from app.services.perception.preprocess import PreprocessedImage

logger = logging.getLogger(__name__)


LIGHTING_VLM_SYSTEM_PROMPT = """You are a building energy auditor analyzing a single room photograph.
Inspect the ceiling/overhead lighting fixtures and any windows/natural daylight visible in the room.
Return ONLY valid JSON with these exact keys:
{
  "lights_on": boolean,
  "window_daylight": "bright" | "moderate" | "low" | "none",
  "fixtures": string (e.g. "6 recessed ceiling LED panels" or "Overhead lights OFF"),
  "fixture_count": integer (0 to 40),
  "watts_per_fixture": integer (typical LED/fluorescent watts per fixture, e.g. 36),
  "daylight_hours": number (0 to 8, usable natural daylight hours/day if lights are on and daylight exists),
  "finding": string (1 clear sentence describing what you actually see in the photo),
  "action_title": string (short imperative title, or "" if no action needed),
  "action_desc": string (1 short sentence, or "" if no action needed)
}
Be factual based strictly on the image. Do NOT compute kgCO2e; the backend computes carbon math."""


def _compute_lighting_annual_kg_saved(
    lights_on: bool,
    watts: float,
    daylight_hours: float,
    workdays: int,
    grid_factor: float,
) -> int:
    if not lights_on or watts <= 0 or daylight_hours <= 0:
        return 0
    return round(((watts * daylight_hours * workdays) / 1000.0) * grid_factor)


def _analyze_lighting_cv_fallback(
    rgb: Image.Image,
    workdays: int,
    grid_factor: float,
) -> LightingAnalysis:
    """Zero-cost local Pillow/NumPy luminance heuristic when Gemini 3 Flash is unavailable."""
    small = rgb.resize((64, 40), Image.Resampling.BILINEAR)
    arr = np.asarray(small, dtype=np.float32)
    luma = 0.299 * arr[:, :, 0] + 0.587 * arr[:, :, 1] + 0.114 * arr[:, :, 2]

    top_band = luma[:10, :]
    side_bands = np.concatenate([luma[8:30, :16], luma[8:30, 48:]], axis=1)

    top_bright_ratio = float(np.mean(top_band > 205.0))
    side_bright_ratio = float(np.mean(side_bands > 180.0))

    lights_on = top_bright_ratio >= 0.08
    if side_bright_ratio >= 0.18:
        window_daylight: Literal["bright", "moderate", "low", "none"] = "bright"
        daylight_hours = 6.0
    elif side_bright_ratio >= 0.06:
        window_daylight = "moderate"
        daylight_hours = 4.0
    else:
        window_daylight = "low"
        daylight_hours = 0.0

    # Estimate overhead fixtures cleanly from top brightness coverage
    fixture_count = max(4, min(10, round(4 + top_bright_ratio * 12))) if lights_on else 0
    watts = float(fixture_count * 36) if lights_on else 0.0
    annual_kg_saved = _compute_lighting_annual_kg_saved(
        lights_on=lights_on,
        watts=watts,
        daylight_hours=daylight_hours,
        workdays=workdays,
        grid_factor=grid_factor,
    )

    if lights_on and window_daylight == "bright":
        return LightingAnalysis(
            lights_on=True,
            window_daylight="bright",
            fixtures=f"{fixture_count} overhead LED fixtures",
            watts=watts,
            daylight_hours=daylight_hours,
            annual_kg_saved=annual_kg_saved,
            finding="Photo luminance check spotted overhead ceiling lights switched ON while bright natural daylight is entering from the windows.",
            action_title="Turn off ceiling lights in daylight",
            action_desc=f"Switch off {fixture_count} overhead fixtures during bright window hours ({daylight_hours:g} h/day)",
        )

    if lights_on and window_daylight == "moderate":
        return LightingAnalysis(
            lights_on=True,
            window_daylight="moderate",
            fixtures=f"{fixture_count} overhead LED fixtures",
            watts=watts,
            daylight_hours=daylight_hours,
            annual_kg_saved=annual_kg_saved,
            finding="Ceiling lights are ON while usable daylight is available near the windows — opening blinds and dimming overhead fixtures cuts lighting draw.",
            action_title="Dim overhead lights & use window daylight",
            action_desc=f"Reduce {fixture_count} overhead fixtures during daytime hours ({daylight_hours:g} h/day)",
        )

    if lights_on:
        return LightingAnalysis(
            lights_on=True,
            window_daylight="low",
            fixtures=f"{fixture_count} overhead LED fixtures",
            watts=watts,
            daylight_hours=0.0,
            annual_kg_saved=0,
            finding="Overhead ceiling lights are ON and window daylight appears low in this photo.",
            action_title="",
            action_desc="",
        )

    return LightingAnalysis(
        lights_on=False,
        window_daylight=window_daylight if window_daylight != "low" else "moderate",
        fixtures="Overhead lights OFF",
        watts=0.0,
        daylight_hours=0.0,
        annual_kg_saved=0,
        finding="Overhead ceiling lights appear OFF and natural window daylight is illuminating the room well.",
        action_title="",
        action_desc="",
    )


def analyze_room_lighting(
    pre: PreprocessedImage,
    settings: Settings,
    llm_provider: BaseLLMProvider,
) -> LightingAnalysis:
    """
    Runs multimodal Gemini 3 Flash room-photo lighting analysis when configured,
    always computing `annual_kg_saved` deterministically via Egypt grid math,
    and falling back seamlessly to local CV luminance analysis if offline/unkeyed.
    """
    workdays = settings.workdays_per_year
    grid_factor = settings.grid_factor_kg_per_kwh

    if llm_provider.is_live():
        parsed = llm_provider.generate_json(
            system_instruction=LIGHTING_VLM_SYSTEM_PROMPT,
            user_prompt="Inspect this room photo and return the lighting & window daylight JSON.",
            image_bytes=pre.vlm_jpeg_bytes,
            image_mime_type="image/jpeg",
        )
        if parsed is not None:
            try:
                lights_on = bool(parsed.get("lights_on", False))
                raw_daylight = str(parsed.get("window_daylight", "moderate")).lower().strip()
                window_daylight: Literal["bright", "moderate", "low", "none"] = (
                    raw_daylight if raw_daylight in {"bright", "moderate", "low", "none"} else "moderate"
                )
                fixture_count = max(0, min(60, int(parsed.get("fixture_count") or 0)))
                watts_per = max(0, min(200, int(parsed.get("watts_per_fixture") or 36)))
                watts = float(fixture_count * watts_per) if lights_on else 0.0
                if lights_on and watts == 0.0:
                    watts = 180.0
                daylight_hours = max(0.0, min(10.0, float(parsed.get("daylight_hours") or 0.0)))
                if window_daylight in {"low", "none"}:
                    daylight_hours = 0.0

                annual_kg_saved = _compute_lighting_annual_kg_saved(
                    lights_on=lights_on,
                    watts=watts,
                    daylight_hours=daylight_hours,
                    workdays=workdays,
                    grid_factor=grid_factor,
                )
                return LightingAnalysis(
                    lights_on=lights_on,
                    window_daylight=window_daylight,
                    fixtures=str(parsed.get("fixtures") or ("Overhead fixtures ON" if lights_on else "Overhead lights OFF")),
                    watts=watts,
                    daylight_hours=daylight_hours,
                    annual_kg_saved=annual_kg_saved,
                    finding=str(parsed.get("finding") or "Room lighting inspected from photo."),
                    action_title=str(parsed.get("action_title") or ("Turn off ceiling lights in daylight" if annual_kg_saved > 0 else "")),
                    action_desc=str(parsed.get("action_desc") or ""),
                )
            except Exception as exc:
                logger.warning("Could not parse VLM lighting JSON, falling back to CV heuristic: %s", exc)

    return _analyze_lighting_cv_fallback(pre.original_rgb, workdays=workdays, grid_factor=grid_factor)
