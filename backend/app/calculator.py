from __future__ import annotations

from datetime import datetime, timezone
from typing import Dict, Iterable, List, Optional

from .schemas import (
    ActionInput,
    ActionPlanResponse,
    AppliedActionSummary,
    CalculationResponse,
    DetectionGroup,
    EmbodiedLedger,
    LcaBreakdownItem,
    LightingAnalysis,
    OperationalLedger,
    RecommendationItem,
    VerifiedItemInput,
)

GRID_FACTOR = 0.45       # kgCO2e / kWh (Egypt national grid)
WORKDAYS_PER_YEAR = 250  # Institutional operating days / year

EQUIPMENT_SPECS: Dict[str, dict] = {
    "monitor":   {"plural": "Monitors",     "singular": "Monitor",     "category": "Displays",        "watts": 35,   "hours_per_day": 8, "embodied_per_unit_kg": 280},
    "cpu":       {"plural": "Desktop CPUs", "singular": "Desktop CPU", "category": "Workstations",    "watts": 95,   "hours_per_day": 8, "embodied_per_unit_kg": 310},
    "laptop":    {"plural": "Laptops",      "singular": "Laptop",      "category": "Portable IT",     "watts": 45,   "hours_per_day": 6, "embodied_per_unit_kg": 210},
    "ac":        {"plural": "AC units",     "singular": "AC",          "category": "Climate control", "watts": 1500, "hours_per_day": 6, "embodied_per_unit_kg": 620},
    "projector": {"plural": "Projectors",   "singular": "Projector",   "category": "Presentation",    "watts": 240,  "hours_per_day": 3, "embodied_per_unit_kg": 190},
    "keyboard":  {"plural": "Keyboards",    "singular": "Keyboard",    "category": "Peripherals",     "watts": 2,    "hours_per_day": 8, "embodied_per_unit_kg": 18},
    "mouse":     {"plural": "Mice",         "singular": "Mouse",       "category": "Peripherals",     "watts": 1,    "hours_per_day": 8, "embodied_per_unit_kg": 9},
    "chair":     {"plural": "Chairs",       "singular": "Chair",       "category": "Furniture",       "watts": 0,    "hours_per_day": 0, "embodied_per_unit_kg": 45},
}


def _fmt(n: float) -> str:
    return f"{round(n):,}"


def included_items(items: Iterable[VerifiedItemInput | DetectionGroup]) -> list:
    return [
        it for it in items
        if it.flag_status not in ("pending", "rejected")
        and not it.merged_into_id
        and it.qty > 0
    ]


def compute_rec_saving(target_class: str, kind: str, rate: float, fixed_kg: float, by_class_kg: Dict[str, float], yearly_use_kg: int) -> int:
    if kind == "life":
        return 0
    if fixed_kg > 0:
        return round(fixed_kg)
    if rate <= 0:
        return 0
    if target_class == "all":
        return round(yearly_use_kg * rate)
    if target_class == "screens":
        screens_kg = by_class_kg.get("monitor", 0.0) + by_class_kg.get("laptop", 0.0) + by_class_kg.get("cpu", 0.0)
        return round(screens_kg * rate)
    return round(by_class_kg.get(target_class, 0.0) * rate)


