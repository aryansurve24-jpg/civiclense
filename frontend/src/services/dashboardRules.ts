import type {
  ContributionFilter,
  ContributionPanelData,
  DashboardContributionDay,
  DatePeriod,
  FieldActivityRecord,
  ReportRecord,
} from '../types/dashboard'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function formatShortDate(date: Date): string {
  return `${MONTHS[date.getMonth()]} ${date.getDate()}`
}

export function formatLongDate(date: Date): string {
  return `${MONTHS[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`
}

export function formatIsoDate(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d)
}

/**
 * Truck fill must strictly represent verified physical waste handled (kg),
 * NEVER report counts. Clamped between 0 and 100.
 */
export function calculateFillPercentage(verifiedWasteKg: number, referenceCapacityKg: number): number {
  if (!Number.isFinite(verifiedWasteKg) || verifiedWasteKg <= 0) return 0
  if (!Number.isFinite(referenceCapacityKg) || referenceCapacityKg <= 0) return 0
  return Math.max(0, Math.min(100, Math.round((verifiedWasteKg / referenceCapacityKg) * 100)))
}

/**
 * Counts unique waste-related incidents across report submissions.
 * Multiple reports referencing the same incidentId count as exactly ONE case.
 */
export function countUniqueIncidents(reports: ReportRecord[]): number {
  const ids = new Set<string>()
  for (const r of reports) {
    ids.add(r.incidentId)
  }
  return ids.size
}

export function countHighPriorityUnresolvedIncidents(reports: ReportRecord[]): number {
  const ids = new Set<string>()
  for (const r of reports) {
    if (r.highPriorityUnresolved) ids.add(r.incidentId)
  }
  return ids.size
}

export function countPendingInspectionIncidents(reports: ReportRecord[]): number {
  const ids = new Set<string>()
  for (const r of reports) {
    if (r.pendingInspection) ids.add(r.incidentId)
  }
  return ids.size
}

export function getPeriodBounds(period: DatePeriod, endIso = '2026-12-27'): { startIso: string; endIso: string; dayCount: number } {
  const end = parseIsoDate(endIso)
  const dayCount = period === 'last_30_days' ? 30 : period === 'last_90_days' ? 90 : 364
  const start = new Date(end)
  start.setDate(end.getDate() - (dayCount - 1))
  return { startIso: formatIsoDate(start), endIso, dayCount }
}

export function computeIntensityLevel(count: number, maxCount: number): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0) return 0
  if (maxCount <= 1) return 4
  const ratio = count / maxCount
  if (ratio <= 0.25) return 1
  if (ratio <= 0.5) return 2
  if (ratio <= 0.75) return 3
  return 4
}

/**
 * Aggregates separate report and field-work records into a single coherent contribution summary:
 * - Total contributions = reports submitted + completed field activities (filtered by `filter`)
 * - Physical waste handled (kg) = sum of VERIFIED field-work records ONLY (never reports!)
 * - Active streak day = at least 1 valid contribution under the active filter
 * - Busiest day = max valid contribution count under the active filter
 */
