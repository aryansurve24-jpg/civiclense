from typing import Literal
from pydantic import BaseModel, Field

from app.schemas.map import (
    ConfidenceBand,
    EvidenceSignal,
    FeatureContributionOut,
    SeverityLevel,
)
from app.schemas.overview import (
    DatePeriod,
    FilterOptionsMeta,
    IncidentPriority,
    IncidentStatus,
    InspectionStatus,
    IssueCategory,
)


class ModelFeatureWeight(BaseModel):
    feature: str
    label: str
    standardized_coef: float


class ModelEvalMetrics(BaseModel):
    roc_auc: float
    brier_score: float
    log_loss: float
    ece_10_bin: float
    accuracy_at_0_5: float
    positive_rate_test: float
    intercept: float
    feature_weights: list[ModelFeatureWeight] = Field(default_factory=list)


class SingleModelInfo(BaseModel):
    name: str
    train_samples: int
    test_samples: int
    conditioned_on: str | None = None
    features: list[str]
    metrics: ModelEvalMetrics


class ModelPipelineInfo(BaseModel):
    pipeline_version: str
    algorithm: str
    api_key_required: bool = False
    trained_at: str
    random_seed: int
    dataset_type: str
    dataset_notice: str
    model_a: SingleModelInfo
    model_b: SingleModelInfo


class IntelligenceItem(BaseModel):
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
    # Separate two-model outputs
    issue_likelihood: float = Field(ge=0, le=1)
    reporting_propensity: float = Field(ge=0, le=1)
    reporting_gap: float = Field(ge=0, le=1)
    severity_weight: float = Field(gt=0, le=10)
    severity_level: SeverityLevel
    # Priority from canonical formula: P(issue) * [1 - P(report | issue)] * severity_weight (0–10)
    priority_score: float = Field(ge=0, le=10)
    priority_band: IncidentPriority
    # Confidence kept strictly separate from priority (0–100)
    confidence_score: float = Field(ge=0, le=100)
    confidence_band: ConfidenceBand
    # Weak-evidence & freshness transparency
    weak_evidence_flag: bool
    weak_evidence_label: str | None = None
    detected_date: str
    evidence_freshness: str
    freshness_days: int
    is_stale: bool
    # Plain-language explanation & provenance
    plain_language_reason: str
    recommended_action: str
    evidence_signals: list[EvidenceSignal]
    linked_report_ids: list[str]
    duplicate_count: int
    model_source: Literal["sklearn_logreg", "heuristic_fallback"] = "heuristic_fallback"
    model_a_contributions: list[FeatureContributionOut] = Field(default_factory=list)
    model_b_contributions: list[FeatureContributionOut] = Field(default_factory=list)
    status: IncidentStatus
    inspection_status: InspectionStatus | None = None
    human_review_required: bool = True
    disclaimer: str


class IntelligenceSummary(BaseModel):
    total_candidates: int
    high_priority_count: int
    high_gap_count: int
    insufficient_data_count: int
    low_confidence_count: int
    weak_evidence_count: int
    stale_evidence_count: int


class AiIntelligenceResponse(BaseModel):
    scope: Literal["ORGANISATION", "PLATFORM_ADMIN"]
    organisation_id: str | None = None
    organisation_name: str | None = None
    data_scope_note: str | None = None
    synthetic: bool = True
    synthetic_notice: str
    calibration_notice: str
    scale_note: str
    formula: str
    period: DatePeriod
    summary: IntelligenceSummary
    items: list[IntelligenceItem]
    model_info: ModelPipelineInfo | None = None
    filter_options: FilterOptionsMeta