def calculate_ledgers(audit_id: str, items: Iterable[VerifiedItemInput | DetectionGroup]) -> CalculationResponse:
    inc = included_items(items)
    yearly_kwh = 0.0
    total_build_kg = 0
    by_class_kg: Dict[str, float] = {}

    for it in inc:
        if it.watts > 0 and it.hours_per_day > 0:
            kwh = (it.qty * it.watts * it.hours_per_day * WORKDAYS_PER_YEAR) / 1000.0
            yearly_kwh += kwh
            by_class_kg[it.class_key] = by_class_kg.get(it.class_key, 0.0) + (kwh * GRID_FACTOR)
        total_build_kg += round(it.qty * it.embodied_per_unit_kg)

    yearly_use_kg = round(yearly_kwh * GRID_FACTOR)
    daily_use_kg = round(yearly_use_kg / WORKDAYS_PER_YEAR, 2)
    years_eq = round(total_build_kg / yearly_use_kg, 1) if yearly_use_kg > 0 else 0.0

    powered_parts = [
        f"{it.watts / 1000:.3f} kW × {_fmt(it.hours_per_day * WORKDAYS_PER_YEAR)} h × {it.qty}"
        for it in inc if it.watts > 0 and it.hours_per_day > 0
    ]
    if not powered_parts:
        use_formula = f"0 kWh × {GRID_FACTOR} = 0 kgCO₂e"
    elif len(powered_parts) == 1:
        use_formula = f"{powered_parts[0]} × {GRID_FACTOR} = {_fmt(yearly_use_kg)} kgCO₂e"
    else:
        use_formula = f"({' + '.join(powered_parts)}) × {GRID_FACTOR} = {_fmt(yearly_use_kg)} kgCO₂e"

    build_parts = [f"({it.qty} × {_fmt(it.embodied_per_unit_kg)})" for it in inc]
    build_formula = f"{' + '.join(build_parts)} = {_fmt(total_build_kg)} kgCO₂e" if build_parts else "0 kgCO₂e"

    lca_breakdown = [
        LcaBreakdownItem(
            class_key=it.class_key,
            name=it.name,
            qty=it.qty,
            kg_co2e=round(it.qty * it.embodied_per_unit_kg, 1),
        )
        for it in inc
    ]

    explanation = (
        f"Manufacturing this room’s equipment equals {years_eq:.1f} years of electricity "
        f"({_fmt(total_build_kg)} kgCO₂e upfront vs. {_fmt(yearly_use_kg)} kgCO₂e/yr operational)."
        if (yearly_use_kg > 0 or total_build_kg > 0)
        else "Confirm at least one equipment group in Step 2 to calculate operational and manufacturing carbon."
    )

    return CalculationResponse(
        audit_id=audit_id,
        grid_factor_kg_per_kwh=GRID_FACTOR,
        workdays_per_year=WORKDAYS_PER_YEAR,
        operational=OperationalLedger(
            yearly_kwh=round(yearly_kwh),
            yearly_kg_co2e=yearly_use_kg,
            daily_kg_co2e=daily_use_kg,
            formula=use_formula,
            by_class_kg_co2e={k: round(v, 2) for k, v in by_class_kg.items()},
        ),
        embodied=EmbodiedLedger(
            total_kg_co2e=total_build_kg,
            formula=build_formula,
            years_equivalent=years_eq,
            lca_breakdown=lca_breakdown,
        ),
        assistant_explanation=explanation,
    )


