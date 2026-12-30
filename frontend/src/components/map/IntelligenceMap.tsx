import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { MapPin, Layers, X, AlertCircle, CheckCircle2, Clock } from 'lucide-react'
import type {
  IncidentCategory,
  IncidentPriority,
  IncidentRecord,
  IncidentStatus,
  MapFilters,
  MockWardMeta,
  WardCoverageStatus,
} from '../../types/dashboard'

export interface IntelligenceMapProps {
  title: string
  subtitle: string
  incidents: IncidentRecord[]
  wards: MockWardMeta[]
  filters: MapFilters
  onFiltersChange: (next: MapFilters) => void
  /** Show State/City selector (Admin view) */
  showRegionFilter?: boolean
  /** Show Organisation selector (Admin view) */
  showOrgFilter?: boolean
  stateCityOptions?: Array<{ value: string; label: string }>
  organisationOptions?: Array<{ value: string; label: string }>
  height?: number
  /** Externally controlled selected candidate/incident reference ID */
  selectedRefId?: string | null
  onSelectedRefChange?: (refId: string | null) => void
  /** Ref attached to the outer map section for smooth scroll-into-view */
  sectionRef?: RefObject<HTMLElement>
}

const PRIORITY_COLORS: Record<IncidentPriority, string> = {
  HIGH: '#B42318',
  MEDIUM: '#B54708',
  LOW: '#216E39',
}

const CATEGORY_SHORT: Record<IncidentCategory, string> = {
  'Waste and sanitation': 'W',
  Drainage: 'D',
  'Roads and walkability': 'R',
  Streetlights: 'S',
}

const STATUS_LABELS: Record<IncidentStatus, string> = {
  pending_inspection: 'Pending inspection',
  in_progress: 'In progress',
  verified: 'Verified',
  resolved: 'Resolved',
  deferred: 'Deferred',
}

const COVERAGE_STYLE: Record<WardCoverageStatus, { color: string; fill: string; dash?: string; label: string }> = {
  sufficient: { color: '#216E39', fill: '#216E39', label: 'Sufficient coverage' },
  no_reports: { color: '#656D76', fill: '#8C959F', label: 'No reports in window' },
  insufficient_data: { color: '#8250DF', fill: '#8250DF', dash: '6 5', label: 'Insufficient data' },
}

