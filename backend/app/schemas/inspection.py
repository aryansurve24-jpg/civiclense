from typing import Literal
from pydantic import BaseModel, Field

from app.schemas.map import ConfidenceBand, EvidenceSignal, SeverityLevel
from app.schemas.overview import DatePeriod, FilterOptionsMeta, IncidentPriority, IssueCategory

InspectionOutcome = Literal[
    "pending",
    "verified",
    "not_found",
    "duplicate",
    "resolved",
    "deferred",
]

ApprovalState = Literal["DRAFT", "PENDING_APPROVAL", "APPROVED"]


class InspectionHistoryEntry(BaseModel):
    timestamp: str
    actor_email: str
    actor_role: str
    action: str
    previous_outcome: InspectionOutcome
    new_outcome: InspectionOutcome
    assigned_staff: str | None = None
    target_date: str | None = None
    human_approved: bool
    note: str | None = None


class InspectionQueueItem(BaseModel):
    candidate_id: str
    incident_id: str | None = None
    inspection_id: str | None = None
    cell_id: str
    ward_code: str
    ward_name: str
    city: str
    state: str
    organisation_id: str
    title: str
    category: IssueCategory
    priority_score: float = Field(ge=0, le=10)
    priority_band: IncidentPriority
    severity_level: SeverityLevel
    confidence_score: float = Field(ge=0, le=100)
    confidence_band: ConfidenceBand
    evidence_freshness: str
    freshness_days: int
    is_stale: bool
    evidence_summary: str
    plain_language_reason: str
    source_signals: list[EvidenceSignal]
    # Duplicate traceability — original report IDs always retained
    linked_report_ids: list[str]
    duplicate_count: int
    # Mutable workflow state (human-in-the-loop)
    outcome: InspectionOutcome
    proposed_outcome: InspectionOutcome | None = None
    approval_state: ApprovalState
    assigned_team_id: str | None = None
    assigned_staff: str | None = None
    target_date: str | None = None
    last_updated_at: str | None = None
    last_updated_by: str | None = None
    latest_note: str | None = None
    history: list[InspectionHistoryEntry] = Field(default_factory=list)


class InspectionWorkflowUpdateRequest(BaseModel):
    assigned_team_id: str | None = Field(default=None, max_length=120)
    assigned_staff: str | None = Field(default=None, max_length=120)
    target_date: str | None = Field(default=None, max_length=20)
    outcome: InspectionOutcome | None = None
    note: str | None = Field(default=None, max_length=1000)
    # Human approval gate: outcome changes only finalize when human_approved=True
    human_approved: bool = False


class InspectionQueueSummary(BaseModel):
    total_candidates: int
    pending_count: int
    pending_approval_count: int
    verified_count: int
    not_found_count: int
    duplicate_count: int
    resolved_count: int
    deferred_count: int


class InspectionTeamOption(BaseModel):
    id: str
    team_name: str
    role: str
    assigned_wards: list[str]


class InspectionQueueResponse(BaseModel):
    scope: Literal["ORGANISATION", "PLATFORM_ADMIN"]
    organisation_id: str | None = None
    organisation_name: str | None = None
    data_scope_note: str | None = None
    synthetic: bool = True
    persistence_notice: str
    period: DatePeriod
    summary: InspectionQueueSummary
    items: list[InspectionQueueItem]
    teams: list[InspectionTeamOption]
    filter_options: FilterOptionsMeta
