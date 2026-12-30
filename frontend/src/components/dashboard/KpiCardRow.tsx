import { Activity, AlertTriangle, ClipboardCheck, Users } from 'lucide-react'
import type { KpiMetric } from '../../types/dashboard'

const TONE_ICONS = {
  green: Activity,
  amber: AlertTriangle,
  blue: ClipboardCheck,
  violet: Users,
}

export interface KpiCardRowProps {
  items: KpiMetric[]
}

export default function KpiCardRow({ items }: KpiCardRowProps) {
  if (!items.length) return null
  return (
    <div className="stats-row" role="region" aria-label="Key overview metrics">
      {items.map((kpi) => {
        const tone = kpi.tone || 'green'
        const Icon = TONE_ICONS[tone]
        return (
          <div className="stat-card" key={kpi.id}>
            <span className={`stat-icon ${tone}`} aria-hidden="true">
              <Icon size={15} />
            </span>
            <small>{kpi.label}</small>
            <strong>{kpi.value}</strong>
            <em>{kpi.sublabel}</em>
          </div>
        )
      })}
    </div>
  )
}
