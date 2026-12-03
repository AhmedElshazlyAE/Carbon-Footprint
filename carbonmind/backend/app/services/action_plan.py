from __future__ import annotations

from datetime import datetime, timezone
from typing import Sequence

from app.schemas import (
    ActionPlanResponse,
    AppliedActionSummary,
    DetectionItem,
    RecommendationItem,
    VerifiedItemInput,
)
from app.services.carbon_engine import calculate_carbon_ledgers
from app.services.catalog import EquipmentCatalog
from app.services.recommender import SCREEN_CLASSES


def compute_action_annual_saving(
    rec: RecommendationItem,
    by_class_kg: dict[str, float],
    total_yearly_kg: int,
) -> int:
    """
    Deterministic per-action annual savings calculation (1:1 parity with frontend state.js):
      - `kind == "life"` defers one-time embodied carbon, NOT yearly operational electricity (0 kg/yr).
      - `fixed_kg > 0` (e.g., daylight lighting shutoff) uses exact fixed annual kg.
      - `target_class == "all"` applies rate across total yearly operational carbon.
      - `target_class == "screens"` applies rate across screen/workstation classes.
      - Any specific `class_key` applies rate to that class's operational carbon.
    """
    if rec.kind == "life":
        return 0
    if rec.fixed_kg > 0:
        return round(rec.fixed_kg)
    if rec.rate <= 0:
        return 0
    if rec.target_class == "all":
        return round(total_yearly_kg * rec.rate)
    if rec.target_class == "screens":
        screens_kg = sum(by_class_kg.get(cls, 0.0) for cls in SCREEN_CLASSES)
        return round(screens_kg * rec.rate)
    return round(by_class_kg.get(rec.target_class, 0.0) * rec.rate)


def build_action_plan(
    audit_id: str,
    items: Sequence[DetectionItem | VerifiedItemInput],
    actions: Sequence[RecommendationItem],
    catalog: EquipmentCatalog,
    grid_factor: float = 0.45,
    workdays_per_year: int = 250,
) -> ActionPlanResponse:
    """Block 5 · Step 8 (FINAL ACTION PLAN): aggregates net annual savings & embodied deferral."""
    calc = calculate_carbon_ledgers(
        audit_id=audit_id,
        items=items,
        catalog=catalog,
        grid_factor=grid_factor,
        workdays_per_year=workdays_per_year,
    )
    baseline_yearly = calc.operational.yearly_kg_co2e
    by_class = calc.operational.by_class_kg_co2e

    applied_summaries: list[AppliedActionSummary] = []
    life_extended = False

    for action in actions:
        if not action.applied or action.dismissed:
            continue
        if action.kind == "life":
            life_extended = True
        annual_saved = compute_action_annual_saving(action, by_class, baseline_yearly)
        applied_summaries.append(
            AppliedActionSummary(
                id=action.id,
                title=action.title,
                kind=action.kind,
                annual_kg_saved=annual_saved,
            )
        )

    saved_yearly = sum(a.annual_kg_saved for a in applied_summaries)
    saved_pct = min(95, round((saved_yearly / float(baseline_yearly)) * 100)) if baseline_yearly > 0 else 0
    target_yearly = max(0, baseline_yearly - saved_yearly)
    defers_embodied = calc.embodied.total_kg_co2e if life_extended else 0

    return ActionPlanResponse(
        audit_id=audit_id,
        saved_yearly_kg_co2e=saved_yearly,
        saved_pct=saved_pct,
        baseline_yearly_kg_co2e=baseline_yearly,
        target_yearly_kg_co2e=target_yearly,
        defers_embodied_kg_co2e=defers_embodied,
        applied_actions=applied_summaries,
        updated_at=datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
    )
