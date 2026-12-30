import { apiRequest, type AuthUser } from './api'
import type { AiRecommendationRecord } from '../types/aiReview'
import type {
  ContributionFilter,
  ContributionPanelData,
  DatePeriod,
  IncidentCategory,
  IncidentPriority,
  IncidentRecord,
  IncidentStatus,
  KpiMetric,
  MockWardMeta,
  SecondaryStat,
} from '../types/dashboard'

export type ReportingCoverageStatus = 'SUFFICIENT_DATA' | 'NO_REPORTS' | 'INSUFFICIENT_DATA'
export type WardHealthStatus = 'HEALTHY' | 'WATCH' | 'CRITICAL' | 'INSUFFICIENT_DATA'
export type InspectionStatus =
  | 'PENDING'
  | 'ASSIGNED'
  | 'SCHEDULED'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'REJECTED'

export interface SupportedWard {
  id: string
  code: string
  name: string
  city: string | null
  state: string | null
}

export interface ApiContributionDay {
  date: string
  label: string
  short_label: string
  month: number
  day_of_week: number
  reports_submitted: number
  reports_verified: number
  field_activities_completed: number
  verified_waste_kg: number
  count: number
  level: number
  category: string
}

export interface ApiContributionSummary {
  total_contributions: number
  date_range_label: string
  busiest_day: { count: number; short_label: string; label: string }
  longest_streak: { days: number; start_label: string; end_label: string }
  current_streak: { days: number; start_label: string; end_label: string }
  days: ApiContributionDay[]
  reports_submitted: number
  reports_verified: number
  field_activities_completed: number
  verified_waste_kg: number
  reference_capacity_kg: number
  daily_reference_capacity_kg: number
  fill_percentage: number
}

export interface ApiEnvironmentalImpact {
  verified_waste_kg: number
  completed_field_activities: number
  reference_capacity_kg: number
  daily_reference_capacity_kg: number
  fill_percentage: number
  period_label: string
  scope_label: string
}

export interface ApiUnderReportingSummary {
  percentage: number | null
  under_reporting_wards: number
  eligible_wards: number
  no_report_wards: number
  insufficient_data_wards: number
  threshold_ratio: number
  display_value: string
  display_sublabel: string
}

export interface ApiIssueDistributionItem {
  category: IncidentCategory
  candidates: number
  incidents: number
  high_priority: number
  pending_inspections: number
  incident_percentage: number
  candidate_percentage: number
}

export interface ApiRankedLocationItem {
  rank: number
  id: string
  candidate_id: string | null
  incident_id: string | null
  title: string
  ward_code: string
  ward_name: string
  city: string
  state: string
  organisation_id: string
  category: IncidentCategory
  priority: IncidentPriority
  priority_score: number
  confidence_score: number
  evidence_freshness: string
  status: IncidentStatus
  inspection_status: InspectionStatus | null
  lat: number
  lng: number
}

export interface ApiMapItem {
  id: string
  candidate_id: string | null
  title: string
  category: IncidentCategory
  priority: IncidentPriority
  priority_score: number
  confidence_score: number
  status: IncidentStatus
  inspection_status: InspectionStatus | null
  date: string
  state: string
  city: string
  ward_code: string
  organisation_id: string
  lat: number
  lng: number
  report_count: number
  data_freshness: string
  evidence_summary: string
  assigned_team: string | null
}

export interface ApiWardHealthComponents {
  unresolved_burden_score: number
  high_priority_burden_score: number
  overdue_inspection_burden_score: number
  unresolved_ageing_score: number
  unresolved_count: number
  high_priority_unresolved_count: number
  overdue_inspections_count: number
  avg_unresolved_age_days: number
}

