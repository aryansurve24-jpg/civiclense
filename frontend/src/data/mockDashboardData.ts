import { formatIsoDate } from '../services/dashboardRules'
import type { AiRecommendationRecord } from '../types/aiReview'
import type {
  FieldActivityRecord,
  IncidentCategory,
  IncidentPriority,
  IncidentRecord,
  IncidentStatus,
  MockOrganisationMeta,
  MockWardMeta,
  ReportRecord,
  TeamPerformanceRow,
} from '../types/dashboard'

/**
 * SYNTHETIC MOCK DATASET (for UI demonstration only — NOT loaded from MongoDB).
 * Coordinates are geographically plausible placeholders around Bengaluru & Pune,
 * NOT real-world incident locations.
 */
export const MOCK_ORGANISATIONS: MockOrganisationMeta[] = [
  {
    id: 'org-green-earth',
    name: 'Green Earth Civic NGO',
    orgType: 'NGO',
    state: 'Karnataka',
    city: 'Bengaluru',
    wardCodes: ['WARD-01', 'WARD-02', 'WARD-07'],
  },
  {
    id: 'org-demo-muni',
    name: 'Demo City Municipal Authority',
    orgType: 'MUNICIPAL_AUTHORITY',
    state: 'Karnataka',
    city: 'Bengaluru',
    wardCodes: ['WARD-01', 'WARD-02', 'WARD-03', 'WARD-04', 'WARD-07'],
  },
  {
    id: 'org-clean-pune',
    name: 'Clean Streets Foundation',
    orgType: 'NGO',
    state: 'Maharashtra',
    city: 'Pune',
    wardCodes: ['WARD-11', 'WARD-12'],
  },
]

export const MOCK_WARDS: MockWardMeta[] = [
  {
    code: 'WARD-01',
    name: 'Central Market Ward',
    city: 'Bengaluru',
    state: 'Karnataka',
    underReporting: false,
    baseCoverageStatus: 'sufficient',
    center: [12.9718, 77.5942],
    boundary: [
      [12.982, 77.582],
      [12.982, 77.606],
      [12.962, 77.606],
      [12.962, 77.582],
    ],
  },
  {
    code: 'WARD-02',
    name: 'North Drainage Ward',
    city: 'Bengaluru',
    state: 'Karnataka',
    underReporting: true,
    baseCoverageStatus: 'insufficient_data',
    center: [13.001, 77.588],
    boundary: [
      [13.012, 77.575],
      [13.012, 77.602],
      [12.990, 77.602],
      [12.990, 77.575],
    ],
  },
  {
    code: 'WARD-03',
    name: 'East Transit Ward',
    city: 'Bengaluru',
    state: 'Karnataka',
    underReporting: true,
    baseCoverageStatus: 'insufficient_data',
    center: [12.976, 77.632],
    boundary: [
      [12.988, 77.618],
      [12.988, 77.646],
      [12.964, 77.646],
      [12.964, 77.618],
    ],
  },
  {
    code: 'WARD-04',
    name: 'South Residential Ward',
    city: 'Bengaluru',
    state: 'Karnataka',
    underReporting: false,
    baseCoverageStatus: 'no_reports',
    center: [12.936, 77.586],
    boundary: [
      [12.948, 77.572],
      [12.948, 77.601],
      [12.924, 77.601],
      [12.924, 77.572],
    ],
  },
  {
    code: 'WARD-07',
    name: 'Demo Ward 07',
    city: 'Bengaluru',
    state: 'Karnataka',
    underReporting: false,
    baseCoverageStatus: 'sufficient',
    center: [12.952, 77.624],
    boundary: [
      [12.961, 77.610],
      [12.961, 77.638],
      [12.942, 77.638],
      [12.942, 77.610],
    ],
  },
  {
    code: 'WARD-11',
    name: 'Shivaji Nagar Ward',
    city: 'Pune',
    state: 'Maharashtra',
    underReporting: true,
    baseCoverageStatus: 'insufficient_data',
    center: [18.5305, 73.8475],
    boundary: [
      [18.542, 73.834],
      [18.542, 73.861],
      [18.519, 73.861],
      [18.519, 73.834],
    ],
  },
  {
    code: 'WARD-12',
    name: 'Kothrud Green Ward',
    city: 'Pune',
    state: 'Maharashtra',
    underReporting: false,
    baseCoverageStatus: 'sufficient',
    center: [18.5074, 73.8077],
    boundary: [
      [18.518, 73.794],
      [18.518, 73.822],
      [18.496, 73.822],
      [18.496, 73.794],
    ],
  },
]

