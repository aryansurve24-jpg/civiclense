from typing import Literal
from pydantic import BaseModel, Field

DatePeriod = Literal["last_30_days", "last_90_days", "last_12_months"]
ContributionFilter = Literal["all", "reporting", "field_work"]
OrgType = Literal["NGO", "MUNICIPAL_AUTHORITY"]
IssueCategory = Literal[
    "Waste and sanitation",
    "Drainage",
    "Roads and walkability",
    "Streetlights",
]
IncidentPriority = Literal["HIGH", "MEDIUM", "LOW"]
IncidentStatus = Literal[
    "pending_inspection",
    "in_progress",
    "verified",
    "resolved",
    "deferred",
]
InspectionStatus = Literal[
    "PENDING",
    "ASSIGNED",
    "SCHEDULED",
    "IN_PROGRESS",
    "COMPLETED",
    "CANCELLED",
    "REJECTED",
]
FieldActivityType = Literal["cleanup", "collection", "segregation", "awareness"]
FieldActivityStatus = Literal["COMPLETED", "PENDING", "CANCELLED"]
ReportingCoverageStatus = Literal["SUFFICIENT_DATA", "NO_REPORTS", "INSUFFICIENT_DATA"]
WardHealthStatus = Literal["HEALTHY", "WATCH", "CRITICAL", "INSUFFICIENT_DATA"]
AiReviewStatus = Literal[
    "pending_human_review",
    "approved",
    "rejected",
    "modified",
]
AiHumanDecision = Literal["APPROVE", "REJECT", "MODIFY"]


# ── Unified Operational Domain Entities ──────────────────────────────────────


class WardHealthThresholds(BaseModel):
    max_unresolved_incidents: int = Field(default=6, ge=1)
    max_high_priority_unresolved: int = Field(default=3, ge=1)
    max_overdue_inspections: int = Field(default=3, ge=1)
    max_avg_age_days: float = Field(default=45.0, gt=0)


class OperationalWard(BaseModel):
    code: str
    name: str
    city: str
    state: str
    expected_reporting_baseline_annual: int = Field(ge=1)
    observation_coverage_pct: float = Field(ge=0, le=100)
    has_sufficient_coverage: bool
    has_verified_inspection_sweep: bool = True
    center: tuple[float, float]
    boundary: list[tuple[float, float]]
    health_thresholds: WardHealthThresholds = Field(default_factory=WardHealthThresholds)


class OperationalOrganisation(BaseModel):
    id: str
    name: str
    org_type: OrgType
    state: str
    city: str
    ward_codes: list[str]


class FieldTeam(BaseModel):
    id: str
    organisation_id: str
    team_name: str
    role: str
    assigned_wards: list[str]
    status: Literal["ACTIVE", "AVAILABLE"] = "ACTIVE"


class DetectedCandidate(BaseModel):
    """System/sensor-detected inspection candidate (distinct from citizen reports)."""

    id: str
    ward_code: str
    organisation_id: str
    state: str
    city: str
    title: str
    category: IssueCategory
    priority: IncidentPriority
    priority_score: float = Field(ge=0, le=100)
    confidence_score: float = Field(ge=0, le=100)
    status: IncidentStatus
    detected_date: str
    evidence_freshness: str
    evidence_summary: str
    lat: float
    lng: float
    linked_incident_id: str | None = None


class CitizenReport(BaseModel):
    """Citizen-submitted report (multiple reports may reference one Incident)."""

    id: str
    date: str
    incident_id: str | None = None
    candidate_id: str | None = None
    state: str
    city: str
    ward_code: str
    organisation_id: str
    citizen_scope_id: str
    category: IssueCategory
    verified: bool


class Incident(BaseModel):
    """Deduplicated operational incident linked to 0..N reports and 0..N candidates."""

    id: str
    title: str
    category: IssueCategory
    priority: IncidentPriority
    priority_score: float = Field(ge=0, le=100)
    confidence_score: float = Field(ge=0, le=100)
    status: IncidentStatus
    date: str
    state: str
    city: str
    ward_code: str
    organisation_id: str
    lat: float
    lng: float
    data_freshness: str
    evidence_summary: str
    assigned_team_id: str | None = None
    candidate_ids: list[str] = Field(default_factory=list)
    citizen_report_ids: list[str] = Field(default_factory=list)


class Inspection(BaseModel):
    """Formal field inspection record with explicit status lifecycle."""

    id: str
    incident_id: str | None = None
    candidate_id: str | None = None
    organisation_id: str
    ward_code: str
    state: str
    city: str
    assigned_team_id: str | None = None
    status: InspectionStatus
    created_date: str
    due_date: str
    completed_date: str | None = None
    overdue: bool = False


class FieldActivity(BaseModel):
    """Completed/pending physical field-work activity (kept separate from reports)."""

    id: str
    date: str
    activity_type: FieldActivityType
    status: FieldActivityStatus = "COMPLETED"
    state: str
    city: str
    ward_code: str
    organisation_id: str
    citizen_scope_id: str
    assigned_team_id: str | None = None
    verified: bool
    waste_handled_kg: float = Field(ge=0)
    linked_incident_id: str | None = None


