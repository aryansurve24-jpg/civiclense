import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Activity, BarChart3, Bot, Building2, ClipboardCheck, ClipboardList, FileText, Map as MapIcon, Plus, Route as RouteIcon, ScrollText, Shield, Users } from 'lucide-react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import AuthenticatedShell from '../components/auth/AuthenticatedShell'
import KpiCardRow from '../components/dashboard/KpiCardRow'
import IssueDistributionChart from '../components/dashboard/IssueDistributionChart'
import RankedPriorityLocations from '../components/dashboard/RankedPriorityLocations'
import IntelligenceMap from '../components/map/IntelligenceMap'
import WardIntelligenceMapView from '../components/map/WardIntelligenceMapView'
import AiIntelligenceView from '../components/intelligence/AiIntelligenceView'
import InspectionManagementView from '../components/inspections/InspectionManagementView'
import EquityAnalyticsView from '../components/analytics/EquityAnalyticsView'
import RoutePlannerView from '../components/routes/RoutePlannerView'
import AiReviewPlaceholder from '../components/dashboard/AiReviewPlaceholder'
import { useAuth } from '../contexts/AuthContext'
import { ApiError, apiRequest } from '../services/api'
import {
  fetchAdminOverview,
  toAiReviewCards,
  toMapIncidents,
  toMapWards,
  type AdminOverviewResponse,
  type ApiRankedLocationItem,
} from '../services/overviewApi'
import type { MapFilters } from '../types/dashboard'

interface ApplicationRow {
  id: string
  status: string
  submitted_at: string
  rejection_reason: string | null
  has_document: boolean
  document_name: string | null
  organisation: {
    id: string
    name: string
    org_type: string
    official_email: string
    registration_identifier: string | null
    city: string | null
    state: string | null
    status: string
  }
  applicant: { full_name: string; email: string }
}

interface OrgRow {
  id: string
  name: string
  org_type: string
  official_email: string
  city: string | null
  state: string | null
  status: string
  member_count: number
}

interface UserRow {
  id: string
  full_name: string
  email: string
  primary_role: string
  status: string
}

interface AuditRow {
  id: string
  actor_email: string | null
  actor_role: string | null
  action: string
  target_type: string
  target_id: string | null
  created_at: string
  details: Record<string, unknown>
}

