import { useMemo, useState } from 'react'

export interface HeatmapDayItem {
  date: string
  label: string
  shortLabel: string
  month: number
  dayOfWeek: number
  count: number
  level: 0 | 1 | 2 | 3 | 4
  wasteKg: number
  category: string
  reportsSubmitted?: number
  reportsVerified?: number
  fieldActivitiesCompleted?: number
  verifiedWasteKg?: number
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WEEKDAY_LABELS: Array<{ row: number; label: string }> = [
  { row: 1, label: 'Mon' },
  { row: 3, label: 'Wed' },
  { row: 5, label: 'Fri' },
]

export interface ContributionHeatmapProps<T extends HeatmapDayItem = HeatmapDayItem> {
  days: T[]
  selectedDate: string | null
  onSelectDay: (day: T) => void
  methodologyNote?: string
}

interface HoveredInfo<T extends HeatmapDayItem> {
  day: T
  left: number
  top: number
}

export default function ContributionHeatmap<T extends HeatmapDayItem = HeatmapDayItem>({
  days,
  selectedDate,
  onSelectDay,
  methodologyNote,
}: ContributionHeatmapProps<T>) {
  const [expanded, setExpanded] = useState(true)
  const [showMethod, setShowMethod] = useState(false)
  const [hovered, setHovered] = useState<HoveredInfo<T> | null>(null)

  const { weeks, monthHeaders } = useMemo(() => {
    const cols: Array<Array<T | null>> = []
    if (days.length === 0) return { weeks: cols, monthHeaders: [] as Array<{ col: number; label: string }> }

    let currentCol: Array<T | null> = Array(7).fill(null)
    for (const day of days) {
      if (day.dayOfWeek === 0 && currentCol.some((c) => c !== null)) {
        cols.push(currentCol)
        currentCol = Array(7).fill(null)
      }
      currentCol[day.dayOfWeek] = day
    }
    if (currentCol.some((c) => c !== null)) {
      cols.push(currentCol)
    }

    const headers: Array<{ col: number; label: string }> = []
    let lastMonth = -1
    cols.forEach((col, colIdx) => {
      const firstInCol =
        col.find((c): c is T => c !== null && c.date.endsWith('-01')) ||
        col.find((c): c is T => c !== null)
      if (!firstInCol) return
      if (firstInCol.month !== lastMonth) {
        if (colIdx === 0 || firstInCol.date.endsWith('-01') || colIdx - (headers[headers.length - 1]?.col ?? -10) >= 3) {
          headers.push({ col: colIdx, label: MONTHS[firstInCol.month] })
          lastMonth = firstInCol.month
        }
      }
    })

    return { weeks: cols, monthHeaders: headers }
  }, [days])

  const handleEnter = (e: React.MouseEvent<HTMLButtonElement>, day: T) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const parent = e.currentTarget.closest('.gh-heatmap-section')?.getBoundingClientRect()
    if (!parent) return
    setHovered({
      day,
      left: rect.left - parent.left + rect.width / 2,
      top: rect.top - parent.top - 8,
    })
  }

  const formatTooltipBody = (day: T) => {
    if (day.reportsSubmitted !== undefined || day.fieldActivitiesCompleted !== undefined) {
      const waste = day.verifiedWasteKg ?? day.wasteKg
      return `${day.reportsSubmitted ?? 0} reports · ${day.fieldActivitiesCompleted ?? 0} field activities · ${waste.toFixed(1)} kg verified waste`
    }
    return `${day.wasteKg.toFixed(1)} kg managed · ${day.category}`
  }

  return (
    <div className="gh-heatmap-section">
      <div className="gh-chart-toggle-row">
        <button
          type="button"
          className="gh-chart-toggle"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
        >
          {expanded ? 'Hide normal chart ▴' : 'Show normal chart ▾'}
        </button>
      </div>

      {expanded && (
        <div className="gh-calendar-scroll">
          <div className="gh-calendar-inner" style={{ '--gh-cols': weeks.length } as React.CSSProperties}>
            <div className="gh-calendar-months">
              <span className="gh-weekday-spacer" aria-hidden="true" />
              <div className="gh-months-grid">
                {monthHeaders.map((m) => (
                  <span
                    key={`${m.label}-${m.col}`}
                    className="gh-month-label"
                    style={{ gridColumn: `${m.col + 1} / span 4` }}
                  >
                    {m.label}
                  </span>
                ))}
              </div>
            </div>

            <div className="gh-calendar-body">
              <div className="gh-weekdays" aria-hidden="true">
                {Array.from({ length: 7 }, (_, r) => {
                  const found = WEEKDAY_LABELS.find((w) => w.row === r)
                  return <span key={r}>{found ? found.label : ''}</span>
                })}
              </div>

              <div
                className="gh-cells-grid"
                role="grid"
                aria-label="Contribution activity calendar"
                onMouseLeave={() => setHovered(null)}
              >
                {weeks.map((col, colIdx) => (
                  <div className="gh-week-col" role="row" key={colIdx}>
                    {col.map((day, rowIdx) =>
                      day ? (
                        <button
                          key={day.date}
                          type="button"
                          role="gridcell"
                          className={`gh-cell gh-level-${day.level} ${selectedDate === day.date ? 'selected' : ''}`}
                          aria-label={`${day.label}: ${day.count} contributions, ${formatTooltipBody(day)}`}
                          aria-pressed={selectedDate === day.date}
                          onMouseEnter={(e) => handleEnter(e, day)}
                          onFocus={(e) => {
                            const rect = e.currentTarget.getBoundingClientRect()
                            const parent = e.currentTarget.closest('.gh-heatmap-section')?.getBoundingClientRect()
                            if (parent) {
                              setHovered({
                                day,
                                left: rect.left - parent.left + rect.width / 2,
                                top: rect.top - parent.top - 8,
                              })
                            }
                          }}
                          onBlur={() => setHovered(null)}
                          onClick={() => onSelectDay(day)}
                        />
                      ) : (
                        <span className="gh-cell gh-cell-empty" key={`empty-${colIdx}-${rowIdx}`} aria-hidden="true" />
                      )
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {hovered && (
        <div
          className="gh-tooltip"
          role="tooltip"
          style={{ left: `${hovered.left}px`, top: `${hovered.top}px` }}
        >
          <strong>
            {hovered.day.count} {hovered.day.count === 1 ? 'contribution' : 'contributions'} on {hovered.day.label}
          </strong>
          <span>{formatTooltipBody(hovered.day)}</span>
        </div>
      )}

      <div className="gh-heatmap-footer">
        <div className="gh-method-wrap">
          <button
            type="button"
            className="gh-link-btn"
            onClick={() => setShowMethod((v) => !v)}
            aria-expanded={showMethod}
          >
            Learn how we count contributions.
          </button>
          {showMethod && (
            <div className="gh-method-note">
              {methodologyNote ||
                'Total contributions = valid reports submitted + completed field activities. Physical waste handled (kg) and 3D truck fill strictly reflect verified field-work records only (never report counts or double-counted linked cleanups).'}
            </div>
          )}
        </div>

        <div className="gh-legend" aria-label="Contribution intensity legend">
          <span>Less</span>
          <i className="gh-legend-cell gh-level-0" />
          <i className="gh-legend-cell gh-level-1" />
          <i className="gh-legend-cell gh-level-2" />
          <i className="gh-legend-cell gh-level-3" />
          <i className="gh-legend-cell gh-level-4" />
          <span>More</span>
        </div>
      </div>
    </div>
  )
}
