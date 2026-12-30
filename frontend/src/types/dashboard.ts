export type DatePeriod = 'last_12_months' | 'last_90_days' | 'last_30_days'

export type ContributionFilter = 'all' | 'reporting' | 'field_work'

export type OrgType = 'NGO' | 'MUNICIPAL_AUTHORITY'

export type IncidentCategory =
  | 'Waste and sanitation'
  | 'Roads and walkability'
  | 'Drainage'
  | 'Streetlights'

export type IncidentPriority = 'HIGH' | 'MEDIUM' | 'LOW'

export type IncidentStatus =
  | 'pending_inspection'
  | 'in_progress'
  | 'verified'
  | 'resolved'
  | 'deferred'

export type WardCoverageStatus = 'sufficient' | 'no_reports' | 'insufficient_data'

export interface ReportRecord {
  id: string
  date: string
  incidentId: string
  state: string
  city: string
  wardCode: string
  organisationId: string
  citizenScopeId: string
  verified: boolean
  highPriorityUnresolved: boolean
  pendingInspection: boolean
}

export interface FieldActivityRecord {
  id: string
  date: string
  activityType: 'cleanup' | 'collection' | 'segregation' | 'awareness'
  state: string
  city: string
  wardCode: string
  organisationId: string
  citizenScopeId: string
  verified: boolean
  wasteHandledKg: number
  linkedIncidentId?: string
}

export interface IncidentRecord {
  id: string
  candidateId?: string
  title: string
  category: IncidentCategory
  priority: IncidentPriority
  /** CIVICLENS priority score: P(issue) * [1 - P(report|issue)] * severity */
  priorityScore: number
  /** Kept separate from priority score (0–100) */
  confidence: number
  status: IncidentStatus
  date: string
  state: string
  city: string
  wardCode: string
  organisationId: string
  /** Synthetic coordinates strictly for mock map visualisation */
  lat: number
  lng: number
  /** Number of raw reports merged into this single incident case */
  reportCount: number
  dataFreshness: string
  evidenceSummary: string
  assignedTeam?: string
}

export interface MapFilters {
  period: DatePeriod
  stateCity: string
  wardCode: string
  organisationId: string
  category: 'all' | IncidentCategory
  priority: 'all' | IncidentPriority
  status: 'all' | IncidentStatus
}

export interface MockOrganisationMeta {
  id: string
  name: string
  orgType: OrgType
  state: string
  city: string
  wardCodes: string[]
}

export interface MockWardMeta {
  code: string
  name: string
  city: string
  state: string
  underReporting: boolean
  baseCoverageStatus: WardCoverageStatus
  center: [number, number]
  boundary: Array<[number, number]>
}

export interface WardStatisticRow {
  wardCode: string
  wardName: string
  city: string
  state: string
  coverageStatus: WardCoverageStatus
  totalIncidents: number
  highPriorityUnresolved: number
  pendingInspections: number
  resolvedIncidents: number
  verifiedWasteKg: number
  resolutionRatePct: number
}

export interface OrganisationPerformanceRow {
  organisationId: string
  name: string
  orgType: OrgType
  city: string
  state: string
  reportsReceived: number
  casesResolved: number
  pendingCases: number
  resolutionRatePct: number
  verifiedFieldActivities: number
  verifiedWasteKg: number
  inspectionCompletionRatePct: number
}

export interface TeamPerformanceRow {
  id: string
  teamName: string
  role: string
  assignedWards: string[]
  completedInspections: number
  pendingInspections: number
  verifiedWasteKg: number
  status: 'ACTIVE' | 'AVAILABLE'
}

export interface DashboardContributionDay {
  date: string
  label: string
  shortLabel: string
  month: number
  dayOfWeek: number
  reportsSubmitted: number
  reportsVerified: number
  fieldActivitiesCompleted: number
  verifiedWasteKg: number
  count: number
  level: 0 | 1 | 2 | 3 | 4
  category: string
  wasteKg: number
}

export interface StreakSummary {
  days: number
  startLabel: string
  endLabel: string
}

export interface KpiMetric {
  id: string
  label: string
  value: string
  sublabel: string
  tone?: 'green' | 'amber' | 'blue' | 'violet'
}

export interface SecondaryStat {
  id: string
  label: string
  value: string
  helper?: string
}

export interface DashboardFilters {
  period: DatePeriod
  contributionType: ContributionFilter
  stateCity?: string
  wardCode?: string
  organisationId?: string
}

export interface ContributionPanelData {
  totalContributions: number
  dateRangeLabel: string
  busiestDay: {
    count: number
    shortLabel: string
    label: string
  }
  longestStreak: StreakSummary
  currentStreak: StreakSummary
  days: DashboardContributionDay[]
  reportsSubmitted: number
  reportsVerified: number
  fieldActivitiesCompleted: number
  verifiedWasteKg: number
  referenceCapacityKg: number
  dailyReferenceCapacityKg: number
  fillPercentage: number
}

export interface RoleDashboardPayload {
  role: 'CITIZEN' | 'ORGANISATION' | 'PLATFORM_ADMIN'
  title: string
  subtitle: string
  syntheticNotice: string
  kpis: KpiMetric[]
  secondaryStats: SecondaryStat[]
  contribution: ContributionPanelData
}
