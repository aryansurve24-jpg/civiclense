import {
  MOCK_ACTIVE_CONTRIBUTORS,
  MOCK_AI_REVIEW_QUEUE,
  MOCK_FIELD_ACTIVITIES,
  MOCK_INCIDENTS,
  MOCK_ORGANISATIONS,
  MOCK_REGISTERED_PARTICIPANTS,
  MOCK_REPORTS,
  MOCK_TEAM_PERFORMANCE,
  MOCK_WARDS,
} from '../data/mockDashboardData'
import {
  buildContributionPanelData,
  countHighPriorityUnresolvedIncidents,
  countPendingInspectionIncidents,
  countUniqueIncidents,
  getPeriodBounds,
} from './dashboardRules'
import type { AiRecommendationRecord } from '../types/aiReview'
import type {
  DashboardFilters,
  FieldActivityRecord,
  IncidentRecord,
  MapFilters,
  MockWardMeta,
  OrganisationPerformanceRow,
  ReportRecord,
  RoleDashboardPayload,
  TeamPerformanceRow,
  WardCoverageStatus,
  WardStatisticRow,
} from '../types/dashboard'

const SYNTHETIC_NOTICE =
  'Synthetic demonstration data — dashboard analytics are not yet loaded from MongoDB.'

function inPeriod<T extends { date: string }>(rows: T[], period: DashboardFilters['period']): T[] {
  const { startIso, endIso } = getPeriodBounds(period)
  return rows.filter((r) => r.date >= startIso && r.date <= endIso)
}

function applyGeoFilters<T extends { state: string; city: string; wardCode: string; organisationId: string }>(
  rows: T[],
  filters: DashboardFilters
): T[] {
  return rows.filter((r) => {
    if (filters.stateCity && filters.stateCity !== 'all') {
      const [state, city] = filters.stateCity.split('::')
      if (r.state !== state || r.city !== city) return false
    }
    if (filters.wardCode && filters.wardCode !== 'all' && r.wardCode !== filters.wardCode) {
      return false
    }
    if (filters.organisationId && filters.organisationId !== 'all' && r.organisationId !== filters.organisationId) {
      return false
    }
    return true
  })
}

function countUnderReportingWards(filters: DashboardFilters): number {
  return MOCK_WARDS.filter((w) => {
    if (!w.underReporting) return false
    if (filters.stateCity && filters.stateCity !== 'all') {
      const [state, city] = filters.stateCity.split('::')
      if (w.state !== state || w.city !== city) return false
    }
    if (filters.wardCode && filters.wardCode !== 'all' && w.code !== filters.wardCode) {
      return false
    }
    return true
  }).length
}

/**
 * Citizen personal overview data service (mock — ready to swap for GET /api/dashboard/citizen).
 */
export function getCitizenDashboardData(filters: DashboardFilters): RoleDashboardPayload {
  const myReports: ReportRecord[] = MOCK_REPORTS.filter((r) => r.citizenScopeId === 'citizen-self')
  const myActivities: FieldActivityRecord[] = MOCK_FIELD_ACTIVITIES.filter(
    (f) => f.citizenScopeId === 'citizen-self'
  )

  const periodCap =
    filters.period === 'last_30_days' ? 45 : filters.period === 'last_90_days' ? 120 : 420

  const contribution = buildContributionPanelData({
    reports: myReports,
    fieldActivities: myActivities,
    period: filters.period,
    contributionType: filters.contributionType,
    referenceCapacityKg: periodCap,
    dailyReferenceCapacityKg: 14,
  })

  return {
    role: 'CITIZEN',
    title: 'Personal Waste Contribution',
    subtitle: 'Verified environmental participation and physical waste handled (synthetic demo).',
    syntheticNotice: SYNTHETIC_NOTICE,
    kpis: [],
    secondaryStats: [
      { id: 'reports-submitted', label: 'Reports submitted', value: contribution.reportsSubmitted.toLocaleString() },
      { id: 'reports-verified', label: 'Reports verified', value: contribution.reportsVerified.toLocaleString() },
      { id: 'field-completed', label: 'Field activities completed', value: contribution.fieldActivitiesCompleted.toLocaleString() },
      { id: 'waste-handled', label: 'Verified waste handled', value: `${contribution.verifiedWasteKg.toFixed(1)} kg`, helper: 'Verified field-work only' },
    ],
    contribution,
  }
}

