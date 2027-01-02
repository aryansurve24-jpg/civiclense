import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Activity, BarChart3, Bot, ClipboardCheck, MailPlus, Map as MapIcon, RefreshCw, Route as RouteIcon, ShieldAlert, Trash2, Users } from 'lucide-react'
import AuthenticatedShell from '../components/auth/AuthenticatedShell'
import KpiCardRow from '../components/dashboard/KpiCardRow'
import ContributionPanel from '../components/dashboard/ContributionPanel'
import IssueDistributionChart from '../components/dashboard/IssueDistributionChart'
import RankedPriorityLocations from '../components/dashboard/RankedPriorityLocations'
import OrganisationTruckPanel from '../components/dashboard/OrganisationTruckPanel'
import IntelligenceMap from '../components/map/IntelligenceMap'
import WardIntelligenceMapView from '../components/map/WardIntelligenceMapView'
import AiIntelligenceView from '../components/intelligence/AiIntelligenceView'
import InspectionManagementView from '../components/inspections/InspectionManagementView'
import EquityAnalyticsView from '../components/analytics/EquityAnalyticsView'
import RoutePlannerView from '../components/routes/RoutePlannerView'
import { useAuth } from '../contexts/AuthContext'
import { ApiError, apiRequest } from '../services/api'
import {
  fetchOrganisationOverview,
  toContributionPanelData,
  toMapIncidents,
  toMapWards,
  type ApiRankedLocationItem,
  type OrganisationOverviewResponse,
} from '../services/overviewApi'
import type { DashboardFilters, MapFilters } from '../types/dashboard'

interface OrgMemberRow {
  id: string
  user_id: string
  full_name: string
  email: string
  member_role: 'ORGANISATION_ADMIN' | 'FIELD_OFFICER' | 'INSPECTOR' | 'ANALYST'
  status: string
  ward_ids: string[]
  permissions: string[]
}

interface OrgInviteRow {
  id: string
  email: string
  member_role: string
  status: string
  ward_ids: string[]
  expires_at: string
}

interface WardItem {
  id: string
  code: string
  name: string
}

const ROLE_OPTIONS = ['ORGANISATION_ADMIN', 'FIELD_OFFICER', 'INSPECTOR', 'ANALYST'] as const

function periodLabel(period: MapFilters['period']) {
  if (period === 'last_30_days') return 'in the last 30 days'
  if (period === 'last_90_days') return 'in the last 90 days'
  return 'in the last year'
}

