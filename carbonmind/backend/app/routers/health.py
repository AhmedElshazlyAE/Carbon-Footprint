from __future__ import annotations

from fastapi import APIRouter, Depends

from app.dependencies import AppContainer, get_container
from app.schemas import HealthResponse

router = APIRouter(tags=["health"])


@router.get("/health", response_model=HealthResponse)
def health_check(container: AppContainer = Depends(get_container)) -> HealthResponse:
    det_ready = container.detector.is_ready()
    det_loading = container.detector.is_loading()
    status = "ok" if det_ready else ("loading" if det_loading else "degraded")
    return HealthResponse(
        status=status,
        detector_backend=container.detector.backend_name,
        detector_ready=det_ready,
        detector_loading=det_loading,
        detector_details=container.detector.info(),
        llm_provider=container.llm_provider.provider_name,
        llm_model=container.llm_provider.model_name,
        llm_live=container.llm_provider.is_live(),
        storage_backend=container.repository.backend_name,
        known_classes_count=len(container.catalog.list_specs()),
    )
