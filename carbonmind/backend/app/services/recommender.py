from __future__ import annotations

from typing import Optional, Sequence

from app.schemas import DetectionItem, LightingAnalysis, RecommendationItem, VerifiedItemInput
from app.services.catalog import EquipmentCatalog


SCREEN_CLASSES = {"monitor", "laptop", "cpu", "tv", "smartboard"}


def build_recommendations(
    items: Sequence[DetectionItem | VerifiedItemInput],
    catalog: EquipmentCatalog,
    lighting: Optional[LightingAnalysis] = None,
) -> list[RecommendationItem]:
    """
    Block 5 · Step 7 (RECOMMEND):
    Generates ranked, deterministic carbon-reduction actions across ALL detected classes:
      - High-impact operational actions (AC setback, auto-sleep on screens, projector eco-mode,
        or top powered equipment power-management for any other class).
      - Photo-verified daylight lighting shutoff (fixed kgCO2e/yr from lighting check).
      - Embodied lifespan extension (+2 yr on highest-embodied class; avoids new build).
      - Secondary standby reduction (auto-sleep / projector eco / smart power strips).
    """
    classes_present = {catalog.normalize_class_key(it.class_key) for it in items if it.qty > 0}
    has_ac = "ac" in classes_present
    has_screens = bool(classes_present & SCREEN_CLASSES)
    has_projector = "projector" in classes_present

    recs: list[RecommendationItem] = []

    # 1. Primary operational action
    if has_ac:
        recs.append(
            RecommendationItem(
                id="ac-setpoint",
                rank=1,
                kind="use",
                target_class="ac",
                rate=0.22,
                fixed_kg=0,
                title="AC +2°C & off-hours setback",
                desc="Raise cooling setpoint by 2°C and turn off outside occupied hours",
                applied=True,
                dismissed=False,
            )
        )
    elif has_screens:
        if "cpu" in classes_present:
            screen_label = "desktops & monitors"
        elif "monitor" in classes_present and "laptop" in classes_present:
            screen_label = "monitors & laptops"
        elif "laptop" in classes_present:
            screen_label = "laptops"
        else:
            screen_label = "monitors"
        recs.append(
            RecommendationItem(
                id="autosleep",
                rank=1,
                kind="use",
                target_class="screens",
                rate=0.35,
                fixed_kg=0,
                title="Auto-sleep 10 min",
                desc=f"Put idle {screen_label} to sleep automatically after 10 minutes",
                applied=True,
                dismissed=False,
            )
        )
    elif has_projector:
        recs.append(
            RecommendationItem(
                id="projector-eco",
                rank=1,
                kind="use",
                target_class="projector",
                rate=0.28,
                fixed_kg=0,
                title="Projector eco-mode",
                desc="Enable lamp eco-mode and auto-shutoff after 15 minutes idle",
                applied=True,
                dismissed=False,
            )
        )
    else:
        # Dynamic fallback for ANY other powered class the 99-class model detects
        powered_items = [it for it in items if it.qty > 0 and it.watts > 0 and it.hours_per_day > 0]
        if powered_items:
            top_powered = max(
                powered_items,
                key=lambda it: it.qty * it.watts * it.hours_per_day,
            )
            spec = catalog.resolve_spec(top_powered.class_key)
            recs.append(
                RecommendationItem(
                    id=f"schedule-{spec.class_key}",
                    rank=1,
                    kind="use",
                    target_class=spec.class_key,
                    rate=0.20,
                    fixed_kg=0,
                    title=f"Off-hours shutoff for {spec.plural.lower()}",
                    desc=f"Power down {spec.plural.lower()} outside scheduled room hours",
                    applied=True,
                    dismissed=False,
                )
            )

    # 2. Photo-verified daylight lighting shutoff
    if lighting and lighting.lights_on and lighting.annual_kg_saved > 0:
        recs.append(
            RecommendationItem(
                id="daylight-lights",
                rank=len(recs) + 1,
                kind="light",
                target_class="light",
                rate=0,
                fixed_kg=lighting.annual_kg_saved,
                title=lighting.action_title or "Turn off ceiling lights in daylight",
                desc=lighting.action_desc
                or "Switch off overhead lights when natural window daylight fills the room",
                applied=False,
                dismissed=False,
            )
        )

    # 3. Embodied carbon deferral (lifespan extension on highest-embodied class)
    top_embodied = max(
        items,
        key=lambda it: (it.qty or 0) * (it.embodied_per_unit_kg or 0),
        default=None,
    )
    if top_embodied is not None:
        top_spec = catalog.resolve_spec(top_embodied.class_key)
        top_label = top_spec.plural.lower()
    else:
        top_label = "hardware"

    recs.append(
        RecommendationItem(
            id="extend-life",
            rank=len(recs) + 1,
            kind="life",
            target_class="none",
            rate=0,
            fixed_kg=0,
            title=f"Keep {top_label} +2 yr",
            desc="Extends equipment lifespan and avoids new manufacturing carbon",
            avoids_build_label="Avoids new build",
            applied=False,
            dismissed=False,
        )
    )

    # 4. Secondary operational action
    if has_ac and has_screens:
        recs.append(
            RecommendationItem(
                id="autosleep-sec",
                rank=len(recs) + 1,
                kind="strip",
                target_class="screens",
                rate=0.35,
                fixed_kg=0,
                title="Auto-sleep 10 min",
                desc="Put idle screens to sleep automatically after 10 minutes",
                applied=True,
                dismissed=False,
            )
        )
    elif has_projector and (not recs or recs[0].id != "projector-eco"):
        recs.append(
            RecommendationItem(
                id="projector-eco",
                rank=len(recs) + 1,
                kind="strip",
                target_class="projector",
                rate=0.28,
                fixed_kg=0,
                title="Projector eco-mode",
                desc="Lower projector lamp draw and enforce auto-off when idle",
                applied=True,
                dismissed=False,
            )
        )
    else:
        recs.append(
            RecommendationItem(
                id="strips",
                rank=len(recs) + 1,
                kind="strip",
                target_class="all",
                rate=0.11,
                fixed_kg=0,
                title="Smart power strips",
                desc="Cut overnight standby draw across room outlets",
                applied=True,
                dismissed=False,
            )
        )

    return recs
