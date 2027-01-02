from typing import Literal
from pydantic import BaseModel, Field

ZoneGroup = Literal["HIGHER_REPORTING_ZONE", "LOWER_REPORTING_ZONE"]


class EvaluationCandidateRow(BaseModel):
    issue_id: str
    title: str
    zone_group: ZoneGroup
    zone_label: str
    category: str
    is_true_issue: bool
    reported_flag: bool
    report_count: int = Field(ge=0)
    recency_days: int = Field(ge=0)
    issue_likelihood: float = Field(ge=0, le=1)
    reporting_propensity: float = Field(ge=0, le=1)
    reporting_gap: float = Field(ge=0, le=1)
    severity_weight: float = Field(gt=0, le=10)
    civiclens_priority: float = Field(ge=0, le=10)
    baseline_rank: int = Field(ge=1)
    civiclens_rank: int = Field(ge=1)
    in_baseline_top_k: bool
    in_civiclens_top_k: bool


class RankingMethodMetrics(BaseModel):
    method: Literal["REPORTS_ONLY_BASELINE", "CIVICLENS"]
    k: int
    true_issues_found: int
    total_true_issues: int
    precision_at_k: float
    recall_at_k: float
    coverage_pct: float
    unreported_true_found: int
    total_unreported_true: int


class ZoneEquityRow(BaseModel):
    zone_group: ZoneGroup
    zone_label: str
    total_true_issues: int
    baseline_found: int
    civiclens_found: int
    baseline_recall_at_k: float
    civiclens_recall_at_k: float
    recall_gain: float


class KCurvePoint(BaseModel):
    k: int
    baseline_recall: float
    civiclens_recall: float
    baseline_precision: float
    civiclens_precision: float


class DuplicateEfficiencyMetrics(BaseModel):
    source_scope: str
    total_raw_reports_linked: int
    unique_clustered_cases: int
    duplicates_collapsed: int
    reduction_pct: float
    route_efficiency_status: Literal["NOT_MEASURED_YET"] = "NOT_MEASURED_YET"
    route_efficiency_note: str


class AnalyticsEvaluationResponse(BaseModel):
    scope: Literal["ORGANISATION", "PLATFORM_ADMIN"]
    organisation_id: str | None = None
    k: int
    available_k: list[int]
    synthetic: bool = True
    benchmark_notice: str
    measurement_tag: str = "Measured — controlled synthetic ground truth"
    baseline: RankingMethodMetrics
    civiclens: RankingMethodMetrics
    coverage_gain_pct_pts: float
    precision_delta: float
    recall_delta: float
    baseline_equity_gap: float
    civiclens_equity_gap: float
    equity_gap_reduction: float
    zone_equity: list[ZoneEquityRow]
    k_curve: list[KCurvePoint]
    duplicate_efficiency: DuplicateEfficiencyMetrics
    rows: list[EvaluationCandidateRow]