/**
 * Organisation overview data service (mock — ready to swap for GET /api/organisations/{id}/overview).
 * Enforces organisation scope and optional assigned-ward restrictions.
 */
export function getOrganisationDashboardData(params: {
  orgType: 'NGO' | 'MUNICIPAL_AUTHORITY'
  organisationName: string
  assignedWards: string[]
  filters: DashboardFilters
}): RoleDashboardPayload {
  const { orgType, organisationName, assignedWards, filters } = params

  // Map real org to mock org dataset by type so both NGO & Municipal Authority render realistic scoped metrics
  const matchedMockOrg =
    MOCK_ORGANISATIONS.find((o) => o.orgType === orgType) || MOCK_ORGANISATIONS[0]

  const allowedWards = assignedWards.length > 0 ? new Set(assignedWards) : null

  const scopedReports = applyGeoFilters(
    MOCK_REPORTS.filter(
      (r) =>
        r.organisationId === matchedMockOrg.id &&
        (!allowedWards || allowedWards.has(r.wardCode))
    ),
    { ...filters, organisationId: 'all' }
  )

  const scopedActivities = applyGeoFilters(
    MOCK_FIELD_ACTIVITIES.filter(
      (f) =>
        f.organisationId === matchedMockOrg.id &&
        (!allowedWards || allowedWards.has(f.wardCode))
    ),
    { ...filters, organisationId: 'all' }
  )

  const periodReports = inPeriod(scopedReports, filters.period)
  const periodCap =
    filters.period === 'last_30_days' ? 120 : filters.period === 'last_90_days' ? 320 : 1200

  const contribution = buildContributionPanelData({
    reports: scopedReports,
    fieldActivities: scopedActivities,
    period: filters.period,
    contributionType: filters.contributionType,
    referenceCapacityKg: periodCap,
    dailyReferenceCapacityKg: 24,
  })

  const uniqueCases = countUniqueIncidents(periodReports)
  const highPriority = countHighPriorityUnresolvedIncidents(periodReports)
  const pendingInspections = countPendingInspectionIncidents(periodReports)
  const underReportingZones = countUnderReportingWards(filters)

  return {
    role: 'ORGANISATION',
    title: `${organisationName} — Operations Overview`,
    subtitle: `${orgType === 'MUNICIPAL_AUTHORITY' ? 'Municipal Authority' : 'NGO'} operational summary (synthetic demo).`,
    syntheticNotice: SYNTHETIC_NOTICE,
    kpis: [
      {
        id: 'unique-cases',
        label: 'TOTAL REPORTED CASES',
        value: uniqueCases.toLocaleString(),
        sublabel: `${periodReports.length} raw submissions deduplicated`,
        tone: 'green',
      },
      {
        id: 'high-priority',
        label: 'HIGH-PRIORITY UNRESOLVED',
        value: highPriority.toLocaleString(),
        sublabel: 'Require evidence review',
        tone: 'amber',
      },
      {
        id: 'pending-inspections',
        label: 'PENDING INSPECTIONS',
        value: pendingInspections.toLocaleString(),
        sublabel: 'Awaiting field verification',
        tone: 'blue',
      },
      {
        id: 'under-reporting',
        label: 'UNDER-REPORTING ZONES',
        value: underReportingZones.toLocaleString(),
        sublabel: 'Potential coverage gaps',
        tone: 'violet',
      },
    ],
    secondaryStats: [
      { id: 'reports-submitted', label: 'Reports submitted', value: contribution.reportsSubmitted.toLocaleString() },
      { id: 'reports-verified', label: 'Reports verified', value: contribution.reportsVerified.toLocaleString() },
      { id: 'field-completed', label: 'Completed field activities', value: contribution.fieldActivitiesCompleted.toLocaleString() },
      { id: 'waste-handled', label: 'Verified waste handled', value: `${contribution.verifiedWasteKg.toFixed(1)} kg`, helper: 'No double-counting' },
    ],
    contribution,
  }
}