export default function IntelligenceMap({
  title,
  subtitle,
  incidents,
  wards,
  filters,
  onFiltersChange,
  showRegionFilter = false,
  showOrgFilter = false,
  stateCityOptions = [],
  organisationOptions = [],
  height = 460,
  selectedRefId,
  onSelectedRefChange,
  sectionRef,
}: IntelligenceMapProps) {
  const mapHostRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<L.Map | null>(null)
  const wardLayerRef = useRef<L.LayerGroup | null>(null)
  const markerLayerRef = useRef<L.LayerGroup | null>(null)

  const [zoom, setZoom] = useState(12)
  const [showClusters, setShowClusters] = useState(true)
  const [showWards, setShowWards] = useState(true)
  const [internalSelected, setInternalSelected] = useState<IncidentRecord | null>(null)

  const handleSelectIncident = (inc: IncidentRecord | null) => {
    setInternalSelected(inc)
    if (onSelectedRefChange) {
      onSelectedRefChange(inc ? inc.candidateId || inc.id : null)
    }
  }

  // Resolve effective selected incident from either external ref ID or local click
  const selectedIncident = useMemo(() => {
    if (selectedRefId !== undefined) {
      if (!selectedRefId) return null
      return (
        incidents.find((i) => i.candidateId === selectedRefId || i.id === selectedRefId) || null
      )
    }
    return internalSelected
  }, [selectedRefId, incidents, internalSelected])

  // Clear local selection if active filters exclude it (controlled selection is cleared by parent)
  useEffect(() => {
    if (selectedRefId !== undefined) return
    if (internalSelected && !incidents.some((i) => i.id === internalSelected.id)) {
      setInternalSelected(null)
    }
  }, [incidents, selectedRefId, internalSelected])

  // Smoothly focus and un-cluster when an external candidate/incident is selected
  useEffect(() => {
    const map = mapRef.current
    if (!map || !selectedIncident) return
    const targetZoom = Math.max(map.getZoom(), 14)
    map.setView([selectedIncident.lat, selectedIncident.lng], targetZoom, { animate: true })
  }, [selectedIncident?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const hasScope = wards.length > 0 || incidents.length > 0

  // Compute live ward coverage status dynamically based on visible incidents & base coverage
  const wardMeta = useMemo(() => {
    const counts = new Map<string, number>()
    for (const inc of incidents) {
      counts.set(inc.wardCode, (counts.get(inc.wardCode) || 0) + 1)
    }
    return wards.map((w) => {
      const incCount = counts.get(w.code) || 0
      let coverageStatus: WardCoverageStatus = w.baseCoverageStatus
      if (w.baseCoverageStatus !== 'insufficient_data') {
        coverageStatus = incCount === 0 ? 'no_reports' : 'sufficient'
      }
      return { ward: w, incCount, coverageStatus }
    })
  }, [wards, incidents])

  // Initialize Leaflet map once scope is available
  useEffect(() => {
    if (!hasScope || !mapHostRef.current || mapRef.current) return
    const map = L.map(mapHostRef.current, {
      center: [12.9716, 77.5946],
      zoom: 12,
      zoomControl: true,
    })

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 18,
    }).addTo(map)

    wardLayerRef.current = L.layerGroup().addTo(map)
    markerLayerRef.current = L.layerGroup().addTo(map)

    map.on('zoomend', () => {
      setZoom(map.getZoom())
    })

    mapRef.current = map
    return () => {
      map.remove()
      mapRef.current = null
      wardLayerRef.current = null
      markerLayerRef.current = null
    }
  }, [hasScope])

  // Fit bounds smoothly whenever filtered wards/incidents change
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const pts: Array<[number, number]> = []
    if (filters.wardCode !== 'all') {
      const w = wards.find((item) => item.code === filters.wardCode)
      if (w) pts.push(...w.boundary)
    } else if (incidents.length > 0) {
      incidents.forEach((i) => pts.push([i.lat, i.lng]))
    } else if (wards.length > 0) {
      wards.forEach((w) => pts.push(...w.boundary))
    }
    if (pts.length > 0) {
      const bounds = L.latLngBounds(pts)
      map.fitBounds(bounds, { padding: [30, 30], maxZoom: 14 })
    }
  }, [wards, incidents.length, filters.wardCode, filters.stateCity, filters.organisationId]) // eslint-disable-line react-hooks/exhaustive-deps

  // Draw ward density / coverage polygons
  useEffect(() => {
    const layer = wardLayerRef.current
    if (!layer) return
    layer.clearLayers()
    if (!showWards) return

    wardMeta.forEach(({ ward, incCount, coverageStatus }) => {
      const st = COVERAGE_STYLE[coverageStatus]
      const densityOpacity =
        coverageStatus === 'insufficient_data'
          ? 0.14
          : coverageStatus === 'no_reports'
            ? 0.08
            : Math.min(0.32, 0.1 + incCount * 0.025)

      const poly = L.polygon(ward.boundary, {
        color: st.color,
        weight: coverageStatus === 'insufficient_data' ? 2 : 1.5,
        dashArray: st.dash,
        fillColor: st.fill,
        fillOpacity: densityOpacity,
      })

      poly.bindTooltip(
        `<div class="map-ward-tip"><strong>${ward.code} · ${ward.name}</strong><br/>${incCount} incident${incCount === 1 ? '' : 's'} · ${st.label}</div>`,
        { sticky: true }
      )
      poly.on('click', () => {
        onFiltersChange({ ...filters, wardCode: filters.wardCode === ward.code ? 'all' : ward.code })
      })
      poly.addTo(layer)
    })
  }, [wardMeta, showWards, filters, onFiltersChange])

  // Draw clustered or individual incident markers
  useEffect(() => {
    const layer = markerLayerRef.current
    const map = mapRef.current
    if (!layer || !map) return
    layer.clearLayers()

    const useCluster = showClusters && zoom <= 13

    if (useCluster) {
      // Lightweight deterministic zoom-scaled spatial clustering
      const cellDeg = zoom <= 8 ? 0.5 : zoom <= 11 ? 0.04 : 0.012
      const buckets = new Map<string, IncidentRecord[]>()
      for (const inc of incidents) {
        const key = `${Math.round(inc.lat / cellDeg)}:${Math.round(inc.lng / cellDeg)}`
        const list = buckets.get(key) || []
        list.push(inc)
        buckets.set(key, list)
      }

      buckets.forEach((group) => {
        if (group.length === 1) {
          const inc = group[0]
          const marker = createIncidentMarker(inc, selectedIncident?.id === inc.id, handleSelectIncident)
          marker.addTo(layer)
        } else {
          const avgLat = group.reduce((s, g) => s + g.lat, 0) / group.length
          const avgLng = group.reduce((s, g) => s + g.lng, 0) / group.length
          const highCount = group.filter((g) => g.priority === 'HIGH').length
          const bg = highCount > 0 ? '#B42318' : '#216E39'
          const icon = L.divIcon({
            className: 'cl-cluster-wrap',
            html: `<div class="cl-cluster" style="background:${bg}">${group.length}</div>`,
            iconSize: [34, 34],
            iconAnchor: [17, 17],
          })
          const m = L.marker([avgLat, avgLng], { icon })
          m.bindTooltip(`${group.length} incidents (${highCount} high priority) — click to zoom`)
          m.on('click', () => {
            const b = L.latLngBounds(group.map((g) => [g.lat, g.lng]))
            map.fitBounds(b, { padding: [45, 45], maxZoom: 15 })
          })
          m.addTo(layer)
        }
      })
    } else {
      incidents.forEach((inc) => {
        createIncidentMarker(inc, selectedIncident?.id === inc.id, handleSelectIncident).addTo(layer)
      })
    }
  }, [incidents, showClusters, zoom, selectedIncident]) // eslint-disable-line react-hooks/exhaustive-deps

  const resetView = () => {
    const map = mapRef.current
    if (!map || wards.length === 0) return
    const pts: Array<[number, number]> = []
    wards.forEach((w) => pts.push(...w.boundary))
    map.fitBounds(L.latLngBounds(pts), { padding: [30, 30], maxZoom: 13 })
  }

  return (
    <section ref={sectionRef} className="panel map-panel" aria-label={title}>
      <div className="map-header">
        <div>
          <h2><MapPin size={16} /> {title}</h2>
          <p>{subtitle}</p>
        </div>
        <div className="map-header-actions">
          <button
            type="button"
            className={`gh-preset-btn ${showWards ? 'active' : ''}`}
            onClick={() => setShowWards((v) => !v)}
            aria-pressed={showWards}
          >
            <Layers size={12} /> Wards
          </button>
          <button
            type="button"
            className={`gh-preset-btn ${showClusters ? 'active' : ''}`}
            onClick={() => setShowClusters((v) => !v)}
            aria-pressed={showClusters}
          >
            Clusters
          </button>
          <button type="button" className="gh-preset-btn" onClick={resetView}>
            Fit scope
          </button>
        </div>
      </div>

      <div className="map-filter-row">
        <label className="map-filter-item">
          <span>Date window</span>
          <select
            value={filters.period}
            onChange={(e) => onFiltersChange({ ...filters, period: e.target.value as MapFilters['period'] })}
          >
            <option value="last_12_months">Last 12 months</option>
            <option value="last_90_days">Last 90 days</option>
            <option value="last_30_days">Last 30 days</option>
          </select>
        </label>

        {showRegionFilter && (
          <label className="map-filter-item">
            <span>State / City</span>
            <select
              value={filters.stateCity}
              onChange={(e) => onFiltersChange({ ...filters, stateCity: e.target.value, wardCode: 'all' })}
            >
              <option value="all">All regions</option>
              {stateCityOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>
        )}

        <label className="map-filter-item">
          <span>Ward</span>
          <select
            value={filters.wardCode}
            onChange={(e) => onFiltersChange({ ...filters, wardCode: e.target.value })}
          >
            <option value="all">All authorised wards</option>
            {wards.map((w) => (
              <option key={w.code} value={w.code}>
                {w.code} — {w.name}
              </option>
            ))}
          </select>
        </label>

        {showOrgFilter && (
          <label className="map-filter-item">
            <span>Organisation</span>
            <select
              value={filters.organisationId}
              onChange={(e) => onFiltersChange({ ...filters, organisationId: e.target.value })}
            >
              <option value="all">All organisations</option>
              {organisationOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>
        )}

        <label className="map-filter-item">
          <span>Category</span>
          <select
            value={filters.category}
            onChange={(e) => onFiltersChange({ ...filters, category: e.target.value as MapFilters['category'] })}
          >
            <option value="all">All categories</option>
            <option value="Waste and sanitation">Waste & sanitation</option>
            <option value="Drainage">Drainage</option>
            <option value="Roads and walkability">Roads & walkability</option>
            <option value="Streetlights">Streetlights</option>
          </select>
        </label>

        <label className="map-filter-item">
          <span>Priority</span>
          <select
            value={filters.priority}
            onChange={(e) => onFiltersChange({ ...filters, priority: e.target.value as MapFilters['priority'] })}
          >
            <option value="all">All priorities</option>
            <option value="HIGH">High</option>
            <option value="MEDIUM">Medium</option>
            <option value="LOW">Low</option>
          </select>
        </label>

        <label className="map-filter-item">
          <span>Status</span>
          <select
            value={filters.status}
            onChange={(e) => onFiltersChange({ ...filters, status: e.target.value as MapFilters['status'] })}
          >
            <option value="all">All statuses</option>
            <option value="pending_inspection">Pending inspection</option>
            <option value="in_progress">In progress</option>
            <option value="verified">Verified</option>
            <option value="resolved">Resolved</option>
            <option value="deferred">Deferred</option>
          </select>
        </label>
      </div>

      <div className={`map-workspace ${selectedIncident ? 'has-drawer' : ''}`}>
        {wards.length === 0 && incidents.length === 0 ? (
          <div
            className="ward-empty-box"
            style={{ margin: 16, minHeight: Math.min(260, height) }}
            role="status"
          >
            <div>
              <strong>No geographical ward scope available</strong>
              <p style={{ marginTop: 6 }}>
                Assign supported wards or wait for operational records in this scope before viewing the map.
              </p>
            </div>
          </div>
        ) : (
          <div
            ref={mapHostRef}
            className="leaflet-host"
            style={{ height: `${height}px` }}
            aria-label="Interactive incident intelligence map"
          />
        )}

        {selectedIncident && (
          <aside className="map-detail-drawer" aria-label="Selected incident details">
            <div className="map-detail-head">
              <div>
                <span className={`prio-badge prio-${selectedIncident.priority.toLowerCase()}`}>
                  {selectedIncident.priority} PRIORITY
                </span>
                <h3>{selectedIncident.title}</h3>
                <small>{selectedIncident.id} · {selectedIncident.wardCode} · {selectedIncident.city}</small>
              </div>
              <button type="button" className="icon-btn" onClick={() => handleSelectIncident(null)} aria-label="Close incident details">
                <X size={16} />
              </button>
            </div>

            <dl className="map-detail-grid">
              <div><dt>Category</dt><dd>{selectedIncident.category}</dd></div>
              <div><dt>Status</dt><dd>{STATUS_LABELS[selectedIncident.status]}</dd></div>
              <div><dt>Priority score</dt><dd><strong>{Math.round(selectedIncident.priorityScore)} / 100</strong></dd></div>
              <div><dt>Confidence (separate)</dt><dd><strong>{selectedIncident.confidence}%</strong></dd></div>
              <div><dt>Merged reports</dt><dd>{selectedIncident.reportCount} raw submissions</dd></div>
              <div><dt>Freshness</dt><dd>{selectedIncident.dataFreshness}</dd></div>
              <div><dt>Assigned crew</dt><dd>{selectedIncident.assignedTeam || 'Unassigned'}</dd></div>
              <div><dt>Synthetic coordinates</dt><dd>{selectedIncident.lat.toFixed(4)}, {selectedIncident.lng.toFixed(4)}</dd></div>
            </dl>

            <div className="map-evidence-box">
              <strong>Evidence trail</strong>
              <p>{selectedIncident.evidenceSummary}</p>
              <small>Predictions represent inspection candidates, not confirmed defects.</small>
            </div>
          </aside>
        )}
      </div>

      <div className="map-legend-bar">
        <div className="map-legend-group">
          <span><i className="leg-dot" style={{ background: '#B42318' }} /> High</span>
          <span><i className="leg-dot" style={{ background: '#B54708' }} /> Medium</span>
          <span><i className="leg-dot" style={{ background: '#216E39' }} /> Low</span>
          <span className="leg-sep">|</span>
          <span><b>W</b> Waste</span>
          <span><b>D</b> Drainage</span>
          <span><b>R</b> Roads</span>
          <span><b>S</b> Lights</span>
        </div>
        <div className="map-legend-group">
          <span><i className="leg-box leg-sufficient" /> Sufficient data</span>
          <span><i className="leg-box leg-noreports" /> No reports</span>
          <span><i className="leg-box leg-insufficient" /> Insufficient data</span>
          <span className="leg-note">Synthetic demo coordinates — not real locations</span>
        </div>
      </div>

      <div className="map-summary-strip">
        <span><AlertCircle size={13} /> <b>{incidents.length}</b> matching incidents</span>
        <span><Clock size={13} /> <b>{incidents.filter((i) => i.status === 'pending_inspection').length}</b> pending inspection</span>
        <span><CheckCircle2 size={13} /> <b>{incidents.filter((i) => i.status === 'resolved').length}</b> resolved</span>
        <span><b>{wardMeta.filter((w) => w.coverageStatus === 'insufficient_data').length}</b> wards insufficient data</span>
        <span><b>{wardMeta.filter((w) => w.coverageStatus === 'no_reports').length}</b> wards no reports</span>
      </div>
    </section>
  )
}

function createIncidentMarker(
  inc: IncidentRecord,
  isSelected: boolean,
  onSelect: (inc: IncidentRecord) => void
) {
  const color = PRIORITY_COLORS[inc.priority]
  const glyph = CATEGORY_SHORT[inc.category]
  const dashed = inc.status === 'pending_inspection' ? 'dashed' : 'solid'
  const resolvedStyle = inc.status === 'resolved' ? 'opacity:0.68;' : ''
  const selectedRing = isSelected ? 'box-shadow:0 0 0 4px rgba(36,41,47,0.35);transform:scale(1.15);' : ''
  const icon = L.divIcon({
    className: 'cl-pin-wrap',
    html: `<div class="cl-pin" style="background:${color};border:2px ${dashed} #ffffff;${resolvedStyle}${selectedRing}">${glyph}</div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  })
  const marker = L.marker([inc.lat, inc.lng], { icon })
  marker.bindTooltip(
    `<strong>${inc.id}: ${inc.title}</strong><br/>${inc.category} · ${inc.priority} (${Math.round(inc.priorityScore)}/100) · ${STATUS_LABELS[inc.status]}`
  )
  marker.on('click', () => onSelect(inc))
  return marker
}