export interface ApiWardOverviewRow {
  ward_code: string
  ward_name: string
  city: string
  state: string
  reporting_coverage: ReportingCoverageStatus
  is_under_reporting: boolean
  observed_reports: number
  expected_baseline: number
  observation_coverage_pct: number
  health_status: WardHealthStatus
  health_score: number | null
  health_explanation: string
  health_components: ApiWardHealthComponents | null
  total_candidates: number
  total_incidents: number
  high_priority_unresolved: number
  pending_inspections: number
  resolved_incidents: number
  verified_waste_kg: number
  resolution_rate_pct: number
  center: [number, number]
  boundary: Array<[number, number]>
}

export interface ApiTeamPerformanceItem {
  id: string
  team_name: string
  role: string
  assigned_wards: string[]
  completed_inspections: number
  pending_inspections: number
  overdue_inspections: number
  verified_waste_kg: number
  status: 'ACTIVE' | 'AVAILABLE'
}

export interface ApiOrgPerformanceItem {
  organisation_id: string
  name: string
  org_type: 'NGO' | 'MUNICIPAL_AUTHORITY'
  city: string
  state: string
  total_candidates: number
  total_incidents: number
  reports_received: number
  cases_resolved: number
  pending_cases: number
  resolution_rate_pct: number
  completed_inspections: number
  pending_inspections: number
  inspection_completion_rate_pct: number
  verified_field_activities: number
  verified_waste_kg: number
  total_contributions: number
}

export interface ApiAiRecommendation {
  id: string
  target_ref_id: string
  target_ref_type: 'candidate' | 'incident' | 'ward'
  recommendation_type: 'inspection_priority' | 'coverage_gap_flag' | 'resource_allocation'
  title: string
  suggested_action: string
  priority_score: number
  confidence_score: number
  supporting_evidence: Array<{
    id: string
    source_type: 'citizen_report' | 'field_observation' | 'openstreetmap' | 'coverage_audit'
    summary: string
    freshness: string
  }>
  explanation: string
  ward_code: string
  city: string
  state: string
  organisation_id: string | null
  review_status: 'pending_human_review' | 'approved' | 'rejected' | 'modified'
  human_reviewer: string | null
  human_decision: 'APPROVE' | 'REJECT' | 'MODIFY' | null
  reviewed_at: string | null
  audit_history: Array<{ timestamp: string; actor: string; action: string; note: string | null }>
}

export interface ApiMetricThresholdsMeta {
  high_priority_threshold: number
  under_reporting_baseline_ratio: number
  min_observation_coverage_pct: number
  pending_inspection_statuses: string[]
  health_weights: Record<string, number>
  health_tier_cutoffs: Record<string, number>
  disclaimer: string
}

export interface ApiCitizenWardAggregate {
  ward_code: string
  ward_name: string
  city: string
  state: string
  total_detected_candidates: number
  high_priority_inspection_locations: number
  pending_inspections: number
  issue_distribution: ApiIssueDistributionItem[]
  health_status: WardHealthStatus
  health_score: number | null
  health_explanation: string
  reporting_coverage: ReportingCoverageStatus
  is_under_reporting: boolean
  latest_data_updated_at: string
}

export interface CitizenOverviewResponse {
  role: 'CITIZEN'
  data_source: string
  synthetic_notice: string
  period: DatePeriod
  contribution_type: ContributionFilter
  secondary_stats: SecondaryStat[]
  contribution: ApiContributionSummary
  ward_associated: boolean
  associated_ward_code: string | null
  ward_overview: ApiCitizenWardAggregate | null
  ward_empty_message: string | null
  thresholds: ApiMetricThresholdsMeta
}

export interface OrganisationOverviewResponse {
  role: 'ORGANISATION'
  data_source: string
  synthetic_notice: string
  data_scope_note: string | null
  organisation_id: string
  organisation_name: string
  organisation_type: 'NGO' | 'MUNICIPAL_AUTHORITY'
  assigned_ward_filter: string[]
  period: DatePeriod
  kpis: KpiMetric[]
  total_detected_candidates: number
  total_reported_cases: number
  high_priority_unresolved: number
  pending_inspections: number
  under_reporting: ApiUnderReportingSummary
  environmental_impact: ApiEnvironmentalImpact
  issue_distribution: ApiIssueDistributionItem[]
  ranked_high_priority_locations: ApiRankedLocationItem[]
  map_items: ApiMapItem[]
  wards: ApiWardOverviewRow[]
  team_performance: ApiTeamPerformanceItem[]
  secondary_stats: SecondaryStat[]
  contribution: ApiContributionSummary
  thresholds: ApiMetricThresholdsMeta
}

