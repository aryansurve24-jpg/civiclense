import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, ClipboardCheck, Clock, ShieldCheck } from 'lucide-react'
import { ApiError } from '../../services/api'
import {
  fetchAdminInspections,
  fetchOrganisationInspections,
  updateAdminInspection,
  updateOrganisationInspection,
  type InspectionOutcome,
  type InspectionQuery,
  type InspectionQueueItem,
  type InspectionQueueResponse,
} from '../../services/inspectionApi'

export interface InspectionManagementViewProps {
  mode: 'ORGANISATION' | 'PLATFORM_ADMIN'
  organisationId?: string
  onOpenMembers?: () => void
}

const OUTCOMES: Array<{ value: InspectionOutcome; label: string }> = [
  { value: 'pending', label: 'Pending' },
  { value: 'verified', label: 'Verified' },
  { value: 'not_found', label: 'Not found' },
  { value: 'duplicate', label: 'Duplicate' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'deferred', label: 'Deferred' },
]

export default function InspectionManagementView({
  mode,
  organisationId,
  onOpenMembers,
}: InspectionManagementViewProps) {
  const [query, setQuery] = useState<InspectionQuery>({
    period: 'last_12_months',
    stateCity: 'all',
    wardCode: 'all',
    organisationId: 'all',
    category: 'all',
    outcome: 'all',
    approvalState: 'all',
  })

  const [data, setData] = useState<InspectionQueueResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const [teamId, setTeamId] = useState('')
  const [staffName, setStaffName] = useState('')
  const [targetDate, setTargetDate] = useState('')
  const [outcomeChoice, setOutcomeChoice] = useState<InspectionOutcome>('pending')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const loadQueue = useCallback(async () => {
    if (mode === 'ORGANISATION' && !organisationId) return
    setLoading(true)
    setError(null)
    try {
      const resp =
        mode === 'ORGANISATION'
          ? await fetchOrganisationInspections(organisationId!, query)
          : await fetchAdminInspections(query)
      setData(resp)
      setSelectedId((prev) => {
        if (prev && resp.items.some((i) => i.candidate_id === prev)) return prev
        return resp.items[0]?.candidate_id ?? null
      })
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load inspection queue.')
    } finally {
      setLoading(false)
    }
  }, [mode, organisationId, query])

  useEffect(() => {
    loadQueue()
  }, [loadQueue])

  const selected: InspectionQueueItem | null =
    data?.items.find((it) => it.candidate_id === selectedId) ?? null

  useEffect(() => {
    if (!selected) return
    setTeamId(selected.assigned_team_id || '')
    setStaffName(selected.assigned_staff || '')
    setTargetDate(selected.target_date || '')
    setOutcomeChoice(selected.proposed_outcome || selected.outcome)
    setNote('')
    setFeedback(null)
  }, [selected?.candidate_id]) // eslint-disable-line react-hooks/exhaustive-deps

  const submitUpdate = async (humanApproved: boolean) => {
    if (!selected) return
    setSaving(true)
    setFeedback(null)
    try {
      const payload = {
        assigned_team_id: teamId || null,
        assigned_staff: staffName.trim() || null,
        target_date: targetDate || null,
        outcome: outcomeChoice,
        note: note.trim() || null,
        human_approved: humanApproved,
      }
      const updated =
        mode === 'ORGANISATION'
          ? await updateOrganisationInspection(organisationId!, selected.candidate_id, payload)
          : await updateAdminInspection(selected.candidate_id, payload)
      setFeedback({
        type: 'ok',
        text: humanApproved
          ? `Outcome '${updated.outcome.replace(/_/g, ' ')}' approved and recorded in history.`
          : `Saved. Proposed outcome '${(updated.proposed_outcome || updated.outcome).replace(/_/g, ' ')}' awaits human approval.`,
      })
      setNote('')
      await loadQueue()
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Failed to update inspection.' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="m4-insp-wrap">
      {error && <div className="auth-alert auth-alert-error" role="alert">{error}</div>}

      {loading && !data ? (
        <section className="panel" role="status">
          <p className="auth-card-sub">Loading inspection queue from backend API…</p>
        </section>
      ) : data && data.data_scope_note ? (
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2><ClipboardCheck size={16} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />Inspection Management</h2>
              <p>{data.data_scope_note}</p>
            </div>
          </div>
          {mode === 'ORGANISATION' && onOpenMembers && (
            <button type="button" className="auth-btn-primary" onClick={onOpenMembers}>
              Assign wards in Member Management
            </button>
          )}
        </section>
      ) : (
        data && (
          <>
            <section className="panel" aria-label="Inspection workflow summary">
              <div className="panel-heading">
                <div>
                  <h2>
                    <ClipboardCheck size={16} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />
                    Inspection Management — Human-in-the-Loop Queue
                  </h2>
                  <p>Assign field staff, set target dates, propose outcomes, and require explicit human approval before finalizing.</p>
                </div>
                <span className="status-pill status-pending">
                  <ShieldCheck size={12} style={{ verticalAlign: 'text-bottom', marginRight: 4 }} />
                  {data.summary.pending_approval_count} awaiting approval
                </span>
              </div>

              <div className="m3-notice-bar">
                <ShieldCheck size={14} />
                <span>{data.persistence_notice}</span>
              </div>

              <div className="m3-summary-grid">
                <div><small>TOTAL QUEUE</small><strong>{data.summary.total_candidates}</strong></div>
                <div><small>PENDING</small><strong>{data.summary.pending_count}</strong></div>
                <div><small>AWAITING APPROVAL</small><strong className="m3-amber">{data.summary.pending_approval_count}</strong></div>
                <div><small>VERIFIED</small><strong>{data.summary.verified_count}</strong></div>
                <div><small>DUPLICATE / NOT FOUND</small><strong>{data.summary.duplicate_count + data.summary.not_found_count}</strong></div>
                <div><small>RESOLVED / DEFERRED</small><strong>{data.summary.resolved_count + data.summary.deferred_count}</strong></div>
              </div>
            </section>

            <section className="panel" aria-label="Ranked candidate inspection queue">
              <div className="map-filter-row" style={{ borderTop: 0, paddingLeft: 0, paddingRight: 0 }}>
                <label className="map-filter-item">
                  <span>Time window</span>
                  <select value={query.period} onChange={(e) => setQuery({ ...query, period: e.target.value as InspectionQuery['period'] })}>
                    <option value="last_12_months">Last 12 months</option>
                    <option value="last_90_days">Last 90 days</option>
                    <option value="last_30_days">Last 30 days</option>
                  </select>
                </label>

                {mode === 'PLATFORM_ADMIN' && (
                  <>
                    <label className="map-filter-item">
                      <span>State / City</span>
                      <select value={query.stateCity} onChange={(e) => setQuery({ ...query, stateCity: e.target.value, wardCode: 'all' })}>
                        <option value="all">All regions</option>
                        {data.filter_options.state_cities.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                    </label>
                    <label className="map-filter-item">
                      <span>Organisation</span>
                      <select value={query.organisationId} onChange={(e) => setQuery({ ...query, organisationId: e.target.value, wardCode: 'all' })}>
                        <option value="all">All organisations</option>
                        {data.filter_options.organisations.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                    </label>
                  </>
                )}

                <label className="map-filter-item">
                  <span>Ward</span>
                  <select value={query.wardCode} onChange={(e) => setQuery({ ...query, wardCode: e.target.value })}>
                    <option value="all">All authorised wards</option>
                    {data.filter_options.wards.map((w) => <option key={w.value} value={w.value}>{w.label}</option>)}
                  </select>
                </label>

                <label className="map-filter-item">
                  <span>Category</span>
                  <select value={query.category} onChange={(e) => setQuery({ ...query, category: e.target.value })}>
                    <option value="all">All categories</option>
                    <option value="Waste and sanitation">Waste &amp; sanitation</option>
                    <option value="Drainage">Drainage</option>
                    <option value="Roads and walkability">Roads &amp; walkability</option>
                    <option value="Streetlights">Streetlights</option>
                  </select>
                </label>

                <label className="map-filter-item">
                  <span>Outcome</span>
                  <select value={query.outcome} onChange={(e) => setQuery({ ...query, outcome: e.target.value })}>
                    <option value="all">All outcomes</option>
                    {OUTCOMES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </label>

                <label className="map-filter-item">
                  <span>Approval</span>
                  <select value={query.approvalState} onChange={(e) => setQuery({ ...query, approvalState: e.target.value })}>
                    <option value="all">All states</option>
                    <option value="DRAFT">Draft</option>
                    <option value="PENDING_APPROVAL">Pending approval</option>
                    <option value="APPROVED">Approved</option>
                  </select>
                </label>
              </div>

              {data.items.length === 0 ? (
                <div className="issue-empty-state" role="status" style={{ marginTop: 12 }}>
                  <strong>No inspection candidates match the current filters</strong>
                  <span>Adjust outcome, approval state, ward, or category filters above.</span>
                </div>
              ) : (
                <div className="m3-workspace">
                  <div className="table-scroll">
                    <table className="data-table ranked-table">
                      <thead>
                        <tr>
                          <th>Candidate</th>
                          <th>Priority (0–10)</th>
                          <th>Confidence</th>
                          <th>Assigned</th>
                          <th>Target Date</th>
                          <th>Outcome</th>
                          <th>Approval</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.items.map((item) => {
                          const isSel = selected?.candidate_id === item.candidate_id
                          return (
                            <tr
                              key={item.candidate_id}
                              className={isSel ? 'ranked-row-selected' : undefined}
                              style={{ cursor: 'pointer' }}
                              onClick={() => setSelectedId(item.candidate_id)}
                            >
                              <td>
                                <strong>{item.candidate_id}</strong>
                                <div className="cell-sub">{item.ward_code} · {item.category}</div>
                                {item.linked_report_ids.length > 0 && (
                                  <div className="cell-sub">{item.linked_report_ids.length} source report(s)</div>
                                )}
                              </td>
                              <td>
                                <span className={`prio-badge prio-${item.priority_band.toLowerCase()}`}>
                                  {item.priority_score.toFixed(2)}
                                </span>
                              </td>
                              <td className="num-col">{Math.round(item.confidence_score)}%</td>
                              <td>
                                {item.assigned_staff || <span className="cell-sub">Unassigned</span>}
                              </td>
                              <td>{item.target_date || '—'}</td>
                              <td>
                                <strong>{item.outcome.replace(/_/g, ' ')}</strong>
                                {item.proposed_outcome && (
                                  <div className="cell-sub">Proposed: {item.proposed_outcome.replace(/_/g, ' ')}</div>
                                )}
                              </td>
                              <td>
                                <span className={`m4-appr-pill m4-appr-${item.approval_state.toLowerCase()}`}>
                                  {item.approval_state.replace(/_/g, ' ')}
                                </span>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>

                  {selected && (
                    <aside className="m3-detail-panel" aria-label="Inspection workflow editor">
                      <div className="m3-detail-head">
                        <span className={`prio-badge prio-${selected.priority_band.toLowerCase()}`}>
                          {selected.priority_band} · {selected.priority_score.toFixed(2)}/10 · Conf {Math.round(selected.confidence_score)}%
                        </span>
                        <h3>{selected.title}</h3>
                        <small>{selected.candidate_id} · {selected.cell_id} · {selected.ward_name} · {selected.evidence_freshness}</small>
                      </div>

                      <div className="map-evidence-box" style={{ marginTop: 10 }}>
                        <strong>Evidence &amp; duplicate traceability</strong>
                        <p>{selected.evidence_summary}</p>
                        <small>
                          Preserved source reports ({selected.linked_report_ids.length}):{' '}
                          {selected.linked_report_ids.length > 0 ? selected.linked_report_ids.join(', ') : 'None (non-complaint signal)'}
                        </small>
                      </div>

                      {feedback && (
                        <div className={`auth-alert auth-alert-${feedback.type === 'ok' ? 'success' : 'error'}`} role="status" style={{ margin: '10px 0' }}>
                          {feedback.text}
                        </div>
                      )}

                      <div className="m4-form">
                        <label>
                          <span>Assigned team</span>
                          <select value={teamId} onChange={(e) => setTeamId(e.target.value)}>
                            <option value="">Select team…</option>
                            {data.teams.map((t) => (
                              <option key={t.id} value={t.id}>{t.team_name} ({t.role})</option>
                            ))}
                          </select>
                        </label>
                        <label>
                          <span>Assigned staff member</span>
                          <input type="text" placeholder="e.g. Inspector A. Deshmukh" value={staffName} onChange={(e) => setStaffName(e.target.value)} />
                        </label>
                        <label>
                          <span>Target inspection date</span>
                          <input type="date" value={targetDate} onChange={(e) => setTargetDate(e.target.value)} />
                        </label>
                        <label>
                          <span>Inspection outcome</span>
                          <select value={outcomeChoice} onChange={(e) => setOutcomeChoice(e.target.value as InspectionOutcome)}>
                            {OUTCOMES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                          </select>
                        </label>
                        <label>
                          <span>Field / review note</span>
                          <textarea rows={2} placeholder="Document observations or approval reason…" value={note} onChange={(e) => setNote(e.target.value)} />
                        </label>
                        <div className="m4-actions">
                          <button type="button" className="auth-btn-secondary" disabled={saving} onClick={() => submitUpdate(false)}>
                            Save / Propose
                          </button>
                          <button type="button" className="auth-btn-primary" disabled={saving} onClick={() => submitUpdate(true)}>
                            <CheckCircle2 size={14} /> Approve &amp; Finalize
                          </button>
                        </div>
                      </div>

                      <div className="m4-history">
                        <strong>
                          <Clock size={12} style={{ verticalAlign: 'text-bottom', marginRight: 4 }} />
                          Retained inspection history ({selected.history.length})
                        </strong>
                        <ul>
                          {[...selected.history].reverse().map((h, i) => (
                            <li key={`${h.timestamp}-${i}`}>
                              <div>
                                <b>{h.action.replace(/_/g, ' ')}</b>{' '}
                                <span className="cell-sub">· {h.previous_outcome} → {h.new_outcome} {h.human_approved ? '(Approved)' : '(Awaiting approval)'}</span>
                              </div>
                              <small>{new Date(h.timestamp).toLocaleString()} · {h.actor_email} ({h.actor_role})</small>
                              {h.note && <p>{h.note}</p>}
                            </li>
                          ))}
                        </ul>
                      </div>
                    </aside>
                  )}
                </div>
              )}
            </section>
          </>
        )
      )}
    </div>
  )
}
