export interface BusiestDayProps {
  count: number
  dateLabel: string
}

export default function BusiestDay({ count, dateLabel }: BusiestDayProps) {
  return (
    <div className="gh-stat-block gh-stat-busiest">
      <div className="gh-stat-label">Busiest day</div>
      <div className="gh-stat-inline">
        <span className="gh-stat-number gh-stat-number-md">{count.toLocaleString()}</span>
        <span className="gh-stat-meta">
          <span className="gh-stat-unit">contributions</span>
          <span className="gh-stat-date">{dateLabel}</span>
        </span>
      </div>
    </div>
  )
}
