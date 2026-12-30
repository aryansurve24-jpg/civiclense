export type ContributionLevel = 0 | 1 | 2 | 3 | 4

export type ContributionCategory =
  | 'Household Waste'
  | 'Recycling Drop-off'
  | 'Organic Composting'
  | 'Segregated Collection'
  | 'No activity'

export interface ContributionDay {
  /** ISO date string YYYY-MM-DD */
  date: string
  /** Display date e.g. "Mar 27, 2026" */
  label: string
  /** Short date e.g. "Mar 27" */
  shortLabel: string
  /** Month index 0-11 */
  month: number
  /** Weekday index 0=Sun..6=Sat */
  dayOfWeek: number
  /** Recorded synthetic contribution count */
  count: number
  /** Intensity bucket 0-4 */
  level: ContributionLevel
  /** Synthetic waste responsibly managed (kg) */
  wasteKg: number
  /** Contribution category label */
  category: ContributionCategory
}

export interface ContributionStats {
  totalContributions: number
  dateRangeLabel: string
  busiestDay: ContributionDay
  longestStreak: {
    days: number
    startLabel: string
    endLabel: string
  }
  currentStreak: {
    days: number
    startLabel: string
    endLabel: string
  }
}

export const DAILY_BENCHMARK_KG = 24.0

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const CATEGORIES: Exclude<ContributionCategory, 'No activity'>[] = [
  'Household Waste',
  'Recycling Drop-off',
  'Organic Composting',
  'Segregated Collection',
]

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

function formatIso(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function formatShort(d: Date): string {
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`
}

function formatLong(d: Date): string {
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`
}

function levelFromCount(count: number): ContributionLevel {
  if (count <= 0) return 0
  if (count <= 4) return 1
  if (count <= 9) return 2
  if (count <= 16) return 3
  return 4
}

/**
 * Generates a deterministic 364-day (52-week) synthetic demo contribution history
 * ending on Sunday, Dec 27, 2026:
 *  - Exact total: 1,516 contributions
 *  - Busiest day: Mar 27, 2026 (53 contributions)
 *  - Longest streak: Feb 1 – Feb 16, 2026 (16 days)
 *  - Current streak: Dec 27 – Dec 27, 2026 (1 day)
 */
export function buildSyntheticContributions(): ContributionDay[] {
  const end = new Date(2026, 11, 27) // Dec 27, 2026 (Sunday)
  const totalDays = 364
  const start = new Date(end)
  start.setDate(end.getDate() - (totalDays - 1)) // Dec 29, 2025 (Monday)

  const rand = seededRandom(20261227)
  const days: ContributionDay[] = []

  // First pass: generate organic pattern preserving exact streak/peak constraints
  for (let i = 0; i < totalDays; i++) {
    const d = new Date(start)
    d.setDate(start.getDate() + i)
    const iso = formatIso(d)

    const inLongestStreak = iso >= '2026-02-01' && iso <= '2026-02-16'
    const beforeLongestStreak = iso === '2026-01-31'
    const afterLongestStreak = iso === '2026-02-17'
    const isBusiest = iso === '2026-03-27'
    const isCurrentDay = iso === '2026-12-27'
    const isDayBeforeCurrent = iso === '2026-12-26'

    let count = 0
    if (isBusiest) {
      count = 53
    } else if (isCurrentDay) {
      count = 12
    } else if (isDayBeforeCurrent || beforeLongestStreak || afterLongestStreak) {
      count = 0
    } else if (inLongestStreak) {
      count = 4 + Math.floor(rand() * 14) // 4..17
    } else {
      // Create realistic gaps so no accidental streak exceeds 16 days
      const active = rand() > 0.34
      if (active) {
        const r = rand()
        if (r < 0.45) count = 1 + Math.floor(rand() * 4)
        else if (r < 0.78) count = 5 + Math.floor(rand() * 5)
        else if (r < 0.94) count = 10 + Math.floor(rand() * 7)
        else count = 17 + Math.floor(rand() * 12)
      }
    }

    const category: ContributionCategory =
      count === 0 ? 'No activity' : CATEGORIES[Math.floor(rand() * CATEGORIES.length)]

    days.push({
      date: iso,
      label: formatLong(d),
      shortLabel: formatShort(d),
      month: d.getMonth(),
      dayOfWeek: d.getDay(),
      count,
      level: 0,
      wasteKg: 0,
      category,
    })
  }

  // Break any accidental non-target streak >= 15 days
  let run = 0
  for (let i = 0; i < days.length; i++) {
    const iso = days[i].date
    const locked =
      (iso >= '2026-02-01' && iso <= '2026-02-16') ||
      iso === '2026-03-27' ||
      iso === '2026-12-27'
    if (days[i].count > 0) {
      run++
      if (run >= 12 && !locked) {
        days[i].count = 0
        days[i].category = 'No activity'
        run = 0
      }
    } else {
      run = 0
    }
  }

  // Adjust non-locked active days so the exact total equals 1,516 without changing streaks or max (53)
  const targetTotal = 1516
  let currentTotal = days.reduce((acc, day) => acc + day.count, 0)
  const adjustable = days.filter((d) => {
    const iso = d.date
    return (
      d.count > 0 &&
      iso !== '2026-03-27' &&
      iso !== '2026-12-27' &&
      !(iso >= '2026-02-01' && iso <= '2026-02-16')
    )
  })

  let guard = 0
  while (currentTotal !== targetTotal && guard < 20000) {
    const d = adjustable[guard % adjustable.length]
    guard++
    if (currentTotal < targetTotal && d.count < 32) {
      d.count += 1
      currentTotal += 1
    } else if (currentTotal > targetTotal && d.count > 1) {
      d.count -= 1
      currentTotal -= 1
    }
  }

  // Finalize levels and synthetic waste kg (scaled cleanly to daily benchmark max 24.0 kg)
  for (const day of days) {
    day.level = levelFromCount(day.count)
    if (day.count === 0) {
      day.wasteKg = 0
      day.category = 'No activity'
    } else {
      const scaled = (day.count / 53) * DAILY_BENCHMARK_KG
      day.wasteKg = Math.min(DAILY_BENCHMARK_KG, Math.max(0.6, Number(scaled.toFixed(1))))
    }
  }

  return days
}

export function computeContributionStats(days: ContributionDay[]): ContributionStats {
  const totalContributions = days.reduce((sum, d) => sum + d.count, 0)

  let busiestDay = days[0]
  for (const d of days) {
    if (d.count > busiestDay.count) busiestDay = d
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
  let curEnd = days.length - 1
  let curStart = days.length - 1
  for (let i = days.length - 1; i >= 0; i--) {
    if (days[i].count > 0) {
      curLen++
      curStart = i
    } else {
      break
    }
  }

  const first = days[0]
  const last = days[days.length - 1]

  return {
    totalContributions,
    dateRangeLabel: `${first.label} – ${last.label}`,
    busiestDay,
    longestStreak: {
      days: bestLen,
      startLabel: days[bestStart]?.shortLabel ?? '',
      endLabel: days[bestEnd]?.shortLabel ?? '',
    },
    currentStreak: {
      days: curLen,
      startLabel: days[curStart]?.shortLabel ?? '',
      endLabel: days[curEnd]?.shortLabel ?? '',
    },
  }
}

export const SYNTHETIC_CONTRIBUTIONS = buildSyntheticContributions()
export const SYNTHETIC_CONTRIBUTION_STATS = computeContributionStats(SYNTHETIC_CONTRIBUTIONS)
