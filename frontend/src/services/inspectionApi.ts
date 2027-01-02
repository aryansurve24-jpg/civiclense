import { apiRequest } from './api'
import type { ConfidenceBand, EvidenceSignal, SeverityLevel } from './mapApi'
import type { DatePeriod, IncidentCategory, IncidentPriority } from '../types/dashboard'

export type InspectionOutcome =
  | 'pending'
  | 'verified'
  | 'not_found'
  | 'duplicate'
  | 'resolved'
  | 'deferred'

export type ApprovalState = 'DRAFT' | 'PENDING_APPROVAL' | 'APPROVED'

export interface InspectionHistoryEntry {
  timestamp: string
  actor_email: string
  actor_role: string
  action: string
  previous_outcome: InspectionOutcome
  new_outcome: InspectionOutcome
  assigned_staff: string | null
  target_date: string | null
  human_approved: boolean
  note: string | null
}

export interface InspectionQueueItem {
  candidate_id: string
  incident_id: string | null
  inspection_id: string | null
  cell_id: string
  ward_code: string
  ward_name: string
  city: string
  state: string
  organisation_id: string
  title: string
  category: IncidentCategory
  priority_score: number
  priority_band: IncidentPriority
  severity_level: SeverityLevel
  confidence_score: number
  confidence_band: ConfidenceBand
  evidence_freshness: string
  freshness_days: number
  is_stale: boolean
  evidence_summary: string
  plain_language_reason: string
  source_signals: EvidenceSignal[]
  linked_report_ids: string[]
  duplicate_count: number
  outcome: InspectionOutcome
  proposed_outcome: InspectionOutcome | null
  approval_state: ApprovalState
  assigned_team_id: string | null
  assigned_staff: string | null
  target_date: string | null
  last_updated_at: string | null
  last_updated_by: string | null
  latest_note: string | null
  history: InspectionHistoryEntry[]
}

export interface InspectionTeamOption {
  id: string
  team_name: string
  role: string
  assigned_wards: string[]
}

export interface InspectionQueueResponse {
  scope: 'ORGANISATION' | 'PLATFORM_ADMIN'
  organisation_id: string | null
  organisation_name: string | null
  data_scope_note: string | null
  synthetic: boolean
  persistence_notice: string
  period: DatePeriod
  summary: {
    total_candidates: number
    pending_count: number
    pending_approval_count: number
    verified_count: number
    not_found_count: number
    duplicate_count: number
    resolved_count: number
    deferred_count: number
  }
  items: InspectionQueueItem[]
  teams: InspectionTeamOption[]
  filter_options: {
    state_cities: Array<{ value: string; label: string }>
    wards: Array<{ value: string; label: string }>
    organisations: Array<{ value: string; label: string }>
  }
}

export interface InspectionQuery {
  period: DatePeriod
  stateCity?: string
  wardCode: string
  organisationId?: string
  category: string
  outcome: string
  approvalState: string
}

export interface InspectionUpdatePayload {
  assigned_team_id?: string | null
  assigned_staff?: string | null
  target_date?: string | null
  outcome?: InspectionOutcome | null
  note?: string | null
  human_approved: boolean
}

function qs(params: Record<string, string | undefined>): string {
  const sp = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') sp.set(k, v)
  }
  const s = sp.toString()
  return s ? `?${s}` : ''
}

export async function fetchOrganisationInspections(
  organisationId: string,
  q: InspectionQuery
): Promise<InspectionQueueResponse> {
  return apiRequest<InspectionQueueResponse>(
    `/api/inspections/organisation/${encodeURIComponent(organisationId)}${qs({
      period: q.period,
      ward_code: q.wardCode,
      category: q.category,
      outcome: q.outcome,
      approval_state: q.approvalState,
    })}`
  )
}

export async function fetchAdminInspections(
  q: InspectionQuery
): Promise<InspectionQueueResponse> {
  return apiRequest<InspectionQueueResponse>(
    `/api/inspections/admin${qs({
      period: q.period,
      state_city: q.stateCity,
      ward_code: q.wardCode,
      organisation_id: q.organisationId,
      category: q.category,
      outcome: q.outcome,
      approval_state: q.approvalState,
    })}`
  )
}

export async function updateOrganisationInspection(
  organisationId: string,
  candidateId: string,
  payload: InspectionUpdatePayload
): Promise<InspectionQueueItem> {
  return apiRequest<InspectionQueueItem>(
    `/api/inspections/organisation/${encodeURIComponent(organisationId)}/${encodeURIComponent(candidateId)}`,
    { method: 'PATCH', body: JSON.stringify(payload) }
  )
}

export async function updateAdminInspection(
  candidateId: string,
  payload: InspectionUpdatePayload
): Promise<InspectionQueueItem> {
  return apiRequest<InspectionQueueItem>(
    `/api/inspections/admin/${encodeURIComponent(candidateId)}`,
    { method: 'PATCH', body: JSON.stringify(payload) }
  )
}
