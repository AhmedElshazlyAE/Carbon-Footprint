from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Any, Optional

from app.config import Settings


class AuditRepository(ABC):
    """Abstract D6 persistence contract shared by SQLite (local $0) and Supabase."""

    backend_name: str = "abstract"

    @abstractmethod
    def save_image(self, audit_id: str, filename: str, image_bytes: bytes, content_type: str = "image/jpeg") -> str:
        """Persist raw room image and return storage path/key."""

    @abstractmethod
    def load_image(self, storage_path: str) -> Optional[bytes]:
        """Load stored room image bytes (for multimodal Gemini 3 Flash chat)."""

    @abstractmethod
    def create_audit(self, record: dict[str, Any]) -> dict[str, Any]:
        """Insert or replace a newly detected audit record."""

    @abstractmethod
    def get_audit(self, audit_id: str) -> Optional[dict[str, Any]]:
        """Fetch full audit record by ID, or None if not found."""

    @abstractmethod
    def list_audits(self, limit: int = 25) -> list[dict[str, Any]]:
        """Return recent audit summaries ordered newest first."""

    @abstractmethod
    def update_verification(
        self,
        audit_id: str,
        verified_items: list[dict[str, Any]],
        feedback_entries: list[dict[str, Any]],
    ) -> Optional[dict[str, Any]]:
        """Save Block 3 Human Check verified items and feedback diffs."""

    @abstractmethod
    def update_calculation(self, audit_id: str, calculation: dict[str, Any]) -> Optional[dict[str, Any]]:
        """Save Block 4 Carbon Engine calculation snapshot."""

    @abstractmethod
    def update_action_plan(
        self,
        audit_id: str,
        actions: list[dict[str, Any]],
        action_plan: dict[str, Any],
    ) -> Optional[dict[str, Any]]:
        """Save Block 5 Final Action Plan snapshot."""

    @abstractmethod
    def append_chat_messages(
        self,
        audit_id: str,
        user_question: str,
        assistant_reply: str,
        model_used: str,
    ) -> None:
        """Append a Q&A turn to the audit conversation log."""


def build_repository(settings: Settings) -> AuditRepository:
    """Instantiate Supabase repo when configured, otherwise default to local SQLite."""
    if (
        settings.storage_backend == "supabase"
        and settings.supabase_url.strip()
        and settings.supabase_service_role_key.strip()
    ):
        from app.db.supabase_repo import SupabaseAuditRepository

        return SupabaseAuditRepository(settings)

    from app.db.sqlite_repo import SQLiteAuditRepository

    return SQLiteAuditRepository(settings)
