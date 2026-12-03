from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.config import Settings, get_settings
from app.dependencies import build_container
from app.routers import audits, catalog, health

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)-7s | %(name)s | %(message)s",
)
logger = logging.getLogger(__name__)


def create_app(settings: Settings | None = None) -> FastAPI:
    cfg = settings or get_settings()

    @asynccontextmanager
    async def lifespan(app_instance: FastAPI):
        container = build_container(cfg)
        app_instance.state.container = container
        if cfg.warmup_model_on_startup and container.detector.is_ready():
            container.detector.warmup()
        logger.info(
            "CarbonMind API ready | detector=%s (ready=%s) | llm=%s (%s, live=%s) | storage=%s",
            container.detector.backend_name,
            container.detector.is_ready(),
            container.llm_provider.provider_name,
            container.llm_provider.model_name,
            container.llm_provider.is_live(),
            container.repository.backend_name,
        )
        yield

    app = FastAPI(
        title="CarbonMind API",
        version="1.0.0",
        description="Room-level operational & embodied carbon auditing backend (Egypt grid calibrated).",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=cfg.cors_origin_list,
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "OPTIONS"],
        allow_headers=["Content-Type", "Authorization"],
    )

    @app.exception_handler(HTTPException)
    async def http_exception_handler(_request: Request, exc: HTTPException) -> JSONResponse:
        return JSONResponse(status_code=exc.status_code, content={"detail": str(exc.detail)})

    @app.exception_handler(RequestValidationError)
    async def validation_exception_handler(_request: Request, exc: RequestValidationError) -> JSONResponse:
        first = exc.errors()[0] if exc.errors() else {"msg": "Invalid request payload."}
        loc = " -> ".join(str(p) for p in first.get("loc", []))
        msg = f"{loc}: {first.get('msg')}" if loc else str(first.get("msg"))
        return JSONResponse(status_code=422, content={"detail": msg})

    @app.exception_handler(Exception)
    async def unhandled_exception_handler(_request: Request, exc: Exception) -> JSONResponse:
        logger.exception("Unhandled server error: %s", exc)
        return JSONResponse(
            status_code=500,
            content={"detail": "Internal server error while processing the audit request."},
        )

    prefix = cfg.api_prefix.rstrip("/")
    app.include_router(health.router, prefix=prefix)
    app.include_router(catalog.router, prefix=prefix)
    app.include_router(audits.router, prefix=prefix)

    @app.get("/")
    def root() -> dict[str, str]:
        return {
            "service": "CarbonMind API",
            "docs": "/docs",
            "health": f"{prefix}/health",
        }

    return app


app = create_app()
