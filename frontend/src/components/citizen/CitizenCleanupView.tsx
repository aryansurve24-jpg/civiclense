import { useState, type FormEvent } from 'react'
import { CheckCircle2, Clock, Sparkles, Users } from 'lucide-react'
import { ApiError } from '../../services/api'
import {
  logCitizenFieldActivity,
  toggleCitizenMissionRsvp,
  type CitizenFieldActivityType,
  type CitizenWorkspaceResponse,
} from '../../services/citizenActionApi'
import type { IncidentCategory } from '../../types/dashboard'

export interface CitizenCleanupViewProps {
  workspace: CitizenWorkspaceResponse | null
  loading: boolean
  onRefresh: () => void
  onGoToAccount: () => void
}

const CATEGORIES: IncidentCategory[] = [
  'Waste and sanitation',
  'Drainage',
  'Roads and walkability',
  'Streetlights',
]

export default function CitizenCleanupView({
  workspace,
  loading,
  onRefresh,
  onGoToAccount,
}: CitizenCleanupViewProps) {
  const [activityType, setActivityType] = useState<CitizenFieldActivityType>('cleanup')
  const [category, setCategory] = useState<IncidentCategory>('Waste and sanitation')
  const [missionId, setMissionId] = useState<string>('')
  const [weightKg, setWeightKg] = useState('3.5')
  const [locationNote, setLocationNote] = useState('')
  const [summary, setSummary] = useState('')
  const [busyMission, setBusyMission] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const handleToggleRsvp = async (id: string) => {
    setBusyMission(id)
    setNotice(null)
    try {
      const updated = await toggleCitizenMissionRsvp(id)
      setNotice({
        type: 'ok',
        text: updated.joined_by_me
          ? `You joined "${updated.title}".`
          : `You left "${updated.title}".`,
      })
      onRefresh()
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Could not update cleanup RSVP.',
      })
    } finally {
      setBusyMission(null)
    }
  }

  const handleLogActivity = async (e: FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    setNotice(null)
    try {
      const kg = activityType === 'awareness' ? 0 : Number(weightKg)
      const created = await logCitizenFieldActivity({
        activity_type: activityType,
        category,
        mission_id: missionId || undefined,
        waste_weight_kg: Number.isFinite(kg) ? kg : 0,
        location_note: locationNote,
        summary,
      })
      setLocationNote('')
      setSummary('')
      setWeightKg(activityType === 'awareness' ? '0' : '3.5')
      setNotice({
        type: 'ok',
        text: `Logged ${created.id} (${created.verification_status.replace(/_/g, ' ')}). It will count toward verified waste kg and the 3D truck only after officer verification.`,
      })
      onRefresh()
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Could not log field activity.',
      })
    } finally {
      setSubmitting(false)
    }
  }

  if (loading && !workspace) {
    return (
      <section className="panel" role="status">
        <p className="auth-card-sub">Loading cleanup drives and field activity log…</p>
      </section>
    )
  }

  if (!workspace?.ward_associated) {
    return (
      <section className="panel">
        <div className="ward-empty-box">
          <p>Associate your personal ward in Account Details to join cleanup drives and log field work.</p>
          <button type="button" className="auth-btn-primary" onClick={onGoToAccount}>
            Select your ward
          </button>
        </div>
      </section>
    )
  }

  return (
    <div className="m3-intel-wrap">
      {notice && (
        <div className={`auth-alert auth-alert-${notice.type === 'ok' ? 'success' : 'error'}`} role="status">
          {notice.text}
        </div>
      )}

      <section className="panel" aria-label="Ward cleanup drives">
        <div className="panel-heading">
          <div>
            <h2>
              <Users size={16} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />
              Open Cleanup Drives — {workspace.ward_name || workspace.ward_code}
            </h2>
            <p>Join upcoming community cleanups alongside NGO &amp; municipal teams in your ward.</p>
          </div>
          <span className="status-pill status-active">
            {workspace.summary.my_joined_missions_count} joined
          </span>
        </div>

        <div className="cit-mission-grid">
          {workspace.missions.map((m) => (
            <article key={m.id} className={`cit-mission-card ${m.joined_by_me ? 'joined' : ''}`}>
              <div className="cit-list-head">
                <small className="cell-sub">{m.id} · {m.scheduled_date}</small>
                <span className={`m4-appr-pill ${m.joined_by_me ? 'm4-appr-approved' : 'm4-appr-draft'}`}>
                  {m.joined_by_me ? 'Joined' : m.status}
                </span>
              </div>
              <h3>{m.title}</h3>
              <p className="cell-sub">
                {m.category} · {m.meeting_landmark} ({m.target_zone} zone)
              </p>
              <div className="cit-mission-foot">
                <small className="cell-sub">{m.slots_taken}/{m.slots_total} volunteers · {m.organiser_label}</small>
                <button
                  type="button"
                  className={m.joined_by_me ? 'auth-btn-secondary' : 'auth-btn-primary'}
                  disabled={busyMission === m.id || (!m.joined_by_me && m.status === 'FULL')}
                  onClick={() => handleToggleRsvp(m.id)}
                >
                  {busyMission === m.id ? 'Updating…' : m.joined_by_me ? 'Leave drive' : 'Join cleanup'}
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>

      <div className="cit-action-grid">
        <section className="panel" aria-label="Log completed field activity">
          <div className="panel-heading">
            <div>
              <h2>
                <Sparkles size={16} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />
                Log Cleanup / Field Activity
              </h2>
              <p>Record cleanup, collection, segregation, or awareness work you completed.</p>
            </div>
          </div>

          <div className="m3-notice-bar">
            <Clock size={14} />
            <span>{workspace.verification_policy}</span>
          </div>

          <form className="m4-form" onSubmit={handleLogActivity}>
            <div className="cit-form-2col">
              <label>
                <span>Activity type</span>
                <select
                  value={activityType}
                  onChange={(e) => {
                    const next = e.target.value as CitizenFieldActivityType
                    setActivityType(next)
                    if (next === 'awareness') setWeightKg('0')
                  }}
                >
                  <option value="cleanup">Cleanup</option>
                  <option value="collection">Waste collection</option>
                  <option value="segregation">Segregation</option>
                  <option value="awareness">Awareness walk (0 kg)</option>
                </select>
              </label>
              <label>
                <span>Issue category</span>
                <select value={category} onChange={(e) => setCategory(e.target.value as IncidentCategory)}>
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </label>
            </div>

            <div className="cit-form-2col">
              <label>
                <span>Linked cleanup drive (optional)</span>
                <select value={missionId} onChange={(e) => setMissionId(e.target.value)}>
                  <option value="">Independent neighbourhood action</option>
                  {workspace.missions.map((m) => (
                    <option key={m.id} value={m.id}>{m.id} — {m.title}</option>
                  ))}
                </select>
              </label>
              <label>
                <span>Waste weighed (kg)</span>
                <input
                  type="number"
                  step="0.1"
                  min={0}
                  max={500}
                  disabled={activityType === 'awareness'}
                  value={activityType === 'awareness' ? '0' : weightKg}
                  onChange={(e) => setWeightKg(e.target.value)}
                />
              </label>
            </div>

            <label>
              <span>Location note</span>
              <input
                type="text"
                required
                minLength={2}
                maxLength={160}
                placeholder="e.g. Corner footpath near community park"
                value={locationNote}
                onChange={(e) => setLocationNote(e.target.value)}
              />
            </label>

            <label>
              <span>Work summary</span>
              <textarea
                required
                rows={3}
                minLength={6}
                maxLength={600}
                placeholder="Describe what was cleared/segregated and where the bags were handed over."
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
              />
            </label>

            <div className="m4-actions">
              <button type="submit" className="auth-btn-primary" disabled={submitting}>
                {submitting ? 'Logging…' : 'Submit for verification'}
              </button>
            </div>
          </form>
        </section>

        <section className="panel" aria-label="My logged field activities">
          <div className="panel-heading">
            <div>
              <h2>My Field Activity Log ({workspace.my_activities.length})</h2>
              <p>
                Pending review: <strong>{workspace.summary.my_pending_waste_kg.toFixed(1)} kg</strong> ·
                Verified this session: <strong>{workspace.summary.my_verified_waste_kg.toFixed(1)} kg</strong>
              </p>
            </div>
          </div>

          {workspace.my_activities.length === 0 ? (
            <div className="issue-empty-state" role="status">
              <strong>No cleanup activities logged in this session yet</strong>
              <span>Every logged activity waits for verification before affecting verified waste totals.</span>
            </div>
          ) : (
            <ul className="cit-list">
              {workspace.my_activities.map((act) => (
                <li key={act.id} className="cit-list-item">
                  <div className="cit-list-head">
                    <strong>{act.activity_type.toUpperCase()} · {act.waste_weight_kg.toFixed(1)} kg</strong>
                    <span className={`m4-appr-pill ${act.verification_status === 'VERIFIED' ? 'm4-appr-approved' : 'm4-appr-pending_approval'}`}>
                      {act.verification_status === 'VERIFIED' ? <CheckCircle2 size={10} /> : null}{' '}
                      {act.verification_status.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <small className="cell-sub">
                    {act.id} · {act.category} · {act.location_note}
                    {act.mission_id ? ` · ${act.mission_id}` : ''}
                  </small>
                  <p>{act.summary}</p>
                  <small className="cell-sub" style={{ display: 'block', marginTop: 4 }}>
                    {act.verification_note}
                  </small>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}
