import { apiRequest } from './api'
import type { SeverityLevel } from './mapApi'
import type { IncidentCategory, IncidentPriority } from '../types/dashboard'

export interface EligibleRouteCandidate {
  candidate_id: string
  title: string
  ward_code: string
  ward_name: string
  category: IncidentCategory
  priority_score: number
  priority_band: IncidentPriority
  severity_level: SeverityLevel
  confidence_score: number
  approval_state: string
  outcome: string
  lat: number
  lng: number
}

export interface RouteStop {
  order: number
  candidate_id: string
  title: string
  ward_code: string
  category: IncidentCategory
  priority_score: number
  priority_band: IncidentPriority
  severity_level: SeverityLevel
  lat: number
  lng: number
  leg_distance_km: number
  cumulative_distance_km: number
  eta_minutes: number
  stop_status: 'PLANNED' | 'APPROVED' | 'MANUAL_REORDERED'
}

export interface TeamRoutePlan {
  team_id: string
  team_name: string
  depot_lat: number
  depot_lng: number
  stops: RouteStop[]
  total_distance_km: number
  estimated_duration_minutes: number
  unoptimized_distance_km: number
  distance_saved_km: number
}

export interface RouteTeamOption {
  id: string
  team_name: string
  role: string
  assigned_wards: string[]
}

export interface RoutePlanResponse {
  scope: 'ORGANISATION' | 'PLATFORM_ADMIN'
  organisation_id: string | null
  synthetic: boolean
  solver_note: string
  dispatch_notice: string
  approval_status: 'DRAFT' | 'OFFICER_APPROVED'
  approved_by: string | null
  approved_at: string | null
  approval_note: string | null
  urgency_first: boolean
  max_stops_per_shift: number
  shift_window_minutes: number
  total_distance_km: number
  unoptimized_distance_km: number
  distance_saved_km: number
  estimated_duration_minutes: number
  team_routes: TeamRoutePlan[]
  unrouted_candidates: EligibleRouteCandidate[]
  eligible_candidates: EligibleRouteCandidate[]
  teams: RouteTeamOption[]
}

export interface RoutePlanRequest {
  team_ids: string[]
  max_stops_per_shift: number
  shift_window_minutes: number
  urgency_first: boolean
  include_candidate_ids?: string[]
}

function basePath(mode: 'ORGANISATION' | 'PLATFORM_ADMIN', orgId?: string) {
  return mode === 'ORGANISATION'
    ? `/api/routes/organisation/${encodeURIComponent(orgId || '')}`
    : '/api/routes/admin'
}

export async function fetchRouteState(mode: 'ORGANISATION' | 'PLATFORM_ADMIN', orgId?: string) {
  return apiRequest<RoutePlanResponse>(basePath(mode, orgId))
}

export async function generateRoutePlan(
  mode: 'ORGANISATION' | 'PLATFORM_ADMIN',
  payload: RoutePlanRequest,
  orgId?: string
) {
  return apiRequest<RoutePlanResponse>(`${basePath(mode, orgId)}/plan`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function reorderRouteStops(
  mode: 'ORGANISATION' | 'PLATFORM_ADMIN',
  teamId: string,
  orderedCandidateIds: string[],
  orgId?: string
) {
  return apiRequest<RoutePlanResponse>(`${basePath(mode, orgId)}/reorder`, {
    method: 'POST',
    body: JSON.stringify({ team_id: teamId, ordered_candidate_ids: orderedCandidateIds }),
  })
}

export async function approveRoute(
  mode: 'ORGANISATION' | 'PLATFORM_ADMIN',
  note: string,
  orgId?: string
) {
  return apiRequest<RoutePlanResponse>(`${basePath(mode, orgId)}/approve`, {
    method: 'POST',
    body: JSON.stringify({ note: note || null }),
  })
}