/**
 * Platform Administrator overview data service (mock — ready to swap for GET /api/admin/overview).
 * Displays aggregate statistics only (no personal resident details).
 */
export function getAdminDashboardData(filters: DashboardFilters): RoleDashboardPayload {
  const filteredReports = applyGeoFilters(MOCK_REPORTS, filters)
  const filteredActivities = applyGeoFilters(MOCK_FIELD_ACTIVITIES, filters)
  const periodReports = inPeriod(filteredReports, filters.period)

  const periodCap =
    filters.period === 'last_30_days' ? 280 : filters.period === 'last_90_days' ? 800 : 2800

  const contribution = buildContributionPanelData({
    reports: filteredReports,
    fieldActivities: filteredActivities,
    period: filters.period,
    contributionType: filters.contributionType,
    referenceCapacityKg: periodCap,
    dailyReferenceCapacityKg: 36,
  })

  const highPriority = countHighPriorityUnresolvedIncidents(periodReports)
  const pendingInspections = countPendingInspectionIncidents(periodReports)
  const underReportingZones = countUnderReportingWards(filters)

  const matchingOrgs =
    filters.organisationId && filters.organisationId !== 'all'
      ? MOCK_ORGANISATIONS.filter((o) => o.id === filters.organisationId)
      : MOCK_ORGANISATIONS.filter((o) => {
          if (!filters.stateCity || filters.stateCity === 'all') return true
          const [state, city] = filters.stateCity.split('::')
          return o.state === state && o.city === city
        })

  return {
    role: 'PLATFORM_ADMIN',
    title: 'Platform-Wide Civic Contribution',
    subtitle: 'Aggregate metrics across participating wards and organisations (synthetic demo).',
    syntheticNotice: SYNTHETIC_NOTICE,
    kpis: [
      {
        id: 'participants',
        label: 'REGISTERED PARTICIPANTS',
        value: MOCK_REGISTERED_PARTICIPANTS.toLocaleString(),
        sublabel: 'Aggregate platform accounts (demo)',
        tone: 'green',
      },
      {
        id: 'high-priority',
        label: 'HIGH-PRIORITY UNRESOLVED',
        value: highPriority.toLocaleString(),
        sublabel: 'Across filtered region',
        tone: 'amber',
      },
      {
        id: 'pending-inspections',
        label: 'PENDING INSPECTIONS',
        value: pendingInspections.toLocaleString(),
        sublabel: 'Awaiting verification',
        tone: 'blue',
      },
      {
        id: 'under-reporting',
        label: 'UNDER-REPORTING ZONES',
        value: underReportingZones.toLocaleString(),
        sublabel: 'Aggregate ward coverage flags',
        tone: 'violet',
      },
    ],
    secondaryStats: [
      { id: 'reg-orgs', label: 'Registered organisations', value: matchingOrgs.length.toLocaleString() },
      { id: 'total-reports', label: 'Total reports', value: contribution.reportsSubmitted.toLocaleString(), helper: `${contribution.reportsVerified.toLocaleString()} verified` },
      { id: 'field-completed', label: 'Completed field activities', value: contribution.fieldActivitiesCompleted.toLocaleString() },
      { id: 'waste-handled', label: 'Verified waste handled', value: `${contribution.verifiedWasteKg.toFixed(1)} kg`, helper: 'Aggregate verified field-work' },
    ],
    contribution,
  }
}

export function getFilterOptions() {
  const stateCities = Array.from(
    new Set(MOCK_WARDS.map((w) => `${w.state}::${w.city}`))
  ).map((key) => {
    const [state, city] = key.split('::')
    return { value: key, label: `${city}, ${state}` }
  })

  return {
    stateCities,
    wards: MOCK_WARDS.map((w) => ({ value: w.code, label: `${w.code} — ${w.name}` })),
    organisations: MOCK_ORGANISATIONS.map((o) => ({ value: o.id, label: `${o.name} (${o.orgType})` })),
  }
}