export const MOCK_REGISTERED_PARTICIPANTS = 1284
export const MOCK_ACTIVE_CONTRIBUTORS = 418

function seededRandom(seed: number) {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const ACTIVITY_TYPES: FieldActivityRecord['activityType'][] = [
  'cleanup',
  'collection',
  'segregation',
  'awareness',
]

function generateMockDataset(): { reports: ReportRecord[]; fieldActivities: FieldActivityRecord[] } {
  const rand = seededRandom(20261228)
  const end = new Date(2026, 11, 27)
  const start = new Date(end)
  start.setDate(end.getDate() - 363)

  const reports: ReportRecord[] = []
  const fieldActivities: FieldActivityRecord[] = []
  let repSeq = 1
  let actSeq = 1
  let incSeq = 1

  for (let i = 0; i < 364; i++) {
    const d = new Date(start)
    d.setDate(start.getDate() + i)
    const iso = formatIsoDate(d)

    const isHighlightStreak = iso >= '2026-02-01' && iso <= '2026-02-16'
    const isPeakDay = iso === '2026-03-27'
    const isToday = iso === '2026-12-27'
    const isYesterday = iso === '2026-12-26'

    const active = isHighlightStreak || isPeakDay || isToday || (!isYesterday && rand() > 0.34)
    if (!active) continue

    const reportCount = isPeakDay ? 6 : isToday ? 2 : isHighlightStreak ? 1 + (i % 2) : rand() > 0.55 ? 1 + Math.floor(rand() * 2) : 0
    const actCount = isPeakDay ? 5 : isToday ? 1 : isHighlightStreak ? 1 : rand() > 0.5 ? 1 + Math.floor(rand() * 2) : 0
    const finalReports = reportCount === 0 && actCount === 0 ? 1 : reportCount

    let dayIncidentId = ''
    for (let r = 0; r < finalReports; r++) {
      const wardPool = MOCK_WARDS.filter((w) => w.code !== 'WARD-04') // keep WARD-04 demonstrably no_reports
      const ward = wardPool[Math.floor(rand() * wardPool.length)]
      const org =
        MOCK_ORGANISATIONS.find((o) => o.wardCodes.includes(ward.code) && rand() > 0.4) ||
        MOCK_ORGANISATIONS.find((o) => o.city === ward.city)!

      const reuseIncident = dayIncidentId && rand() < 0.38
      const incidentId = reuseIncident ? dayIncidentId : `INC-${String(incSeq++).padStart(4, '0')}`
      if (!dayIncidentId) dayIncidentId = incidentId

      const verified = rand() > 0.28
      const citizenScopeId = rand() > 0.72 || isHighlightStreak || isPeakDay || isToday ? 'citizen-self' : 'citizen-community'

      reports.push({
        id: `REP-${String(repSeq++).padStart(4, '0')}`,
        date: iso,
        incidentId,
        state: ward.state,
        city: ward.city,
        wardCode: ward.code,
        organisationId: org.id,
        citizenScopeId,
        verified,
        highPriorityUnresolved: !verified && rand() < 0.26,
        pendingInspection: !verified && rand() < 0.45,
      })
    }

    for (let a = 0; a < actCount; a++) {
      const wardPool = MOCK_WARDS.filter((w) => w.code !== 'WARD-04')
      const ward = wardPool[Math.floor(rand() * wardPool.length)]
      const org =
        MOCK_ORGANISATIONS.find((o) => o.wardCodes.includes(ward.code) && rand() > 0.35) ||
        MOCK_ORGANISATIONS.find((o) => o.city === ward.city)!
      const type = ACTIVITY_TYPES[Math.floor(rand() * ACTIVITY_TYPES.length)]
      const verified = rand() > 0.16
      const wasteHandledKg = type === 'awareness' ? 0 : Number((2.2 + rand() * 8.4).toFixed(1))
      const citizenScopeId = rand() > 0.72 || isHighlightStreak || isPeakDay || isToday ? 'citizen-self' : 'citizen-community'

      fieldActivities.push({
        id: `ACT-${String(actSeq++).padStart(4, '0')}`,
        date: iso,
        activityType: type,
        state: ward.state,
        city: ward.city,
        wardCode: ward.code,
        organisationId: org.id,
        citizenScopeId,
        verified,
        wasteHandledKg,
        linkedIncidentId: dayIncidentId && rand() > 0.5 ? dayIncidentId : undefined,
      })
    }
  }

  return { reports, fieldActivities }
}

const INCIDENT_TITLES: Record<IncidentCategory, string[]> = {
  'Waste and sanitation': [
    'Recurring overflow near market lane',
    'Uncollected mixed-waste pile',
    'Missing secondary bin transfer',
    'Sidewalk litter accumulation',
  ],
  Drainage: [
    'Low-lying storm drain blockage',
    'Silted culvert after rainfall',
    'Standing water along service road',
  ],
  'Roads and walkability': [
    'Damaged curb ramp & debris',
    'Footpath obstruction cluster',
    'Pothole cluster near bus bay',
  ],
  Streetlights: [
    'Dark corridor lamp outage',
    'Flickering junction streetlight',
  ],
}

function generateMockIncidents(): IncidentRecord[] {
  const rand = seededRandom(20269911)
  const categories: IncidentCategory[] = [
    'Waste and sanitation',
    'Drainage',
    'Roads and walkability',
    'Streetlights',
  ]
  const statuses: IncidentStatus[] = [
    'pending_inspection',
    'in_progress',
    'verified',
    'resolved',
    'deferred',
  ]
  const teams = ['Field Unit Alpha', 'Rapid Clean Team B', 'Inspection Squad C', 'Ward Volunteer Crew']
  const items: IncidentRecord[] = []
  const end = new Date(2026, 11, 27)

  const activeWards = MOCK_WARDS.filter((w) => w.code !== 'WARD-04') // Keep WARD-04 with 0 reports to demonstrate no_reports vs insufficient_data

  for (let i = 1; i <= 42; i++) {
    const ward = activeWards[i % activeWards.length]
    const orgPool = MOCK_ORGANISATIONS.filter((o) => o.wardCodes.includes(ward.code))
    const org = orgPool[i % orgPool.length] || MOCK_ORGANISATIONS[0]
    const category = categories[Math.floor(rand() * categories.length)]
    const titles = INCIDENT_TITLES[category]
    const title = titles[Math.floor(rand() * titles.length)]

    // Create intentional clusters near ward centers
    const jitterLat = (rand() - 0.5) * 0.013
    const jitterLng = (rand() - 0.5) * 0.016
    const clusterNudge = i % 5 === 0 ? 0.0018 : 0

    const daysAgo = Math.floor(rand() * 240)
    const dt = new Date(end)
    dt.setDate(end.getDate() - daysAgo)

    const issueLikelihood = Number((0.45 + rand() * 0.5).toFixed(2))
    const reportingPropensity = Number((ward.underReporting ? 0.12 + rand() * 0.25 : 0.45 + rand() * 0.4).toFixed(2))
    const severity = 2 + Math.floor(rand() * 6)
    const priorityScore = Number((issueLikelihood * (1 - reportingPropensity) * severity).toFixed(2))
    const priority: IncidentPriority = priorityScore >= 2.2 ? 'HIGH' : priorityScore >= 1.1 ? 'MEDIUM' : 'LOW'
    const confidence = Math.round(ward.underReporting ? 46 + rand() * 24 : 68 + rand() * 28)
    const status = statuses[Math.floor(rand() * statuses.length)]
    const reportCount = 1 + Math.floor(rand() * 4)

    items.push({
      id: `CL-${String(i).padStart(3, '0')}`,
      title,
      category,
      priority,
      priorityScore,
      confidence,
      status,
      date: formatIsoDate(dt),
      state: ward.state,
      city: ward.city,
      wardCode: ward.code,
      organisationId: org.id,
      lat: Number((ward.center[0] + jitterLat + clusterNudge).toFixed(5)),
      lng: Number((ward.center[1] + jitterLng - clusterNudge).toFixed(5)),
      reportCount,
      dataFreshness: daysAgo === 0 ? 'Today' : `${daysAgo} day${daysAgo === 1 ? '' : 's'} ago`,
      evidenceSummary: `${reportCount} merged citizen report${reportCount === 1 ? '' : 's'} · Reporting gap ${(1 - reportingPropensity).toFixed(2)} · OSM layer checked`,
      assignedTeam: teams[i % teams.length],
    })
  }

  return items
}

export const MOCK_TEAM_PERFORMANCE: Record<string, TeamPerformanceRow[]> = {
  'org-green-earth': [
    { id: 'tm-1', teamName: 'Segregation Squad East', role: 'FIELD_OFFICER', assignedWards: ['WARD-01', 'WARD-07'], completedInspections: 38, pendingInspections: 6, verifiedWasteKg: 214.5, status: 'ACTIVE' },
    { id: 'tm-2', teamName: 'Civic Inspectors North', role: 'INSPECTOR', assignedWards: ['WARD-02'], completedInspections: 19, pendingInspections: 9, verifiedWasteKg: 62.0, status: 'ACTIVE' },
    { id: 'tm-3', teamName: 'Volunteer Cleanup Crew', role: 'ANALYST', assignedWards: ['WARD-07'], completedInspections: 14, pendingInspections: 2, verifiedWasteKg: 98.4, status: 'AVAILABLE' },
  ],
  'org-demo-muni': [
    { id: 'tm-4', teamName: 'Zone 1 Sanitation Unit', role: 'FIELD_OFFICER', assignedWards: ['WARD-01', 'WARD-03'], completedInspections: 61, pendingInspections: 11, verifiedWasteKg: 486.2, status: 'ACTIVE' },
    { id: 'tm-5', teamName: 'Drainage Audit Team', role: 'INSPECTOR', assignedWards: ['WARD-02', 'WARD-04'], completedInspections: 42, pendingInspections: 8, verifiedWasteKg: 148.0, status: 'ACTIVE' },
    { id: 'tm-6', teamName: 'Ward 07 Verification Cell', role: 'INSPECTOR', assignedWards: ['WARD-07'], completedInspections: 27, pendingInspections: 4, verifiedWasteKg: 112.6, status: 'AVAILABLE' },
  ],
  'org-clean-pune': [
    { id: 'tm-7', teamName: 'Shivaji Nagar Crew', role: 'FIELD_OFFICER', assignedWards: ['WARD-11'], completedInspections: 29, pendingInspections: 7, verifiedWasteKg: 176.8, status: 'ACTIVE' },
    { id: 'tm-8', teamName: 'Kothrud Compost Unit', role: 'INSPECTOR', assignedWards: ['WARD-12'], completedInspections: 34, pendingInspections: 3, verifiedWasteKg: 205.4, status: 'ACTIVE' },
  ],
}

export const MOCK_AI_REVIEW_QUEUE: AiRecommendationRecord[] = [
  {
    id: 'AIR-001',
    createdAt: '2026-12-27T11:20:00Z',
    recommendationType: 'coverage_gap_flag',
    title: 'Prioritise baseline inspection audit in North Drainage Ward (WARD-02)',
    rationale: 'Low digital reporting volume coincides with repeated historical drainage flags. Recommend human field audit before classifying risk.',
    supportingEvidence: [
      { id: 'ev-1', sourceType: 'coverage_audit', summary: 'Insufficient digital reporting coverage relative to road/drain density', freshness: '2 days ago' },
      { id: 'ev-2', sourceType: 'openstreetmap', summary: 'High culvert segment density mapped in WARD-02', freshness: '14 days ago' },
    ],
    priorityScore: 3.18,
    confidenceScore: 61,
    scope: { state: 'Karnataka', city: 'Bengaluru', wardCode: 'WARD-02', organisationId: 'org-demo-muni' },
    reviewStatus: 'pending_human_review',
  },
  {
    id: 'AIR-002',
    createdAt: '2026-12-26T16:40:00Z',
    recommendationType: 'inspection_priority',
    title: 'Schedule verification sweep for East Transit Ward cluster',
    rationale: 'Three unverified candidate reports within 250 m indicate a potential transfer-point overflow.',
    supportingEvidence: [
      { id: 'ev-3', sourceType: 'citizen_report', summary: '3 merged reports referencing waste overflow', freshness: '1 day ago' },
    ],
    priorityScore: 2.74,
    confidenceScore: 74,
    scope: { state: 'Karnataka', city: 'Bengaluru', wardCode: 'WARD-03', organisationId: 'org-demo-muni' },
    reviewStatus: 'pending_human_review',
  },
]

const DATASET = generateMockDataset()
export const MOCK_REPORTS: ReportRecord[] = DATASET.reports
export const MOCK_FIELD_ACTIVITIES: FieldActivityRecord[] = DATASET.fieldActivities
export const MOCK_INCIDENTS: IncidentRecord[] = generateMockIncidents()
