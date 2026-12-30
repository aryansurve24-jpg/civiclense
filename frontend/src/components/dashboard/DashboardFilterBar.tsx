import type { ContributionFilter, DashboardFilters, DatePeriod } from '../../types/dashboard'

interface SelectOption {
  value: string
  label: string
}

export interface DashboardFilterBarProps {
  filters: DashboardFilters
  onChange: (next: DashboardFilters) => void
  stateCityOptions?: SelectOption[]
  wardOptions?: SelectOption[]
  organisationOptions?: SelectOption[]
  contributionTypeLabel?: string
}

const PERIOD_OPTIONS: Array<{ value: DatePeriod; label: string }> = [
  { value: 'last_12_months', label: 'Last 12 months' },
  { value: 'last_90_days', label: 'Last 90 days' },
  { value: 'last_30_days', label: 'Last 30 days' },
]

const CONTRIB_OPTIONS: Array<{ value: ContributionFilter; label: string }> = [
  { value: 'all', label: 'All contributions' },
  { value: 'reporting', label: 'Reporting' },
  { value: 'field_work', label: 'Field-work' },
]

export default function DashboardFilterBar({
  filters,
  onChange,
  stateCityOptions,
  wardOptions,
  organisationOptions,
  contributionTypeLabel = 'Contribution type',
}: DashboardFilterBarProps) {
  return (
    <div className="dash-filter-bar" role="region" aria-label="Dashboard filters">
      <label className="dash-filter-item">
        <span>Date period</span>
        <select
          value={filters.period}
          onChange={(e) => onChange({ ...filters, period: e.target.value as DatePeriod })}
        >
          {PERIOD_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>{opt.label}</option>
          ))}
        </select>
      </label>

      {stateCityOptions && stateCityOptions.length > 0 && (
        <label className="dash-filter-item">
          <span>State / City</span>
          <select
            value={filters.stateCity || 'all'}
            onChange={(e) => onChange({ ...filters, stateCity: e.target.value })}
          >
            <option value="all">All regions</option>
            {stateCityOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </label>
      )}

      {wardOptions && wardOptions.length > 0 && (
        <label className="dash-filter-item">
          <span>Ward</span>
          <select
            value={filters.wardCode || 'all'}
            onChange={(e) => onChange({ ...filters, wardCode: e.target.value })}
          >
            <option value="all">All accessible wards</option>
            {wardOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </label>
      )}

      {organisationOptions && organisationOptions.length > 0 && (
        <label className="dash-filter-item">
          <span>Organisation</span>
          <select
            value={filters.organisationId || 'all'}
            onChange={(e) => onChange({ ...filters, organisationId: e.target.value })}
          >
            <option value="all">All organisations</option>
            {organisationOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </label>
      )}

      <label className="dash-filter-item">
        <span>{contributionTypeLabel}</span>
        <select
          value={filters.contributionType}
          onChange={(e) =>
            onChange({ ...filters, contributionType: e.target.value as ContributionFilter })
          }
        >
          {CONTRIB_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>{opt.label}</option>
          ))}
        </select>
      </label>
    </div>
  )
}
