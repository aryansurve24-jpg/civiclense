import { useCallback, useEffect, useMemo, useState } from 'react'
import { Activity, Building2, FilePlus2, Map as MapIcon, MapPin, Scale, ShieldCheck, Sparkles, UserCheck } from 'lucide-react'
import { Link } from 'react-router-dom'
import AuthenticatedShell from '../components/auth/AuthenticatedShell'
import CitizenCleanupView from '../components/citizen/CitizenCleanupView'
import CitizenInsightsView from '../components/citizen/CitizenInsightsView'
import CitizenReportView from '../components/citizen/CitizenReportView'
import DashboardFilterBar from '../components/dashboard/DashboardFilterBar'
import ContributionPanel from '../components/dashboard/ContributionPanel'
import IssueDistributionChart from '../components/dashboard/IssueDistributionChart'
import CitizenWardMap from '../components/map/CitizenWardMap'
import { useAuth } from '../contexts/AuthContext'
import { ApiError } from '../services/api'
import {
  fetchCitizenWorkspace,
  type CitizenWorkspaceResponse,
} from '../services/citizenActionApi'
import {
  fetchCitizenOverview,
  fetchSupportedWards,
  toContributionPanelData,
  updateCitizenWard,
  type CitizenOverviewResponse,
  type SupportedWard,
} from '../services/overviewApi'
import type { DashboardFilters } from '../types/dashboard'

function periodLabel(period: DashboardFilters['period']) {
  if (period === 'last_30_days') return 'in the last 30 days'
  if (period === 'last_90_days') return 'in the last 90 days'
  return 'in the last year'
}

