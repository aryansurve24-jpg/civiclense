from typing import Literal
from pydantic import BaseModel, Field

from app.schemas.overview import FieldActivityType, IssueCategory

CitizenSeverity = Literal["LOW", "MEDIUM", "HIGH"]
CitizenReportStatus = Literal["SUBMITTED", "UNDER_REVIEW", "LINKED_TO_INCIDENT"]
CitizenVerificationStatus = Literal["PENDING_VERIFICATION", "VERIFIED", "NEEDS_INFO"]
ReportLanguage = Literal["en", "hi", "mr"]
DraftSource = Literal["manual_text", "voice_draft", "transcript_draft"]


class CitizenReportDraftRequest(BaseModel):
    language: ReportLanguage = "en"
    transcript: str = Field(min_length=4, max_length=1200)
    source: Literal["voice_draft", "transcript_draft"] = "transcript_draft"


class CitizenReportDraftResponse(BaseModel):
    language: ReportLanguage
    transcript: str
    suggested_category: IssueCategory
    suggested_severity: CitizenSeverity
    suggested_title: str
    suggested_landmark: str
    suggested_zone_label: str | None = None
    suggested_observed_at: str
    suggested_description: str
    extraction_method: Literal["local_multilingual_rules"] = "local_multilingual_rules"
    auto_submitted: Literal[False] = False
    warnings: list[str] = Field(default_factory=list)
    review_notice: str


class CitizenReportCreate(BaseModel):
    category: IssueCategory
    title: str = Field(min_length=4, max_length=120)
    description: str = Field(min_length=8, max_length=1000)
    severity_impression: CitizenSeverity = "MEDIUM"
    landmark: str = Field(min_length=2, max_length=160)
    zone_label: str | None = Field(default=None, max_length=40)
    observed_at: str | None = Field(default=None, max_length=40)
    corrected_lat: float | None = Field(default=None, ge=-90.0, le=90.0)
    corrected_lng: float | None = Field(default=None, ge=-180.0, le=180.0)
    language: ReportLanguage = "en"
    draft_source: DraftSource = "manual_text"
    user_confirmed: bool = True
    photo_filename: str | None = Field(default=None, max_length=160)


class CitizenSubmittedReport(BaseModel):
    id: str
    user_id: str
    ward_code: str
    category: IssueCategory
    title: str
    description: str
    severity_impression: CitizenSeverity
    landmark: str
    zone_label: str | None = None
    observed_at: str
    corrected_lat: float | None = None
    corrected_lng: float | None = None
    language: ReportLanguage = "en"
    draft_source: DraftSource = "manual_text"
    user_confirmed: bool = True
    photo_filename: str | None = None
    status: CitizenReportStatus = "SUBMITTED"
    created_at: str
    status_note: str


class CitizenCleanupMission(BaseModel):
    id: str
    ward_code: str
    ward_name: str
    title: str
    category: IssueCategory
    scheduled_date: str
    meeting_landmark: str
    target_zone: str
    organiser_label: str
    slots_total: int
    slots_taken: int
    joined_by_me: bool = False
    status: Literal["OPEN", "FULL"]


class CitizenFieldActivityCreate(BaseModel):
    activity_type: FieldActivityType
    category: IssueCategory
    mission_id: str | None = None
    waste_weight_kg: float = Field(default=0.0, ge=0.0, le=500.0)
    location_note: str = Field(min_length=2, max_length=160)
    summary: str = Field(min_length=6, max_length=600)


class CitizenFieldActivityLog(BaseModel):
    id: str
    user_id: str
    ward_code: str
    mission_id: str | None = None
    activity_type: FieldActivityType
    category: IssueCategory
    waste_weight_kg: float
    location_note: str
    summary: str
    verification_status: CitizenVerificationStatus = "PENDING_VERIFICATION"
    created_at: str
    verification_note: str


class CitizenActionSummary(BaseModel):
    my_reports_count: int
    my_joined_missions_count: int
    my_logged_activities_count: int
    my_pending_waste_kg: float
    my_verified_waste_kg: float


class CitizenWorkspaceResponse(BaseModel):
    ward_associated: bool
    ward_code: str | None = None
    ward_name: str | None = None
    storage_notice: str
    verification_policy: str
    summary: CitizenActionSummary
    my_reports: list[CitizenSubmittedReport]
    missions: list[CitizenCleanupMission]
    my_activities: list[CitizenFieldActivityLog]