export default function AdminDashboardPage() {
  const { user } = useAuth()
  const [nav, setNav] = useState('overview')
  const [mapFilters, setMapFilters] = useState<MapFilters>({
    period: 'last_12_months',
    stateCity: 'all',
    wardCode: 'all',
    organisationId: 'all',
    category: 'all',
    priority: 'all',
    status: 'all',
  })

  const mapSectionRef = useRef<HTMLElement>(null)
  const [selectedRefId, setSelectedRefId] = useState<string | null>(null)
  const [selectionNotice, setSelectionNotice] = useState<string | null>(null)
  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null)
  const [loadingOverview, setLoadingOverview] = useState(true)
  const [overviewError, setOverviewError] = useState<string | null>(null)

  const [applications, setApplications] = useState<ApplicationRow[]>([])
  const [orgs, setOrgs] = useState<OrgRow[]>([])
  const [users, setUsers] = useState<UserRow[]>([])
  const [logs, setLogs] = useState<AuditRow[]>([])
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({})
  const [message, setMessage] = useState<{ type: 'ok' | 'err' | 'info'; text: string; devLink?: string } | null>(null)

  const [newOrg, setNewOrg] = useState({
    name: '',
    org_type: 'NGO',
    official_email: '',
    contact_number: '',
    registration_identifier: '',
    city: '',
    state: '',
    admin_email: '',
    initial_status: 'ACTIVE',
  })

  const loadOverview = useCallback(async () => {
    setLoadingOverview(true)
    setOverviewError(null)
    try {
      const resp = await fetchAdminOverview({
        period: mapFilters.period,
        stateCity: mapFilters.stateCity,
        wardCode: mapFilters.wardCode,
        organisationId: mapFilters.organisationId,
        category: mapFilters.category,
        priority: mapFilters.priority,
        status: mapFilters.status,
      })
      setOverview(resp)
    } catch (err) {
      setOverviewError(err instanceof ApiError ? err.message : 'Unable to load platform overview.')
    } finally {
      setLoadingOverview(false)
    }
  }, [mapFilters])

  useEffect(() => {
    if (nav === 'overview') loadOverview()
  }, [nav, loadOverview])

  const mapWards = useMemo(() => (overview ? toMapWards(overview.wards) : []), [overview])
  const mapIncidents = useMemo(() => (overview ? toMapIncidents(overview.map_items) : []), [overview])
  const aiQueue = useMemo(() => (overview ? toAiReviewCards(overview.ai_review_queue) : []), [overview])

  useEffect(() => {
    if (!selectedRefId || !overview) return
    const stillVisible = overview.map_items.some(
      (m) => m.candidate_id === selectedRefId || m.id === selectedRefId
    )
    if (!stillVisible) {
      setSelectedRefId(null)
      setSelectionNotice('Previously selected location was cleared because it no longer matches the active filters.')
    }
  }, [overview, selectedRefId])

  const handleSelectRankedLocation = useCallback((item: ApiRankedLocationItem) => {
    setSelectionNotice(null)
    setSelectedRefId(item.candidate_id || item.id)
    mapSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [])

  const refreshAll = useCallback(async () => {
    try {
      const [a, o, u, l] = await Promise.all([
        apiRequest<{ items: ApplicationRow[] }>('/api/admin/applications'),
        apiRequest<{ items: OrgRow[] }>('/api/admin/organisations'),
        apiRequest<{ items: UserRow[] }>('/api/admin/users'),
        apiRequest<{ items: AuditRow[] }>('/api/admin/audit-logs?limit=100'),
      ])
      setApplications(a.items)
      setOrgs(o.items)
      setUsers(u.items)
      setLogs(l.items)
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof ApiError ? err.message : 'Unable to load admin records.' })
    }
  }, [])

  useEffect(() => {
    if (!['overview', 'map', 'intelligence', 'inspections', 'analytics', 'routes'].includes(nav)) refreshAll()
  }, [nav, refreshAll])

  const approveApp = async (id: string) => {
    setMessage(null)
    try {
      const res = await apiRequest<{ email_sent: boolean }>(`/api/admin/applications/${id}/approve`, { method: 'POST' })
      setMessage({
        type: 'ok',
        text: res.email_sent ? 'Application approved and applicant emailed.' : 'Application approved (SMTP not configured — no email sent).',
      })
      refreshAll()
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof ApiError ? err.message : 'Approval failed.' })
    }
  }

  const rejectApp = async (id: string) => {
    const reason = (rejectReasons[id] || '').trim()
    if (reason.length < 5) {
      setMessage({ type: 'err', text: 'Enter a rejection reason (at least 5 characters).' })
      return
    }
    setMessage(null)
    try {
      await apiRequest(`/api/admin/applications/${id}/reject`, { method: 'POST', body: JSON.stringify({ reason }) })
      setMessage({ type: 'ok', text: 'Application rejected and recorded in audit log.' })
      refreshAll()
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof ApiError ? err.message : 'Rejection failed.' })
    }
  }

  const createOrg = async (e: React.FormEvent) => {
    e.preventDefault()
    setMessage(null)
    try {
      const res = await apiRequest<{ email_sent: boolean; dev_invite_link?: string }>('/api/admin/organisations', {
        method: 'POST',
        body: JSON.stringify(newOrg),
      })
      setNewOrg({
        name: '',
        org_type: 'NGO',
        official_email: '',
        contact_number: '',
        registration_identifier: '',
        city: '',
        state: '',
        admin_email: '',
        initial_status: 'ACTIVE',
      })
      setMessage({
        type: res.email_sent ? 'ok' : 'info',
        text: res.email_sent
          ? 'Organisation created and invitation emailed.'
          : 'Organisation created and invitation generated (SMTP not configured — no email sent).',
        devLink: res.dev_invite_link,
      })
      refreshAll()
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof ApiError ? err.message : 'Failed to create organisation.' })
    }
  }

  const toggleOrgStatus = async (org: OrgRow) => {
    const next = org.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE'
    setMessage(null)
    try {
      await apiRequest(`/api/admin/organisations/${org.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: next, reason: `Updated by platform admin (${user?.email})` }),
      })
      setMessage({ type: 'ok', text: `${org.name} set to ${next}.` })
      refreshAll()
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof ApiError ? err.message : 'Failed to update organisation.' })
    }
  }

  const toggleUserStatus = async (u: UserRow) => {
    const next = u.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE'
    setMessage(null)
    try {
      await apiRequest(`/api/admin/users/${u.id}`, { method: 'PATCH', body: JSON.stringify({ status: next }) })
      setMessage({ type: 'ok', text: `${u.email} set to ${next}.` })
      refreshAll()
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof ApiError ? err.message : 'Failed to update user.' })
    }
  }

  return (
    <AuthenticatedShell
      roleLabel="Platform Administrator"
      breadcrumb="Platform Admin"
      navItems={[
        { id: 'overview', label: 'Platform Intelligence', icon: Activity },
        { id: 'map', label: 'Ward Intelligence Map', icon: MapIcon },
        { id: 'intelligence', label: 'AI Intelligence Centre', icon: Bot },
        { id: 'inspections', label: 'Inspection Management', icon: ClipboardCheck },
        { id: 'analytics', label: 'Equity & Performance', icon: BarChart3 },
        { id: 'routes', label: 'Route Planner (Opt)', icon: RouteIcon },
        { id: 'applications', label: 'Approval Queue', icon: ClipboardList },
        { id: 'organisations', label: 'Organisations', icon: Building2 },
        { id: 'users', label: 'User Accounts', icon: Users },
        { id: 'audit', label: 'Audit Logs', icon: ScrollText },
      ]}
      activeNav={nav}
      onSelectNav={setNav}
    >
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            {nav === 'overview' ? 'PLATFORM-WIDE INTELLIGENCE & GOVERNANCE · SYNTHETIC DEMO' : 'RESTRICTED PLATFORM GOVERNANCE'}
          </div>
          <h1>{nav === 'overview' ? 'Platform Intelligence Overview' : 'Platform Administrator Console'}</h1>
          <p>
            {nav === 'overview'
              ? 'Aggregate geospatial intelligence, organisation performance, and coverage audit across participating regions (no personal details exposed).'
              : 'Manage NGO and Municipal Authority onboarding, accounts, and security audit logs.'}
          </p>
        </div>
      </div>

      {message && (
        <div className={`auth-alert auth-alert-${message.type === 'err' ? 'error' : message.type === 'ok' ? 'success' : 'info'}`} role="status">
          {message.text}
          {message.devLink && <div className="auth-help">Dev preview link: <a href={message.devLink}>{message.devLink}</a></div>}
        </div>
      )}

      {nav === 'map' && <WardIntelligenceMapView mode="PLATFORM_ADMIN" />}
      {nav === 'intelligence' && <AiIntelligenceView mode="PLATFORM_ADMIN" />}
      {nav === 'inspections' && <InspectionManagementView mode="PLATFORM_ADMIN" />}
      {nav === 'analytics' && <EquityAnalyticsView mode="PLATFORM_ADMIN" />}
      {nav === 'routes' && <RoutePlannerView mode="PLATFORM_ADMIN" onOpenInspections={() => setNav('inspections')} />}

      {nav === 'overview' && (
        <>
          {overviewError && <div className="auth-alert auth-alert-error" role="alert">{overviewError}</div>}

          {loadingOverview && !overview ? (
            <section className="panel">
              <p className="auth-card-sub">Loading platform-wide intelligence from backend API…</p>
            </section>
          ) : (
            overview && (
              <>
                <KpiCardRow items={overview.kpis} />

                <IntelligenceMap
                  sectionRef={mapSectionRef}
                  title="Platform Intelligence Map"
                  subtitle="Cross-organisation candidate clusters, ward coverage gaps, and data quality indicators (synthetic demo coordinates)."
                  incidents={mapIncidents}
                  wards={mapWards}
                  filters={mapFilters}
                  onFiltersChange={setMapFilters}
                  showRegionFilter
                  showOrgFilter
                  stateCityOptions={overview.filter_options.state_cities}
                  organisationOptions={overview.filter_options.organisations}
                  selectedRefId={selectedRefId}
                  onSelectedRefChange={(id) => {
                    setSelectionNotice(null)
                    setSelectedRefId(id)
                  }}
                  height={500}
                />

                <RankedPriorityLocations
                  items={overview.ranked_high_priority_locations}
                  selectedRefId={selectedRefId}
                  onSelect={handleSelectRankedLocation}
                  selectionNotice={selectionNotice}
                  subtitle="Platform-wide high-priority candidates ordered by backend priority score (0–100). Respects all active region, ward, organisation, and status filters."
                />

                <IssueDistributionChart
                  items={overview.issue_distribution}
                  metric="incidents"
                  subtitle="Platform-wide distribution across all four civic issue categories, synced to every active Admin filter."
                />

                {/* A. Organisation Performance */}
                <section className="panel">
                  <div className="panel-heading">
                    <div>
                      <h2>A. Organisation Performance Comparison</h2>
                      <p>NGOs vs Municipal Authorities — respects active date, region, ward, org & category filters</p>
                    </div>
                  </div>
                  <div className="chart-wrap">
                    <ResponsiveContainer width="100%" height={240}>
                      <BarChart data={overview.organisation_performance}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E5E8EC" />
                        <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#57606A' }} />
                        <YAxis tick={{ fontSize: 11, fill: '#57606A' }} />
                        <Tooltip />
                        <Legend />
                        <Bar dataKey="resolution_rate_pct" name="Resolution %" fill="#216E39" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="inspection_completion_rate_pct" name="Inspection %" fill="#7BC96F" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="table-scroll" style={{ marginTop: 14 }}>
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Organisation</th>
                          <th>Type</th>
                          <th>Cands</th>
                          <th>Reports</th>
                          <th>Resolved</th>
                          <th>Pending Cases</th>
                          <th>Resolution</th>
                          <th>Insp. Done / Pend</th>
                          <th>Verified Waste</th>
                          <th>Contributions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {overview.organisation_performance.map((o) => (
                          <tr key={o.organisation_id}>
                            <td><strong>{o.name}</strong><div className="cell-sub">{o.city}, {o.state}</div></td>
                            <td>{o.org_type}</td>
                            <td>{o.total_candidates}</td>
                            <td>{o.reports_received}</td>
                            <td>{o.cases_resolved}</td>
                            <td>{o.pending_cases}</td>
                            <td>{o.resolution_rate_pct}%</td>
                            <td>{o.completed_inspections} / {o.pending_inspections} ({o.inspection_completion_rate_pct}%)</td>
                            <td>{o.verified_waste_kg.toFixed(1)} kg</td>
                            <td>{o.total_contributions}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>

                {/* B. Citizen Participation & C. Operational Intelligence */}
                <div className="ops-two-col">
                  <section className="panel">
                    <div className="panel-heading">
                      <div>
                        <h2>B. Citizen Participation (Aggregate)</h2>
                        <p>No personal reporter details displayed</p>
                      </div>
                    </div>
                    <div className="mini-stat-grid">
                      <div><small>Registered citizens</small><strong>{overview.citizen_participation.registered_citizens.toLocaleString()}</strong></div>
                      <div><small>Active contributors</small><strong>{overview.citizen_participation.active_contributors.toLocaleString()}</strong></div>
                      <div><small>Reports (verified)</small><strong>{overview.citizen_participation.reports_submitted.toLocaleString()} ({overview.citizen_participation.reports_verified})</strong></div>
                      <div><small>Field-work / waste</small><strong>{overview.citizen_participation.field_activities_completed.toLocaleString()} · {overview.citizen_participation.verified_waste_kg.toFixed(1)} kg</strong></div>
                    </div>
                    <ResponsiveContainer width="100%" height={200}>
                      <BarChart data={overview.citizen_participation.geo_distribution}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E5E8EC" />
                        <XAxis dataKey="region" tick={{ fontSize: 11, fill: '#57606A' }} />
                        <YAxis tick={{ fontSize: 11, fill: '#57606A' }} />
                        <Tooltip />
                        <Legend />
                        <Bar dataKey="reporting" name="Reporting" fill="#239A3B" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="field_work" name="Field-work" fill="#196127" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </section>

                  <section className="panel">
                    <div className="panel-heading">
                      <div>
                        <h2>C. Operational Intelligence Trends</h2>
                        <p>Unresolved vs resolved incident volume & priority breakdown (filtered)</p>
                      </div>
                    </div>
                    <ResponsiveContainer width="100%" height={175}>
                      <LineChart data={overview.unresolved_trend}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E5E8EC" />
                        <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#57606A' }} />
                        <YAxis tick={{ fontSize: 11, fill: '#57606A' }} />
                        <Tooltip />
                        <Legend />
                        <Line type="monotone" dataKey="unresolved" name="Unresolved" stroke="#B42318" strokeWidth={2} />
                        <Line type="monotone" dataKey="resolved" name="Resolved" stroke="#216E39" strokeWidth={2} />
                      </LineChart>
                    </ResponsiveContainer>
                    <ResponsiveContainer width="100%" height={140}>
                      <BarChart data={overview.priority_distribution} layout="vertical">
                        <XAxis type="number" tick={{ fontSize: 11, fill: '#57606A' }} />
                        <YAxis type="category" dataKey="name" tick={{ fontSize: 11, fill: '#24292F' }} width={58} />
                        <Tooltip />
                        <Bar dataKey="value" name="Candidates" radius={[0, 4, 4, 0]}>
                          {overview.priority_distribution.map((entry) => (
                            <Cell key={entry.name} fill={entry.fill} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </section>
                </div>

                <section className="panel">
                  <div className="panel-heading">
                    <div>
                      <h2>Ward Health Classification & Reporting Coverage</h2>
                      <p>Operational health score (0–100) is evaluated separately from reporting coverage and under-reporting</p>
                    </div>
                    <span className="status-pill status-pending">
                      Under-reporting: {overview.under_reporting.display_value} ({overview.under_reporting.display_sublabel})
                    </span>
                  </div>
                  <div className="table-scroll">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Ward</th>
                          <th>Region</th>
                          <th>Health Status</th>
                          <th>Reporting Coverage</th>
                          <th>Candidates</th>
                          <th>High Unres.</th>
                          <th>Pending Insp.</th>
                          <th>Verified Waste</th>
                          <th>Resolution</th>
                        </tr>
                      </thead>
                      <tbody>
                        {overview.wards.map((w) => (
                          <tr key={w.ward_code}>
                            <td><strong>{w.ward_code}</strong><div className="cell-sub">{w.ward_name}</div></td>
                            <td>{w.city}, {w.state}</td>
                            <td>
                              <span className={`health-pill health-${w.health_status.toLowerCase()}`} title={w.health_explanation}>
                                {w.health_status.replace(/_/g, ' ')}
                              </span>
                              <div className="cell-sub">{w.health_score !== null ? `${w.health_score}/100` : 'Score withheld'}</div>
                            </td>
                            <td>
                              <span className={`cov-pill cov-${w.reporting_coverage.toLowerCase()}`}>
                                {w.reporting_coverage.replace(/_/g, ' ')}
                              </span>
                              <div className="cell-sub">
                                {w.is_under_reporting ? 'Flagged (<50% baseline)' : `${w.observed_reports}/${w.expected_baseline} reps`}
                              </div>
                            </td>
                            <td>{w.total_candidates}</td>
                            <td>{w.high_priority_unresolved}</td>
                            <td>{w.pending_inspections}</td>
                            <td>{w.verified_waste_kg.toFixed(1)} kg</td>
                            <td>{w.resolution_rate_pct}%</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="cell-sub" style={{ marginTop: 10 }}>{overview.synthetic_notice}</p>
                </section>

                {/* D. Future Human-in-the-Loop AI Architecture Preview */}
                <AiReviewPlaceholder items={aiQueue} />
              </>
            )
          )}
        </>
      )}

      {nav === 'applications' && (
        <section className="panel">
          <div className="panel-heading"><div><h2>Organisation Approval Queue ({applications.length})</h2><p>Review registration details and supporting documentation before enabling dashboard access</p></div></div>
          {applications.length === 0 ? (
            <p className="auth-card-sub">No organisation applications submitted yet.</p>
          ) : (
            <div className="table-scroll">
              <table className="data-table">
                <thead><tr><th>Organisation</th><th>Type</th><th>Registration</th><th>Applicant</th><th>Date</th><th>Status</th><th>Decision</th></tr></thead>
                <tbody>
                  {applications.map((a) => (
                    <tr key={a.id}>
                      <td>
                        <strong>{a.organisation.name}</strong>
                        <div className="cell-sub">{a.organisation.official_email} · {a.organisation.city}, {a.organisation.state}</div>
                        {a.has_document && (
                          <a className="auth-link-subtle" href={`/api/admin/applications/${a.id}/document`} target="_blank" rel="noreferrer">
                            <FileText size={12} /> {a.document_name || 'Document'}
                          </a>
                        )}
                      </td>
                      <td>{a.organisation.org_type}</td>
                      <td>{a.organisation.registration_identifier || '—'}</td>
                      <td>{a.applicant.full_name}<div className="cell-sub">{a.applicant.email}</div></td>
                      <td>{new Date(a.submitted_at).toLocaleDateString()}</td>
                      <td><span className={`status-pill status-${a.status.toLowerCase()}`}>{a.status}</span></td>
                      <td>
                        {a.status === 'PENDING_APPROVAL' ? (
                          <div className="decision-box">
                            <button type="button" className="tbl-btn tbl-btn-primary" onClick={() => approveApp(a.id)}>Approve</button>
                            <input placeholder="Rejection reason…" value={rejectReasons[a.id] || ''} onChange={(e) => setRejectReasons((p) => ({ ...p, [a.id]: e.target.value }))} />
                            <button type="button" className="tbl-btn tbl-btn-danger" onClick={() => rejectApp(a.id)}>Reject</button>
                          </div>
                        ) : (
                          <span className="cell-sub">{a.rejection_reason || 'Reviewed'}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {nav === 'organisations' && (
        <>
          <section className="panel">
            <div className="panel-heading"><div><h2>Create organisation & invite administrator</h2><p>Direct onboarding with single-use hashed invitation token</p></div></div>
            <form className="auth-form" onSubmit={createOrg}>
              <div className="auth-three-col">
                <label><span>Organisation name</span><input required value={newOrg.name} onChange={(e) => setNewOrg({ ...newOrg, name: e.target.value })} /></label>
                <label><span>Type</span><select value={newOrg.org_type} onChange={(e) => setNewOrg({ ...newOrg, org_type: e.target.value })}><option value="NGO">NGO</option><option value="MUNICIPAL_AUTHORITY">Municipal Authority</option></select></label>
                <label><span>Initial status</span><select value={newOrg.initial_status} onChange={(e) => setNewOrg({ ...newOrg, initial_status: e.target.value })}><option value="ACTIVE">ACTIVE</option><option value="PENDING_APPROVAL">PENDING_APPROVAL</option></select></label>
              </div>
              <div className="auth-three-col">
                <label><span>Official email</span><input type="email" required value={newOrg.official_email} onChange={(e) => setNewOrg({ ...newOrg, official_email: e.target.value })} /></label>
                <label><span>Admin invite email</span><input type="email" required value={newOrg.admin_email} onChange={(e) => setNewOrg({ ...newOrg, admin_email: e.target.value })} /></label>
                <label><span>Registration ID</span><input value={newOrg.registration_identifier} onChange={(e) => setNewOrg({ ...newOrg, registration_identifier: e.target.value })} /></label>
              </div>
              <div className="auth-three-col">
                <label><span>City</span><input value={newOrg.city} onChange={(e) => setNewOrg({ ...newOrg, city: e.target.value })} /></label>
                <label><span>State</span><input value={newOrg.state} onChange={(e) => setNewOrg({ ...newOrg, state: e.target.value })} /></label>
                <label><span>Contact number</span><input value={newOrg.contact_number} onChange={(e) => setNewOrg({ ...newOrg, contact_number: e.target.value })} /></label>
              </div>
              <button type="submit" className="auth-btn-primary"><Plus size={14} /> Create & generate admin invite</button>
            </form>
          </section>

          <section className="panel">
            <div className="panel-heading"><div><h2>Registered organisations ({orgs.length})</h2></div></div>
            <div className="table-scroll">
              <table className="data-table">
                <thead><tr><th>Name</th><th>Type</th><th>Official email</th><th>Members</th><th>Status</th><th>Action</th></tr></thead>
                <tbody>
                  {orgs.map((o) => (
                    <tr key={o.id}>
                      <td><strong>{o.name}</strong><div className="cell-sub">{o.city || '—'}</div></td>
                      <td>{o.org_type}</td>
                      <td>{o.official_email}</td>
                      <td>{o.member_count}</td>
                      <td><span className={`status-pill status-${o.status.toLowerCase()}`}>{o.status}</span></td>
                      <td>{(o.status === 'ACTIVE' || o.status === 'SUSPENDED') && <button type="button" className="tbl-btn" onClick={() => toggleOrgStatus(o)}>{o.status === 'ACTIVE' ? 'Suspend' : 'Activate'}</button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {nav === 'users' && (
        <section className="panel">
          <div className="panel-heading"><div><h2>User accounts ({users.length})</h2></div></div>
          <div className="table-scroll">
            <table className="data-table">
              <thead><tr><th>Name</th><th>Email</th><th>Primary role</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td>{u.full_name}</td>
                    <td>{u.email}</td>
                    <td><Shield size={12} style={{ verticalAlign: 'middle' }} /> {u.primary_role}</td>
                    <td><span className={`status-pill status-${u.status.toLowerCase()}`}>{u.status}</span></td>
                    <td>{u.id !== user?.id && <button type="button" className="tbl-btn" onClick={() => toggleUserStatus(u)}>{u.status === 'SUSPENDED' ? 'Reactivate' : 'Suspend'}</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {nav === 'audit' && (
        <section className="panel">
          <div className="panel-heading"><div><h2>Audit logs ({logs.length})</h2><p>Recorded administrative and security events</p></div></div>
          <div className="table-scroll">
            <table className="data-table">
              <thead><tr><th>Time</th><th>Action</th><th>Actor</th><th>Target</th><th>Details</th></tr></thead>
              <tbody>
                {logs.map((l) => (
                  <tr key={l.id}>
                    <td>{new Date(l.created_at).toLocaleString()}</td>
                    <td><code>{l.action}</code></td>
                    <td>{l.actor_email || '—'}<div className="cell-sub">{l.actor_role || ''}</div></td>
                    <td>{l.target_type}</td>
                    <td><span className="cell-sub">{JSON.stringify(l.details)}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </AuthenticatedShell>
  )
}
