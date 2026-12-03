from __future__ import annotations

import logging
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

from app.config import Settings
from app.db.repository import AuditRepository

logger = logging.getLogger(__name__)


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _safe_filename(filename: str) -> str:
    base = Path(filename or "room.jpg").name
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", base).strip("._")
    return cleaned or "room.jpg"


class SupabaseAuditRepository(AuditRepository):
    """D6 Supabase Postgres + Storage repository (enabled once SUPABASE_URL & key are set)."""

    backend_name = "supabase"

    def __init__(self, settings: Settings) -> None:
        try:
            from supabase import create_client  # type: ignore
        except ImportError as exc:
            raise RuntimeError(
                "Supabase backend selected but `supabase` package is not installed. "
                "Install it with `pip install supabase` or set STORAGE_BACKEND=sqlite."
            ) from exc

        self.bucket = settings.supabase_bucket
        self.client = create_client(settings.supabase_url, settings.supabase_service_role_key)

    def save_image(self, audit_id: str, filename: str, image_bytes: bytes, content_type: str = "image/jpeg") -> str:
        path = f"{audit_id}/{_safe_filename(filename)}"
        try:
            self.client.storage.from_(self.bucket).upload(
                path=path,
                file=image_bytes,
                file_options={"content-type": content_type, "upsert": "true"},
            )
        except Exception as exc:
            logger.warning("Supabase Storage upload failed for %s: %s", path, exc)
            return ""
        return path

    def load_image(self, storage_path: str) -> Optional[bytes]:
        if not storage_path:
            return None
        try:
            data = self.client.storage.from_(self.bucket).download(storage_path)
            return bytes(data) if data else None
        except Exception as exc:
            logger.warning("Supabase Storage download failed for %s: %s", storage_path, exc)
            return None

    @staticmethod
    def _row_to_dict(row: dict[str, Any]) -> dict[str, Any]:
        return {
            "audit_id": row["audit_id"],
            "filename": row["filename"],
            "image_storage_path": row.get("image_storage_path"),
            "image_width": row.get("image_width", 0),
            "image_height": row.get("image_height", 0),
            "detector_backend": row.get("detector_backend", "tf_fusion"),
            "grid_region": row.get("grid_region", "EGY"),
            "grid_factor_kg_per_kwh": row.get("grid_factor_kg_per_kwh", 0.45),
            "workdays_per_year": row.get("workdays_per_year", 250),
            "status": row.get("status", "detected"),
            "detections": row.get("detections_json") or [],
            "verified_items": row.get("verified_items_json") or [],
            "lighting": row.get("lighting_json"),
            "recommendations": row.get("recommendations_json") or [],
            "calculation": row.get("calculation_json"),
            "action_plan": row.get("action_plan_json"),
            "created_at": row.get("created_at"),
            "updated_at": row.get("updated_at"),
        }

    def create_audit(self, record: dict[str, Any]) -> dict[str, Any]:
        now = _utc_now()
        payload = {
            "audit_id": record["audit_id"],
            "filename": record["filename"],
            "image_storage_path": record.get("image_storage_path"),
            "image_width": int(record.get("image_width", 0)),
            "image_height": int(record.get("image_height", 0)),
            "detector_backend": record.get("detector_backend", "tf_fusion"),
            "grid_region": record.get("grid_region", "EGY"),
            "grid_factor_kg_per_kwh": float(record.get("grid_factor_kg_per_kwh", 0.45)),
            "workdays_per_year": int(record.get("workdays_per_year", 250)),
            "status": record.get("status", "detected"),
            "detections_json": record.get("detections", []),
            "verified_items_json": record.get("verified_items", record.get("detections", [])),
            "lighting_json": record.get("lighting"),
            "recommendations_json": record.get("recommendations", []),
            "calculation_json": record.get("calculation"),
            "action_plan_json": record.get("action_plan"),
            "created_at": record.get("created_at") or now,
            "updated_at": record.get("updated_at") or now,
        }
        res = self.client.table("audits").upsert(payload).execute()
        return self._row_to_dict(res.data[0]) if res.data else record

    def get_audit(self, audit_id: str) -> Optional[dict[str, Any]]:
        res = self.client.table("audits").select("*").eq("audit_id", audit_id).limit(1).execute()
        return self._row_to_dict(res.data[0]) if res.data else None

    def list_audits(self, limit: int = 25) -> list[dict[str, Any]]:
        res = (
            self.client.table("audits")
            .select("audit_id,filename,status,calculation_json,action_plan_json,created_at,updated_at")
            .order("created_at", desc=True)
            .limit(max(1, min(limit, 100)))
            .execute()
        )
        out: list[dict[str, Any]] = []
        for row in res.data or []:
            calc = row.get("calculation_json") or {}
            plan = row.get("action_plan_json") or {}
            out.append(
                {
                    "audit_id": row["audit_id"],
                    "filename": row["filename"],
                    "status": row["status"],
                    "yearly_kg_co2e": calc.get("operational", {}).get("yearly_kg_co2e"),
                    "embodied_kg_co2e": calc.get("embodied", {}).get("total_kg_co2e"),
                    "saved_yearly_kg_co2e": plan.get("saved_yearly_kg_co2e"),
                    "created_at": row["created_at"],
                    "updated_at": row["updated_at"],
                }
            )
        return out

    def update_verification(
        self,
        audit_id: str,
        verified_items: list[dict[str, Any]],
        feedback_entries: list[dict[str, Any]],
    ) -> Optional[dict[str, Any]]:
        now = _utc_now()
        res = (
            self.client.table("audits")
            .update({"verified_items_json": verified_items, "status": "verified", "updated_at": now})
            .eq("audit_id", audit_id)
            .execute()
        )
        if not res.data:
            return None
        if feedback_entries:
            rows = [{**fb, "audit_id": audit_id, "created_at": now} for fb in feedback_entries]
            self.client.table("human_feedback_log").insert(rows).execute()
        return self._row_to_dict(res.data[0])

    def update_calculation(self, audit_id: str, calculation: dict[str, Any]) -> Optional[dict[str, Any]]:
        now = _utc_now()
        res = (
            self.client.table("audits")
            .update({"calculation_json": calculation, "status": "calculated", "updated_at": now})
            .eq("audit_id", audit_id)
            .execute()
        )
        return self._row_to_dict(res.data[0]) if res.data else None

    def update_action_plan(
        self,
        audit_id: str,
        actions: list[dict[str, Any]],
        action_plan: dict[str, Any],
    ) -> Optional[dict[str, Any]]:
        now = _utc_now()
        res = (
            self.client.table("audits")
            .update(
                {
                    "recommendations_json": actions,
                    "action_plan_json": action_plan,
                    "status": "planned",
                    "updated_at": now,
                }
            )
            .eq("audit_id", audit_id)
            .execute()
        )
        return self._row_to_dict(res.data[0]) if res.data else None

    def append_chat_messages(
        self,
        audit_id: str,
        user_question: str,
        assistant_reply: str,
        model_used: str,
    ) -> None:
        now = _utc_now()
        try:
            self.client.table("audit_chat_messages").insert(
                [
                    {"audit_id": audit_id, "role": "user", "content": user_question, "created_at": now},
                    {
                        "audit_id": audit_id,
                        "role": "assistant",
                        "content": assistant_reply,
                        "model_used": model_used,
                        "created_at": now,
                    },
                ]
            ).execute()
        except Exception as exc:
            logger.warning("Failed to append chat log to Supabase for %s: %s", audit_id, exc)
