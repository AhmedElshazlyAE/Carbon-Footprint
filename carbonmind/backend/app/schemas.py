from __future__ import annotations

from typing import Any, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, model_validator


# =====================================================================
# Shared Detection, Bounding Box & Lighting Schemas
# =====================================================================

class CoordSpace(BaseModel):
    width: int = 400
    height: int = 220


class ImageMeta(BaseModel):
    width: int = Field(..., ge=1)
    height: int = Field(..., ge=1)
    coord_space: CoordSpace = Field(default_factory=CoordSpace)


class BoundingBox(BaseModel):
    x: float
    y: float
    w: float = Field(..., ge=0.0)
    h: float = Field(..., ge=0.0)
    conf: float = Field(..., ge=0.0, le=1.0)
    label_pos: Optional[Literal["tl", "bl", "tr", "tli"]] = None


FlagStatus = Literal["none", "pending", "confirmed", "rejected"]


class DetectionItem(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: str
    class_key: str
    raw_label: Optional[str] = None
    name: str
    category: str
    color: Optional[str] = None
    qty: int = Field(..., ge=0)
    original_qty: int = Field(..., ge=0)
    watts: float = Field(..., ge=0.0)
    hours_per_day: float = Field(..., ge=0.0, le=24.0)
    embodied_per_unit_kg: float = Field(..., ge=0.0)
    confidence: float = Field(..., ge=0.0, le=1.0)
    flagged: bool = False
    flag_status: FlagStatus = "none"
    merged_into_id: Optional[str] = None
    boxes: list[BoundingBox] = Field(default_factory=list)


class VerifiedItemInput(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: str
    class_key: str
    name: Optional[str] = None
    category: Optional[str] = None
    qty: int = Field(..., ge=0)
    original_qty: Optional[int] = Field(default=None, ge=0)
    watts: float = Field(..., ge=0.0)
    hours_per_day: float = Field(..., ge=0.0, le=24.0)
    embodied_per_unit_kg: float = Field(..., ge=0.0)
    confidence: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    flagged: bool = False
    flag_status: FlagStatus = "none"
    merged_into_id: Optional[str] = None


class LightingAnalysis(BaseModel):
    model_config = ConfigDict(extra="ignore")

    lights_on: bool = False
    window_daylight: Literal["bright", "moderate", "low", "none"] = "bright"
    fixtures: str = ""
    watts: float = Field(default=0.0, ge=0.0)
    daylight_hours: float = Field(default=0.0, ge=0.0, le=24.0)
    annual_kg_saved: int = Field(default=0, ge=0)
    finding: str = ""
    action_title: str = ""
    action_desc: str = ""

    @model_validator(mode="before")
    @classmethod
    def _accept_camel_case_keys(cls, data: Any) -> Any:
        if not isinstance(data, dict):
            return data
        mapped = dict(data)
        aliases = {
            "lightsOn": "lights_on",
            "windowDaylight": "window_daylight",
            "daylightHours": "daylight_hours",
            "annualKgSaved": "annual_kg_saved",
            "actionTitle": "action_title",
            "actionDesc": "action_desc",
        }
        for camel, snake in aliases.items():
            if snake not in mapped and camel in mapped:
                mapped[snake] = mapped[camel]
        return mapped


class RecommendationItem(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: str
    rank: int = Field(..., ge=1)
    kind: Literal["use", "light", "life", "strip"] = "use"
    target_class: str = "all"
    rate: float = Field(default=0.0, ge=0.0, le=1.0)
    fixed_kg: float = Field(default=0.0, ge=0.0)
    title: str
    desc: str = ""
    avoids_build_label: Optional[str] = None
    applied: bool = False
    dismissed: bool = False


# =====================================================================
# Carbon Engine Schemas (Block 4 · Step 5)
# =====================================================================

class OperationalLedger(BaseModel):
    yearly_kwh: int = Field(..., ge=0)
    yearly_kg_co2e: int = Field(..., ge=0)
    daily_kg_co2e: float = Field(..., ge=0.0)
    formula: str
    by_class_kg_co2e: dict[str, float] = Field(default_factory=dict)


class LcaBreakdownItem(BaseModel):
    class_key: str
    name: str
    qty: int = Field(..., ge=0)
    kg_co2e: int = Field(..., ge=0)


class EmbodiedLedger(BaseModel):
    total_kg_co2e: int = Field(..., ge=0)
    formula: str
    years_equivalent: float = Field(..., ge=0.0)
    lca_breakdown: list[LcaBreakdownItem] = Field(default_factory=list)


class ForecastProjection(BaseModel):
    forecast_years: int = Field(..., ge=1, le=20)
    cumulative_operational_kg_co2e: int = Field(..., ge=0)
    one_time_embodied_kg_co2e: int = Field(..., ge=0)
    horizon_combined_kg_co2e: int = Field(..., ge=0)


class CalculationResponse(BaseModel):
    audit_id: str
    grid_factor_kg_per_kwh: float
    workdays_per_year: int
    operational: OperationalLedger
    embodied: EmbodiedLedger
    forecast: Optional[ForecastProjection] = None
    assistant_explanation: str
    reference_sources: dict[str, str] = Field(default_factory=dict)


# =====================================================================
# Action Plan Schemas (Block 5 · Step 8)
# =====================================================================

class AppliedActionSummary(BaseModel):
    id: str
    title: str
    kind: str
    annual_kg_saved: int = Field(..., ge=0)


class ActionPlanResponse(BaseModel):
    audit_id: str
    saved_yearly_kg_co2e: int = Field(..., ge=0)
    saved_pct: int = Field(..., ge=0, le=100)
    baseline_yearly_kg_co2e: int = Field(..., ge=0)
    target_yearly_kg_co2e: int = Field(..., ge=0)
    defers_embodied_kg_co2e: int = Field(..., ge=0)
    applied_actions: list[AppliedActionSummary] = Field(default_factory=list)
    updated_at: str


# =====================================================================
# Endpoint Request & Response Envelopes
# =====================================================================

class DetectResponse(BaseModel):
    audit_id: str
    demo_id: Optional[str] = None
    filename: str
    photo_alt: str
    object_pos: str = "50% 50%"
    svg_par: str = "xMidYMid slice"
    fallback_kind: str = "lab"
    image: ImageMeta
    detections: list[DetectionItem]
    lighting: LightingAnalysis
    recommendations: list[RecommendationItem]
    calculation: Optional[CalculationResponse] = None
    action_plan: Optional[ActionPlanResponse] = None
    detector_info: Optional[dict[str, object]] = None


class VerifyRequest(BaseModel):
    items: list[VerifiedItemInput]


class VerifyResponse(BaseModel):
    audit_id: str
    verified_count: int = Field(..., ge=0)
    pending_flags: int = Field(..., ge=0)
    items: list[VerifiedItemInput]


class CalculateRequest(BaseModel):
    items: list[VerifiedItemInput]
    forecast_years: int = Field(default=1, ge=1, le=20)


class ActionPlanRequest(BaseModel):
    actions: list[RecommendationItem]
    items: Optional[list[VerifiedItemInput]] = None


class ChatTurn(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class AssistantMetricsContext(BaseModel):
    model_config = ConfigDict(extra="ignore")

    yearly_use_kg_co2e: float = 0
    yearly_kwh: float = 0
    daily_kg_co2e: float = 0
    manufacturing_kg_co2e: float = 0
    years_equivalent: float = 0
    saved_yearly_kg_co2e: float = 0
    saved_pct: float = 0


class AssistantRecContext(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: str
    title: str
    kind: str = "use"
    annual_kg_saved: float = 0
    applied: bool = False
    dismissed: bool = False


class AssistantRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")

    question: str = Field(..., min_length=1, max_length=2000)
    filename: str = "room.jpg"
    history: list[ChatTurn] = Field(default_factory=list)
    metrics: Optional[AssistantMetricsContext] = None
    items: list[VerifiedItemInput] = Field(default_factory=list)
    lighting: Optional[LightingAnalysis] = None
    recommendations: list[AssistantRecContext] = Field(default_factory=list)


class AssistantResponse(BaseModel):
    audit_id: str
    reply_text: str
    model_used: Optional[str] = None


class AuditSummary(BaseModel):
    audit_id: str
    filename: str
    status: str
    yearly_kg_co2e: Optional[int] = None
    embodied_kg_co2e: Optional[int] = None
    saved_yearly_kg_co2e: Optional[int] = None
    created_at: str
    updated_at: str


class HealthResponse(BaseModel):
    status: Literal["ok", "loading", "degraded"]
    detector_backend: str
    detector_ready: bool
    detector_loading: bool = False
    detector_details: dict[str, object]
    llm_provider: str
    llm_model: str
    llm_live: bool
    storage_backend: str
    known_classes_count: int
