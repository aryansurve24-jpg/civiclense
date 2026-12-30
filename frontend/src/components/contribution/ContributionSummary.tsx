export interface ContributionSummaryProps {
  totalContributions: number
  dateRangeLabel: string
}

export default function ContributionSummary({
  totalContributions,
  dateRangeLabel,
}: ContributionSummaryProps) {
  return (
    <div className="gh-stat-block gh-stat-total">
      <div className="gh-stat-label">1 year total</div>
      <div className="gh-stat-value-row">
        <span className="gh-stat-number">{totalContributions.toLocaleString()}</span>
        <span className="gh-stat-unit">contributions</span>
      </div>
      <div className="gh-stat-date">{dateRangeLabel}</div>
    </div>
  )
}