export default function OrganisationDashboardPage() {
  const { user } = useAuth()
  const activeMembership = user?.memberships.find(
    (m) => m.organisation_status === 'ACTIVE' && m.status === 'ACTIVE'
  )
  const orgId = activeMembership?.organisation_id || ''
  const orgType = activeMembership?.organisation_type || 'NGO'
  const orgName = activeMembership?.organisation_name || 'Organisation'
  const isOrgAdmin = activeMembership?.member_role === 'ORGANISATION_ADMIN'
  const assignedWards = useMemo(() => activeMembership?.ward_ids || [], [activeMembership])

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
  const [contribType, setContribType] = useState<DashboardFilters['contributionType']>('all')

  const mapSectionRef = useRef<HTMLElement>(null)
  const [selectedRefId, setSelectedRefId] = useState<string | null>(null)
  const [selectionNotice, setSelectionNotice] = useState<string | null>(null)
  const [overview, setOverview] = useState<OrganisationOverviewResponse | null>(null)
  const [loadingOverview, setLoadingOverview] = useState(false)
  const [overviewError, setOverviewError] = useState<string | null>(null)

  const [members, setMembers] = useState<OrgMemberRow[]>([])
  const [invitations, setInvitations] = useState<OrgInviteRow[]>([])
  const [wards, setWards] = useState<WardItem[]>([])
  const [message, setMessage] = useState<{ type: 'ok' | 'err' | 'info'; text: string; devLink?: string } | null>(null)
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteRole, setInviteRole] = useState<(typeof ROLE_OPTIONS)[number]>('FIELD_OFFICER')
  const [inviteWards, setInviteWards] = useState<string[]>([])
  const [editingMemberWards, setEditingMemberWards] = useState<Record<string, string[]>>({})

  const loadOverview = useCallback(async () => {
    if (!orgId) return
    setLoadingOverview(true)
    setOverviewError(null)
    try {
      const resp = await fetchOrganisationOverview(orgId, {
        period: mapFilters.period,
        contributionType: contribType,
        wardCode: mapFilters.wardCode,
        category: mapFilters.category,
        priority: mapFilters.priority,
        status: mapFilters.status,
      })
      setOverview(resp)
    } catch (err) {
      setOverviewError(err instanceof ApiError ? err.message : 'Unable to load organisation overview.')
    } finally {
      setLoadingOverview(false)
    }
  }, [orgId, mapFilters.period, mapFilters.wardCode, mapFilters.category, mapFilters.priority, mapFilters.status, contribType])

  useEffect(() => {
    if (nav === 'overview') loadOverview()
  }, [nav, loadOverview])

  const loadAdminData = useCallback(async () => {
    if (!orgId) return
    try {
      const wardResp = await apiRequest<{ items: WardItem[] }>(`/api/organisations/${orgId}/wards`)
      setWards(wardResp.items)
      if (isOrgAdmin) {
        const [memResp, invResp] = await Promise.all([
          apiRequest<{ items: OrgMemberRow[] }>(`/api/organisations/${orgId}/members`),
          apiRequest<{ items: OrgInviteRow[] }>(`/api/organisations/${orgId}/invitations`),
        ])
        setMembers(memResp.items)
        setInvitations(invResp.items)
        setEditingMemberWards(
          Object.fromEntries(memResp.items.map((m) => [m.id, m.ward_ids || []]))
        )
      }
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof ApiError ? err.message : 'Unable to load organisation records.' })
    }
  }, [orgId, isOrgAdmin])

  useEffect(() => {
    if (nav === 'members') loadAdminData()
  }, [nav, loadAdminData])

  const mapWards = useMemo(() => (overview ? toMapWards(overview.wards) : []), [overview])
  const mapIncidents = useMemo(() => (overview ? toMapIncidents(overview.map_items) : []), [overview])
  const contributionData = useMemo(
    () => (overview ? toContributionPanelData(overview.contribution) : null),
    [overview]
  )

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

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault()
    setMessage(null)
    try {
      const resp = await apiRequest<{ email_sent: boolean; dev_invite_link?: string }>(
        `/api/organisations/${orgId}/invitations`,
        {
          method: 'POST',
          body: JSON.stringify({ email: inviteEmail, member_role: inviteRole, ward_ids: inviteWards }),
        }
      )
      setInviteEmail('')
      setInviteWards([])
      setMessage({
        type: resp.email_sent ? 'ok' : 'info',
        text: resp.email_sent ? 'Invitation emailed.' : 'Invitation created (SMTP not configured — no email sent).',
        devLink: resp.dev_invite_link,
      })
      loadAdminData()
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof ApiError ? err.message : 'Failed to invite member.' })
    }
  }

  const updateMember = async (memberId: string, body: Record<string, unknown>) => {
    setMessage(null)
    try {
      await apiRequest(`/api/organisations/${orgId}/members/${memberId}`, { method: 'PATCH', body: JSON.stringify(body) })
      setMessage({ type: 'ok', text: 'Member updated.' })
      loadAdminData()
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof ApiError ? err.message : 'Failed to update member.' })
    }
  }

  const removeMember = async (memberId: string) => {
    setMessage(null)
    try {
      await apiRequest(`/api/organisations/${orgId}/members/${memberId}`, { method: 'DELETE' })
      setMessage({ type: 'ok', text: 'Member removed.' })
      loadAdminData()
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof ApiError ? err.message : 'Failed to remove member.' })
    }
  }

  const resendInvite = async (invId: string) => {
    setMessage(null)
    try {
      const resp = await apiRequest<{ email_sent: boolean; dev_invite_link?: string }>(
        `/api/organisations/${orgId}/invitations/${invId}/resend`,
        { method: 'POST' }
      )
      setMessage({
        type: resp.email_sent ? 'ok' : 'info',
        text: resp.email_sent ? 'Invitation renewed and sent.' : 'Invitation token rotated (SMTP not configured).',
        devLink: resp.dev_invite_link,
      })
      loadAdminData()
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof ApiError ? err.message : 'Failed to resend invitation.' })
    }
  }

  const revokeInvite = async (invId: string) => {
    setMessage(null)
    try {
      await apiRequest(`/api/organisations/${orgId}/invitations/${invId}/revoke`, { method: 'POST' })
      setMessage({ type: 'ok', text: 'Invitation revoked.' })
      loadAdminData()
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof ApiError ? err.message : 'Failed to revoke invitation.' })
    }
  }

  const navItems = [
    { id: 'overview', label: 'Overview Dashboard', icon: Activity },
    { id: 'map', label: 'Ward Intelligence Map', icon: MapIcon },
    { id: 'intelligence', label: 'AI Intelligence Centre', icon: Bot },
    { id: 'inspections', label: 'Inspection Management', icon: ClipboardCheck },
    { id: 'analytics', label: 'Equity & Performance', icon: BarChart3 },
    { id: 'routes', label: 'Route Planner (Opt)', icon: RouteIcon },
    ...(isOrgAdmin ? [{ id: 'members', label: 'Member Management', icon: Users }] : []),
  ]

  return (
    <AuthenticatedShell
      roleLabel={`${orgType === 'MUNICIPAL_AUTHORITY' ? 'Municipal Authority' : 'NGO'} · ${activeMembership?.member_role}`}
      breadcrumb={orgName}
      navItems={navItems}
      activeNav={nav}
      onSelectNav={setNav}
    >
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            {orgType === 'MUNICIPAL_AUTHORITY' ? 'MUNICIPAL AUTHORITY' : 'NGO'} ·{' '}
            {assignedWards.length > 0 ? `ASSIGNED WARDS: ${assignedWards.join(', ')}` : 'AUTHORISED ORG WARDS'} ·{' '}
            SYNTHETIC OPERATIONAL DATA
          </div>
          <h1>{orgName}</h1>
          <p>Operational ward intelligence scoped strictly to organisation ID <code>{orgId}</code> ({user?.full_name}).</p>
        </div>
      </div>

      {message && (
        <div className={`auth-alert auth-alert-${message.type === 'err' ? 'error' : message.type === 'ok' ? 'success' : 'info'}`} role="status">
          {message.text}
          {message.devLink && <div className="auth-help">Dev preview link: <a href={message.devLink}>{message.devLink}</a></div>}
        </div>
      )}

      {nav === 'routes' ? (
        <RoutePlannerView
          mode="ORGANISATION"
          organisationId={orgId}
          onOpenInspections={() => setNav('inspections')}
        />
      ) : nav === 'analytics' ? (
        <EquityAnalyticsView mode="ORGANISATION" organisationId={orgId} />
      ) : nav === 'inspections' ? (
        <InspectionManagementView
          mode="ORGANISATION"
          organisationId={orgId}
          onOpenMembers={isOrgAdmin ? () => setNav('members') : undefined}
        />
      ) : nav === 'intelligence' ? (
        <AiIntelligenceView
          mode="ORGANISATION"
          organisationId={orgId}
          onOpenMembers={isOrgAdmin ? () => setNav('members') : undefined}
        />
      ) : nav === 'map' ? (
        <WardIntelligenceMapView
          mode="ORGANISATION"
          organisationId={orgId}
          onOpenMembers={isOrgAdmin ? () => setNav('members') : undefined}
        />
      ) : nav === 'overview' ? (
        <>
          {overviewError && <div className="auth-alert auth-alert-error" role="alert">{overviewError}</div>}

          {loadingOverview && !overview ? (
            <section className="panel">
              <p className="auth-card-sub">Loading scoped organisation overview from backend API…</p>
            </section>
          ) : overview && (overview.data_scope_note || overview.wards.length === 0) ? (
            <section className="panel" aria-label="Organisation scope empty state">
              <div className="panel-heading">
                <div>
                  <h2>No operational data in this organisation scope yet</h2>
                  <p>Organisation ID: <code>{orgId}</code></p>
                </div>
              </div>
              <div className="ward-empty-box">
                <p>
                  {overview.data_scope_note ||
                    'No wards are currently assigned or available for this organisation scope. Assign supported wards before viewing operational metrics and the ward map.'}
                </p>
                {isOrgAdmin && (
                  <button
                    type="button"
                    className="auth-btn-primary"
                    onClick={() => setNav('members')}
                  >
                    Assign wards in Member Management
                  </button>
                )}
              </div>
            </section>
          ) : (
            overview &&
            contributionData && (
              <>
                <KpiCardRow items={overview.kpis} />

                <IntelligenceMap
                  sectionRef={mapSectionRef}
                  title="Ward Intelligence Map"
                  subtitle="Authorised ward candidates & incidents, inspection statuses, and coverage gaps (synthetic demo coordinates)."
                  incidents={mapIncidents}
                  wards={mapWards}
                  filters={mapFilters}
                  onFiltersChange={setMapFilters}
                  selectedRefId={selectedRefId}
                  onSelectedRefChange={(id) => {
                    setSelectionNotice(null)
                    setSelectedRefId(id)
                  }}
                  height={450}
                />

                <RankedPriorityLocations
                  items={overview.ranked_high_priority_locations}
                  selectedRefId={selectedRefId}
                  onSelect={handleSelectRankedLocation}
                  selectionNotice={selectionNotice}
                  subtitle="Scoped strictly to your organisation's authorised wards. Click any row to focus and open its detail drawer on the map above."
                />

                <IssueDistributionChart
                  items={overview.issue_distribution}
                  metric="incidents"
                  subtitle="All scoped incidents (single-category, including system-detected incidents without citizen reports) — reconciled separately from citizen-reported incident IDs in the KPI card."
                />

                <div className="ops-two-col">
                  <section className="panel">
                    <div className="panel-heading">
                      <div>
                        <h2>Ward Health & Reporting Coverage</h2>
                        <p>Operational health score (0–100) is kept separate from reporting coverage</p>
                      </div>
                    </div>
                    <div className="table-scroll">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Ward</th>
                            <th>Health</th>
                            <th>Coverage</th>
                            <th>Cands</th>
                            <th>Incidents</th>
                            <th>High Unres.</th>
                            <th>Pending Insp.</th>
                            <th>Verified Waste</th>
                          </tr>
                        </thead>
                        <tbody>
                          {overview.wards.length === 0 ? (
                            <tr><td colSpan={8} className="cell-sub">No authorised wards in the current dataset scope.</td></tr>
                          ) : (
                            overview.wards.map((w) => (
                              <tr key={w.ward_code}>
                                <td>
                                  <strong>{w.ward_code}</strong>
                                  <div className="cell-sub">{w.ward_name}</div>
                                </td>
                                <td>
                                  <span className={`health-pill health-${w.health_status.toLowerCase()}`} title={w.health_explanation}>
                                    {w.health_status.replace(/_/g, ' ')}
                                  </span>
                                  <div className="cell-sub">{w.health_score !== null ? `${w.health_score}/100` : '—'}</div>
                                </td>
                                <td>
                                  <span className={`cov-pill cov-${w.reporting_coverage.toLowerCase()}`}>
                                    {w.reporting_coverage.replace(/_/g, ' ')}
                                  </span>
                                  <div className="cell-sub">
                                    {w.is_under_reporting ? 'Under-reporting (<50%)' : `${w.observed_reports}/${w.expected_baseline} reps`}
                                  </div>
                                </td>
                                <td>{w.total_candidates}</td>
                                <td>{w.total_incidents}</td>
                                <td>{w.high_priority_unresolved}</td>
                                <td>{w.pending_inspections}</td>
                                <td>{w.verified_waste_kg.toFixed(1)} kg</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </section>

                  <section className="panel">
                    <div className="panel-heading">
                      <div>
                        <h2>Field Team & Member Performance</h2>
                        <p>Inspection workload (completed, pending, overdue inspections) is tracked separately from completed field activities in the contribution panel below.</p>
                      </div>
                    </div>
                    <div className="table-scroll">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Team / Unit</th>
                            <th>Wards</th>
                            <th>Completed Inspections</th>
                            <th>Pending Inspections</th>
                            <th>Overdue Inspections</th>
                            <th>Verified Waste</th>
                          </tr>
                        </thead>
                        <tbody>
                          {overview.team_performance.length === 0 ? (
                            <tr><td colSpan={6} className="cell-sub">No team performance records for this organisation scope.</td></tr>
                          ) : (
                            overview.team_performance.map((t) => (
                              <tr key={t.id}>
                                <td><strong>{t.team_name}</strong><div className="cell-sub">{t.role}</div></td>
                                <td>{t.assigned_wards.join(', ')}</td>
                                <td>{t.completed_inspections}</td>
                                <td>{t.pending_inspections}</td>
                                <td>{t.overdue_inspections}</td>
                                <td>{t.verified_waste_kg.toFixed(1)} kg</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </section>
                </div>

                <OrganisationTruckPanel impact={overview.environmental_impact} />

                <div className="dash-inline-filter">
                  <span className="cell-sub">Organisation contribution activity (aggregate)</span>
                  <select
                    value={contribType}
                    aria-label="Organisation contribution type"
                    onChange={(e) => setContribType(e.target.value as DashboardFilters['contributionType'])}
                  >
                    <option value="all">All contributions</option>
                    <option value="reporting">Reporting only</option>
                    <option value="field_work">Field-work only</option>
                  </select>
                </div>

                <ContributionPanel
                  showTruck={false}
                  data={contributionData}
                  secondaryStats={overview.secondary_stats}
                  syntheticNotice={overview.synthetic_notice}
                  periodResetKey={`${mapFilters.period}:${mapFilters.wardCode}:${contribType}`}
                  periodSuffix={periodLabel(mapFilters.period)}
                  methodologyNote="Total Reported Cases deduplicates reports sharing an incident ID; Total Detected Candidates counts distinct candidate IDs separately. Pending inspections strictly include PENDING, ASSIGNED, SCHEDULED, and IN_PROGRESS. Verified waste (kg) counts verified completed field activities only."
                />
              </>
            )
          )}
        </>
      ) : (
        <>
          <section className="panel">
            <div className="panel-heading"><div><h2>Invite team member</h2><p>Send a single-use, expiring invitation scoped to this organisation</p></div></div>
            <form className="admin-inline-form" onSubmit={handleInvite}>
              <input type="email" required placeholder="member@organisation.org" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} />
              <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value as (typeof ROLE_OPTIONS)[number])}>
                {ROLE_OPTIONS.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
              <select
                multiple
                aria-label="Assign wards"
                value={inviteWards}
                onChange={(e) => setInviteWards(Array.from(e.target.selectedOptions, (o) => o.value))}
                style={{ minHeight: 38 }}
              >
                {wards.map((w) => <option key={w.id} value={w.code}>{w.code} — {w.name}</option>)}
              </select>
              <button type="submit" className="auth-btn-primary"><MailPlus size={14} /> Invite</button>
            </form>
          </section>

          <section className="panel">
            <div className="panel-heading"><div><h2>Organisation members ({members.length})</h2><p>Manage roles, ward assignments, suspension, and removal</p></div></div>
            <div className="table-scroll">
              <table className="data-table">
                <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Wards</th><th>Status</th><th>Actions</th></tr></thead>
                <tbody>
                  {members.map((m) => (
                    <tr key={m.id}>
                      <td>{m.full_name}</td>
                      <td>{m.email}</td>
                      <td>
                        <select value={m.member_role} onChange={(e) => updateMember(m.id, { member_role: e.target.value })}>
                          {ROLE_OPTIONS.map((r) => <option key={r} value={r}>{r}</option>)}
                        </select>
                      </td>
                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <select
                            multiple
                            aria-label={`Assign wards for ${m.full_name}`}
                            value={editingMemberWards[m.id] ?? m.ward_ids}
                            onChange={(e) => {
                              const next = Array.from(e.target.selectedOptions, (o) => o.value)
                              setEditingMemberWards((prev) => ({ ...prev, [m.id]: next }))
                            }}
                            style={{ minHeight: 54, fontSize: 11 }}
                          >
                            {wards.map((w) => (
                              <option key={w.id} value={w.code}>{w.code} — {w.name}</option>
                            ))}
                          </select>
                          <button
                            type="button"
                            className="tbl-btn"
                            onClick={() =>
                              updateMember(m.id, { ward_ids: editingMemberWards[m.id] ?? m.ward_ids })
                            }
                          >
                            Save wards
                          </button>
                        </div>
                      </td>
                      <td><span className={`status-pill status-${m.status.toLowerCase()}`}>{m.status}</span></td>
                      <td className="table-actions">
                        <button type="button" className="tbl-btn" onClick={() => updateMember(m.id, { status: m.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE' })}>
                          <ShieldAlert size={13} /> {m.status === 'ACTIVE' ? 'Suspend' : 'Activate'}
                        </button>
                        {m.user_id !== user?.id && (
                          <button type="button" className="tbl-btn tbl-btn-danger" onClick={() => removeMember(m.id)}>
                            <Trash2 size={13} /> Remove
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="panel">
            <div className="panel-heading"><div><h2>Invitations ({invitations.length})</h2></div></div>
            <div className="table-scroll">
              <table className="data-table">
                <thead><tr><th>Email</th><th>Role</th><th>Status</th><th>Expires</th><th>Actions</th></tr></thead>
                <tbody>
                  {invitations.map((inv) => (
                    <tr key={inv.id}>
                      <td>{inv.email}</td>
                      <td>{inv.member_role}</td>
                      <td><span className={`status-pill status-${inv.status.toLowerCase()}`}>{inv.status}</span></td>
                      <td>{new Date(inv.expires_at).toLocaleDateString()}</td>
                      <td className="table-actions">
                        {inv.status !== 'ACCEPTED' && (
                          <button type="button" className="tbl-btn" onClick={() => resendInvite(inv.id)}>
                            <RefreshCw size={13} /> Resend
                          </button>
                        )}
                        {inv.status === 'ACTIVE' && (
                          <button type="button" className="tbl-btn tbl-btn-danger" onClick={() => revokeInvite(inv.id)}>
                            Revoke
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </AuthenticatedShell>
  )
}
