from typing import Literal
from pydantic import BaseModel, Field

from app.schemas.overview import (
    DatePeriod,
    FilterOptionsMeta,
    IncidentPriority,
    IncidentStatus,
    InspectionStatus,
    IssueCategory,
)

SeverityLevel = Literal["LOW", "MEDIUM", "HIGH", "CRITICAL"]
ConfidenceBand = Literal["HIGH", "MEDIUM", "LOW", "INSUFFICIENT_DATA"]
CellSufficiency = Literal["SUFFICIENT_DATA", "INSUFFICIENT_DATA"]


class EvidenceSignal(BaseModel):
    source: str
    summary: str
    observed_date: str
    freshness: str


class FeatureContributionOut(BaseModel):
    feature: str
    label: str
    contribution: float


class MapWardBoundary(BaseModel):
    code: str
    name: str
    city: str
    state: str
    observation_coverage_pct: float
    has_sufficient_coverage: bool
    center: tuple[float, float]
    boundary: list[tuple[float, float]]


class SpatialGridCell(BaseModel):
    cell_id: str
    ward_code: str
    ward_name: str
    city: str
    state: str
    zone_label: str
    center: tuple[float, float]
    boundary: list[tuple[float, float]]
    report_count: int
    candidate_count: int
    report_density_norm: float = Field(ge=0, le=1)
    issue_likelihood: float = Field(ge=0, le=1)
    reporting_propensity: float = Field(ge=0, le=1)
    reporting_gap: float = Field(ge=0, le=1)
    data_sufficiency: CellSufficiency
    latest_observation_date: str | None = None


class MapCandidateMarker(BaseModel):
    id: str
    candidate_id: str
    incident_id: str | None = None
    cell_id: str
    ward_code: str
    ward_name: str
    city: str
    state: str
    organisation_id: str
    title: str
    category: IssueCategory
    severity_weight: float = Field(gt=0, le=10)
    severity_level: SeverityLevel
    issue_likelihood: float = Field(ge=0, le=1)
    reporting_propensity: float = Field(ge=0, le=1)
    reporting_gap: float = Field(ge=0, le=1)
    priority_score: float = Field(ge=0, le=10)
    priority_band: IncidentPriority
    confidence_score: float = Field(ge=0, le=100)
    confidence_band: ConfidenceBand
    status: IncidentStatus
    inspection_status: InspectionStatus | None = None
    detected_date: str
    evidence_freshness: str
    freshness_days: int
    is_stale: bool
    evidence_summary: str
    reason_for_prioritisation: str
    source_signals: list[EvidenceSignal]
    linked_report_ids: list[str]
    duplicate_count: int
    model_source: Literal["sklearn_logreg", "heuristic_fallback"] = "heuristic_fallback"
    model_a_contributions: list[FeatureContributionOut] = Field(default_factory=list)
    model_b_contributions: list[FeatureContributionOut] = Field(default_factory=list)
    lat: float
    lng: float


class MapReportMarker(BaseModel):
    """Non-identifiable citizen report marker — zero reporter PII."""

    id: str
    cell_id: str
    ward_code: str
    city: str
    state: str
    organisation_id: str
    category: IssueCategory
    date: str
    freshness_days: int
    verified: bool
    linked_incident_id: str | None = None
    linked_candidate_id: str | None = None
    duplicate_cluster_id: str | None = None
    source_type: Literal["citizen_report"] = "citizen_report"
    lat: float
    lng: float


class MapLayerSummary(BaseModel):
    total_wards: int
    total_cells: int
    insufficient_data_cells: int
    high_gap_cells: int
    total_candidates: int
    total_reports: int
    duplicate_report_links: int
    stale_candidates: int


class WardIntelligenceMapResponse(BaseModel):
    scope: Literal["ORGANISATION", "PLATFORM_ADMIN"]
    organisation_id: str | None = None
    organisation_name: str | None = None
    data_scope_note: str | None = None
    synthetic: bool = True
    synthetic_notice: str
    disclaimer: str
    formula: str
    period: DatePeriod
    grid_size: int = 3
    wards: list[MapWardBoundary]
    grid_cells: list[SpatialGridCell]
    candidates: list[MapCandidateMarker]
    reports: list[MapReportMarker]
    summary: MapLayerSummary
    filter_options: FilterOptionsMeta


# ── Privacy-Safe Citizen Aggregate Ward Map (ZERO Individual Markers / PII) ──


class CitizenWardGridCell(BaseModel):
    cell_id: str
    zone_label: str
    center: tuple[float, float]
    boundary: list[tuple[float, float]]
    data_sufficiency: CellSufficiency
    coverage_label: Literal["Active reporting", "No reports observed", "Insufficient data"]
    activity_level: Literal["NONE", "LOW", "MODERATE", "HIGH"]
    top_category: IssueCategory | None = None
    needs_attention: bool = False


class CitizenWardMapBoundary(BaseModel):
    code: str
    name: str
    city: str
    state: str
    center: tuple[float, float]
    boundary: list[tuple[float, float]]


class CitizenWardMapResponse(BaseModel):
    ward_associated: bool
    associated_ward_code: str | None = None
    synthetic: bool = True
    disclaimer: str
    empty_message: str | None = None
    ward: CitizenWardMapBoundary | None = None
    cells: list[CitizenWardGridCell] = Field(default_factory=list)
