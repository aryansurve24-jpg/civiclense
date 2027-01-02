import { apiRequest } from './api'
import type { ConfidenceBand, EvidenceSignal, SeverityLevel } from './mapApi'
import type { DatePeriod, IncidentCategory, IncidentPriority, IncidentStatus } from '../types/dashboard'

export interface FeatureContribution {
  feature: string
  label: string
  contribution: number
}

export interface ModelFeatureWeight {
  feature: string
  label: string
  standardized_coef: number
}

export interface ModelEvalMetrics {
  roc_auc: number
  brier_score: number
  log_loss: number
  ece_10_bin: number
  accuracy_at_0_5: number
  positive_rate_test: number
  intercept: number
  feature_weights: ModelFeatureWeight[]
}

export interface SingleModelInfo {
  name: string
  train_samples: number
  test_samples: number
  conditioned_on: string | null
  features: string[]
  metrics: ModelEvalMetrics
}

export interface ModelPipelineInfo {
  pipeline_version: string
  algorithm: string
  api_key_required: boolean
  trained_at: string
  random_seed: number
  dataset_type: string
  dataset_notice: string
  model_a: SingleModelInfo
  model_b: SingleModelInfo
}

export interface IntelligenceItem {
  candidate_id: string
  incident_id: string | null
  cell_id: string
  ward_code: string
  ward_name: string
  city: string
  state: string
  organisation_id: string
  title: string
  category: IncidentCategory
  issue_likelihood: number
  reporting_propensity: number
  reporting_gap: number
  severity_weight: number
  severity_level: SeverityLevel
  priority_score: number
  priority_band: IncidentPriority
  confidence_score: number
  confidence_band: ConfidenceBand
  weak_evidence_flag: boolean
  weak_evidence_label: string | null
  detected_date: string
  evidence_freshness: string
  freshness_days: number
  is_stale: boolean
  plain_language_reason: string
  recommended_action: string
  evidence_signals: EvidenceSignal[]
  linked_report_ids: string[]
  duplicate_count: number
  model_source: 'sklearn_logreg' | 'heuristic_fallback'
  model_a_contributions: FeatureContribution[]
  model_b_contributions: FeatureContribution[]
  status: IncidentStatus
  inspection_status: string | null
  human_review_required: boolean
  disclaimer: string
}

export interface IntelligenceSummary {
  total_candidates: number
  high_priority_count: number
  high_gap_count: number
  insufficient_data_count: number
  low_confidence_count: number
  weak_evidence_count: number
  stale_evidence_count: number
}

export interface AiIntelligenceResponse {
  scope: 'ORGANISATION' | 'PLATFORM_ADMIN'
  organisation_id: string | null
  organisation_name: string | null
  data_scope_note: string | null
  synthetic: boolean
  synthetic_notice: string
  calibration_notice: string
  scale_note: string
  formula: string
  period: DatePeriod
  summary: IntelligenceSummary
  items: IntelligenceItem[]
  model_info: ModelPipelineInfo | null
  filter_options: {
    state_cities: Array<{ value: string; label: string }>
    wards: Array<{ value: string; label: string }>
    organisations: Array<{ value: string; label: string }>
  }
}

export interface ScoreCalculationResult {
  issue_likelihood: number
  reporting_propensity: number
  reporting_gap: number
  severity_weight: number
  priority_score: number
  formula: string
  note: string
}

export interface IntelligenceQuery {
  period: DatePeriod
  stateCity?: string
  wardCode: string
  organisationId?: string
  category: string
  severity: string
  confidenceBand: string
  weakOnly: boolean
}

function qs(params: Record<string, string | boolean | undefined>): string {
  const sp = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') sp.set(k, String(v))
  }
  const s = sp.toString()
  return s ? `?${s}` : ''
}

export async function fetchOrganisationIntelligence(
  organisationId: string,
  q: IntelligenceQuery
): Promise<AiIntelligenceResponse> {
  return apiRequest<AiIntelligenceResponse>(
    `/api/intelligence/organisation/${encodeURIComponent(organisationId)}${qs({
      period: q.period,
      ward_code: q.wardCode,
      category: q.category,
      severity: q.severity,
      confidence_band: q.confidenceBand,
      weak_only: q.weakOnly,
    })}`
  )
}

export async function fetchAdminIntelligence(
  q: IntelligenceQuery
): Promise<AiIntelligenceResponse> {
  return apiRequest<AiIntelligenceResponse>(
    `/api/intelligence/admin${qs({
      period: q.period,
      state_city: q.stateCity,
      ward_code: q.wardCode,
      organisation_id: q.organisationId,
      category: q.category,
      severity: q.severity,
      confidence_band: q.confidenceBand,
      weak_only: q.weakOnly,
    })}`
  )
}

export async function calculateWhatIfScore(params: {
  issue_likelihood: number
  reporting_propensity: number
  severity_weight: number
}): Promise<ScoreCalculationResult> {
  return apiRequest<ScoreCalculationResult>('/api/score', {
    method: 'POST',
    body: JSON.stringify(params),
  })
}
