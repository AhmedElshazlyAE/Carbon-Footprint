from __future__ import annotations

import json
import re
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

from app.config import Settings
from app.db.repository import AuditRepository


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _safe_filename(filename: str) -> str:
    base = Path(filename or "room.jpg").name
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", base).strip("._")
    return cleaned or "room.jpg"


class SQLiteAuditRepository(AuditRepository):
    """100% local, zero-cost SQLite + local disk image persistence."""

    backend_name = "sqlite"

    def __init__(self, settings: Settings) -> None:
        self.db_path = settings.resolve_path(settings.sqlite_db_path)
        self.upload_dir = settings.resolve_path(settings.local_upload_dir)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self.upload_dir.mkdir(parents=True, exist_ok=True)
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path), timeout=15.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON;")
        return conn

    def _init_schema(self) -> None:
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS audits (
                    audit_id TEXT PRIMARY KEY,
                    filename TEXT NOT NULL,
                    image_storage_path TEXT,
                    image_width INTEGER NOT NULL DEFAULT 0,
                    image_height INTEGER NOT NULL DEFAULT 0,
                    detector_backend TEXT NOT NULL DEFAULT 'tf_fusion',
                    grid_region TEXT NOT NULL DEFAULT 'EGY',
                    grid_factor_kg_per_kwh REAL NOT NULL DEFAULT 0.45,
                    workdays_per_year INTEGER NOT NULL DEFAULT 250,
                    status TEXT NOT NULL DEFAULT 'detected',
                    detections_json TEXT NOT NULL DEFAULT '[]',
                    verified_items_json TEXT NOT NULL DEFAULT '[]',
                    lighting_json TEXT,
                    recommendations_json TEXT NOT NULL DEFAULT '[]',
                    calculation_json TEXT,
                    action_plan_json TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS human_feedback_log (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    audit_id TEXT NOT NULL,
                    detection_group_id TEXT NOT NULL,
                    class_key TEXT NOT NULL,
                    decision TEXT NOT NULL,
                    previous_qty INTEGER,
                    verified_qty INTEGER,
                    confidence REAL,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (audit_id) REFERENCES audits(audit_id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS audit_chat_messages (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    audit_id TEXT NOT NULL,
                    role TEXT NOT NULL,
                    content TEXT NOT NULL,
                    model_used TEXT,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (audit_id) REFERENCES audits(audit_id) ON DELETE CASCADE
                );

                CREATE INDEX IF NOT EXISTS idx_audits_created_at ON audits(created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_feedback_audit ON human_feedback_log(audit_id);
                CREATE INDEX IF NOT EXISTS idx_chat_audit ON audit_chat_messages(audit_id, id ASC);
                """
            )

    def save_image(self, audit_id: str, filename: str, image_bytes: bytes, content_type: str = "image/jpeg") -> str:
        target_dir = self.upload_dir / _safe_filename(audit_id)
        target_dir.mkdir(parents=True, exist_ok=True)
        target_file = target_dir / _safe_filename(filename)
        target_file.write_bytes(image_bytes)
        return str(target_file)

    def load_image(self, storage_path: str) -> Optional[bytes]:
        if not storage_path:
            return None
        path = Path(storage_path)
        if path.exists() and path.is_file():
            return path.read_bytes()
        return None

    def _row_to_dict(self, row: sqlite3.Row) -> dict[str, Any]:
        return {
            "audit_id": row["audit_id"],
            "filename": row["filename"],
            "image_storage_path": row["image_storage_path"],
            "image_width": row["image_width"],
            "image_height": row["image_height"],
            "detector_backend": row["detector_backend"],
            "grid_region": row["grid_region"],
            "grid_factor_kg_per_kwh": row["grid_factor_kg_per_kwh"],
            "workdays_per_year": row["workdays_per_year"],
            "status": row["status"],
            "detections": json.loads(row["detections_json"] or "[]"),
            "verified_items": json.loads(row["verified_items_json"] or "[]"),
            "lighting": json.loads(row["lighting_json"]) if row["lighting_json"] else None,
            "recommendations": json.loads(row["recommendations_json"] or "[]"),
            "calculation": json.loads(row["calculation_json"]) if row["calculation_json"] else None,
            "action_plan": json.loads(row["action_plan_json"]) if row["action_plan_json"] else None,
            "created_at": row["created_at"],
            "updated_at": row["updated_at"],
        }

    def create_audit(self, record: dict[str, Any]) -> dict[str, Any]:
        now = _utc_now()
        created_at = record.get("created_at") or now
        updated_at = record.get("updated_at") or now
        with self._connect() as conn:
            conn.execute(
                """
                INSERT OR REPLACE INTO audits (
                    audit_id, filename, image_storage_path, image_width, image_height,
                    detector_backend, grid_region, grid_factor_kg_per_kwh, workdays_per_year,
                    status, detections_json, verified_items_json, lighting_json,
                    recommendations_json, calculation_json, action_plan_json,
                    created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    record["audit_id"],
                    record["filename"],
                    record.get("image_storage_path"),
                    int(record.get("image_width", 0)),
                    int(record.get("image_height", 0)),
                    record.get("detector_backend", "tf_fusion"),
                    record.get("grid_region", "EGY"),
                    float(record.get("grid_factor_kg_per_kwh", 0.45)),
                    int(record.get("workdays_per_year", 250)),
                    record.get("status", "detected"),
                    json.dumps(record.get("detections", [])),
                    json.dumps(record.get("verified_items", record.get("detections", []))),
                    json.dumps(record["lighting"]) if record.get("lighting") is not None else None,
                    json.dumps(record.get("recommendations", [])),
                    json.dumps(record["calculation"]) if record.get("calculation") is not None else None,
                    json.dumps(record["action_plan"]) if record.get("action_plan") is not None else None,
                    created_at,
                    updated_at,
                ),
            )
        return self.get_audit(record["audit_id"]) or record

    def get_audit(self, audit_id: str) -> Optional[dict[str, Any]]:
        with self._connect() as conn:
            row = conn.execute("SELECT * FROM audits WHERE audit_id = ?", (audit_id,)).fetchone()
            return self._row_to_dict(row) if row else None

    def list_audits(self, limit: int = 25) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM audits ORDER BY created_at DESC LIMIT ?",
                (max(1, min(limit, 100)),),
            ).fetchall()
        summaries: list[dict[str, Any]] = []
        for row in rows:
            calc = json.loads(row["calculation_json"]) if row["calculation_json"] else None
            plan = json.loads(row["action_plan_json"]) if row["action_plan_json"] else None
            summaries.append(
                {
                    "audit_id": row["audit_id"],
                    "filename": row["filename"],
                    "status": row["status"],
                    "yearly_kg_co2e": calc.get("operational", {}).get("yearly_kg_co2e") if calc else None,
                    "embodied_kg_co2e": calc.get("embodied", {}).get("total_kg_co2e") if calc else None,
                    "saved_yearly_kg_co2e": plan.get("saved_yearly_kg_co2e") if plan else None,
                    "created_at": row["created_at"],
                    "updated_at": row["updated_at"],
                }
            )
        return summaries

    def update_verification(
        self,
        audit_id: str,
        verified_items: list[dict[str, Any]],
        feedback_entries: list[dict[str, Any]],
    ) -> Optional[dict[str, Any]]:
        now = _utc_now()
        with self._connect() as conn:
            cur = conn.execute(
                """
                UPDATE audits
                SET verified_items_json = ?, status = 'verified', updated_at = ?
                WHERE audit_id = ?
                """,
                (json.dumps(verified_items), now, audit_id),
            )
            if cur.rowcount == 0:
                return None
            for fb in feedback_entries:
                conn.execute(
                    """
                    INSERT INTO human_feedback_log (
                        audit_id, detection_group_id, class_key, decision,
                        previous_qty, verified_qty, confidence, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        audit_id,
                        fb["detection_group_id"],
                        fb["class_key"],
                        fb["decision"],
                        fb.get("previous_qty"),
                        fb.get("verified_qty"),
                        fb.get("confidence"),
                        now,
                    ),
                )
        return self.get_audit(audit_id)

    def update_calculation(self, audit_id: str, calculation: dict[str, Any]) -> Optional[dict[str, Any]]:
        now = _utc_now()
        with self._connect() as conn:
            cur = conn.execute(
                """
                UPDATE audits
                SET calculation_json = ?, status = CASE WHEN status = 'planned' THEN 'planned' ELSE 'calculated' END,
                    updated_at = ?
                WHERE audit_id = ?
                """,
                (json.dumps(calculation), now, audit_id),
            )
            if cur.rowcount == 0:
                return None
        return self.get_audit(audit_id)

    def update_action_plan(
        self,
        audit_id: str,
        actions: list[dict[str, Any]],
        action_plan: dict[str, Any],
    ) -> Optional[dict[str, Any]]:
        now = _utc_now()
        with self._connect() as conn:
            cur = conn.execute(
                """
                UPDATE audits
                SET recommendations_json = ?, action_plan_json = ?, status = 'planned', updated_at = ?
                WHERE audit_id = ?
                """,
                (json.dumps(actions), json.dumps(action_plan), now, audit_id),
            )
            if cur.rowcount == 0:
                return None
        return self.get_audit(audit_id)

    def append_chat_messages(
        self,
        audit_id: str,
        user_question: str,
        assistant_reply: str,
        model_used: str,
    ) -> None:
        now = _utc_now()
        with self._connect() as conn:
            exists = conn.execute("SELECT 1 FROM audits WHERE audit_id = ?", (audit_id,)).fetchone()
            if not exists:
                return
            conn.execute(
                """
                INSERT INTO audit_chat_messages (audit_id, role, content, model_used, created_at)
                VALUES (?, 'user', ?, NULL, ?), (?, 'assistant', ?, ?, ?)
                """,
                (audit_id, user_question, now, audit_id, assistant_reply, model_used, now),
            )