export interface AdminOverviewResponse {
  role: 'PLATFORM_ADMIN'
  data_source: string
  synthetic_notice: string
  period: DatePeriod
  kpis: KpiMetric[]
  total_detected_candidates: number
  high_priority_unresolved: number
  pending_inspections: number
  under_reporting: ApiUnderReportingSummary
  issue_distribution: ApiIssueDistributionItem[]
  ranked_high_priority_locations: ApiRankedLocationItem[]
  map_items: ApiMapItem[]
  wards: ApiWardOverviewRow[]
  organisation_performance: ApiOrgPerformanceItem[]
  citizen_participation: {
    registered_citizens: number
    active_contributors: number
    reports_submitted: number
    reports_verified: number
    field_activities_completed: number
    verified_waste_kg: number
    geo_distribution: Array<{
      region: string
      reporting: number
      field_work: number
      verified_waste_kg: number
    }>
  }
  unresolved_trend: Array<{ month: string; unresolved: number; resolved: number }>
  priority_distribution: Array<{ name: string; value: number; fill: string }>
  ai_review_queue: ApiAiRecommendation[]
  filter_options: {
    state_cities: Array<{ value: string; label: string }>
    wards: Array<{ value: string; label: string }>
    organisations: Array<{ value: string; label: string }>
  }
  thresholds: ApiMetricThresholdsMeta
}

function buildQuery(params: Record<string, string | undefined>): string {
  const sp = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') sp.set(k, v)
  }
  const s = sp.toString()
  return s ? `?${s}` : ''
}

export async function fetchSupportedWards(): Promise<SupportedWard[]> {
  const resp = await apiRequest<{ items: SupportedWard[] }>('/api/wards')
  return resp.items
}

export async function updateCitizenWard(wardCode: string | null): Promise<{ user: AuthUser; message: string }> {
  return apiRequest<{ user: AuthUser; message: string }>('/api/auth/me/ward', {
    method: 'PATCH',
    body: JSON.stringify({ ward_code: wardCode }),
  })
}

export async function fetchCitizenOverview(params: {
  period: DatePeriod
  contributionType: ContributionFilter
}): Promise<CitizenOverviewResponse> {
  return apiRequest<CitizenOverviewResponse>(
    `/api/overview/citizen${buildQuery({
      period: params.period,
      contribution_type: params.contributionType,
    })}`
  )
}

export async function fetchOrganisationOverview(
  organisationId: string,
  params: {
    period: DatePeriod
    contributionType: ContributionFilter
    wardCode: string
    category: string
    priority: string
    status: string
  }
): Promise<OrganisationOverviewResponse> {
  return apiRequest<OrganisationOverviewResponse>(
    `/api/overview/organisation/${encodeURIComponent(organisationId)}${buildQuery({
      period: params.period,
      contribution_type: params.contributionType,
      ward_code: params.wardCode,
      category: params.category,
      priority: params.priority,
      status: params.status,
    })}`
  )
}

export async function fetchAdminOverview(params: {
  period: DatePeriod
  stateCity: string
  wardCode: string
  organisationId: string
  category: string
  priority: string
  status: string
}): Promise<AdminOverviewResponse> {
  return apiRequest<AdminOverviewResponse>(
    `/api/overview/admin${buildQuery({
      period: params.period,
      state_city: params.stateCity,
      ward_code: params.wardCode,
      organisation_id: params.organisationId,
      category: params.category,
      priority: params.priority,
      status: params.status,
    })}`
  )
}

// ── Lightweight view-model adapters for existing reusable UI components ──────