# ── Future Human-in-the-Loop AI Recommendation Contract ──────────────────────


class AiEvidenceItem(BaseModel):
    id: str
    source_type: Literal["citizen_report", "field_observation", "openstreetmap", "coverage_audit"]
    summary: str
    freshness: str


class AiAuditEntry(BaseModel):
    timestamp: str
    actor: str
    action: str
    note: str | None = None


class AiRecommendation(BaseModel):
    """Schema ready for future HITL AI review (no autonomous execution enabled)."""

    id: str
    target_ref_id: str
    target_ref_type: Literal["candidate", "incident", "ward"]
    recommendation_type: Literal["inspection_priority", "coverage_gap_flag", "resource_allocation"]
    title: str
    suggested_action: str
    priority_score: float = Field(ge=0, le=100)
    confidence_score: float = Field(ge=0, le=100)
    supporting_evidence: list[AiEvidenceItem]
    explanation: str
    ward_code: str
    city: str
    state: str
    organisation_id: str | None = None
    review_status: AiReviewStatus = "pending_human_review"
    human_reviewer: str | None = None
    human_decision: AiHumanDecision | None = None
    reviewed_at: str | None = None
    audit_history: list[AiAuditEntry] = Field(default_factory=list)


# ── Shared Response Contracts ────────────────────────────────────────────────


class KpiCardData(BaseModel):
    id: str
    label: str
    value: str
    sublabel: str
    tone: Literal["green", "amber", "blue", "violet"] = "green"


class SecondaryStatData(BaseModel):
    id: str
    label: str
    value: str
    helper: str | None = None


class ContributionDayData(BaseModel):
    date: str
    label: str
    short_label: str
    month: int
    day_of_week: int
    reports_submitted: int
    reports_verified: int
    field_activities_completed: int
    verified_waste_kg: float
    count: int
    level: int
    category: str


class StreakData(BaseModel):
    days: int
    start_label: str
    end_label: str


class BusiestDayData(BaseModel):
    count: int
    short_label: str
    label: str


class ContributionSummaryData(BaseModel):
    total_contributions: int
    date_range_label: str
    busiest_day: BusiestDayData
    longest_streak: StreakData
    current_streak: StreakData
    days: list[ContributionDayData]
    reports_submitted: int
    reports_verified: int
    field_activities_completed: int
    verified_waste_kg: float
    reference_capacity_kg: float
    daily_reference_capacity_kg: float
    fill_percentage: int


class EnvironmentalImpactData(BaseModel):
    verified_waste_kg: float
    completed_field_activities: int
    reference_capacity_kg: float
    daily_reference_capacity_kg: float
    fill_percentage: int
    period_label: str
    scope_label: str


class UnderReportingSummary(BaseModel):
    percentage: float | None
    under_reporting_wards: int
    eligible_wards: int
    no_report_wards: int
    insufficient_data_wards: int
    threshold_ratio: float
    display_value: str
    display_sublabel: str


class IssueDistributionItem(BaseModel):
    category: IssueCategory
    candidates: int
    incidents: int
    high_priority: int
    pending_inspections: int
    incident_percentage: float = 0.0
    candidate_percentage: float = 0.0


class RankedLocationItem(BaseModel):
    rank: int
    id: str
    candidate_id: str | None = None
    incident_id: str | None = None
    title: str
    ward_code: str
    ward_name: str
    city: str
    state: str
    organisation_id: str
    category: IssueCategory
    priority: IncidentPriority
    priority_score: float
    confidence_score: float
    evidence_freshness: str
    status: IncidentStatus
    inspection_status: InspectionStatus | None = None
    lat: float
    lng: float


class MapItemData(BaseModel):
    id: str
    candidate_id: str | None = None
    title: str
    category: IssueCategory
    priority: IncidentPriority
    priority_score: float
    confidence_score: float
    status: IncidentStatus
    inspection_status: InspectionStatus | None = None
    date: str
    state: str
    city: str
    ward_code: str
    organisation_id: str
    lat: float
    lng: float
    report_count: int
    data_freshness: str
    evidence_summary: str
    assigned_team: str | None = None


class WardHealthComponentBreakdown(BaseModel):
    unresolved_burden_score: float
    high_priority_burden_score: float
    overdue_inspection_burden_score: float
    unresolved_ageing_score: float
    unresolved_count: int
    high_priority_unresolved_count: int
    overdue_inspections_count: int
    avg_unresolved_age_days: float


class WardOverviewRow(BaseModel):
    ward_code: str
    ward_name: str
    city: str
    state: str
    reporting_coverage: ReportingCoverageStatus
    is_under_reporting: bool
    observed_reports: int
    expected_baseline: float
    observation_coverage_pct: float
    health_status: WardHealthStatus
    health_score: float | None
    health_explanation: str
    health_components: WardHealthComponentBreakdown | None = None
    total_candidates: int
    total_incidents: int
    high_priority_unresolved: int
    pending_inspections: int
    resolved_incidents: int
    verified_waste_kg: float
    resolution_rate_pct: int
    center: tuple[float, float]
    boundary: list[tuple[float, float]]