export function getAccessibleWards(params: {
  role: 'ORGANISATION' | 'PLATFORM_ADMIN'
  orgType?: 'NGO' | 'MUNICIPAL_AUTHORITY'
  assignedWards?: string[]
  stateCity?: string
}): MockWardMeta[] {
  if (params.role === 'PLATFORM_ADMIN') {
    return MOCK_WARDS.filter((w) => {
      if (params.stateCity && params.stateCity !== 'all') {
        const [state, city] = params.stateCity.split('::')
        return w.state === state && w.city === city
      }
      return true
    })
  }
  const matchedOrg =
    MOCK_ORGANISATIONS.find((o) => o.orgType === params.orgType) || MOCK_ORGANISATIONS[0]
  const assigned = params.assignedWards && params.assignedWards.length > 0 ? new Set(params.assignedWards) : null
  return MOCK_WARDS.filter(
    (w) => matchedOrg.wardCodes.includes(w.code) && (!assigned || assigned.has(w.code))
  )
}

export function getFilteredIncidents(params: {
  role: 'ORGANISATION' | 'PLATFORM_ADMIN'
  orgType?: 'NGO' | 'MUNICIPAL_AUTHORITY'
  assignedWards?: string[]
  filters: MapFilters
}): IncidentRecord[] {
  const { startIso, endIso } = getPeriodBounds(params.filters.period)
  const matchedOrg =
    params.role === 'ORGANISATION'
      ? MOCK_ORGANISATIONS.find((o) => o.orgType === params.orgType) || MOCK_ORGANISATIONS[0]
      : null
  const assigned =
    params.role === 'ORGANISATION' && params.assignedWards && params.assignedWards.length > 0
      ? new Set(params.assignedWards)
      : null

  return MOCK_INCIDENTS.filter((inc) => {
    if (inc.date < startIso || inc.date > endIso) return false
    if (matchedOrg && inc.organisationId !== matchedOrg.id) return false
    if (assigned && !assigned.has(inc.wardCode)) return false
    if (params.filters.stateCity !== 'all') {
      const [state, city] = params.filters.stateCity.split('::')
      if (inc.state !== state || inc.city !== city) return false
    }
    if (params.filters.wardCode !== 'all' && inc.wardCode !== params.filters.wardCode) return false
    if (params.filters.organisationId !== 'all' && inc.organisationId !== params.filters.organisationId) return false
    if (params.filters.category !== 'all' && inc.category !== params.filters.category) return false
    if (params.filters.priority !== 'all' && inc.priority !== params.filters.priority) return false
    if (params.filters.status !== 'all' && inc.status !== params.filters.status) return false
    return true
  })
}

export function getWardStatistics(params: {
  wards: MockWardMeta[]
  incidents: IncidentRecord[]
  period: MapFilters['period']
}): WardStatisticRow[] {
  const periodActs = inPeriod(MOCK_FIELD_ACTIVITIES, params.period)
  return params.wards.map((w) => {
    const wardIncs = params.incidents.filter((i) => i.wardCode === w.code)
    const highUnres = wardIncs.filter((i) => i.priority === 'HIGH' && i.status !== 'resolved').length
    const pending = wardIncs.filter((i) => i.status === 'pending_inspection').length
    const resolved = wardIncs.filter((i) => i.status === 'resolved').length
    const verifiedWasteKg = Number(
      periodActs
        .filter((f) => f.wardCode === w.code && f.verified)
        .reduce((s, f) => s + f.wasteHandledKg, 0)
        .toFixed(1)
    )
    const coverageStatus: WardCoverageStatus =
      w.baseCoverageStatus === 'insufficient_data'
        ? 'insufficient_data'
        : wardIncs.length === 0
          ? 'no_reports'
          : 'sufficient'
    return {
      wardCode: w.code,
      wardName: w.name,
      city: w.city,
      state: w.state,
      coverageStatus,
      totalIncidents: wardIncs.length,
      highPriorityUnresolved: highUnres,
      pendingInspections: pending,
      resolvedIncidents: resolved,
      verifiedWasteKg,
      resolutionRatePct: wardIncs.length > 0 ? Math.round((resolved / wardIncs.length) * 100) : 0,
    }
  })
}

