from __future__ import annotations

from app.config import Settings
from app.schemas import VerifiedItemInput
from app.services.catalog import EquipmentCatalog
from app.services.verification import process_verification


def test_verification_gate_counts_and_feedback_logging() -> None:
    catalog = EquipmentCatalog(Settings())
    previous = [
        {"id": "det-monitor", "class_key": "monitor", "qty": 2, "flagged": False, "flag_status": "none", "confidence": 0.93},
        {"id": "flagged-monitor", "class_key": "monitor", "qty": 1, "flagged": True, "flag_status": "pending", "confidence": 0.62},
        {"id": "flagged-chair", "class_key": "chair", "qty": 1, "flagged": True, "flag_status": "pending", "confidence": 0.58},
    ]
    submitted = [
        VerifiedItemInput(
            id="det-monitor",
            class_key="monitor",
            qty=3,  # merged confirmed monitor
            watts=35,
            hours_per_day=8,
            embodied_per_unit_kg=280,
            flagged=False,
            flag_status="none",
        ),
        VerifiedItemInput(
            id="flagged-monitor",
            class_key="monitor",
            qty=1,  # should be forced to 0 because merged_into_id is set
            watts=35,
            hours_per_day=8,
            embodied_per_unit_kg=280,
            flagged=True,
            flag_status="confirmed",
            merged_into_id="det-monitor",
        ),
        VerifiedItemInput(
            id="flagged-chair",
            class_key="chair",
            qty=1,  # should be forced to 0 because rejected
            watts=0,
            hours_per_day=0,
            embodied_per_unit_kg=45,
            flagged=True,
            flag_status="rejected",
        ),
    ]

    normalized, verified_count, pending_flags, feedback = process_verification(submitted, previous, catalog)

    assert verified_count == 3
    assert pending_flags == 0
    by_id = {it.id: it for it in normalized}
    assert by_id["flagged-monitor"].qty == 0
    assert by_id["flagged-chair"].qty == 0
    decisions = {(f["detection_group_id"], f["decision"]) for f in feedback}
    assert ("det-monitor", "qty_adjusted") in decisions
    assert ("flagged-monitor", "confirmed") in decisions
    assert ("flagged-chair", "rejected") in decisions