export default function CitizenDashboardPage() {
  const { user, updateUser } = useAuth()
  const [nav, setNav] = useState('overview')
  const [filters, setFilters] = useState<DashboardFilters>({
    period: 'last_12_months',
    contributionType: 'all',
  })

  const [overview, setOverview] = useState<CitizenOverviewResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [workspace, setWorkspace] = useState<CitizenWorkspaceResponse | null>(null)
  const [loadingWorkspace, setLoadingWorkspace] = useState(false)

  const [wards, setWards] = useState<SupportedWard[]>([])
  const [selectedWard, setSelectedWard] = useState<string>(user?.ward_code || '')
  const [savingWard, setSavingWard] = useState(false)
  const [wardMessage, setWardMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  useEffect(() => {
    setSelectedWard(user?.ward_code || '')
  }, [user?.ward_code])

  const loadOverview = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const resp = await fetchCitizenOverview({
        period: filters.period,
        contributionType: filters.contributionType,
      })
      setOverview(resp)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load citizen overview.')
    } finally {
      setLoading(false)
    }
  }, [filters.period, filters.contributionType])

  const loadWorkspace = useCallback(async () => {
    setLoadingWorkspace(true)
    setError(null)
    try {
      const resp = await fetchCitizenWorkspace()
      setWorkspace(resp)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load citizen civic workspace.')
    } finally {
      setLoadingWorkspace(false)
    }
  }, [])

  useEffect(() => {
    if (nav === 'overview' || nav === 'map' || nav === 'insights') loadOverview()
  }, [nav, loadOverview, user?.ward_code])

  useEffect(() => {
    if (nav === 'report' || nav === 'cleanup') loadWorkspace()
  }, [nav, loadWorkspace, user?.ward_code])

  useEffect(() => {
    if (nav === 'account') {
      fetchSupportedWards()
        .then(setWards)
        .catch(() => setWardMessage({ type: 'err', text: 'Unable to load supported ward list.' }))
    }
  }, [nav])

  const handleSaveWard = async (wardCode: string | null) => {
    setSavingWard(true)
    setWardMessage(null)
    try {
      const resp = await updateCitizenWard(wardCode)
      updateUser(resp.user)
      setWardMessage({ type: 'ok', text: resp.message })
    } catch (err) {
      setWardMessage({ type: 'err', text: err instanceof ApiError ? err.message : 'Failed to save ward.' })
    } finally {
      setSavingWard(false)
    }
  }

  const contributionData = useMemo(
    () => (overview ? toContributionPanelData(overview.contribution) : null),
    [overview]
  )

  const activeOrg = user?.memberships.find(
    (m) => m.organisation_status === 'ACTIVE' && m.status === 'ACTIVE'
  )

  const wardAgg = overview?.ward_overview ?? null

  return (
    <AuthenticatedShell
      roleLabel="Citizen"
      breadcrumb="Citizen Dashboard"
      navItems={[
        { id: 'overview', label: 'Overview Dashboard', icon: Activity },
        { id: 'map', label: 'My Ward Map', icon: MapIcon },
        { id: 'report', label: 'Report an Issue', icon: FilePlus2 },
        { id: 'cleanup', label: 'Cleanup & Field Log', icon: Sparkles },
        { id: 'insights', label: 'Ward Insights', icon: Scale },
        { id: 'account', label: 'Account Details', icon: UserCheck },
      ]}
      activeNav={nav}
      onSelectNav={setNav}
    >
      <div className="page-heading">
        <div>
          <div className="eyebrow">PERSONAL CIVIC ACTION · SYNTHETIC OPERATIONAL DATA</div>
          <h1>Good day, {user?.full_name}.</h1>
          <p>Report civic issues, join neighbourhood cleanups, track verified impact, and explore your ward safely.</p>
        </div>
        {activeOrg && (
          <Link to="/dashboard/organisation" className="auth-btn-secondary">
            <Building2 size={15} /> Switch to {activeOrg.organisation_name}
          </Link>
        )}
      </div>

      {nav === 'map' ? (
        <section className="panel" aria-label="Dedicated citizen ward map">
          <div className="panel-heading">
            <div>
              <h2>
                <MapPin size={16} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />
                My Ward Map (Privacy-safe Aggregate View)
              </h2>
              <p>
                {wardAgg
                  ? `${wardAgg.ward_code} — ${wardAgg.ward_name}, ${wardAgg.city} · Health: ${wardAgg.health_status.replace(/_/g, ' ')} · Coverage: ${wardAgg.reporting_coverage.replace(/_/g, ' ')}`
                  : 'Associate your personal ward in Account Details to explore your neighbourhood map.'}
              </p>
            </div>
            <div className="m4-actions" style={{ marginTop: 0 }}>
              <button type="button" className="auth-btn-primary" onClick={() => setNav('report')}>
                Report an issue
              </button>
              <button type="button" className="auth-btn-secondary" onClick={() => setNav('cleanup')}>
                Join a cleanup
              </button>
            </div>
          </div>

          {!wardAgg ? (
            <div className="ward-empty-box">
              <p>{overview?.ward_empty_message || 'No ward is currently associated with your account.'}</p>
              <button type="button" className="auth-btn-primary" onClick={() => setNav('account')}>
                Select your ward in Account Details
              </button>
            </div>
          ) : (
            <CitizenWardMap period={filters.period} wardCode={wardAgg.ward_code} height={420} />
          )}
        </section>
      ) : nav === 'report' ? (
        <>
          {error && <div className="auth-alert auth-alert-error" role="alert">{error}</div>}
          <CitizenReportView
            workspace={workspace}
            loading={loadingWorkspace}
            onRefresh={loadWorkspace}
            onGoToAccount={() => setNav('account')}
          />
        </>
      ) : nav === 'cleanup' ? (
        <>
          {error && <div className="auth-alert auth-alert-error" role="alert">{error}</div>}
          <CitizenCleanupView
            workspace={workspace}
            loading={loadingWorkspace}
            onRefresh={loadWorkspace}
            onGoToAccount={() => setNav('account')}
          />
        </>
      ) : nav === 'insights' ? (
        <>
          {error && <div className="auth-alert auth-alert-error" role="alert">{error}</div>}
          <CitizenInsightsView
            overview={overview}
            loading={loading}
            onGoToReport={() => setNav('report')}
            onGoToCleanup={() => setNav('cleanup')}
            onGoToAccount={() => setNav('account')}
          />
        </>
      ) : nav === 'overview' ? (
        <>
          <DashboardFilterBar
            filters={filters}
            onChange={setFilters}
            contributionTypeLabel="Contribution filter"
          />

          {error && (
            <div className="auth-alert auth-alert-error" role="alert">
              {error}
            </div>
          )}

          {loading && !overview ? (
            <section className="panel">
              <p className="auth-card-sub">Loading overview from backend API…</p>
            </section>
          ) : (
            overview &&
            contributionData && (
              <>
                <ContributionPanel
                  data={contributionData}
                  secondaryStats={overview.secondary_stats}
                  syntheticNotice={overview.synthetic_notice}
                  periodResetKey={`${filters.period}:${filters.contributionType}`}
                  periodSuffix={periodLabel(filters.period)}
                  methodologyNote="Citizen total contributions = reports submitted + completed field activities. Physical waste handled (kg) and the 3D truck fill strictly reflect verified completed field-work records only — never report counts. Operational analytics are synthetic demo data served by the unified backend API."
                />

                <section className="panel citizen-ward-panel" aria-label="Citizen Ward Overview">
                  <div className="panel-heading">
                    <div>
                      <h2>
                        <MapPin size={16} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />
                        Citizen Ward Overview (Read-only Aggregate)
                      </h2>
                      <p>
                        {wardAgg
                          ? `${wardAgg.ward_code} — ${wardAgg.ward_name}, ${wardAgg.city} · Updated ${new Date(wardAgg.latest_data_updated_at).toLocaleString()}`
                          : 'Aggregate indicators strictly scoped to your personal associated ward.'}
                      </p>
                    </div>
                    <span className="status-pill status-active">
                      <ShieldCheck size={12} style={{ verticalAlign: 'text-bottom', marginRight: 4 }} />
                      Aggregate only · No PII
                    </span>
                  </div>

                  {!wardAgg ? (
                    <div className="ward-empty-box">
                      <p>{overview.ward_empty_message || 'No ward is currently associated with your account.'}</p>
                      <button
                        type="button"
                        className="auth-btn-primary"
                        onClick={() => setNav('account')}
                      >
                        Select your ward in Account Details
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="citizen-ward-kpis">
                        <div className="mini-kpi">
                          <small>TOTAL DETECTED CANDIDATES</small>
                          <strong>{wardAgg.total_detected_candidates}</strong>
                        </div>
                        <div className="mini-kpi">
                          <small>HIGH-PRIORITY LOCATIONS</small>
                          <strong>{wardAgg.high_priority_inspection_locations}</strong>
                        </div>
                        <div className="mini-kpi">
                          <small>PENDING INSPECTIONS</small>
                          <strong>{wardAgg.pending_inspections}</strong>
                        </div>
                        <div className="mini-kpi">
                          <small>WARD HEALTH STATUS</small>
                          <strong className={`health-text health-${wardAgg.health_status.toLowerCase()}`}>
                            {wardAgg.health_status.replace(/_/g, ' ')}
                          </strong>
                          <span>{wardAgg.health_score !== null ? `Score ${wardAgg.health_score}/100` : 'Score withheld'}</span>
                        </div>
                        <div className="mini-kpi">
                          <small>REPORTING COVERAGE</small>
                          <strong className={`cov-text cov-${wardAgg.reporting_coverage.toLowerCase()}`}>
                            {wardAgg.reporting_coverage.replace(/_/g, ' ')}
                          </strong>
                          <span>
                            {wardAgg.is_under_reporting ? 'Below 50% reporting baseline' : 'Separate from health score'}
                          </span>
                        </div>
                      </div>

                      <div className="citizen-ward-issues">
                        <IssueDistributionChart
                          items={wardAgg.issue_distribution}
                          metric="candidates"
                          compact
                          title="Issue distribution in your ward (aggregate only)"
                        />
                      </div>

                      <CitizenWardMap period={filters.period} wardCode={wardAgg.ward_code} />

                      <p className="cell-sub" style={{ marginTop: 10 }}>
                        {wardAgg.health_explanation} This read-only view omits individual reports, evidence details,
                        contact information, and internal organisation records.
                      </p>
                    </>
                  )}
                </section>
              </>
            )
          )}
        </>
      ) : (
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>Account details & ward association</h2>
              <p>Read-only profile from MongoDB with optional personal ward selection</p>
            </div>
          </div>
          <dl className="detail-grid">
            <div><dt>Full name</dt><dd>{user?.full_name}</dd></div>
            <div><dt>Email</dt><dd>{user?.email}</dd></div>
            <div><dt>Phone</dt><dd>{user?.phone || '—'}</dd></div>
            <div><dt>Primary role</dt><dd><span className="status-pill status-active">{user?.primary_role}</span></dd></div>
            <div><dt>Status</dt><dd>{user?.status}</dd></div>
            <div><dt>Personal associated ward</dt><dd>{user?.ward_code || 'Not selected'}</dd></div>
            <div><dt>Organisation memberships</dt><dd>{user?.memberships.length || 0}</dd></div>
          </dl>

          <hr className="panel-divider" />

          <div className="ward-assoc-block">
            <h3>Associated ward (optional)</h3>
            <p className="cell-sub">
              Stored independently from any organisation membership on your MongoDB user record. Only validated wards
              from the backend catalogue are accepted.
            </p>
            {wardMessage && (
              <div className={`auth-alert auth-alert-${wardMessage.type === 'ok' ? 'success' : 'error'}`} role="status">
                {wardMessage.text}
              </div>
            )}
            <div className="admin-inline-form" style={{ marginTop: 10 }}>
              <select
                aria-label="Select your ward"
                value={selectedWard}
                onChange={(e) => setSelectedWard(e.target.value)}
              >
                <option value="">No ward selected</option>
                {wards.map((w) => (
                  <option key={w.code} value={w.code}>
                    {w.code} — {w.name} ({w.city || '—'})
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="auth-btn-primary"
                disabled={savingWard}
                onClick={() => handleSaveWard(selectedWard || null)}
              >
                {savingWard ? 'Saving…' : 'Save ward'}
              </button>
              {user?.ward_code && (
                <button
                  type="button"
                  className="auth-btn-secondary"
                  disabled={savingWard}
                  onClick={() => handleSaveWard(null)}
                >
                  Clear ward
                </button>
              )}
            </div>
          </div>
        </section>
      )}
    </AuthenticatedShell>
  )
}
