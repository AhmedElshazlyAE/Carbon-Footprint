from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends

from app.dependencies import AppContainer, get_container

router = APIRouter(prefix="/catalog", tags=["catalog"])


@router.get("/classes")
def list_catalog_classes(container: AppContainer = Depends(get_container)) -> dict[str, Any]:
    """
    Exposes the full dynamic class registry (all D3 Boavizta, D5 IPCC, and loaded D1 model classes)
    plus the active D4 Ember grid profile so the frontend can display and style every detected class.
    """
    return {
        "class_map_loaded": container.catalog.class_map_loaded,
        "grid_profile": container.catalog.get_grid_profile(),
        "reference_sources": container.catalog.reference_sources(),
        "classes": [spec.to_dict() for spec in container.catalog.list_specs()],
    }
