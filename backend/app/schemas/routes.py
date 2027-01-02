from typing import Literal
from pydantic import BaseModel, Field

from app.schemas.map import SeverityLevel
from app.schemas.overview import IncidentPriority, IssueCategory

RouteApprovalStatus = Literal["DRAFT", "OFFICER_APPROVED"]


class EligibleRouteCandidate(BaseModel):
    candidate_id: str
    title: str
    ward_code: str
    ward_name: str
    category: IssueCategory
    priority_score: float = Field(ge=0, le=10)
    priority_band: IncidentPriority
    severity_level: SeverityLevel
    confidence_score: float = Field(ge=0, le=100)
    approval_state: str
    outcome: str
    lat: float
    lng: float


class RouteStop(BaseModel):
    order: int = Field(ge=1)
    candidate_id: str
    title: str
    ward_code: str
    category: IssueCategory
    priority_score: float
    priority_band: IncidentPriority
    severity_level: SeverityLevel
    lat: float
    lng: float
    leg_distance_km: float = Field(ge=0)
    cumulative_distance_km: float = Field(ge=0)
    eta_minutes: int = Field(ge=0)
    stop_status: Literal["PLANNED", "APPROVED", "MANUAL_REORDERED"] = "PLANNED"


class TeamRoutePlan(BaseModel):
    team_id: str
    team_name: str
    depot_lat: float
    depot_lng: float
    stops: list[RouteStop]
    total_distance_km: float = Field(ge=0)
    estimated_duration_minutes: int = Field(ge=0)
    unoptimized_distance_km: float = Field(ge=0)
    distance_saved_km: float


class RouteTeamOption(BaseModel):
    id: str
    team_name: str
    role: str
    assigned_wards: list[str]


class RoutePlanRequest(BaseModel):
    team_ids: list[str] = Field(default_factory=list)
    max_stops_per_shift: int = Field(default=6, ge=1, le=20)
    shift_window_minutes: int = Field(default=180, ge=30, le=600)
    urgency_first: bool = True
    include_candidate_ids: list[str] = Field(default_factory=list)


class RouteReorderRequest(BaseModel):
    team_id: str
    ordered_candidate_ids: list[str] = Field(min_length=1)


class RouteApproveRequest(BaseModel):
    note: str | None = Field(default=None, max_length=1000)


class RoutePlanResponse(BaseModel):
    scope: Literal["ORGANISATION", "PLATFORM_ADMIN"]
    organisation_id: str | None = None
    synthetic: bool = True
    solver_note: str
    dispatch_notice: str
    approval_status: RouteApprovalStatus = "DRAFT"
    approved_by: str | None = None
    approved_at: str | None = None
    approval_note: str | None = None
    urgency_first: bool = True
    max_stops_per_shift: int = 6
    shift_window_minutes: int = 180
    total_distance_km: float = 0.0
    unoptimized_distance_km: float = 0.0
    distance_saved_km: float = 0.0
    estimated_duration_minutes: int = 0
    team_routes: list[TeamRoutePlan] = Field(default_factory=list)
    unrouted_candidates: list[EligibleRouteCandidate] = Field(default_factory=list)
    eligible_candidates: list[EligibleRouteCandidate] = Field(default_factory=list)
    teams: list[RouteTeamOption] = Field(default_factory=list)
