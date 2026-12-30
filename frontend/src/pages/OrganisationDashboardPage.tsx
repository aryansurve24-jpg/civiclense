import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Activity, MailPlus, RefreshCw, ShieldAlert, Trash2, Users } from 'lucide-react'
import AuthenticatedShell from '../components/auth/AuthenticatedShell'
import KpiCardRow from '../components/dashboard/KpiCardRow'
import ContributionPanel from '../components/dashboard/ContributionPanel'
import IntelligenceMap from '../components/map/IntelligenceMap'
import { useAuth } from '../contexts/AuthContext'
import { ApiError, apiRequest } from '../services/api'
import {
  getAccessibleWards,
  getFilteredIncidents,
  getOrganisationDashboardData,
  getTeamPerformanceRows,
  getWardStatistics,
} from '../services/dashboardService'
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

  const [members, setMembers] = useState<OrgMemberRow[]>([])
  const [invitations, setInvitations] = useState<OrgInviteRow[]>([])
  const [wards, setWards] = useState<WardItem[]>([])
  const [message, setMessage] = useState<{ type: 'ok' | 'err' | 'info'; text: string; devLink?: string } | null>(null)
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteRole, setInviteRole] = useState<(typeof ROLE_OPTIONS)[number]>('FIELD_OFFICER')
  const [inviteWards, setInviteWards] = useState<string[]>([])

  const accessibleWards = useMemo(
    () => getAccessibleWards({ role: 'ORGANISATION', orgType, assignedWards }),
    [orgType, assignedWards]
  )

  const filteredIncidents = useMemo(
    () =>
      getFilteredIncidents({
        role: 'ORGANISATION',
        orgType,
        assignedWards,
        filters: mapFilters,
      }),
    [orgType, assignedWards, mapFilters]
  )

  const wardStats = useMemo(
    () => getWardStatistics({ wards: accessibleWards, incidents: filteredIncidents, period: mapFilters.period }),
    [accessibleWards, filteredIncidents, mapFilters.period]
  )

  const teamPerformance = useMemo(() => getTeamPerformanceRows(orgType), [orgType])

  const dashboard = useMemo(
    () =>
      getOrganisationDashboardData({
        orgType,
        organisationName: orgName,
        assignedWards,
        filters: {
          period: mapFilters.period,
          contributionType: contribType,
          wardCode: mapFilters.wardCode,
        },
      }),
    [orgType, orgName, assignedWards, mapFilters.period, mapFilters.wardCode, contribType]
  )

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
      }
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof ApiError ? err.message : 'Unable to load organisation records.' })
    }
  }, [orgId, isOrgAdmin])

  useEffect(() => {
    if (nav === 'members') loadAdminData()
  }, [nav, loadAdminData])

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
            {assignedWards.length > 0 ? `ASSIGNED WARDS: ${assignedWards.join(', ')}` : 'AUTHORISED ORG WARDS'} · SYNTHETIC DEMO
          </div>
          <h1>{orgName}</h1>
          <p>Operational ward intelligence scoped to your organisation membership ({user?.full_name}).</p>
        </div>
      </div>

      {message && (
        <div className={`auth-alert auth-alert-${message.type === 'err' ? 'error' : message.type === 'ok' ? 'success' : 'info'}`} role="status">
          {message.text}
          {message.devLink && <div className="auth-help">Dev preview link: <a href={message.devLink}>{message.devLink}</a></div>}
        </div>
      )}

      {nav === 'overview' ? (
        <>
          <KpiCardRow items={dashboard.kpis} />

          <IntelligenceMap
            title="Ward Intelligence Map"
            subtitle="Authorised ward incident candidates, inspection statuses, and coverage gaps (synthetic demo coordinates)."
            incidents={filteredIncidents}
            wards={accessibleWards}
            filters={mapFilters}
            onFiltersChange={setMapFilters}
            height={450}
          />

          <div className="ops-two-col">
            <section className="panel">
              <div className="panel-heading">
                <div>
                  <h2>Ward-wise Incident Statistics</h2>
                  <p>No reports and insufficient data are distinguished explicitly</p>
                </div>
              </div>
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr><th>Ward</th><th>Coverage</th><th>Incidents</th><th>High Unres.</th><th>Backlog</th><th>Verified Waste</th><th>Resolved</th></tr>
                  </thead>
                  <tbody>
                    {wardStats.map((w) => (
                      <tr key={w.wardCode}>
                        <td><strong>{w.wardCode}</strong><div className="cell-sub">{w.wardName}</div></td>
                        <td><span className={`cov-pill cov-${w.coverageStatus}`}>{w.coverageStatus.replace('_', ' ')}</span></td>
                        <td>{w.totalIncidents}</td>
                        <td>{w.highPriorityUnresolved}</td>
                        <td>{w.pendingInspections}</td>
                        <td>{w.verifiedWasteKg.toFixed(1)} kg</td>
                        <td>{w.resolutionRatePct}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="panel">
              <div className="panel-heading">
                <div>
                  <h2>Field Team & Member Performance</h2>
                  <p>Inspection backlog and verified field-work output (synthetic demo)</p>
                </div>
              </div>
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr><th>Team / Unit</th><th>Wards</th><th>Completed</th><th>Backlog</th><th>Verified Waste</th></tr>
                  </thead>
                  <tbody>
                    {teamPerformance.map((t) => (
                      <tr key={t.id}>
                        <td><strong>{t.teamName}</strong><div className="cell-sub">{t.role}</div></td>
                        <td>{t.assignedWards.join(', ')}</td>
                        <td>{t.completedInspections}</td>
                        <td>{t.pendingInspections}</td>
                        <td>{t.verifiedWasteKg.toFixed(1)} kg</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>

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
            data={dashboard.contribution}
            secondaryStats={dashboard.secondaryStats}
            syntheticNotice={dashboard.syntheticNotice}
            periodResetKey={`${mapFilters.period}:${mapFilters.wardCode}:${contribType}`}
            periodSuffix={periodLabel(mapFilters.period)}
            methodologyNote="Total Reported Cases deduplicates multiple reports sharing the same incidentId into one incident. Organisation contributions = reports submitted + completed field activities. Physical waste (kg) counts verified field-work only."
          />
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
                      <td>{m.ward_ids.length ? m.ward_ids.join(', ') : 'All / Unassigned'}</td>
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
