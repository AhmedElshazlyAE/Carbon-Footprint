from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Any, Optional


class BaseLLMProvider(ABC):
    """
    Provider abstraction so switching from Google AI Studio Free Tier
    (`gemini-3-flash-preview` / `gemini-3.1-flash-lite`) to `Gemma 4` later
    only requires adding/selecting a provider without changing routes or prompts.
    """

    provider_name: str = "base"
    model_name: str = "none"

    @abstractmethod
    def is_live(self) -> bool:
        """True when backed by a live multimodal LLM (vs local deterministic fallback)."""

    @abstractmethod
    def generate_text(
        self,
        system_instruction: str,
        user_prompt: str,
        history: Optional[list[dict[str, str]]] = None,
        image_bytes: Optional[bytes] = None,
        image_mime_type: str = "image/jpeg",
    ) -> tuple[str, str]:
        """Return (reply_text, model_used)."""

    @abstractmethod
    def generate_json(
        self,
        system_instruction: str,
        user_prompt: str,
        image_bytes: Optional[bytes] = None,
        image_mime_type: str = "image/jpeg",
    ) -> Optional[dict[str, Any]]:
        """Return parsed JSON dict from multimodal analysis, or None on failure."""
