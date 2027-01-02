import { apiRequest } from './api'
import type { DatePeriod, IncidentCategory, IncidentPriority, IncidentStatus } from '../types/dashboard'

export type SeverityLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'
export type ConfidenceBand = 'HIGH' | 'MEDIUM' | 'LOW' | 'INSUFFICIENT_DATA'
export type CellSufficiency = 'SUFFICIENT_DATA' | 'INSUFFICIENT_DATA'

export interface EvidenceSignal {
  source: string
  summary: string
  observed_date: string
  freshness: string
}

export interface MapWardBoundary {
  code: string
  name: string
  city: string
  state: string
  observation_coverage_pct: number
  has_sufficient_coverage: boolean
  center: [number, number]
  boundary: Array<[number, number]>
}

export interface SpatialGridCell {
  cell_id: string
  ward_code: string
  ward_name: string
  city: string
  state: string
  zone_label: string
  center: [number, number]
  boundary: Array<[number, number]>
  report_count: number
  candidate_count: number
  report_density_norm: number
  issue_likelihood: number
  reporting_propensity: number
  reporting_gap: number
  data_sufficiency: CellSufficiency
  latest_observation_date: string | null
}

export interface MapCandidateMarker {
  id: string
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
  severity_weight: number
  severity_level: SeverityLevel
  issue_likelihood: number
  reporting_propensity: number
  reporting_gap: number
  priority_score: number
  priority_band: IncidentPriority
  confidence_score: number
  confidence_band: ConfidenceBand
  status: IncidentStatus
  inspection_status: string | null
  detected_date: string
  evidence_freshness: string
  freshness_days: number
  is_stale: boolean
  evidence_summary: string
  reason_for_prioritisation: string
  source_signals: EvidenceSignal[]
  linked_report_ids: string[]
  duplicate_count: number
  model_source?: 'sklearn_logreg' | 'heuristic_fallback'
  model_a_contributions?: Array<{ feature: string; label: string; contribution: number }>
  model_b_contributions?: Array<{ feature: string; label: string; contribution: number }>
  lat: number
  lng: number
}

export interface MapReportMarker {
  id: string
  cell_id: string
  ward_code: string
  city: string
  state: string
  organisation_id: string
  category: IncidentCategory
  date: string
  freshness_days: number
  verified: boolean
  linked_incident_id: string | null
  linked_candidate_id: string | null
  duplicate_cluster_id: string | null
  source_type: 'citizen_report'
  lat: number
  lng: number
}

export interface MapLayerSummary {
  total_wards: number
  total_cells: number
  insufficient_data_cells: number
  high_gap_cells: number
  total_candidates: number
  total_reports: number
  duplicate_report_links: number
  stale_candidates: number
}

export interface WardIntelligenceMapResponse {
  scope: 'ORGANISATION' | 'PLATFORM_ADMIN'
  organisation_id: string | null
  organisation_name: string | null
  data_scope_note: string | null
  synthetic: boolean
  synthetic_notice: string
  disclaimer: string
  formula: string
  period: DatePeriod
  grid_size: number
  wards: MapWardBoundary[]
  grid_cells: SpatialGridCell[]
  candidates: MapCandidateMarker[]
  reports: MapReportMarker[]
  summary: MapLayerSummary
  filter_options: {
    state_cities: Array<{ value: string; label: string }>
    wards: Array<{ value: string; label: string }>
    organisations: Array<{ value: string; label: string }>
  }
}

export interface WardMapQuery {
  period: DatePeriod
  stateCity?: string
  wardCode: string
  organisationId?: string
  category: string
  severity: string
  minConfidence: number
  status: string
}

function qs(params: Record<string, string | number | undefined>): string {
  const sp = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') sp.set(k, String(v))
  }
  const s = sp.toString()
  return s ? `?${s}` : ''
}

export async function fetchOrganisationWardMap(
  organisationId: string,
  q: WardMapQuery
): Promise<WardIntelligenceMapResponse> {
  return apiRequest<WardIntelligenceMapResponse>(
    `/api/map/organisation/${encodeURIComponent(organisationId)}${qs({
      period: q.period,
      ward_code: q.wardCode,
      category: q.category,
      severity: q.severity,
      min_confidence: q.minConfidence,
      status: q.status,
    })}`
  )
}

export async function fetchAdminWardMap(
  q: WardMapQuery
): Promise<WardIntelligenceMapResponse> {
  return apiRequest<WardIntelligenceMapResponse>(
    `/api/map/admin${qs({
      period: q.period,
      state_city: q.stateCity,
      ward_code: q.wardCode,
      organisation_id: q.organisationId,
      category: q.category,
      severity: q.severity,
      min_confidence: q.minConfidence,
      status: q.status,
    })}`
  )
}

export interface CitizenWardGridCell {
  cell_id: string
  zone_label: string
  center: [number, number]
  boundary: Array<[number, number]>
  data_sufficiency: CellSufficiency
  coverage_label: 'Active reporting' | 'No reports observed' | 'Insufficient data'
  activity_level: 'NONE' | 'LOW' | 'MODERATE' | 'HIGH'
  top_category: IncidentCategory | null
  needs_attention: boolean
}

export interface CitizenWardMapResponse {
  ward_associated: boolean
  associated_ward_code: string | null
  synthetic: boolean
  disclaimer: string
  empty_message: string | null
  ward: {
    code: string
    name: string
    city: string
    state: string
    center: [number, number]
    boundary: Array<[number, number]>
  } | null
  cells: CitizenWardGridCell[]
}

export async function fetchCitizenWardMap(
  period: DatePeriod
): Promise<CitizenWardMapResponse> {
  return apiRequest<CitizenWardMapResponse>(`/api/map/citizen?period=${encodeURIComponent(period)}`)
}
