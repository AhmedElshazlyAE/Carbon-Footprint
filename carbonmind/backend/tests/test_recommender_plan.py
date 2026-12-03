from __future__ import annotations

from app.config import Settings
from app.schemas import LightingAnalysis, VerifiedItemInput
from app.services.action_plan import build_action_plan
from app.services.catalog import EquipmentCatalog
from app.services.recommender import build_recommendations


def test_recommender_and_action_plan_separate_embodied_deferral() -> None:
    catalog = EquipmentCatalog(Settings())
    items = [
        VerifiedItemInput(
            id="det-ac",
            class_key="ac",
            name="AC units",
            qty=1,
            watts=1500,
            hours_per_day=6,
            embodied_per_unit_kg=620,
        ),
        VerifiedItemInput(
            id="det-laptop",
            class_key="laptop",
            name="Laptops",
            qty=5,
            watts=45,
            hours_per_day=6,
            embodied_per_unit_kg=210,
        ),
    ]
    lighting = LightingAnalysis(
        lights_on=True,
        window_daylight="bright",
        fixtures="6 ceiling LED spotlights",
        watts=216,
        daylight_hours=6,
        annual_kg_saved=146,
        finding="Ceiling LED spotlights are ON with bright daylight.",
        action_title="Turn off ceiling lights in daylight",
        action_desc="Switch off 6 spotlights during sunny window hours.",
    )

    recs = build_recommendations(items, catalog, lighting=lighting)
    rec_ids = {r.id for r in recs}
    assert {"ac-setpoint", "daylight-lights", "extend-life", "autosleep-sec"} <= rec_ids

    # Apply all actions including lifespan extension
    for r in recs:
        r.applied = True
        r.dismissed = False

    plan = build_action_plan("aud_plan", items, recs, catalog)
    # Operational savings only (AC 22% + daylight 146 + screens 35%); extend-life contributes 0 to yearly_kg
    assert plan.saved_yearly_kg_co2e > 0
    assert plan.target_yearly_kg_co2e == plan.baseline_yearly_kg_co2e - plan.saved_yearly_kg_co2e
    # Embodied deferral tracked strictly separately
    assert plan.defers_embodied_kg_co2e == 620 + 5 * 210
    life_entry = next(a for a in plan.applied_actions if a.kind == "life")
    assert life_entry.annual_kg_saved == 0
