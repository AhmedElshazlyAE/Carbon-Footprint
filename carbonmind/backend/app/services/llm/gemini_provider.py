from __future__ import annotations

import json
import logging
import re
from typing import Any, Optional

from app.config import Settings
from app.services.llm.base import BaseLLMProvider

logger = logging.getLogger(__name__)


def _extract_json_object(raw_text: str) -> Optional[dict[str, Any]]:
    text = (raw_text or "").strip()
    if not text:
        return None
    # Strip optional markdown code fences
    fenced = re.sub(r"^```(?:json)?\s*|\s*```$", "", text, flags=re.IGNORECASE | re.DOTALL).strip()
    try:
        parsed = json.loads(fenced)
        return parsed if isinstance(parsed, dict) else None
    except json.JSONDecodeError:
        match = re.search(r"\{[\s\S]*\}", fenced)
        if not match:
            return None
        try:
            parsed = json.loads(match.group(0))
            return parsed if isinstance(parsed, dict) else None
        except json.JSONDecodeError:
            return None


class GeminiFlashProvider(BaseLLMProvider):
    """
    Google AI Studio Free-Tier multimodal provider (`google-genai` SDK).
    Default primary model: `gemini-3-flash-preview` (multimodal text + room image).
    Automatic secondary model: `gemini-3.1-flash-lite` on transient/rate-limit errors.
    Zero cost: requires only a free Google AI Studio API key (no billing account).
    """

    provider_name = "gemini"

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.model_name = settings.llm_model
        self.fallback_model_name = settings.llm_fallback_model
        self._client: Any = None
        self._types: Any = None
        self._init_error: str | None = None

        if settings.llm_provider != "gemini" or not settings.gemini_api_key.strip():
            self._init_error = "GEMINI_API_KEY not configured (using local deterministic fallback)"
            return

        try:
            from google import genai  # type: ignore
            from google.genai import types  # type: ignore

            self._client = genai.Client(api_key=settings.gemini_api_key.strip())
            self._types = types
            logger.info(
                "Initialized GeminiFlashProvider (primary=%s, secondary=%s)",
                self.model_name,
                self.fallback_model_name,
            )
        except ImportError:
            self._init_error = "google-genai package not installed (`pip install google-genai`)"
            logger.warning(self._init_error)
        except Exception as exc:
            self._init_error = str(exc)
            logger.warning("Failed to initialize GeminiFlashProvider: %s", exc)

    def is_live(self) -> bool:
        return self._client is not None

    def _candidate_models(self) -> list[str]:
        models = [self.model_name]
        if self.fallback_model_name and self.fallback_model_name != self.model_name:
            models.append(self.fallback_model_name)
        return models

    def _build_contents(
        self,
        user_prompt: str,
        history: Optional[list[dict[str, str]]] = None,
        image_bytes: Optional[bytes] = None,
        image_mime_type: str = "image/jpeg",
    ) -> list[Any]:
        types = self._types
        contents: list[Any] = []

        # Include compact recent conversation turns (max 10) for multi-turn Q&A
        if history:
            for turn in history[-10:]:
                role = "model" if turn.get("role") == "assistant" else "user"
                text = str(turn.get("content") or "").strip()
                if text:
                    contents.append(types.Content(role=role, parts=[types.Part.from_text(text=text)]))

        user_parts: list[Any] = []
        if image_bytes:
            user_parts.append(types.Part.from_bytes(data=image_bytes, mime_type=image_mime_type))
        user_parts.append(types.Part.from_text(text=user_prompt))
        contents.append(types.Content(role="user", parts=user_parts))
        return contents

    def generate_text(
        self,
        system_instruction: str,
        user_prompt: str,
        history: Optional[list[dict[str, str]]] = None,
        image_bytes: Optional[bytes] = None,
        image_mime_type: str = "image/jpeg",
    ) -> tuple[str, str]:
        if not self.is_live():
            raise RuntimeError(self._init_error or "Gemini client unavailable")

        contents = self._build_contents(
            user_prompt=user_prompt,
            history=history,
            image_bytes=image_bytes,
            image_mime_type=image_mime_type,
        )
        config = self._types.GenerateContentConfig(
            system_instruction=system_instruction,
            temperature=0.25,
            max_output_tokens=380,
        )

        last_err: Exception | None = None
        for model_id in self._candidate_models():
            try:
                response = self._client.models.generate_content(
                    model=model_id,
                    contents=contents,
                    config=config,
                )
                text = (getattr(response, "text", None) or "").strip()
                if text:
                    return text, model_id
            except Exception as exc:
                last_err = exc
                logger.warning("Gemini model %s failed: %s", model_id, exc)

        raise RuntimeError(f"All Gemini models failed: {last_err}")

    def generate_json(
        self,
        system_instruction: str,
        user_prompt: str,
        image_bytes: Optional[bytes] = None,
        image_mime_type: str = "image/jpeg",
    ) -> Optional[dict[str, Any]]:
        if not self.is_live():
            return None

        contents = self._build_contents(
            user_prompt=user_prompt,
            history=None,
            image_bytes=image_bytes,
            image_mime_type=image_mime_type,
        )
        config = self._types.GenerateContentConfig(
            system_instruction=system_instruction,
            temperature=0.1,
            max_output_tokens=420,
            response_mime_type="application/json",
        )

        for model_id in self._candidate_models():
            try:
                response = self._client.models.generate_content(
                    model=model_id,
                    contents=contents,
                    config=config,
                )
                parsed = _extract_json_object(getattr(response, "text", None) or "")
                if parsed is not None:
                    return parsed
            except Exception as exc:
                logger.warning("Gemini JSON call failed on %s: %s", model_id, exc)

        return None