class TeamPerformanceItem(BaseModel):
    id: str
    team_name: str
    role: str
    assigned_wards: list[str]
    completed_inspections: int
    pending_inspections: int
    overdue_inspections: int
    verified_waste_kg: float
    status: Literal["ACTIVE", "AVAILABLE"]


class OrganisationPerformanceItem(BaseModel):
    organisation_id: str
    name: str
    org_type: OrgType
    city: str
    state: str
    total_candidates: int
    total_incidents: int
    reports_received: int
    cases_resolved: int
    pending_cases: int
    resolution_rate_pct: int
    completed_inspections: int
    pending_inspections: int
    inspection_completion_rate_pct: int
    verified_field_activities: int
    verified_waste_kg: float
    total_contributions: int


class TrendPoint(BaseModel):
    month: str
    unresolved: int
    resolved: int


class GeoParticipationPoint(BaseModel):
    region: str
    reporting: int
    field_work: int
    verified_waste_kg: float


class PriorityDistPoint(BaseModel):
    name: str
    value: int
    fill: str


class CitizenParticipationAggregate(BaseModel):
    registered_citizens: int
    active_contributors: int
    reports_submitted: int
    reports_verified: int
    field_activities_completed: int
    verified_waste_kg: float
    geo_distribution: list[GeoParticipationPoint]


class MetricThresholdsMeta(BaseModel):
    high_priority_threshold: float
    under_reporting_baseline_ratio: float
    min_observation_coverage_pct: float
    pending_inspection_statuses: list[str]
    health_weights: dict[str, float]
    health_tier_cutoffs: dict[str, float]
    disclaimer: str


class FilterOption(BaseModel):
    value: str
    label: str


class FilterOptionsMeta(BaseModel):
    state_cities: list[FilterOption]
    wards: list[FilterOption]
    organisations: list[FilterOption]


# ── Citizen Read-Only Ward Aggregate (NO PII / NO Evidence) ──────────────────


class CitizenWardAggregateOverview(BaseModel):
    ward_code: str
    ward_name: str
    city: str
    state: str
    total_detected_candidates: int
    high_priority_inspection_locations: int
    pending_inspections: int
    issue_distribution: list[IssueDistributionItem]
    health_status: WardHealthStatus
    health_score: float | None
    health_explanation: str
    reporting_coverage: ReportingCoverageStatus
    is_under_reporting: bool
    latest_data_updated_at: str


class CitizenOverviewResponse(BaseModel):
    role: Literal["CITIZEN"] = "CITIZEN"
    data_source: str = "synthetic_operational_repository"
    synthetic_notice: str
    period: DatePeriod
    contribution_type: ContributionFilter
    secondary_stats: list[SecondaryStatData]
    contribution: ContributionSummaryData
    ward_associated: bool
    associated_ward_code: str | None = None
    ward_overview: CitizenWardAggregateOverview | None = None
    ward_empty_message: str | None = None
    thresholds: MetricThresholdsMeta


class OrganisationOverviewResponse(BaseModel):
    role: Literal["ORGANISATION"] = "ORGANISATION"
    data_source: str = "synthetic_operational_repository"
    synthetic_notice: str
    data_scope_note: str | None = None
    organisation_id: str
    organisation_name: str
    organisation_type: OrgType
    assigned_ward_filter: list[str]
    period: DatePeriod
    kpis: list[KpiCardData]
    total_detected_candidates: int
    total_reported_cases: int
    high_priority_unresolved: int
    pending_inspections: int
    under_reporting: UnderReportingSummary
    environmental_impact: EnvironmentalImpactData
    issue_distribution: list[IssueDistributionItem]
    ranked_high_priority_locations: list[RankedLocationItem]
    map_items: list[MapItemData]
    wards: list[WardOverviewRow]
    team_performance: list[TeamPerformanceItem]
    secondary_stats: list[SecondaryStatData]
    contribution: ContributionSummaryData
    thresholds: MetricThresholdsMeta


class AdminOverviewResponse(BaseModel):
    role: Literal["PLATFORM_ADMIN"] = "PLATFORM_ADMIN"
    data_source: str = "synthetic_operational_repository"
    synthetic_notice: str
    period: DatePeriod
    kpis: list[KpiCardData]
    total_detected_candidates: int
    high_priority_unresolved: int
    pending_inspections: int
    under_reporting: UnderReportingSummary
    issue_distribution: list[IssueDistributionItem]
    ranked_high_priority_locations: list[RankedLocationItem]
    map_items: list[MapItemData]
    wards: list[WardOverviewRow]
    organisation_performance: list[OrganisationPerformanceItem]
    citizen_participation: CitizenParticipationAggregate
    unresolved_trend: list[TrendPoint]
    priority_distribution: list[PriorityDistPoint]
    ai_review_queue: list[AiRecommendation]
    filter_options: FilterOptionsMeta
    thresholds: MetricThresholdsMeta
