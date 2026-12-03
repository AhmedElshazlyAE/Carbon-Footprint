from __future__ import annotations

from dataclasses import dataclass

from fastapi import Request

from app.config import Settings, get_settings
from app.db.repository import AuditRepository, build_repository
from app.services.catalog import EquipmentCatalog
from app.services.llm.assistant import GroundedAssistantService, build_llm_provider
from app.services.llm.base import BaseLLMProvider
from app.services.perception.detector import BaseDetector, build_detector


@dataclass
class AppContainer:
    settings: Settings
    catalog: EquipmentCatalog
    repository: AuditRepository
    detector: BaseDetector
    llm_provider: BaseLLMProvider
    assistant: GroundedAssistantService


def build_container(settings: Settings | None = None) -> AppContainer:
    cfg = settings or get_settings()
    catalog = EquipmentCatalog(cfg)
    repository = build_repository(cfg)
    detector = build_detector(cfg, catalog)
    llm_provider = build_llm_provider(cfg)
    assistant = GroundedAssistantService(cfg, llm_provider)
    return AppContainer(
        settings=cfg,
        catalog=catalog,
        repository=repository,
        detector=detector,
        llm_provider=llm_provider,
        assistant=assistant,
    )


def get_container(request: Request) -> AppContainer:
    return request.app.state.container