def build_recommendations(detections: List[DetectionGroup], lighting: Optional[LightingAnalysis] = None) -> List[RecommendationItem]:
    classes = {d.class_key for d in detections}
    recs: List[RecommendationItem] = []

    has_screens = bool(classes & {"monitor", "laptop", "cpu"})
    has_ac = "ac" in classes
    has_proj = "projector" in classes

    if has_ac:
        recs.append(RecommendationItem(
            id="ac-setpoint", rank=1, kind="use", target_class="ac", rate=0.22,
            title="AC +2°C & off-hours setback",
            desc="Raise cooling setpoint by 2°C and turn off outside occupied hours",
            applied=True,
        ))
    elif has_screens:
        screen_label = (
            "desktops & monitors" if "cpu" in classes
            else "monitors & laptops" if ("monitor" in classes and "laptop" in classes)
            else "laptops" if "laptop" in classes else "monitors"
        )
        recs.append(RecommendationItem(
            id="autosleep", rank=1, kind="use", target_class="screens", rate=0.35,
            title="Auto-sleep 10 min",
            desc=f"Put idle {screen_label} to sleep automatically after 10 minutes",
            applied=True,
        ))
    elif has_proj:
        recs.append(RecommendationItem(
            id="projector-eco", rank=1, kind="use", target_class="projector", rate=0.28,
            title="Projector eco-mode",
            desc="Enable lamp eco-mode and auto-shutoff after 15 minutes idle",
            applied=True,
        ))

    if lighting and lighting.lights_on and lighting.annual_kg_saved > 0:
        recs.append(RecommendationItem(
            id="daylight-lights", rank=len(recs) + 1, kind="light", target_class="light",
            fixed_kg=lighting.annual_kg_saved,
            title=lighting.action_title or "Turn off ceiling lights in daylight",
            desc=lighting.action_desc or "Switch off overhead lights when natural window daylight fills the room",
            applied=False,
        ))

    top_embodied = sorted(detections, key=lambda d: d.qty * d.embodied_per_unit_kg, reverse=True)
    top_label = EQUIPMENT_SPECS.get(top_embodied[0].class_key, {}).get("plural", "hardware").lower() if top_embodied else "hardware"
    recs.append(RecommendationItem(
        id="extend-life", rank=len(recs) + 1, kind="life", target_class="none",
        title=f"Keep {top_label} +2 yr",
        desc="Extends equipment lifespan and avoids new manufacturing carbon",
        avoids_build_label="Avoids new build",
        applied=False,
    ))

    if has_ac and has_screens:
        recs.append(RecommendationItem(
            id="autosleep-sec", rank=len(recs) + 1, kind="strip", target_class="screens", rate=0.35,
            title="Auto-sleep 10 min",
            desc="Put idle screens to sleep automatically after 10 minutes",
            applied=True,
        ))
    elif has_proj and (not recs or recs[0].id != "projector-eco"):
        recs.append(RecommendationItem(
            id="projector-eco", rank=len(recs) + 1, kind="strip", target_class="projector", rate=0.28,
            title="Projector eco-mode",
            desc="Lower projector lamp draw and enforce auto-off when idle",
            applied=True,
        ))
    else:
        recs.append(RecommendationItem(
            id="strips", rank=len(recs) + 1, kind="strip", target_class="all", rate=0.11,
            title="Smart power strips",
            desc="Cut overnight standby draw across room outlets",
            applied=True,
        ))

    return recs


def compute_action_plan(
    audit_id: str,
    items: Iterable[VerifiedItemInput | DetectionGroup],
    actions: Iterable[ActionInput | RecommendationItem],
) -> ActionPlanResponse:
    calc = calculate_ledgers(audit_id, items)
    yearly_use_kg = calc.operational.yearly_kg_co2e
    by_class = calc.operational.by_class_kg_co2e

    applied_summaries: List[AppliedActionSummary] = []
    life_extended = False
    saved_yearly = 0

    for a in actions:
        annual_saved = compute_rec_saving(a.target_class, a.kind, a.rate, a.fixed_kg, by_class, yearly_use_kg)
        if a.applied and not a.dismissed:
            saved_yearly += annual_saved
            if a.kind == "life":
                life_extended = True
            applied_summaries.append(
                AppliedActionSummary(id=a.id, title=a.title, kind=a.kind, annual_kg_saved=annual_saved)
            )

    saved_pct = min(95, round((saved_yearly / yearly_use_kg) * 100)) if yearly_use_kg > 0 else 0

    return ActionPlanResponse(
        audit_id=audit_id,
        saved_yearly_kg_co2e=saved_yearly,
        saved_pct=saved_pct,
        baseline_yearly_kg_co2e=yearly_use_kg,
        target_yearly_kg_co2e=max(0, yearly_use_kg - saved_yearly),
        defers_embodied_kg_co2e=calc.embodied.total_kg_co2e if life_extended else 0,
        applied_actions=applied_summaries,
        updated_at=datetime.now(timezone.utc).isoformat(),
    )
