import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { ApiIssueDistributionItem } from '../../services/overviewApi'

const CATEGORY_COLORS: Record<string, string> = {
  'Waste and sanitation': '#1F6F3B',
  Drainage: '#239A3B',
  'Roads and walkability': '#4E8A5E',
  Streetlights: '#7BC96F',
}

export interface IssueDistributionChartProps {
  items: ApiIssueDistributionItem[]
  /** Selects which backend count/percentage pair to chart (defaults to incidents). */
  metric?: 'incidents' | 'candidates'
  title?: string
  subtitle?: string
  compact?: boolean
}

/**
 * Reusable Recharts bar chart backed strictly by the API `issue_distribution` payload.
 * Performs ZERO independent category counting or percentage calculation on the frontend.
 */
export default function IssueDistributionChart({
  items,
  metric = 'incidents',
  title = 'Issue-Category Distribution',
  subtitle,
  compact = false,
}: IssueDistributionChartProps) {
  const isCandidates = metric === 'candidates'
  const total = items.reduce((acc, item) => acc + (isCandidates ? item.candidates : item.incidents), 0)
  const chartHeight = compact ? 190 : 240

  const chartData = items.map((item) => {
    const count = isCandidates ? item.candidates : item.incidents
    const pct = isCandidates ? item.candidate_percentage : item.incident_percentage
    return {
      category: item.category,
      count,
      percentage: pct,
      barLabel: count > 0 ? `${count} (${pct}%)` : '0',
      high_priority: item.high_priority,
      pending_inspections: item.pending_inspections,
      color: CATEGORY_COLORS[item.category] || '#216E39',
    }
  })

  const body =
    items.length === 0 || total === 0 ? (
      <div className="issue-empty-state" role="status">
        <strong>No {isCandidates ? 'detected candidates' : 'incidents'} in the current scope</strong>
        <span>All four categories currently have 0 matching records for the active filters.</span>
      </div>
    ) : (
      <div className="chart-wrap">
        <ResponsiveContainer width="100%" height={chartHeight}>
          <BarChart
            data={chartData}
            layout="vertical"
            margin={{ top: 4, right: 64, left: 8, bottom: 4 }}
          >
            <CartesianGrid strokeDasharray="3 3" stroke="#E5E8EC" horizontal={false} />
            <XAxis
              type="number"
              allowDecimals={false}
              tick={{ fontSize: 11, fill: '#57606A' }}
            />
            <YAxis
              type="category"
              dataKey="category"
              width={compact ? 128 : 148}
              tick={{ fontSize: 11, fill: '#24292F' }}
            />
            <Tooltip
              formatter={(value: number, _name: string, props: { payload?: { percentage: number; high_priority: number; pending_inspections: number } }) => {
                const p = props.payload
                const pctText = p ? ` (${p.percentage}%)` : ''
                return [`${value}${pctText}`, isCandidates ? 'Candidates' : 'Incidents']
              }}
              labelFormatter={(label: string) => label}
              contentStyle={{
                borderRadius: 6,
                border: '1px solid #D0D7DE',
                fontSize: 12,
                color: '#24292F',
              }}
            />
            <Bar
              dataKey="count"
              radius={[0, 4, 4, 0]}
              barSize={compact ? 18 : 22}
              isAnimationActive={false}
            >
              {chartData.map((entry) => (
                <Cell key={entry.category} fill={entry.color} />
              ))}
              <LabelList
                dataKey="barLabel"
                position="right"
                style={{ fontSize: 11, fill: '#24292F', fontWeight: 600 }}
              />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    )

  if (compact) {
    return (
      <div className="issue-compact-wrap" aria-label={title}>
        <div className="issue-compact-head">
          <span>{title}</span>
          <small>{total} total {isCandidates ? 'candidates' : 'incidents'}</small>
        </div>
        {body}
      </div>
    )
  }

  return (
    <section className="panel" aria-label={title}>
      <div className="panel-heading">
        <div>
          <h2>{title}</h2>
          <p>
            {subtitle ||
              `Distribution across all four civic issue categories using backend counts and shares (${total} total ${isCandidates ? 'candidates' : 'incidents'}).`}
          </p>
        </div>
        <span className="status-pill status-active">
          {total} {isCandidates ? 'candidates' : 'incidents'}
        </span>
      </div>
      {body}
      {total > 0 && (
        <div className="issue-breakdown-strip" role="region" aria-label="Category breakdown summary">
          {items.map((item) => {
            const count = isCandidates ? item.candidates : item.incidents
            const pct = isCandidates ? item.candidate_percentage : item.incident_percentage
            return (
              <div className="issue-breakdown-chip" key={item.category}>
                <span className="issue-dot" style={{ background: CATEGORY_COLORS[item.category] || '#216E39' }} />
                <b>{item.category}</b>
                <span>{count} ({pct}%) · {item.pending_inspections} pending</span>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
