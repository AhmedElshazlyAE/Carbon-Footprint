from __future__ import annotations

from typing import Dict, List, Literal, Optional, Union
from pydantic import BaseModel, Field


class CoordSpace(BaseModel):
    width: int = 400
    height: int = 220


class ImageMeta(BaseModel):
    width: int
    height: int
    coord_space: Union[CoordSpace, Literal["normalized", "pixels"]] = Field(default_factory=CoordSpace)


class BoundingBox(BaseModel):
    x: float
    y: float
    w: float
    h: float
    conf: float = Field(ge=0.0, le=1.0)
    label_pos: Optional[Literal["tl", "bl", "tr", "tli"]] = None


class DetectionGroup(BaseModel):
    id: str
    class_key: str
    name: str
    category: str
    qty: int = Field(ge=0)
    original_qty: int = Field(ge=0)
    watts: float = Field(ge=0)
    hours_per_day: float = Field(ge=0, le=24)
    embodied_per_unit_kg: float = Field(ge=0)
    confidence: float = Field(ge=0.0, le=1.0)
    flagged: bool = False
    flag_status: Literal["none", "pending", "confirmed", "rejected"] = "none"
    merged_into_id: Optional[str] = None
    boxes: List[BoundingBox] = Field(default_factory=list)


class LightingAnalysis(BaseModel):
    lights_on: bool
    window_daylight: Literal["bright", "moderate", "low"] = "bright"
    fixtures: str
    watts: float = 0
    daylight_hours: float = 0
    annual_kg_saved: int = 0
    finding: str
    action_title: str = "Turn off ceiling lights in daylight"
    action_desc: str = ""


class RecommendationItem(BaseModel):
    id: str
    rank: int
    kind: Literal["use", "light", "life", "strip"] = "use"
    target_class: str = "all"
    rate: float = 0.0
    fixed_kg: float = 0.0
    annual_kg_saved: Optional[int] = None
    title: str
    desc: str = ""
    avoids_build_label: str = "Avoids new build"
    applied: bool = False
    dismissed: bool = False


class VerifiedItemInput(BaseModel):
    id: str
    class_key: str
    name: str
    qty: int = Field(ge=0)
    watts: float = Field(ge=0)
    hours_per_day: float = Field(ge=0, le=24)
    embodied_per_unit_kg: float = Field(ge=0)
    flagged: bool = False
    flag_status: Literal["none", "pending", "confirmed", "rejected"] = "none"
    merged_into_id: Optional[str] = None


class VerifyAuditRequest(BaseModel):
    items: List[VerifiedItemInput]


class VerifyAuditResponse(BaseModel):
    audit_id: str
    verified_count: int
    pending_flags: int
    items: List[VerifiedItemInput]


class CalculateCarbonRequest(BaseModel):
    items: List[VerifiedItemInput]
    forecast_years: int = Field(default=1, ge=1, le=10)


class LcaBreakdownItem(BaseModel):
    class_key: str
    name: str
    qty: int
    kg_co2e: float


class OperationalLedger(BaseModel):
    yearly_kwh: int
    yearly_kg_co2e: int
    daily_kg_co2e: float
    formula: str
    by_class_kg_co2e: Dict[str, float]


class EmbodiedLedger(BaseModel):
    total_kg_co2e: int
    formula: str
    years_equivalent: float
    lca_breakdown: List[LcaBreakdownItem]


class CalculationResponse(BaseModel):
    audit_id: str
    grid_factor_kg_per_kwh: float = 0.45
    workdays_per_year: int = 250
    operational: OperationalLedger
    embodied: EmbodiedLedger
    assistant_explanation: str


class ActionInput(BaseModel):
    id: str
    rank: int
    kind: Literal["use", "light", "life", "strip"] = "use"
    title: str
    target_class: str = "all"
    rate: float = 0.0
    fixed_kg: float = 0.0
    applied: bool = False
    dismissed: bool = False


class SaveActionPlanRequest(BaseModel):
    actions: List[ActionInput]
    items: List[VerifiedItemInput] = Field(default_factory=list)


class AppliedActionSummary(BaseModel):
    id: str
    title: str
    kind: str
    annual_kg_saved: int


class ActionPlanResponse(BaseModel):
    audit_id: str
    saved_yearly_kg_co2e: int
    saved_pct: int
    baseline_yearly_kg_co2e: int
    target_yearly_kg_co2e: int
    defers_embodied_kg_co2e: int
    applied_actions: List[AppliedActionSummary]
    updated_at: str


class AuditSessionResponse(BaseModel):
    audit_id: str
    filename: str
    photo_alt: Optional[str] = None
    image: ImageMeta
    detections: List[DetectionGroup]
    lighting: Optional[LightingAnalysis] = None
    recommendations: List[RecommendationItem]
    calculation: Optional[CalculationResponse] = None
    action_plan: Optional[ActionPlanResponse] = None


class ChatTurn(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class AssistantMetrics(BaseModel):
    yearly_use_kg_co2e: int = 0
    yearly_kwh: int = 0
    daily_kg_co2e: float = 0.0
    manufacturing_kg_co2e: int = 0
    years_equivalent: float = 0.0
    saved_yearly_kg_co2e: int = 0
    saved_pct: int = 0


class AssistantRequest(BaseModel):
    question: str
    filename: str = "room.jpg"
    history: List[ChatTurn] = Field(default_factory=list)
    metrics: AssistantMetrics = Field(default_factory=AssistantMetrics)
    items: List[VerifiedItemInput] = Field(default_factory=list)
    lighting: Optional[dict] = None
    recommendations: List[dict] = Field(default_factory=list)


class AssistantResponse(BaseModel):
    audit_id: str
    reply_text: str
    reply_html: Optional[str] = None
