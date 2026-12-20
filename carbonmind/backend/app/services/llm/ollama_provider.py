from __future__ import annotations

import base64
import logging
from typing import Any, Optional

import httpx

from app.config import Settings
from app.services.llm.base import BaseLLMProvider
from app.services.llm.gemini_provider import _extract_json_object

logger = logging.getLogger(__name__)


class OllamaProvider(BaseLLMProvider):
    """
    Local multimodal provider backed by an Ollama server (e.g. `gemma4:12b`).

    Uses Ollama's native `/api/chat` endpoint so we get:
      * images passed directly as base64 (room photo for vision),
      * `format: "json"` for guaranteed-JSON lighting analysis,
      * `think: false` so Gemma 4's reasoning mode does not eat the small
        output-token budgets used by the assistant.

    Works with Ollama running in Docker inside WSL2 as long as port 11434 is
    published (Windows can then reach it at http://localhost:11434), or with a
    remote Ollama behind the API-key gateway in `llm-gateway/` (set
    OLLAMA_BASE_URL to its public URL and OLLAMA_API_KEY to the key).
    """

    provider_name = "ollama"

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.model_name = settings.ollama_model
        self.base_url = settings.ollama_base_url.rstrip("/")
        self._init_error: str | None = None
        headers: dict[str, str] = {}
        # Remote Ollama behind the CarbonMind LLM gateway (see llm-gateway/): send the API key.
        if settings.ollama_api_key.strip():
            headers["Authorization"] = f"Bearer {settings.ollama_api_key.strip()}"
        self._client: httpx.Client | None = httpx.Client(
            base_url=self.base_url,
            headers=headers,
            timeout=httpx.Timeout(settings.llm_timeout_seconds, connect=10.0),
        )
        self._live = self._check_server()

    def _check_server(self) -> bool:
        """Verify the Ollama server is reachable and the model is pulled."""
        try:
            resp = self._client.get("/api/tags")
            if resp.status_code == 401:
                self._init_error = (
                    f"LLM gateway at {self.base_url} rejected the API key "
                    "(check OLLAMA_API_KEY matches the gateway's LLM_GATEWAY_API_KEY)"
                )
                logger.warning(self._init_error)
                return False
            resp.raise_for_status()
            names = {m.get("name") for m in resp.json().get("models", [])}
            # Ollama lists untagged models as "<name>:latest"
            wanted = {self.model_name, f"{self.model_name}:latest"}
            if not names & wanted:
                self._init_error = (
                    f"Ollama model '{self.model_name}' not found at {self.base_url} "
                    f"(run `ollama pull {self.model_name}`)"
                )
                logger.warning(self._init_error)
                return False
            logger.info("Initialized OllamaProvider (model=%s, url=%s)", self.model_name, self.base_url)
            return True
        except Exception as exc:
            self._init_error = f"Ollama server unreachable at {self.base_url}: {exc}"
            logger.warning(self._init_error)
            return False

    def is_live(self) -> bool:
        return self._live

    def _build_messages(
        self,
        system_instruction: str,
        user_prompt: str,
        history: Optional[list[dict[str, str]]] = None,
        image_bytes: Optional[bytes] = None,
    ) -> list[dict[str, Any]]:
        messages: list[dict[str, Any]] = [{"role": "system", "content": system_instruction}]

        # Include compact recent conversation turns (max 10) for multi-turn Q&A
        if history:
            for turn in history[-10:]:
                role = "assistant" if turn.get("role") == "assistant" else "user"
                text = str(turn.get("content") or "").strip()
                if text:
                    messages.append({"role": role, "content": text})

        user_msg: dict[str, Any] = {"role": "user", "content": user_prompt}
        if image_bytes:
            user_msg["images"] = [base64.b64encode(image_bytes).decode("ascii")]
        messages.append(user_msg)
        return messages

    def _chat(
        self,
        messages: list[dict[str, Any]],
        temperature: float,
        max_tokens: int,
        json_mode: bool = False,
    ) -> str:
        if self._client is None:
            raise RuntimeError(self._init_error or "Ollama client unavailable")

        payload: dict[str, Any] = {
            "model": self.model_name,
            "messages": messages,
            "stream": False,
            "think": self.settings.ollama_think,
            "keep_alive": self.settings.ollama_keep_alive,
            "options": {
                "temperature": temperature,
                "num_predict": max_tokens,
                "num_ctx": self.settings.ollama_num_ctx,
            },
        }
        if json_mode:
            payload["format"] = "json"

        resp = self._client.post("/api/chat", json=payload)
        resp.raise_for_status()
        data = resp.json()
        return str((data.get("message") or {}).get("content") or "").strip()

    def generate_text(
        self,
        system_instruction: str,
        user_prompt: str,
        history: Optional[list[dict[str, str]]] = None,
        image_bytes: Optional[bytes] = None,
        image_mime_type: str = "image/jpeg",
    ) -> tuple[str, str]:
        if not self.is_live():
            raise RuntimeError(self._init_error or "Ollama provider unavailable")

        messages = self._build_messages(system_instruction, user_prompt, history, image_bytes)
        try:
            text = self._chat(messages, temperature=0.25, max_tokens=380)
        except Exception as exc:
            logger.warning("Ollama model %s failed: %s", self.model_name, exc)
            raise RuntimeError(f"Ollama model {self.model_name} failed: {exc}") from exc
        if not text:
            raise RuntimeError(f"Ollama model {self.model_name} returned an empty reply")
        return text, self.model_name

    def generate_json(
        self,
        system_instruction: str,
        user_prompt: str,
        image_bytes: Optional[bytes] = None,
        image_mime_type: str = "image/jpeg",
    ) -> Optional[dict[str, Any]]:
        if not self.is_live():
            return None

        messages = self._build_messages(system_instruction, user_prompt, None, image_bytes)
        try:
            raw = self._chat(messages, temperature=0.1, max_tokens=420, json_mode=True)
        except Exception as exc:
            logger.warning("Ollama JSON call failed on %s: %s", self.model_name, exc)
            return None
        return _extract_json_object(raw)
