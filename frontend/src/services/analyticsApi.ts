import { apiRequest } from './api'

export type ZoneGroup = 'HIGHER_REPORTING_ZONE' | 'LOWER_REPORTING_ZONE'

export interface EvaluationCandidateRow {
  issue_id: string
  title: string
  zone_group: ZoneGroup
  zone_label: string
  category: string
  is_true_issue: boolean
  reported_flag: boolean
  report_count: number
  recency_days: number
  issue_likelihood: number
  reporting_propensity: number
  reporting_gap: number
  severity_weight: number
  civiclens_priority: number
  baseline_rank: number
  civiclens_rank: number
  in_baseline_top_k: boolean
  in_civiclens_top_k: boolean
}

export interface RankingMethodMetrics {
  method: 'REPORTS_ONLY_BASELINE' | 'CIVICLENS'
  k: number
  true_issues_found: number
  total_true_issues: number
  precision_at_k: number
  recall_at_k: number
  coverage_pct: number
  unreported_true_found: number
  total_unreported_true: number
}

export interface ZoneEquityRow {
  zone_group: ZoneGroup
  zone_label: string
  total_true_issues: number
  baseline_found: number
  civiclens_found: number
  baseline_recall_at_k: number
  civiclens_recall_at_k: number
  recall_gain: number
}

export interface KCurvePoint {
  k: number
  baseline_recall: number
  civiclens_recall: number
  baseline_precision: number
  civiclens_precision: number
}

export interface DuplicateEfficiencyMetrics {
  source_scope: string
  total_raw_reports_linked: number
  unique_clustered_cases: number
  duplicates_collapsed: number
  reduction_pct: number
  route_efficiency_status: 'NOT_MEASURED_YET'
  route_efficiency_note: string
}

export interface AnalyticsEvaluationResponse {
  scope: 'ORGANISATION' | 'PLATFORM_ADMIN'
  organisation_id: string | null
  k: number
  available_k: number[]
  synthetic: boolean
  benchmark_notice: string
  measurement_tag: string
  baseline: RankingMethodMetrics
  civiclens: RankingMethodMetrics
  coverage_gain_pct_pts: number
  precision_delta: number
  recall_delta: number
  baseline_equity_gap: number
  civiclens_equity_gap: number
  equity_gap_reduction: number
  zone_equity: ZoneEquityRow[]
  k_curve: KCurvePoint[]
  duplicate_efficiency: DuplicateEfficiencyMetrics
  rows: EvaluationCandidateRow[]
}

export async function fetchOrganisationAnalytics(
  organisationId: string,
  k: number
): Promise<AnalyticsEvaluationResponse> {
  return apiRequest<AnalyticsEvaluationResponse>(
    `/api/analytics/organisation/${encodeURIComponent(organisationId)}?k=${k}`
  )
}

export async function fetchAdminAnalytics(k: number): Promise<AnalyticsEvaluationResponse> {
  return apiRequest<AnalyticsEvaluationResponse>(`/api/analytics/admin?k=${k}`)
}