export function buildContributionPanelData(params: {
  reports: ReportRecord[]
  fieldActivities: FieldActivityRecord[]
  period: DatePeriod
  contributionType: ContributionFilter
  referenceCapacityKg: number
  dailyReferenceCapacityKg: number
  endIso?: string
}): ContributionPanelData {
  const {
    reports,
    fieldActivities,
    period,
    contributionType,
    referenceCapacityKg,
    dailyReferenceCapacityKg,
    endIso = '2026-12-27',
  } = params

  const { startIso, dayCount } = getPeriodBounds(period, endIso)
  const start = parseIsoDate(startIso)

  const bucket = new Map<
    string,
    { reportsSubmitted: number; reportsVerified: number; fieldActivitiesCompleted: number; verifiedWasteKg: number }
  >()

  for (let i = 0; i < dayCount; i++) {
    const d = new Date(start)
    d.setDate(start.getDate() + i)
    bucket.set(formatIsoDate(d), {
      reportsSubmitted: 0,
      reportsVerified: 0,
      fieldActivitiesCompleted: 0,
      verifiedWasteKg: 0,
    })
  }

  for (const r of reports) {
    if (r.date < startIso || r.date > endIso) continue
    const b = bucket.get(r.date)
    if (!b) continue
    b.reportsSubmitted += 1
    if (r.verified) b.reportsVerified += 1
  }

  for (const f of fieldActivities) {
    if (f.date < startIso || f.date > endIso) continue
    const b = bucket.get(f.date)
    if (!b) continue
    b.fieldActivitiesCompleted += 1
    // Physical waste only counts VERIFIED field-work records (never reports, never double-counted)
    if (f.verified) {
      b.verifiedWasteKg += f.wasteHandledKg
    }
  }

  let maxCount = 0
  let reportsSubmittedTotal = 0
  let reportsVerifiedTotal = 0
  let fieldCompletedTotal = 0
  let verifiedWasteTotal = 0

  const rawDays: Array<{ iso: string; date: Date; data: typeof bucket extends Map<string, infer V> ? V : never; count: number }> = []

  for (let i = 0; i < dayCount; i++) {
    const d = new Date(start)
    d.setDate(start.getDate() + i)
    const iso = formatIsoDate(d)
    const data = bucket.get(iso)!

    reportsSubmittedTotal += data.reportsSubmitted
    reportsVerifiedTotal += data.reportsVerified
    fieldCompletedTotal += data.fieldActivitiesCompleted
    verifiedWasteTotal += data.verifiedWasteKg

    const count =
      contributionType === 'reporting'
        ? data.reportsSubmitted
        : contributionType === 'field_work'
          ? data.fieldActivitiesCompleted
          : data.reportsSubmitted + data.fieldActivitiesCompleted

    if (count > maxCount) maxCount = count
    rawDays.push({ iso, date: d, data, count })
  }

  const days: DashboardContributionDay[] = rawDays.map(({ iso, date, data, count }) => {
    const wasteRounded = Number(data.verifiedWasteKg.toFixed(1))
    let category = 'No activity'
    if (data.reportsSubmitted > 0 && data.fieldActivitiesCompleted > 0) {
      category = 'Reporting & field-work'
    } else if (data.fieldActivitiesCompleted > 0) {
      category = 'Field-work'
    } else if (data.reportsSubmitted > 0) {
      category = 'Reporting'
    }
    return {
      date: iso,
      label: formatLongDate(date),
      shortLabel: formatShortDate(date),
      month: date.getMonth(),
      dayOfWeek: date.getDay(),
      reportsSubmitted: data.reportsSubmitted,
      reportsVerified: data.reportsVerified,
      fieldActivitiesCompleted: data.fieldActivitiesCompleted,
      verifiedWasteKg: wasteRounded,
      wasteKg: wasteRounded,
      count,
      level: computeIntensityLevel(count, maxCount),
      category,
    }
  })

  const totalContributions = days.reduce((sum, d) => sum + d.count, 0)

  let busiest = days[0]
  for (const d of days) {
    if (d.count > busiest.count) busiest = d
  }

  let bestLen = 0
  let bestStart = 0
  let bestEnd = 0
  let runLen = 0
  let runStart = 0
  for (let i = 0; i < days.length; i++) {
    if (days[i].count > 0) {
      if (runLen === 0) runStart = i
      runLen++
      if (runLen > bestLen) {
        bestLen = runLen
        bestStart = runStart
        bestEnd = i
      }
    } else {
      runLen = 0
    }
  }

  let curLen = 0
  let curStart = days.length - 1
  const curEnd = days.length - 1
  for (let i = days.length - 1; i >= 0; i--) {
    if (days[i].count > 0) {
      curLen++
      curStart = i
    } else {
      break
    }
  }

  const roundedWasteTotal = Number(verifiedWasteTotal.toFixed(1))

  return {
    totalContributions,
    dateRangeLabel: `${days[0].label} – ${days[days.length - 1].label}`,
    busiestDay: {
      count: busiest.count,
      shortLabel: busiest.count > 0 ? busiest.shortLabel : '—',
      label: busiest.label,
    },
    longestStreak: {
      days: bestLen,
      startLabel: bestLen > 0 ? days[bestStart].shortLabel : '—',
      endLabel: bestLen > 0 ? days[bestEnd].shortLabel : '—',
    },
    currentStreak: {
      days: curLen,
      startLabel: curLen > 0 ? days[curStart].shortLabel : '—',
      endLabel: curLen > 0 ? days[curEnd].shortLabel : '—',
    },
    days,
    reportsSubmitted: reportsSubmittedTotal,
    reportsVerified: reportsVerifiedTotal,
    fieldActivitiesCompleted: fieldCompletedTotal,
    verifiedWasteKg: roundedWasteTotal,
    referenceCapacityKg,
    dailyReferenceCapacityKg,
    fillPercentage: calculateFillPercentage(roundedWasteTotal, referenceCapacityKg),
  }
}
