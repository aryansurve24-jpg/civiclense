import { useMemo, useState } from 'react'
import { Activity, Building2, UserCheck } from 'lucide-react'
import { Link } from 'react-router-dom'
import AuthenticatedShell from '../components/auth/AuthenticatedShell'
import DashboardFilterBar from '../components/dashboard/DashboardFilterBar'
import ContributionPanel from '../components/dashboard/ContributionPanel'
import { useAuth } from '../contexts/AuthContext'
import { getCitizenDashboardData } from '../services/dashboardService'
import type { DashboardFilters } from '../types/dashboard'

function periodLabel(period: DashboardFilters['period']) {
  if (period === 'last_30_days') return 'in the last 30 days'
  if (period === 'last_90_days') return 'in the last 90 days'
  return 'in the last year'
}

export default function CitizenDashboardPage() {
  const { user } = useAuth()
  const [nav, setNav] = useState('overview')
  const [filters, setFilters] = useState<DashboardFilters>({
    period: 'last_12_months',
    contributionType: 'all',
  })

  const dashboard = useMemo(() => getCitizenDashboardData(filters), [filters])

  const activeOrg = user?.memberships.find(
    (m) => m.organisation_status === 'ACTIVE' && m.status === 'ACTIVE'
  )

  return (
    <AuthenticatedShell
      roleLabel="Citizen"
      breadcrumb="Citizen Dashboard"
      navItems={[
        { id: 'overview', label: 'Overview Dashboard', icon: Activity },
        { id: 'account', label: 'Account Details', icon: UserCheck },
      ]}
      activeNav={nav}
      onSelectNav={setNav}
    >
      <div className="page-heading">
        <div>
          <div className="eyebrow">PERSONAL CIVIC CONTRIBUTION · SYNTHETIC DEMO DATA</div>
          <h1>Good day, {user?.full_name}.</h1>
          <p>{dashboard.subtitle}</p>
        </div>
        {activeOrg && (
          <Link to="/dashboard/organisation" className="auth-btn-secondary">
            <Building2 size={15} /> Switch to {activeOrg.organisation_name}
          </Link>
        )}
      </div>

      {nav === 'overview' ? (
        <>
          <DashboardFilterBar
            filters={filters}
            onChange={setFilters}
            contributionTypeLabel="Contribution filter"
          />

          <ContributionPanel
            data={dashboard.contribution}
            secondaryStats={dashboard.secondaryStats}
            syntheticNotice={dashboard.syntheticNotice}
            periodResetKey={`${filters.period}:${filters.contributionType}`}
            periodSuffix={periodLabel(filters.period)}
            methodologyNote="Citizen total contributions = reports submitted + completed field activities. Physical waste handled (kg) and the 3D truck fill strictly reflect verified field-work records only — never report counts. All metrics shown here are synthetic demo data."
          />
        </>
      ) : (
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>Account details</h2>
              <p>Read-only snapshot from your authenticated MongoDB user record</p>
            </div>
          </div>
          <dl className="detail-grid">
            <div><dt>Full name</dt><dd>{user?.full_name}</dd></div>
            <div><dt>Email</dt><dd>{user?.email}</dd></div>
            <div><dt>Phone</dt><dd>{user?.phone || '—'}</dd></div>
            <div><dt>Primary role</dt><dd><span className="status-pill status-active">{user?.primary_role}</span></dd></div>
            <div><dt>Status</dt><dd>{user?.status}</dd></div>
            <div><dt>Organisation memberships</dt><dd>{user?.memberships.length || 0}</dd></div>
          </dl>
        </section>
      )}
    </AuthenticatedShell>
  )
}
