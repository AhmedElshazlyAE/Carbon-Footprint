from __future__ import annotations

from app.config import Settings
from app.schemas import VerifiedItemInput
from app.services.carbon_engine import calculate_carbon_ledgers
from app.services.catalog import EquipmentCatalog


def test_methodology_exact_math_example() -> None:
    """
    Verifies the exact numbers from Methodolgy.jpeg Block 4 · Step 5 (E3):
      - 18 monitors (35 W, 8 h/day, 250 d/yr, 0.45 kgCO2e/kWh) => 567 kgCO2e/yr
      - 6 desks (0 W, 65 kgCO2e IPCC D5) + 18 monitors (280 kgCO2e Boavizta D3) => 5,430 kgCO2e
      - Making once = 9.6 years of electricity
    """
    catalog = EquipmentCatalog(Settings())
    items = [
        VerifiedItemInput(
            id="det-monitor",
            class_key="monitor",
            name="Monitors",
            qty=18,
            watts=35,
            hours_per_day=8,
            embodied_per_unit_kg=280,
            flagged=False,
            flag_status="none",
        ),
        VerifiedItemInput(
            id="det-desk",
            class_key="desk",
            name="Desks",
            qty=6,
            watts=0,
            hours_per_day=0,
            embodied_per_unit_kg=65,
            flagged=False,
            flag_status="none",
        ),
    ]

    res = calculate_carbon_ledgers("aud_test_1", items, catalog, forecast_years=5)

    assert res.operational.yearly_kwh == 1260
    assert res.operational.yearly_kg_co2e == 567
    assert res.operational.daily_kg_co2e == 2.27
    assert res.embodied.total_kg_co2e == 5430
    assert res.embodied.years_equivalent == 9.6
    # Strict ledger separation in forecast
    assert res.forecast is not None
    assert res.forecast.cumulative_operational_kg_co2e == 567 * 5
    assert res.forecast.one_time_embodied_kg_co2e == 5430
    assert res.forecast.horizon_combined_kg_co2e == 567 * 5 + 5430


def test_human_gate_excludes_pending_rejected_and_merged() -> None:
    catalog = EquipmentCatalog(Settings())
    items = [
        VerifiedItemInput(
            id="laptops",
            class_key="laptop",
            name="Laptops",
            qty=5,
            watts=45,
            hours_per_day=6,
            embodied_per_unit_kg=210,
            flagged=False,
            flag_status="none",
        ),
        VerifiedItemInput(
            id="flagged-pending",
            class_key="ac",
            name="AC?",
            qty=1,
            watts=1500,
            hours_per_day=6,
            embodied_per_unit_kg=620,
            flagged=True,
            flag_status="pending",
        ),
        VerifiedItemInput(
            id="flagged-rejected",
            class_key="projector",
            name="Projector?",
            qty=1,
            watts=240,
            hours_per_day=3,
            embodied_per_unit_kg=190,
            flagged=True,
            flag_status="rejected",
        ),
        VerifiedItemInput(
            id="flagged-merged",
            class_key="laptop",
            name="Laptop?",
            qty=1,
            watts=45,
            hours_per_day=6,
            embodied_per_unit_kg=210,
            flagged=True,
            flag_status="confirmed",
            merged_into_id="laptops",
        ),
    ]

    res = calculate_carbon_ledgers("aud_gate", items, catalog)
    # Only the 5 laptops should count: 5 * 45 * 6 * 250 / 1000 = 337.5 kWh -> 152 kgCO2e/yr
    assert res.operational.yearly_kwh == 338
    assert res.operational.yearly_kg_co2e == 152
    assert res.embodied.total_kg_co2e == 1050
    assert list(res.operational.by_class_kg_co2e.keys()) == ["laptop"]


def test_dynamic_unknown_model_class_is_preserved() -> None:
    catalog = EquipmentCatalog(Settings())
    spec = catalog.resolve_spec("spectroscope_pro")
    assert spec.class_key == "spectroscope_pro"
    assert spec.plural == "Spectroscope Pros"
    assert spec.embodied_per_unit_kg > 0
    assert spec.color.startswith("#")
