from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


BACKEND_ROOT = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    """Application settings loaded from environment variables and `.env`."""

    model_config = SettingsConfigDict(
        env_file=str(BACKEND_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # Server & CORS
    app_env: str = "development"
    api_prefix: str = "/api/v1"
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    max_upload_mb: int = Field(default=15, ge=1, le=50)

    # Perception / CV Model (Block 2)
    detector_backend: Literal["tf_fusion", "mock"] = "tf_fusion"
    cv_model_path: str = "../carbonmind_fusion_team_savedmodel"
    cv_model_download_url: str = (
        "https://github.com/AhmedElshazlyAE/Carbon-Footprint/releases/download/"
        "v1.0-model/carbonmind_fusion_team_savedmodel.zip"
    )
    auto_download_model: bool = True
    class_map_path: str = "data/class_map.json"
    box_format: Literal["yxyx", "xyxy", "xywh"] = "yxyx"
    box_coord_scale: Literal["auto", "normalized", "model_px"] = "normalized"
    model_input_size: int = Field(default=640, ge=64, le=2048)
    conf_min: float = Field(default=0.48, ge=0.0, le=1.0)
    flag_threshold: float = Field(default=0.62, ge=0.0, le=1.0)
    enable_post_nms: bool = True
    nms_iou_same_class: float = Field(default=0.45, ge=0.1, le=1.0)
    nms_iou_cross_class: float = Field(default=0.65, ge=0.1, le=1.0)
    async_model_load: bool = True
    warmup_model_on_startup: bool = False

    # Multimodal LLM & Lighting Analysis (Block 2 + Block 4)
    # Free tier default: Google AI Studio Gemini 3 Flash (no billing required),
    # with automatic local zero-cost fallback when GEMINI_API_KEY is unset.
    # Set LLM_PROVIDER=ollama to use a local model served by Ollama (e.g. gemma4:12b).
    llm_provider: Literal["gemini", "ollama", "fallback"] = "gemini"
    gemini_api_key: str = ""
    llm_model: str = "gemini-3-flash-preview"
    llm_fallback_model: str = "gemini-3.1-flash-lite"
    llm_timeout_seconds: int = Field(default=25, ge=5, le=600)

    # Local Ollama (used when LLM_PROVIDER=ollama)
    ollama_base_url: str = "http://localhost:11434"
    ollama_model: str = "gemma4:12b"
    # API key for a remote Ollama behind the CarbonMind LLM gateway (blank for local Ollama)
    ollama_api_key: str = ""
    # Optional fallback: tried when OLLAMA_BASE_URL does not answer (e.g. a laptop whose
    # .env says localhost but whose Ollama is the home PC behind the gateway)
    ollama_remote_url: str = ""
    ollama_num_ctx: int = Field(default=8192, ge=2048, le=262144)
    ollama_keep_alive: str = "30m"
    ollama_think: bool = False

    # Carbon Engine Reference Defaults (Block 4 · D3 / D4 / D5)
    grid_region: str = "EGY"
    grid_factor_kg_per_kwh: float = Field(default=0.45, gt=0.0)
    workdays_per_year: int = Field(default=250, ge=1, le=366)

    # Persistence (Block 5 · D6)
    storage_backend: Literal["sqlite", "supabase"] = "sqlite"
    sqlite_db_path: str = "data/carbonmind.db"
    local_upload_dir: str = "data/uploads"
    supabase_url: str = ""
    supabase_service_role_key: str = ""
    supabase_bucket: str = "room-audits"

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    def resolve_path(self, raw_path: str) -> Path:
        p = Path(raw_path)
        return p if p.is_absolute() else (BACKEND_ROOT / p).resolve()

    @property
    def max_upload_bytes(self) -> int:
        return self.max_upload_mb * 1024 * 1024


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
