import { useCallback, useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { AlertCircle, Clock, FileWarning, Layers, Map as MapIcon, ShieldAlert, X } from 'lucide-react'
import { ApiError } from '../../services/api'
import {
  fetchAdminWardMap,
  fetchOrganisationWardMap,
  type MapCandidateMarker,
  type MapReportMarker,
  type SpatialGridCell,
  type WardIntelligenceMapResponse,
  type WardMapQuery,
} from '../../services/mapApi'
import type { IncidentCategory, IncidentPriority } from '../../types/dashboard'

export interface WardIntelligenceMapViewProps {
  mode: 'ORGANISATION' | 'PLATFORM_ADMIN'
  organisationId?: string
  onOpenMembers?: () => void
}

const PRIORITY_COLOR: Record<IncidentPriority, string> = {
  HIGH: '#B42318',
  MEDIUM: '#B54708',
  LOW: '#216E39',
}

const CATEGORY_GLYPH: Record<IncidentCategory, string> = {
  'Waste and sanitation': 'W',
  Drainage: 'D',
  'Roads and walkability': 'R',
  Streetlights: 'S',
}

function gapFillColor(gap: number): string {
  if (gap >= 0.72) return '#B42318'
  if (gap >= 0.55) return '#D97706'
  if (gap >= 0.35) return '#F59E0B'
  return '#216E39'
}

function densityFillColor(norm: number): string {
  if (norm >= 0.75) return '#0E4429'
  if (norm >= 0.5) return '#196127'
  if (norm >= 0.25) return '#239A3B'
  if (norm > 0) return '#7BC96F'
  return '#EBEDF0'
}

export default function WardIntelligenceMapView({
  mode,
  organisationId,
  onOpenMembers,
}: WardIntelligenceMapViewProps) {
  const [query, setQuery] = useState<WardMapQuery>({
    period: 'last_12_months',
    stateCity: 'all',
    wardCode: 'all',
    organisationId: 'all',
    category: 'all',
    severity: 'all',
    minConfidence: 0,
    status: 'all',
  })

  const [data, setData] = useState<WardIntelligenceMapResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Independent Module 2 map layer toggles
  const [showGrid, setShowGrid] = useState(true)
  const [showCandidates, setShowCandidates] = useState(true)
  const [showReports, setShowReports] = useState(true)
  const [heatmapLayer, setHeatmapLayer] = useState<'none' | 'report_density' | 'reporting_gap'>('reporting_gap')

  const [selectedCandidate, setSelectedCandidate] = useState<MapCandidateMarker | null>(null)
  const [selectedReport, setSelectedReport] = useState<MapReportMarker | null>(null)

  const mapHostRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<L.Map | null>(null)
  const gridLayerRef = useRef<L.LayerGroup | null>(null)
  const reportLayerRef = useRef<L.LayerGroup | null>(null)
  const candLayerRef = useRef<L.LayerGroup | null>(null)
  const lastFitKeyRef = useRef<string>('')

  const loadMap = useCallback(async () => {
    if (mode === 'ORGANISATION' && !organisationId) return
    setLoading(true)
    setError(null)
    try {
      const resp =
        mode === 'ORGANISATION'
          ? await fetchOrganisationWardMap(organisationId!, query)
          : await fetchAdminWardMap(query)
      setData(resp)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load Ward Intelligence Map.')
    } finally {
      setLoading(false)
    }
  }, [mode, organisationId, query])

  useEffect(() => {
    loadMap()
  }, [loadMap])

  // Clear stale drawer selection when filters exclude it
  useEffect(() => {
    if (!data) return
    if (selectedCandidate && !data.candidates.some((c) => c.candidate_id === selectedCandidate.candidate_id)) {
      setSelectedCandidate(null)
    }
    if (selectedReport && !data.reports.some((r) => r.id === selectedReport.id)) {
      setSelectedReport(null)
    }
  }, [data, selectedCandidate, selectedReport])

  const hasWards = Boolean(data && data.wards.length > 0)

  // Initialize Leaflet map once spatial scope exists
  useEffect(() => {
    if (!hasWards || !mapHostRef.current || mapRef.current) return
    const map = L.map(mapHostRef.current, {
      center: [19.076, 72.9985],
      zoom: 13,
      zoomControl: true,
    })

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 18,
    }).addTo(map)

    gridLayerRef.current = L.layerGroup().addTo(map)
    reportLayerRef.current = L.layerGroup().addTo(map)
    candLayerRef.current = L.layerGroup().addTo(map)
    mapRef.current = map

    return () => {
      map.remove()
      mapRef.current = null
      gridLayerRef.current = null
      reportLayerRef.current = null
      candLayerRef.current = null
      lastFitKeyRef.current = ''
    }
  }, [hasWards])

  // Fit bounds when ward scope changes
  useEffect(() => {
    const map = mapRef.current
    if (!map || !data || data.wards.length === 0) return
    const fitKey = `${query.stateCity || 'all'}|${query.organisationId || 'all'}|${query.wardCode}|${data.wards.map((w) => w.code).join(',')}`
    if (lastFitKeyRef.current === fitKey) return
    lastFitKeyRef.current = fitKey
    const pts: Array<[number, number]> = []
    data.wards.forEach((w) => w.boundary.forEach((p) => pts.push(p)))
    if (pts.length > 0) {
      map.fitBounds(L.latLngBounds(pts), { padding: [28, 28], maxZoom: 15 })
    }
  }, [data, query.stateCity, query.organisationId, query.wardCode])

  // Render ward boundaries + 3×3 spatial grid + optional density/gap heatmap
  useEffect(() => {
    const layer = gridLayerRef.current
    if (!layer || !data) return
    layer.clearLayers()

    if (showGrid || heatmapLayer !== 'none') {
      data.grid_cells.forEach((cell: SpatialGridCell) => {
        const isInsuff = cell.data_sufficiency === 'INSUFFICIENT_DATA'
        let stroke = '#4E5D53'
        let fill = 'transparent'
        let fillOpacity = 0
        let dashArray: string | undefined = undefined

        if (isInsuff) {
          stroke = '#7C3AED'
          fill = '#7C3AED'
          fillOpacity = heatmapLayer === 'none' ? 0.08 : 0.16
          dashArray = '5 4'
        } else if (heatmapLayer === 'reporting_gap') {
          fill = gapFillColor(cell.reporting_gap)
          stroke = fill
          fillOpacity = 0.24
        } else if (heatmapLayer === 'report_density') {
          fill = densityFillColor(cell.report_density_norm)
          stroke = cell.report_count > 0 ? '#196127' : '#8C959F'
          fillOpacity = cell.report_count > 0 ? 0.3 : 0.1
        }

        const poly = L.polygon(cell.boundary, {
          color: stroke,
          weight: showGrid ? 1 : 0.6,
          dashArray,
          fillColor: fill,
          fillOpacity,
        })
        poly.bindTooltip(
          `<div class="map-ward-tip"><strong>${cell.cell_id}</strong> (${cell.zone_label})<br/>${
            isInsuff
              ? 'Insufficient data — not rated low risk'
              : `Reports: ${cell.report_count} · Candidates: ${cell.candidate_count}<br/>P(report|issue): ${cell.reporting_propensity.toFixed(2)} · Gap: ${cell.reporting_gap.toFixed(2)}`
          }</div>`,
          { sticky: true }
        )
        poly.on('click', () => {
          setQuery((prev) => ({
            ...prev,
            wardCode: prev.wardCode === cell.ward_code ? 'all' : cell.ward_code,
          }))
        })
        poly.addTo(layer)
      })
    }

    // Crisp outer ward boundary outlines on top of cells
    data.wards.forEach((w) => {
      L.polygon(w.boundary, {
        color: w.has_sufficient_coverage ? '#1C2B22' : '#6E3EC9',
        weight: 2.2,
        dashArray: w.has_sufficient_coverage ? undefined : '6 5',
        fillOpacity: 0,
        interactive: false,
      }).addTo(layer)
    })
  }, [data, showGrid, heatmapLayer])

  // Render distinct Citizen Report markers (small circular dots — zero PII)
  useEffect(() => {
    const layer = reportLayerRef.current
    if (!layer || !data) return
    layer.clearLayers()
    if (!showReports) return

    data.reports.forEach((rep) => {
      const stroke = rep.duplicate_cluster_id ? '#B42318' : rep.verified ? '#1F6F3B' : '#4E5D53'
      const fill = rep.verified ? '#239A3B' : '#8C959F'
      const circle = L.circleMarker([rep.lat, rep.lng], {
        radius: rep.duplicate_cluster_id ? 5 : 4,
        color: stroke,
        weight: rep.duplicate_cluster_id ? 2 : 1,
        fillColor: fill,
        fillOpacity: 0.78,
      })
      circle.bindTooltip(
        `<strong>Report ${rep.id}</strong><br/>${rep.category} · ${rep.date}${
          rep.duplicate_cluster_id ? `<br/>Clustered under ${rep.duplicate_cluster_id}` : ''
        }`
      )
      circle.on('click', () => {
        setSelectedCandidate(null)
        setSelectedReport(rep)
      })
      circle.addTo(layer)
    })
  }, [data, showReports])

  // Render distinct Issue Candidate markers (rounded square badges with category glyph)
  useEffect(() => {
    const layer = candLayerRef.current
    if (!layer || !data) return
    layer.clearLayers()
    if (!showCandidates) return

    data.candidates.forEach((cand) => {
      const bg = PRIORITY_COLOR[cand.priority_band]
      const glyph = CATEGORY_GLYPH[cand.category]
      const isSelected = selectedCandidate?.candidate_id === cand.candidate_id
      const staleBorder = cand.is_stale ? 'dashed' : 'solid'
      const selRing = isSelected ? 'box-shadow:0 0 0 4px rgba(28,43,34,0.38);transform:scale(1.16);' : ''
      const icon = L.divIcon({
        className: 'cl-cand-wrap',
        html: `<div class="cl-cand-sq" style="background:${bg};border:2px ${staleBorder} #FFFFFF;${selRing}">${glyph}</div>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      })
      const marker = L.marker([cand.lat, cand.lng], { icon, zIndexOffset: isSelected ? 600 : 300 })
      marker.bindTooltip(
        `<strong>Candidate ${cand.candidate_id}</strong>: ${cand.title}<br/>Priority: ${cand.priority_score.toFixed(2)}/10 · Conf: ${Math.round(cand.confidence_score)}% · Gap: ${cand.reporting_gap.toFixed(2)}`
      )
      marker.on('click', () => {
        setSelectedReport(null)
        setSelectedCandidate(cand)
        mapRef.current?.setView([cand.lat, cand.lng], Math.max(mapRef.current.getZoom(), 14), { animate: true })
      })
      marker.addTo(layer)
    })
  }, [data, showCandidates, selectedCandidate])

  const fitScope = () => {
    const map = mapRef.current
    if (!map || !data || data.wards.length === 0) return
    const pts: Array<[number, number]> = []
    data.wards.forEach((w) => w.boundary.forEach((p) => pts.push(p)))
    if (pts.length > 0) map.fitBounds(L.latLngBounds(pts), { padding: [28, 28], maxZoom: 15 })
  }

  return (
    <div className="m2-map-wrap">
      {error && (
        <div className="auth-alert auth-alert-error" role="alert">
          {error}
        </div>
      )}

      {loading && !data ? (
        <section className="panel" role="status">
          <p className="auth-card-sub">Loading Module 2 Ward Intelligence Map layers from backend API…</p>
        </section>
      ) : data && data.wards.length === 0 ? (
        <section className="panel" aria-label="Ward map empty scope">
          <div className="panel-heading">
            <div>
              <h2><MapIcon size={16} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />Ward Intelligence Map</h2>
              <p>{data.data_scope_note || 'No authorised wards found for the current scope.'}</p>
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
          <section className="panel map-panel" aria-label="Module 2 Ward Intelligence Map">
            <div className="map-header">
              <div>
                <h2><MapIcon size={16} /> Ward Intelligence Map — The Silent Ward, Made Visible</h2>
                <p>
                  {data.grid_size}×{data.grid_size} spatial cells per ward · Formula: <code>{data.formula}</code>
                </p>
              </div>
              <div className="map-header-actions">
                <button type="button" className={`gh-preset-btn ${showGrid ? 'active' : ''}`} onClick={() => setShowGrid((v) => !v)} aria-pressed={showGrid}>
                  <Layers size={12} /> Grid
                </button>
                <button type="button" className={`gh-preset-btn ${showCandidates ? 'active' : ''}`} onClick={() => setShowCandidates((v) => !v)} aria-pressed={showCandidates}>
                  Candidates
                </button>
                <button type="button" className={`gh-preset-btn ${showReports ? 'active' : ''}`} onClick={() => setShowReports((v) => !v)} aria-pressed={showReports}>
                  Reports
                </button>
                <button type="button" className={`gh-preset-btn ${heatmapLayer === 'report_density' ? 'active' : ''}`} onClick={() => setHeatmapLayer((m) => (m === 'report_density' ? 'none' : 'report_density'))} aria-pressed={heatmapLayer === 'report_density'}>
                  Report Density
                </button>
                <button type="button" className={`gh-preset-btn ${heatmapLayer === 'reporting_gap' ? 'active' : ''}`} onClick={() => setHeatmapLayer((m) => (m === 'reporting_gap' ? 'none' : 'reporting_gap'))} aria-pressed={heatmapLayer === 'reporting_gap'}>
                  Reporting Gap
                </button>
                <button type="button" className="gh-preset-btn" onClick={fitScope}>
                  Fit scope
                </button>
              </div>
            </div>

            <div className="map-filter-row">
              <label className="map-filter-item">
                <span>Time window</span>
                <select value={query.period} onChange={(e) => setQuery({ ...query, period: e.target.value as WardMapQuery['period'] })}>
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
                <span>Zone / Ward</span>
                <select value={query.wardCode} onChange={(e) => setQuery({ ...query, wardCode: e.target.value })}>
                  <option value="all">All authorised wards</option>
                  {data.filter_options.wards.map((w) => <option key={w.value} value={w.value}>{w.label}</option>)}
                </select>
              </label>

              <label className="map-filter-item">
                <span>Issue type</span>
                <select value={query.category} onChange={(e) => setQuery({ ...query, category: e.target.value })}>
                  <option value="all">All categories</option>
                  <option value="Waste and sanitation">Waste & sanitation</option>
                  <option value="Drainage">Drainage</option>
                  <option value="Roads and walkability">Roads & walkability</option>
                  <option value="Streetlights">Streetlights</option>
                </select>
              </label>

              <label className="map-filter-item">
                <span>Severity</span>
                <select value={query.severity} onChange={(e) => setQuery({ ...query, severity: e.target.value })}>
                  <option value="all">All severities</option>
                  <option value="CRITICAL">Critical</option>
                  <option value="HIGH">High</option>
                  <option value="MEDIUM">Medium</option>
                  <option value="LOW">Low</option>
                </select>
              </label>

              <label className="map-filter-item">
                <span>Min confidence</span>
                <select value={query.minConfidence} onChange={(e) => setQuery({ ...query, minConfidence: Number(e.target.value) })}>
                  <option value={0}>Any confidence</option>
                  <option value={50}>≥ 50%</option>
                  <option value={70}>≥ 70%</option>
                  <option value={80}>≥ 80%</option>
                </select>
              </label>

              <label className="map-filter-item">
                <span>Status</span>
                <select value={query.status} onChange={(e) => setQuery({ ...query, status: e.target.value })}>
                  <option value="all">All statuses</option>
                  <option value="pending_inspection">Pending inspection</option>
                  <option value="in_progress">In progress</option>
                  <option value="verified">Verified</option>
                  <option value="resolved">Resolved</option>
                  <option value="deferred">Deferred</option>
                </select>
              </label>
            </div>

            <div className="m2-disclaimer-bar">
              <ShieldAlert size={13} />
              <span>{data.disclaimer} <em>(All coordinates are synthetic demonstration values.)</em></span>
            </div>

            <div className={`map-workspace ${selectedCandidate || selectedReport ? 'has-drawer' : ''}`}>
              <div ref={mapHostRef} className="leaflet-host" style={{ height: 520 }} aria-label="Module 2 spatial ward map" />

              {selectedCandidate && (
                <aside className="map-detail-drawer" aria-label="Candidate evidence summary">
                  <div className="map-detail-head">
                    <div>
                      <span className={`prio-badge prio-${selectedCandidate.priority_band.toLowerCase()}`}>
                        {selectedCandidate.priority_band} PRIORITY · {selectedCandidate.severity_level} SEVERITY
                      </span>
                      <h3>{selectedCandidate.title}</h3>
                      <small>{selectedCandidate.candidate_id} · {selectedCandidate.cell_id} · {selectedCandidate.ward_name}</small>
                    </div>
                    <button type="button" className="icon-btn" onClick={() => setSelectedCandidate(null)} aria-label="Close evidence summary">
                      <X size={16} />
                    </button>
                  </div>

                  <div className="m2-score-strip">
                    <div><small>PRIORITY (0–10)</small><strong>{selectedCandidate.priority_score.toFixed(2)}</strong></div>
                    <div><small>CONFIDENCE (SEPARATE)</small><strong>{Math.round(selectedCandidate.confidence_score)}%</strong><span>{selectedCandidate.confidence_band.replace(/_/g, ' ')}</span></div>
                  </div>

                  <dl className="map-detail-grid">
                    <div><dt>P(issue) likelihood</dt><dd>{selectedCandidate.issue_likelihood.toFixed(2)}</dd></div>
                    <div><dt>P(report | issue)</dt><dd>{selectedCandidate.reporting_propensity.toFixed(2)}</dd></div>
                    <div><dt>Reporting gap</dt><dd><strong>{selectedCandidate.reporting_gap.toFixed(2)}</strong></dd></div>
                    <div><dt>Severity weight</dt><dd>{selectedCandidate.severity_weight.toFixed(1)} / 10</dd></div>
                    <div><dt>Category</dt><dd>{selectedCandidate.category}</dd></div>
                    <div><dt>Evidence age</dt><dd>{selectedCandidate.evidence_freshness}{selectedCandidate.is_stale ? ' (stale)' : ''}</dd></div>
                    <div><dt>Status</dt><dd>{selectedCandidate.status.replace(/_/g, ' ')}</dd></div>
                    <div><dt>Clustered reports</dt><dd>{selectedCandidate.linked_report_ids.length}</dd></div>
                  </dl>

                  <div className="map-evidence-box">
                    <strong>Why prioritised</strong>
                    <p>{selectedCandidate.reason_for_prioritisation}</p>
                  </div>

                  <div className="m2-signals-list">
                    <strong>Evidence signals & provenance</strong>
                    {selectedCandidate.source_signals.map((sig, idx) => (
                      <div className="m2-signal-item" key={`${sig.source}-${idx}`}>
                        <b>{sig.source}</b> <span>({sig.freshness})</span>
                        <p>{sig.summary}</p>
                      </div>
                    ))}
                  </div>

                  <small className="cell-sub">{data.disclaimer}</small>
                </aside>
              )}

              {selectedReport && !selectedCandidate && (
                <aside className="map-detail-drawer" aria-label="Citizen report details">
                  <div className="map-detail-head">
                    <div>
                      <span className="status-pill status-active">CITIZEN REPORT</span>
                      <h3>{selectedReport.id}</h3>
                      <small>{selectedReport.cell_id} · {selectedReport.ward_code} · Non-identifiable</small>
                    </div>
                    <button type="button" className="icon-btn" onClick={() => setSelectedReport(null)} aria-label="Close report details">
                      <X size={16} />
                    </button>
                  </div>
                  <dl className="map-detail-grid">
                    <div><dt>Category</dt><dd>{selectedReport.category}</dd></div>
                    <div><dt>Submitted</dt><dd>{selectedReport.date}</dd></div>
                    <div><dt>Verified</dt><dd>{selectedReport.verified ? 'Yes' : 'Unverified'}</dd></div>
                    <div><dt>Age</dt><dd>{selectedReport.freshness_days} days</dd></div>
                    <div><dt>Linked case</dt><dd>{selectedReport.linked_incident_id || 'Standalone'}</dd></div>
                    <div><dt>Duplicate cluster</dt><dd>{selectedReport.duplicate_cluster_id || 'None'}</dd></div>
                  </dl>
                  <div className="map-evidence-box">
                    <strong>Privacy guarantee</strong>
                    <p>Reporter names, emails, and phone numbers are never attached to map markers. Original report IDs are preserved when clustered.</p>
                  </div>
                </aside>
              )}
            </div>

            <div className="map-legend-bar">
              <div className="map-legend-group">
                <span><i className="leg-sq" style={{ background: '#B42318' }} /> Candidate (square)</span>
                <span><i className="leg-dot" style={{ background: '#239A3B' }} /> Citizen report (dot)</span>
                <span><i className="leg-dot" style={{ background: '#B42318', boxShadow: '0 0 0 1px #B42318' }} /> Clustered duplicate</span>
              </div>
              <div className="map-legend-group">
                <span><i className="leg-box" style={{ background: 'rgba(180,35,24,.3)', border: '1px solid #B42318' }} /> High reporting gap</span>
                <span><i className="leg-box" style={{ background: 'rgba(33,110,57,.28)', border: '1px solid #216E39' }} /> Low gap / dense</span>
                <span><i className="leg-box leg-insufficient" /> Insufficient data</span>
              </div>
            </div>

            <div className="map-summary-strip">
              <span><AlertCircle size={13} /> <b>{data.summary.total_candidates}</b> candidates</span>
              <span><b>{data.summary.total_reports}</b> reports ({data.summary.duplicate_report_links} clustered)</span>
              <span><b>{data.summary.high_gap_cells}</b> high-gap cells</span>
              <span><FileWarning size={13} /> <b>{data.summary.insufficient_data_cells}</b> insufficient-data cells</span>
              <span><Clock size={13} /> <b>{data.summary.stale_candidates}</b> stale (&gt;14d)</span>
              {data.candidates.length === 0 && <span className="cell-sub">· No candidates match current filters.</span>}
            </div>
          </section>
        )
      )}
    </div>
  )
}
