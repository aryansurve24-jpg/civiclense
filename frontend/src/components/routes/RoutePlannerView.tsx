import { useCallback, useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { ArrowDown, ArrowUp, CheckCircle2, Route as RouteIcon, ShieldCheck } from 'lucide-react'
import { ApiError } from '../../services/api'
import {
  approveRoute,
  fetchRouteState,
  generateRoutePlan,
  reorderRouteStops,
  type RoutePlanResponse,
} from '../../services/routeApi'

export interface RoutePlannerViewProps {
  mode: 'ORGANISATION' | 'PLATFORM_ADMIN'
  organisationId?: string
  onOpenInspections?: () => void
}

const TEAM_COLORS = ['#216E39', '#2563EB', '#B54708', '#6E3EC9']

export default function RoutePlannerView({
  mode,
  organisationId,
  onOpenInspections,
}: RoutePlannerViewProps) {
  const [data, setData] = useState<RoutePlanResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [selectedTeamIds, setSelectedTeamIds] = useState<string[]>([])
  const [maxStops, setMaxStops] = useState(6)
  const [shiftMinutes, setShiftMinutes] = useState(180)
  const [urgencyFirst, setUrgencyFirst] = useState(true)
  const [approveNote, setApproveNote] = useState('')

  const hostRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<L.Map | null>(null)
  const layerRef = useRef<L.LayerGroup | null>(null)

  const loadState = useCallback(async () => {
    if (mode === 'ORGANISATION' && !organisationId) return
    setLoading(true)
    setError(null)
    try {
      const resp = await fetchRouteState(mode, organisationId)
      setData(resp)
      setSelectedTeamIds((prev) => (prev.length > 0 ? prev : resp.teams.slice(0, 1).map((t) => t.id)))
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load Route Planner.')
    } finally {
      setLoading(false)
    }
  }, [mode, organisationId])

  useEffect(() => {
    loadState()
  }, [loadState])

  const hasStops = Boolean(data && data.team_routes.some((tr) => tr.stops.length > 0))

  useEffect(() => {
    if (!hasStops || !hostRef.current || mapRef.current) return
    const map = L.map(hostRef.current, { center: [19.076, 72.9985], zoom: 13 })
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 18,
    }).addTo(map)
    layerRef.current = L.layerGroup().addTo(map)
    mapRef.current = map
    return () => {
      map.remove()
      mapRef.current = null
      layerRef.current = null
    }
  }, [hasStops])

  useEffect(() => {
    const map = mapRef.current
    const layer = layerRef.current
    if (!map || !layer || !data || !hasStops) return
    layer.clearLayers()

    const boundsPts: Array<[number, number]> = []
    data.team_routes.forEach((tr, tIdx) => {
      const color = TEAM_COLORS[tIdx % TEAM_COLORS.length]
      const polyPts: Array<[number, number]> = [[tr.depot_lat, tr.depot_lng]]
      boundsPts.push([tr.depot_lat, tr.depot_lng])

      L.circleMarker([tr.depot_lat, tr.depot_lng], {
        radius: 6,
        color: '#1C2B22',
        fillColor: '#FFFFFF',
        fillOpacity: 1,
        weight: 2,
      })
        .bindTooltip(`${tr.team_name} start point`)
        .addTo(layer)

      tr.stops.forEach((s) => {
        polyPts.push([s.lat, s.lng])
        boundsPts.push([s.lat, s.lng])
        const icon = L.divIcon({
          className: 'cl-route-pin-wrap',
          html: `<div class="cl-route-pin" style="background:${color}">${s.order}</div>`,
          iconSize: [24, 24],
          iconAnchor: [12, 12],
        })
        L.marker([s.lat, s.lng], { icon })
          .bindTooltip(
            `<strong>#${s.order} ${s.candidate_id}</strong>: ${s.title}<br/>${s.priority_band} · ${s.leg_distance_km} km leg · ETA ${s.eta_minutes}m`
          )
          .addTo(layer)
      })

      L.polyline(polyPts, { color, weight: 3, opacity: 0.85, dashArray: '6 5' }).addTo(layer)
    })

    if (boundsPts.length > 0) {
      map.fitBounds(L.latLngBounds(boundsPts), { padding: [30, 30], maxZoom: 15 })
    }
  }, [data, hasStops])

  const handlePlan = async () => {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const resp = await generateRoutePlan(
        mode,
        {
          team_ids: selectedTeamIds,
          max_stops_per_shift: maxStops,
          shift_window_minutes: shiftMinutes,
          urgency_first: urgencyFirst,
        },
        organisationId
      )
      setData(resp)
      setNotice(`Generated ${resp.team_routes.length} team route(s) (${resp.total_distance_km} km total).`)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to generate route plan.')
    } finally {
      setBusy(false)
    }
  }

  const handleMoveStop = async (teamId: string, stops: string[], idx: number, dir: -1 | 1) => {
    const target = idx + dir
    if (target < 0 || target >= stops.length) return
    const next = [...stops]
    ;[next[idx], next[target]] = [next[target], next[idx]]
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const resp = await reorderRouteStops(mode, teamId, next, organisationId)
      setData(resp)
      setNotice('Stop order updated manually. Approval reset to DRAFT until signed off again.')
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to reorder stops.')
    } finally {
      setBusy(false)
    }
  }

  const handleApprove = async () => {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const resp = await approveRoute(mode, approveNote, organisationId)
      setData(resp)
      setApproveNote('')
      setNotice('Route approved by officer. No crews were dispatched automatically.')
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to approve route.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="m6-wrap">
      {error && <div className="auth-alert auth-alert-error" role="alert">{error}</div>}
      {notice && <div className="auth-alert auth-alert-success" role="status">{notice}</div>}

      {loading && !data ? (
        <section className="panel" role="status">
          <p className="auth-card-sub">Loading approved candidates for route planning…</p>
        </section>
      ) : (
        data && (
          <>
            <section className="panel" aria-label="Route Planner controls">
              <div className="panel-heading">
                <div>
                  <h2>
                    <RouteIcon size={16} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />
                    Route Planner <span className="status-pill status-pending" style={{ marginLeft: 6 }}>Optional</span>
                  </h2>
                  <p>Routes ONLY approved open inspection candidates from Module 4, keeping urgency ahead of travel efficiency.</p>
                </div>
                <span className={`m4-appr-pill ${data.approval_status === 'OFFICER_APPROVED' ? 'm4-appr-approved' : 'm4-appr-draft'}`}>
                  {data.approval_status.replace(/_/g, ' ')}
                </span>
              </div>

              <div className="m3-notice-bar">
                <ShieldCheck size={14} />
                <span>{data.dispatch_notice} {data.solver_note}</span>
              </div>

              {data.eligible_candidates.length === 0 ? (
                <div className="issue-empty-state" role="status">
                  <strong>No approved open inspection candidates available to route</strong>
                  <span>Approve at least one candidate in Inspection Management (Module 4) before planning a shift route.</span>
                  {onOpenInspections && (
                    <button type="button" className="auth-btn-primary" style={{ marginTop: 8, alignSelf: 'center' }} onClick={onOpenInspections}>
                      Open Inspection Management
                    </button>
                  )}
                </div>
              ) : (
                <div className="m6-controls-grid">
                  <label className="map-filter-item">
                    <span>Field teams</span>
                    <select
                      multiple
                      value={selectedTeamIds}
                      onChange={(e) => setSelectedTeamIds(Array.from(e.target.selectedOptions, (o) => o.value))}
                      style={{ minHeight: 54 }}
                    >
                      {data.teams.map((t) => (
                        <option key={t.id} value={t.id}>{t.team_name} ({t.role})</option>
                      ))}
                    </select>
                  </label>
                  <label className="map-filter-item">
                    <span>Max stops / team shift</span>
                    <input type="number" min={1} max={20} value={maxStops} onChange={(e) => setMaxStops(Number(e.target.value))} />
                  </label>
                  <label className="map-filter-item">
                    <span>Shift window (min)</span>
                    <input type="number" min={30} max={600} step={15} value={shiftMinutes} onChange={(e) => setShiftMinutes(Number(e.target.value))} />
                  </label>
                  <label className="map-filter-item">
                    <span>Ordering rule</span>
                    <button
                      type="button"
                      className={`gh-preset-btn ${urgencyFirst ? 'active' : ''}`}
                      onClick={() => setUrgencyFirst((v) => !v)}
                      aria-pressed={urgencyFirst}
                    >
                      {urgencyFirst ? 'Urgency first (ON)' : 'Distance only'}
                    </button>
                  </label>
                  <div className="map-filter-item" style={{ justifyContent: 'flex-end' }}>
                    <button type="button" className="auth-btn-primary" disabled={busy} onClick={handlePlan}>
                      <RouteIcon size={14} /> {busy ? 'Planning…' : 'Generate Route Plan'}
                    </button>
                  </div>
                </div>
              )}

              <div className="m3-summary-grid" style={{ marginTop: 12 }}>
                <div><small>ELIGIBLE APPROVED</small><strong>{data.eligible_candidates.length}</strong></div>
                <div><small>TEAM ROUTES</small><strong>{data.team_routes.length}</strong></div>
                <div><small>TOTAL DISTANCE</small><strong>{data.total_distance_km} km</strong></div>
                <div><small>VS. UNOPTIMISED</small><strong>{data.distance_saved_km >= 0 ? `−${data.distance_saved_km}` : `+${Math.abs(data.distance_saved_km)}`} km</strong></div>
                <div><small>MAX SHIFT ETA</small><strong>{data.estimated_duration_minutes} min</strong></div>
                <div><small>UNROUTED OVERFLOW</small><strong>{data.unrouted_candidates.length}</strong></div>
              </div>
            </section>

            {hasStops && (
              <>
                <section className="panel map-panel" aria-label="Planned route map">
                  <div className="map-header">
                    <div>
                      <h2>Route Sequence Map</h2>
                      <p>Numbered stops follow manual or optimized sequence (synthetic coordinates).</p>
                    </div>
                  </div>
                  <div ref={hostRef} className="leaflet-host" style={{ height: 380 }} />
                </section>

                <div className="ops-two-col">
                  {data.team_routes.map((tr) => {
                    const idList = tr.stops.map((s) => s.candidate_id)
                    return (
                      <section className="panel" key={tr.team_id}>
                        <div className="panel-heading">
                          <div>
                            <h2>{tr.team_name}</h2>
                            <p>{tr.stops.length} stops · {tr.total_distance_km} km · ~{tr.estimated_duration_minutes} min (unoptimised: {tr.unoptimized_distance_km} km)</p>
                          </div>
                        </div>
                        <div className="table-scroll">
                          <table className="data-table">
                            <thead>
                              <tr><th>#</th><th>Candidate</th><th>Priority</th><th>Leg</th><th>ETA</th><th>Status</th><th>Reorder</th></tr>
                            </thead>
                            <tbody>
                              {tr.stops.map((s, idx) => (
                                <tr key={s.candidate_id}>
                                  <td><strong className="rank-num">#{s.order}</strong></td>
                                  <td>
                                    <strong>{s.candidate_id}</strong>
                                    <div className="cell-sub">{s.ward_code} · {s.category}</div>
                                  </td>
                                  <td><span className={`prio-badge prio-${s.priority_band.toLowerCase()}`}>{s.priority_band}</span></td>
                                  <td>{s.leg_distance_km} km</td>
                                  <td>{s.eta_minutes}m</td>
                                  <td><span className="cell-sub">{s.stop_status.replace(/_/g, ' ')}</span></td>
                                  <td className="table-actions">
                                    <button type="button" className="tbl-btn" disabled={busy || idx === 0} onClick={() => handleMoveStop(tr.team_id, idList, idx, -1)} aria-label="Move stop up">
                                      <ArrowUp size={12} />
                                    </button>
                                    <button type="button" className="tbl-btn" disabled={busy || idx === tr.stops.length - 1} onClick={() => handleMoveStop(tr.team_id, idList, idx, 1)} aria-label="Move stop down">
                                      <ArrowDown size={12} />
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </section>
                    )
                  })}
                </div>

                <section className="panel">
                  <div className="panel-heading">
                    <div>
                      <h2>Officer Route Approval</h2>
                      <p>
                        {data.approval_status === 'OFFICER_APPROVED' && data.approved_by
                          ? `Approved by ${data.approved_by} at ${new Date(data.approved_at || '').toLocaleString()}. No automatic dispatch performed.`
                          : 'Review stop order and shift duration before recording human approval.'}
                      </p>
                    </div>
                  </div>
                  <div className="admin-inline-form">
                    <input
                      type="text"
                      placeholder="Optional officer sign-off note…"
                      value={approveNote}
                      onChange={(e) => setApproveNote(e.target.value)}
                    />
                    <button type="button" className="auth-btn-primary" disabled={busy} onClick={handleApprove}>
                      <CheckCircle2 size={14} /> Approve Route (No Auto-Dispatch)
                    </button>
                  </div>
                </section>
              </>
            )}

            {data.unrouted_candidates.length > 0 && (
              <section className="panel">
                <div className="panel-heading">
                  <div>
                    <h2>Unrouted Overflow ({data.unrouted_candidates.length})</h2>
                    <p>Exceeded shift stop/time capacity — increase max stops, shift window, or add teams.</p>
                  </div>
                </div>
                <div className="issue-breakdown-strip" style={{ marginTop: 0, borderTop: 0, paddingTop: 0 }}>
                  {data.unrouted_candidates.map((c) => (
                    <span className="issue-breakdown-chip" key={c.candidate_id}>
                      <b>{c.candidate_id}</b> ({c.ward_code}, {c.priority_band})
                    </span>
                  ))}
                </div>
              </section>
            )}
          </>
        )
      )}
    </div>
  )
}
