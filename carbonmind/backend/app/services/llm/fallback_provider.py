from __future__ import annotations

from typing import Any, Optional

from app.schemas import AssistantRequest


def _fmt(n: float | int) -> str:
    return f"{int(round(n)):,}"


def generate_grounded_fallback_reply(
    req: AssistantRequest,
    grid_factor: float = 0.45,
    workdays: int = 250,
) -> str:
    """
    100% local, zero-cost deterministic grounded responder.
    Uses ONLY Carbon Engine numbers so the UI remains functional even offline or without an API key.
    """
    q = req.question.lower()
    metrics = req.metrics
    lighting = req.lighting
    included = [
        it
        for it in req.items
        if it.flag_status not in ("pending", "rejected") and not it.merged_into_id and it.qty > 0
    ]

    yearly_use = int(round(metrics.yearly_use_kg_co2e)) if metrics else 0
    yearly_kwh = int(round(metrics.yearly_kwh)) if metrics else 0
    manufacturing = int(round(metrics.manufacturing_kg_co2e)) if metrics else 0
    years_eq = float(metrics.years_equivalent) if metrics else 0.0
    saved_yearly = int(round(metrics.saved_yearly_kg_co2e)) if metrics else 0
    saved_pct = int(round(metrics.saved_pct)) if metrics else 0

    powered = []
    for it in included:
        if it.watts > 0 and it.hours_per_day > 0:
            kg = round(((it.qty * it.watts * it.hours_per_day * workdays) / 1000.0) * grid_factor)
            powered.append((it, kg))
    powered.sort(key=lambda pair: -pair[1])

    by_build = sorted(
        [(it, round(it.qty * it.embodied_per_unit_kg)) for it in included],
        key=lambda pair: -pair[1],
    )

    elec_recs = sorted(
        [r for r in req.recommendations if r.annual_kg_saved > 0],
        key=lambda r: -r.annual_kg_saved,
    )
    light_rec = next((r for r in req.recommendations if r.id == "daylight-lights"), None)
    life_rec = next((r for r in req.recommendations if r.kind == "life"), None)

    if any(k in q for k in ("light", "window", "daylight", "sun", "lamp", "ceiling")):
        if not lighting:
            return "No ceiling lighting analysis is available for this room photo yet."
        if lighting.lights_on and lighting.annual_kg_saved > 0:
            daylight_desc = (
                "bright natural daylight"
                if lighting.window_daylight == "bright"
                else "usable window light"
            )
            applied_txt = (
                "already applied to your Final Action Plan"
                if (light_rec and light_rec.applied)
                else "ready to apply — click Apply on the lighting card below"
            )
            return (
                f"Yes — photo analysis shows **{lighting.fixtures} are ON** while **{daylight_desc}** "
                f"is available. Turning them off for {lighting.daylight_hours:g} h/day saves "
                f"**−{_fmt(lighting.annual_kg_saved)} kgCO₂e/yr** ({applied_txt})."
            )
        return f"{lighting.finding} No ceiling lighting reduction is needed right now."

    if not included:
        return (
            "No confirmed items are counted yet. Confirm at least one equipment group in Step 2 "
            "so I can analyze exact room numbers."
        )

    if any(k in q for k in ("most electric", "most power", "biggest user", "highest power")) or (
        "top" in q and "item" in q
    ):
        if not powered:
            return "None of the currently confirmed items draw active electricity (0 kgCO₂e/yr)."
        top_it, top_kg = powered[0]
        share = round((top_kg / yearly_use) * 100) if yearly_use > 0 else 0
        others = ", ".join(f"{it.name or it.class_key} ({_fmt(kg)} kg/yr)" for it, kg in powered[1:3])
        extra = f" Next: {others}." if others else ""
        return (
            f"**{top_it.name or top_it.class_key} (×{top_it.qty})** drive the largest share of electricity at "
            f"**{_fmt(top_kg)} kgCO₂e/yr** ({share}% of the room’s {_fmt(yearly_use)} kgCO₂e/yr, "
            f"running {top_it.watts:g} W × {top_it.hours_per_day:g} h/day).{extra}"
        )

    if any(k in q for k in ("manufactur", "embodied", "build", "upfront", "high")):
        lead = ""
        if by_build:
            top_b, top_bkg = by_build[0]
            pct = round((top_bkg / max(1, manufacturing)) * 100)
            lead = (
                f" **{top_b.name or top_b.class_key} (×{top_b.qty})** account for "
                f"**{_fmt(top_bkg)} kgCO₂e** ({pct}% of total manufacturing carbon)."
            )
        life_note = (
            f" Applying **{life_rec.title}** defers replacement manufacturing carbon."
            if life_rec
            else ""
        )
        return (
            f"Manufacturing this room’s equipment emitted **{_fmt(manufacturing)} kgCO₂e** upfront — "
            f"equal to **{years_eq:.1f} years** of room electricity.{lead}{life_note}"
        )

    if any(k in q for k in ("single action", "saves the most", "best action", "recommend")):
        if not elec_recs:
            return "No operational savings actions are available for the current room inventory."
        top_r = elec_recs[0]
        status = (
            "already applied to your plan"
            if top_r.applied
            else "not applied yet — click Apply below to add it"
        )
        life_title = life_rec.title if life_rec else "extending hardware lifespan"
        return (
            f"**{top_r.title}** is your #1 operational win, cutting **−{_fmt(top_r.annual_kg_saved)} kgCO₂e/yr** "
            f"({status}). Pair it with **{life_title}** to defer new manufacturing emissions too."
        )

    if any(k in q for k in ("50%", "half", "cut", "target", "reduce")):
        total_pot = round(sum(r.annual_kg_saved for r in elec_recs))
        pot_pct = min(95, round((total_pot / yearly_use) * 100)) if yearly_use > 0 else 0
        target_50 = round(yearly_use * 0.5)
        gap = max(0, target_50 - total_pot)
        if gap > 0:
            return (
                f"Applying all operational & daylight actions saves **−{_fmt(total_pot)} kgCO₂e/yr (−{pot_pct}%)**. "
                f"To reach a 50% cut ({_fmt(target_50)} kgCO₂e/yr), trim daily active runtime in Step 2 "
                f"to close the remaining ~{_fmt(gap)} kgCO₂e/yr."
            )
        return (
            f"Applying all operational & daylight actions saves **−{_fmt(total_pot)} kgCO₂e/yr (−{pot_pct}%)**, "
            "which already meets or exceeds a 50% electricity reduction target."
        )

    pending_count = sum(1 for it in req.items if it.flagged and it.flag_status == "pending")
    pending_note = (
        f" Note: {pending_count} low-confidence detection(s) are still pending in Step 2."
        if pending_count
        else ""
    )
    return (
        f"For **{req.filename}**, yearly electricity is **{_fmt(yearly_use)} kgCO₂e/yr** "
        f"({_fmt(yearly_kwh)} kWh/yr) and one-time manufacturing is **{_fmt(manufacturing)} kgCO₂e** "
        f"({years_eq:.1f} yrs equivalent). Your current plan saves **−{_fmt(saved_yearly)} kgCO₂e/yr (−{saved_pct}%)**."
        f"{pending_note}"
    )


def build_default_calculation_explanation(
    yearly_kg: int,
    embodied_kg: int,
    years_equivalent: float,
    top_embodied_name: Optional[str] = None,
) -> str:
    if yearly_kg <= 0 and embodied_kg <= 0:
        return "Confirm at least one equipment group in Step 2 to calculate operational and manufacturing carbon."
    if yearly_kg <= 0:
        return (
            f"Confirmed items have {_fmt(embodied_kg)} kgCO₂e of one-time manufacturing carbon "
            "and 0 kgCO₂e/yr of active electricity draw."
        )
    keep_hint = f"keeping {top_embodied_name.lower()} longer" if top_embodied_name else "extending hardware lifespan"
    return (
        f"Making this hardware once emits as much CO₂ as {years_equivalent:.1f} years of electricity "
        f"({_fmt(embodied_kg)} kgCO₂e upfront vs. {_fmt(yearly_kg)} kgCO₂e/yr operational) — "
        f"so {keep_hint} and cutting idle power save the most."
    )