export function toContributionPanelData(c: ApiContributionSummary): ContributionPanelData {
  return {
    totalContributions: c.total_contributions,
    dateRangeLabel: c.date_range_label,
    busiestDay: {
      count: c.busiest_day.count,
      shortLabel: c.busiest_day.short_label,
      label: c.busiest_day.label,
    },
    longestStreak: {
      days: c.longest_streak.days,
      startLabel: c.longest_streak.start_label,
      endLabel: c.longest_streak.end_label,
    },
    currentStreak: {
      days: c.current_streak.days,
      startLabel: c.current_streak.start_label,
      endLabel: c.current_streak.end_label,
    },
    days: c.days.map((d) => ({
      date: d.date,
      label: d.label,
      shortLabel: d.short_label,
      month: d.month,
      dayOfWeek: d.day_of_week,
      reportsSubmitted: d.reports_submitted,
      reportsVerified: d.reports_verified,
      fieldActivitiesCompleted: d.field_activities_completed,
      verifiedWasteKg: d.verified_waste_kg,
      wasteKg: d.verified_waste_kg,
      count: d.count,
      level: Math.min(4, Math.max(0, d.level)) as 0 | 1 | 2 | 3 | 4,
      category: d.category,
    })),
    reportsSubmitted: c.reports_submitted,
    reportsVerified: c.reports_verified,
    fieldActivitiesCompleted: c.field_activities_completed,
    verifiedWasteKg: c.verified_waste_kg,
    referenceCapacityKg: c.reference_capacity_kg,
    dailyReferenceCapacityKg: c.daily_reference_capacity_kg,
    fillPercentage: c.fill_percentage,
  }
}

export function toMapIncidents(items: ApiMapItem[]): IncidentRecord[] {
  return items.map((m) => ({
    id: m.id,
    candidateId: m.candidate_id ?? undefined,
    title: m.title,
    category: m.category,
    priority: m.priority,
    priorityScore: m.priority_score,
    confidence: m.confidence_score,
    status: m.status,
    date: m.date,
    state: m.state,
    city: m.city,
    wardCode: m.ward_code,
    organisationId: m.organisation_id,
    lat: m.lat,
    lng: m.lng,
    reportCount: m.report_count,
    dataFreshness: m.data_freshness,
    evidenceSummary: m.evidence_summary,
    assignedTeam: m.assigned_team ?? undefined,
  }))
}

export function toMapWards(rows: ApiWardOverviewRow[]): MockWardMeta[] {
  return rows.map((w) => ({
    code: w.ward_code,
    name: w.ward_name,
    city: w.city,
    state: w.state,
    underReporting: w.is_under_reporting,
    baseCoverageStatus:
      w.reporting_coverage === 'INSUFFICIENT_DATA'
        ? 'insufficient_data'
        : w.reporting_coverage === 'NO_REPORTS'
          ? 'no_reports'
          : 'sufficient',
    center: w.center,
    boundary: w.boundary,
  }))
}

export function toAiReviewCards(items: ApiAiRecommendation[]): AiRecommendationRecord[] {
  return items.map((r) => ({
    id: r.id,
    createdAt: r.audit_history[0]?.timestamp || '2026-12-27T00:00:00Z',
    recommendationType: r.recommendation_type,
    title: r.title,
    rationale: `${r.explanation} Suggested action: ${r.suggested_action}`,
    supportingEvidence: r.supporting_evidence.map((e) => ({
      id: e.id,
      sourceType: e.source_type,
      summary: e.summary,
      freshness: e.freshness,
    })),
    priorityScore: r.priority_score,
    confidenceScore: r.confidence_score,
    scope: {
      state: r.state,
      city: r.city,
      wardCode: r.ward_code,
      organisationId: r.organisation_id ?? undefined,
    },
    reviewStatus: r.review_status,
    reviewedBy: r.human_reviewer,
    reviewedAt: r.reviewed_at,
    auditLogRef: 'audit_logs',
  }))
}
