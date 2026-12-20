from __future__ import annotations

import json
import logging
from typing import Optional

from app.config import Settings
from app.schemas import AssistantRequest
from app.services.llm.base import BaseLLMProvider
from app.services.llm.fallback_provider import (
    build_default_calculation_explanation,
    generate_grounded_fallback_reply,
)
from app.services.llm.gemini_provider import GeminiFlashProvider
from app.services.llm.ollama_provider import OllamaProvider

logger = logging.getLogger(__name__)


GROUNDED_ASSISTANT_SYSTEM_PROMPT = """You are CarbonMind's AI Carbon Auditor Assistant.
CRITICAL RULES (MUST FOLLOW STRICTLY):
1. Use ONLY the exact numbers provided in the Carbon Engine JSON context below. Never invent, estimate, or recompute carbon totals yourself.
2. STRICT LEDGER SEPARATION: Never add recurring operational electricity (kgCO2e/yr) and one-time manufacturing carbon (kgCO2e) into a single combined number. Always keep them distinct.
3. If the room photo is attached, you may visually reference what is visible in the room (windows, ceiling lights, equipment layout) to make your advice concrete, while still citing ONLY Carbon Engine figures for all quantities and CO2e numbers.
4. Keep responses concise (2-4 sentences), clear, practical, and formatted in plain text with **bold** for key figures and action titles. Do not output raw HTML tags."""


def build_llm_provider(settings: Settings) -> BaseLLMProvider:
    if settings.llm_provider == "ollama":
        return OllamaProvider(settings)
    # "gemini" (or "fallback": GeminiFlashProvider stays offline and the
    # deterministic grounded fallback is used automatically)
    return GeminiFlashProvider(settings)


class GroundedAssistantService:
    """
    Block 4 · Step 6 (AI ASSISTANT):
    Uses Gemini 3 Flash (multimodal: text + room image) now, designed for clean
    swap to Gemma 4 later. Always falls back gracefully to deterministic grounded math.
    """

    def __init__(self, settings: Settings, provider: BaseLLMProvider) -> None:
        self.settings = settings
        self.provider = provider

    def answer_question(
        self,
        req: AssistantRequest,
        room_image_bytes: Optional[bytes] = None,
        image_mime_type: str = "image/jpeg",
    ) -> tuple[str, str]:
        if not self.provider.is_live():
            reply = generate_grounded_fallback_reply(
                req,
                grid_factor=self.settings.grid_factor_kg_per_kwh,
                workdays=self.settings.workdays_per_year,
            )
            return reply, "deterministic-fallback"

        context_payload = {
            "filename": req.filename,
            "grid_factor_kg_per_kwh": self.settings.grid_factor_kg_per_kwh,
            "workdays_per_year": self.settings.workdays_per_year,
            "carbon_engine_metrics": req.metrics.model_dump() if req.metrics else None,
            "confirmed_inventory": [
                {
                    "name": it.name or it.class_key,
                    "class_key": it.class_key,
                    "qty": it.qty,
                    "watts": it.watts,
                    "hours_per_day": it.hours_per_day,
                    "embodied_per_unit_kg": it.embodied_per_unit_kg,
                    "flag_status": it.flag_status,
                }
                for it in req.items
                if not it.merged_into_id
            ],
            "lighting_analysis": req.lighting.model_dump() if req.lighting else None,
            "recommendations": [r.model_dump() for r in req.recommendations],
        }

        user_prompt = (
            "CARBON ENGINE GROUNDED CONTEXT (authoritative numbers):\n"
            f"{json.dumps(context_payload, ensure_ascii=False)}\n\n"
            f"USER QUESTION: {req.question}"
        )
        history = [{"role": t.role, "content": t.content} for t in req.history]

        try:
            return self.provider.generate_text(
                system_instruction=GROUNDED_ASSISTANT_SYSTEM_PROMPT,
                user_prompt=user_prompt,
                history=history,
                image_bytes=room_image_bytes,
                image_mime_type=image_mime_type,
            )
        except Exception as exc:
            logger.warning("Falling back to deterministic assistant reply: %s", exc)
            reply = generate_grounded_fallback_reply(
                req,
                grid_factor=self.settings.grid_factor_kg_per_kwh,
                workdays=self.settings.workdays_per_year,
            )
            return reply, "deterministic-fallback"

    def summarize_calculation(
        self,
        yearly_kg: int,
        embodied_kg: int,
        years_equivalent: float,
        top_embodied_name: Optional[str] = None,
        use_llm: bool = False,
        room_image_bytes: Optional[bytes] = None,
    ) -> str:
        """
        Generates the concise Stage 3 explanation sentence.
        Defaults to instant deterministic grounding (saves free-tier RPM for Stage 1 vision & Stage 4 chat),
        with optional live LLM rewrite when `use_llm=True`.
        """
        default_text = build_default_calculation_explanation(
            yearly_kg=yearly_kg,
            embodied_kg=embodied_kg,
            years_equivalent=years_equivalent,
            top_embodied_name=top_embodied_name,
        )
        if not use_llm or not self.provider.is_live() or (yearly_kg <= 0 and embodied_kg <= 0):
            return default_text

        prompt = (
            f"Write ONE concise sentence (max 30 words) summarizing these exact Carbon Engine numbers: "
            f"yearly electricity = {yearly_kg:,} kgCO2e/yr, one-time manufacturing = {embodied_kg:,} kgCO2e "
            f"({years_equivalent:.1f} years of electricity), largest manufacturing item = {top_embodied_name or 'equipment'}. "
            "Never sum operational and manufacturing carbon."
        )
        try:
            text, _ = self.provider.generate_text(
                system_instruction=GROUNDED_ASSISTANT_SYSTEM_PROMPT,
                user_prompt=prompt,
                image_bytes=room_image_bytes,
            )
            return text or default_text
        except Exception:
            return default_text
