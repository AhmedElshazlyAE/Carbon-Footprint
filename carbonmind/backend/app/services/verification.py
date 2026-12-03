from __future__ import annotations

from typing import Any

from app.schemas import VerifiedItemInput
from app.services.catalog import EquipmentCatalog


def process_verification(
    submitted_items: list[VerifiedItemInput],
    previous_items: list[dict[str, Any]],
    catalog: EquipmentCatalog,
) -> tuple[list[VerifiedItemInput], int, int, list[dict[str, Any]]]:
    """
    Block 3 · Step 4 (Human Check Gate):
      - Normalizes item names/specs while preserving user overrides (qty, hours_per_day, watts).
      - Enforces strict Human Gate invariants:
          * rejected items have qty = 0 and merged_into_id = None
          * merged items have qty = 0
      - Computes verified_count, pending_flags, and active-learning feedback diffs.
    """
    prev_by_id = {str(it.get("id")): it for it in (previous_items or [])}
    normalized: list[VerifiedItemInput] = []
    feedback_entries: list[dict[str, Any]] = []

    for item in submitted_items:
        spec = catalog.resolve_spec(item.class_key)
        clean_qty = item.qty
        clean_merged = item.merged_into_id

        if item.flag_status == "rejected":
            clean_qty = 0
            clean_merged = None
        elif clean_merged:
            clean_qty = 0

        display_name = item.name or (
            f"{spec.singular}?" if (item.flagged and item.flag_status == "pending") else spec.plural
        )
        norm_item = item.model_copy(
            update={
                "class_key": spec.class_key,
                "name": display_name,
                "category": item.category or ("Low score · check" if item.flag_status == "pending" else spec.category),
                "qty": max(0, clean_qty),
                "merged_into_id": clean_merged,
            }
        )
        normalized.append(norm_item)

        # Log human decisions vs initial perception for future D1 active learning
        prev = prev_by_id.get(item.id)
        if prev is not None:
            prev_status = prev.get("flag_status", "none")
            prev_qty = int(prev.get("qty", 0))
            if item.flagged and item.flag_status in ("confirmed", "rejected") and item.flag_status != prev_status:
                feedback_entries.append(
                    {
                        "detection_group_id": item.id,
                        "class_key": spec.class_key,
                        "decision": item.flag_status,
                        "previous_qty": prev_qty,
                        "verified_qty": norm_item.qty,
                        "confidence": prev.get("confidence", item.confidence),
                    }
                )
            elif not item.flagged and norm_item.qty != prev_qty:
                feedback_entries.append(
                    {
                        "detection_group_id": item.id,
                        "class_key": spec.class_key,
                        "decision": "qty_adjusted",
                        "previous_qty": prev_qty,
                        "verified_qty": norm_item.qty,
                        "confidence": prev.get("confidence", item.confidence),
                    }
                )

    included = [
        it
        for it in normalized
        if it.flag_status not in ("pending", "rejected") and not it.merged_into_id and it.qty > 0
    ]
    verified_count = sum(it.qty for it in included)
    pending_flags = sum(1 for it in normalized if it.flagged and it.flag_status == "pending")

    return normalized, verified_count, pending_flags, feedback_entries
