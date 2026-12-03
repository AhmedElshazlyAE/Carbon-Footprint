from __future__ import annotations

from typing import Sequence

from app.schemas import (
    CalculationResponse,
    DetectionItem,
    EmbodiedLedger,
    ForecastProjection,
    LcaBreakdownItem,
    OperationalLedger,
    VerifiedItemInput,
)
from app.services.catalog import EquipmentCatalog
from app.services.llm.fallback_provider import build_default_calculation_explanation


def _fmt_int(n: float | int) -> str:
    return f"{int(round(n)):,}"


def _fmt_factor(n: float | int) -> str:
    val = float(n)
    if val.is_integer():
        return f"{int(val):,}"
    return f"{val:,.2f}".rstrip("0").rstrip(".")


def filter_included_items(
    items: Sequence[DetectionItem | VerifiedItemInput],
) -> list[DetectionItem | VerifiedItemInput]:
    """
    Strict Human Gate Rule (Block 3 -> Block 4):
    Exclude pending low-confidence flags, rejected items, merged items, and qty == 0.
    """
    return [
        it
        for it in items
        if it.flag_status not in ("pending", "rejected")
        and not it.merged_into_id
        and int(it.qty) > 0
    ]


def calculate_carbon_ledgers(
    audit_id: str,
    items: Sequence[DetectionItem | VerifiedItemInput],
    catalog: EquipmentCatalog,
    grid_factor: float = 0.45,
    workdays_per_year: int = 250,
    forecast_years: int = 1,
    assistant_explanation: str | None = None,
) -> CalculationResponse:
    """
    Block 4 · Step 5 (CARBON ENGINE — exact math, E3):
      - GHG Scope 2 Operational Electricity / yr (D4 Ember grid factor):
          item_kwh = (qty * watts * hours_per_day * workdays_per_year) / 1000
          yearly_kg_co2e = round(sum(item_kwh) * grid_factor)
      - GHG Scope 3 Embodied Manufacturing · once (D3 Boavizta + D5 IPCC EFDB):
          total_kg_co2e = round(sum(qty * embodied_per_unit_kg))
      - Strict Ledger Separation: operational and embodied totals are NEVER summed
        into a single headline total (only projected separately over explicit forecast_years).
    """
    included = filter_included_items(items)

    yearly_kwh_exact = 0.0
    total_embodied_exact = 0.0
    by_class_kg: dict[str, float] = {}
    powered_formula_parts: list[str] = []
    build_formula_parts: list[str] = []
    lca_breakdown: list[LcaBreakdownItem] = []

    for it in included:
        spec = catalog.resolve_spec(it.class_key)
        class_key = spec.class_key
        display_name = it.name or spec.plural
        qty = int(it.qty)
        watts = float(it.watts)
        hours = float(it.hours_per_day)
        embodied_unit = float(it.embodied_per_unit_kg)

        if watts > 0 and hours > 0:
            item_kwh = (qty * watts * hours * workdays_per_year) / 1000.0
            yearly_kwh_exact += item_kwh
            by_class_kg[class_key] = by_class_kg.get(class_key, 0.0) + (item_kwh * grid_factor)
            annual_hours = round(hours * workdays_per_year)
            powered_formula_parts.append(
                f"{watts / 1000.0:.3f} kW × {_fmt_int(annual_hours)} h × {qty}"
            )

        item_embodied = qty * embodied_unit
        total_embodied_exact += item_embodied
        build_formula_parts.append(f"({qty} × {_fmt_factor(embodied_unit)})")
        lca_breakdown.append(
            LcaBreakdownItem(
                class_key=class_key,
                name=display_name,
                qty=qty,
                kg_co2e=round(item_embodied),
            )
        )

    yearly_kwh = round(yearly_kwh_exact)
    yearly_kg_co2e = round(yearly_kwh_exact * grid_factor)
    daily_kg_co2e = round(yearly_kg_co2e / float(workdays_per_year), 2) if workdays_per_year > 0 else 0.0
    embodied_total_kg = round(total_embodied_exact)
    years_equivalent = round(embodied_total_kg / float(yearly_kg_co2e), 1) if yearly_kg_co2e > 0 else 0.0

    if not powered_formula_parts:
        use_formula = f"0 kWh × {grid_factor} = 0 kgCO₂e"
    elif len(powered_formula_parts) == 1:
        use_formula = f"{powered_formula_parts[0]} × {grid_factor} = {_fmt_int(yearly_kg_co2e)} kgCO₂e"
    else:
        use_formula = f"({' + '.join(powered_formula_parts)}) × {grid_factor} = {_fmt_int(yearly_kg_co2e)} kgCO₂e"

    build_formula = (
        f"{' + '.join(build_formula_parts)} = {_fmt_int(embodied_total_kg)} kgCO₂e"
        if build_formula_parts
        else "0 kgCO₂e"
    )

    rounded_by_class = {k: round(v, 2) for k, v in by_class_kg.items()}

    top_embodied = max(lca_breakdown, key=lambda x: x.kg_co2e, default=None)
    explanation = assistant_explanation or build_default_calculation_explanation(
        yearly_kg=yearly_kg_co2e,
        embodied_kg=embodied_total_kg,
        years_equivalent=years_equivalent,
        top_embodied_name=top_embodied.name if top_embodied else None,
    )

    horizon = max(1, min(20, int(forecast_years)))
    cum_op = yearly_kg_co2e * horizon
    forecast = ForecastProjection(
        forecast_years=horizon,
        cumulative_operational_kg_co2e=cum_op,
        one_time_embodied_kg_co2e=embodied_total_kg,
        horizon_combined_kg_co2e=cum_op + embodied_total_kg,
    )

    return CalculationResponse(
        audit_id=audit_id,
        grid_factor_kg_per_kwh=grid_factor,
        workdays_per_year=workdays_per_year,
        operational=OperationalLedger(
            yearly_kwh=yearly_kwh,
            yearly_kg_co2e=yearly_kg_co2e,
            daily_kg_co2e=daily_kg_co2e,
            formula=use_formula,
            by_class_kg_co2e=rounded_by_class,
        ),
        embodied=EmbodiedLedger(
            total_kg_co2e=embodied_total_kg,
            formula=build_formula,
            years_equivalent=years_equivalent,
            lca_breakdown=lca_breakdown,
        ),
        forecast=forecast,
        assistant_explanation=explanation,
        reference_sources=catalog.reference_sources(),
    )