export function getOrganisationPerformanceRows(period: MapFilters['period']): OrganisationPerformanceRow[] {
  const periodActs = inPeriod(MOCK_FIELD_ACTIVITIES, period)
  const { startIso, endIso } = getPeriodBounds(period)
  const periodIncs = MOCK_INCIDENTS.filter((i) => i.date >= startIso && i.date <= endIso)

  return MOCK_ORGANISATIONS.map((org) => {
    const incs = periodIncs.filter((i) => i.organisationId === org.id)
    const resolved = incs.filter((i) => i.status === 'resolved').length
    const pending = incs.filter((i) => i.status !== 'resolved').length
    const inspected = incs.filter((i) => i.status !== 'pending_inspection').length
    const acts = periodActs.filter((a) => a.organisationId === org.id && a.verified)
    const wasteKg = Number(acts.reduce((s, a) => s + a.wasteHandledKg, 0).toFixed(1))

    return {
      organisationId: org.id,
      name: org.name,
      orgType: org.orgType,
      city: org.city,
      state: org.state,
      reportsReceived: incs.reduce((s, i) => s + i.reportCount, 0),
      casesResolved: resolved,
      pendingCases: pending,
      resolutionRatePct: incs.length > 0 ? Math.round((resolved / incs.length) * 100) : 0,
      verifiedFieldActivities: acts.length,
      verifiedWasteKg: wasteKg,
      inspectionCompletionRatePct: incs.length > 0 ? Math.round((inspected / incs.length) * 100) : 0,
    }
  })
}

export function getTeamPerformanceRows(orgType: 'NGO' | 'MUNICIPAL_AUTHORITY'): TeamPerformanceRow[] {
  const matchedOrg =
    MOCK_ORGANISATIONS.find((o) => o.orgType === orgType) || MOCK_ORGANISATIONS[0]
  return MOCK_TEAM_PERFORMANCE[matchedOrg.id] || []
}

export function getPlatformOperationalAnalytics(period: MapFilters['period']) {
  const { startIso, endIso } = getPeriodBounds(period)
  const incs = MOCK_INCIDENTS.filter((i) => i.date >= startIso && i.date <= endIso)
  const acts = inPeriod(MOCK_FIELD_ACTIVITIES, period)
  const reps = inPeriod(MOCK_REPORTS, period)

  // Priority distribution
  const priorityDist = [
    { name: 'High', value: incs.filter((i) => i.priority === 'HIGH').length, fill: '#B42318' },
    { name: 'Medium', value: incs.filter((i) => i.priority === 'MEDIUM').length, fill: '#B54708' },
    { name: 'Low', value: incs.filter((i) => i.priority === 'LOW').length, fill: '#216E39' },
  ]

  // Unresolved trend by month
  const monthBuckets = new Map<string, { month: string; unresolved: number; resolved: number }>()
  for (const inc of incs) {
    const m = inc.date.slice(0, 7)
    const row = monthBuckets.get(m) || { month: m, unresolved: 0, resolved: 0 }
    if (inc.status === 'resolved') row.resolved += 1
    else row.unresolved += 1
    monthBuckets.set(m, row)
  }
  const unresolvedTrend = Array.from(monthBuckets.values()).sort((a, b) => a.month.localeCompare(b.month))

  // Geographical participation distribution
  const geoDist = getFilterOptions().stateCities.map(({ value, label }) => {
    const [state, city] = value.split('::')
    return {
      region: label,
      reporting: reps.filter((r) => r.state === state && r.city === city).length,
      fieldWork: acts.filter((a) => a.state === state && a.city === city).length,
    }
  })

  return {
    registeredCitizens: MOCK_REGISTERED_PARTICIPANTS,
    activeContributors: MOCK_ACTIVE_CONTRIBUTORS,
    reportingContributions: reps.length,
    fieldWorkContributions: acts.length,
    priorityDist,
    unresolvedTrend,
    geoDist,
  }
}

export function getAiReviewQueuePreview(): AiRecommendationRecord[] {
  return MOCK_AI_REVIEW_QUEUE
}
