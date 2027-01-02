import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { ShieldCheck } from 'lucide-react'
import {
  fetchCitizenWardMap,
  type CitizenWardGridCell,
  type CitizenWardMapResponse,
} from '../../services/mapApi'
import type { DatePeriod } from '../../types/dashboard'

export interface CitizenWardMapProps {
  period: DatePeriod
  wardCode: string
  height?: number
}

function cellStyle(cell: CitizenWardGridCell) {
  if (cell.data_sufficiency === 'INSUFFICIENT_DATA') {
    return { color: '#7C3AED', fillColor: '#7C3AED', fillOpacity: 0.16, dashArray: '5 4' }
  }
  if (cell.needs_attention) {
    return { color: '#B54708', fillColor: '#F59E0B', fillOpacity: 0.28, dashArray: undefined }
  }
  if (cell.coverage_label === 'No reports observed') {
    return { color: '#656D76', fillColor: '#8C959F', fillOpacity: 0.12, dashArray: undefined }
  }
  return { color: '#216E39', fillColor: '#239A3B', fillOpacity: 0.22, dashArray: undefined }
}

/**
 * Privacy-safe aggregate neighbourhood map for Citizens.
 * Shows ONLY the citizen's personal ward boundary + coarse 3×3 aggregate zones.
 * Zero individual citizen report dots, zero exact candidate pins, zero internal org info.
 */
export default function CitizenWardMap({ period, wardCode, height = 260 }: CitizenWardMapProps) {
  const [data, setData] = useState<CitizenWardMapResponse | null>(null)
  const [selectedCell, setSelectedCell] = useState<CitizenWardGridCell | null>(null)
  const [error, setError] = useState<string | null>(null)

  const hostRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<L.Map | null>(null)
  const layerRef = useRef<L.LayerGroup | null>(null)

  useEffect(() => {
    let active = true
    setError(null)
    fetchCitizenWardMap(period)
      .then((resp) => {
        if (!active) return
        setData(resp)
        setSelectedCell(null)
      })
      .catch(() => {
        if (active) setError('Unable to load aggregate neighbourhood map.')
      })
    return () => {
      active = false
    }
  }, [period, wardCode])

  const hasWard = Boolean(data?.ward)

  useEffect(() => {
    if (!hasWard || !hostRef.current || mapRef.current) return
    const map = L.map(hostRef.current, {
      center: data!.ward!.center,
      zoom: 13,
      zoomControl: true,
    })
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 17,
    }).addTo(map)
    layerRef.current = L.layerGroup().addTo(map)
    mapRef.current = map
    return () => {
      map.remove()
      mapRef.current = null
      layerRef.current = null
    }
  }, [hasWard]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const map = mapRef.current
    const layer = layerRef.current
    if (!map || !layer || !data?.ward) return
    layer.clearLayers()

    data.cells.forEach((cell) => {
      const st = cellStyle(cell)
      const poly = L.polygon(cell.boundary, {
        color: st.color,
        weight: 1.2,
        dashArray: st.dashArray,
        fillColor: st.fillColor,
        fillOpacity: st.fillOpacity,
      })
      poly.bindTooltip(
        `<div class="map-ward-tip"><strong>${cell.zone_label} Zone</strong><br/>${cell.coverage_label}${
          cell.top_category ? `<br/>Main area theme: ${cell.top_category}` : ''
        }${cell.needs_attention ? '<br/><em>Flagged for review</em>' : ''}</div>`,
        { sticky: true }
      )
      poly.on('click', () => setSelectedCell(cell))
      poly.addTo(layer)
    })

    L.polygon(data.ward.boundary, {
      color: '#1C2B22',
      weight: 2.2,
      fillOpacity: 0,
      interactive: false,
    }).addTo(layer)

    map.fitBounds(L.latLngBounds(data.ward.boundary), { padding: [18, 18], maxZoom: 15 })
  }, [data])

  if (error) {
    return <p className="cell-sub">{error}</p>
  }
  if (!data) {
    return <p className="cell-sub">Loading neighbourhood context map…</p>
  }
  if (!data.ward) {
    return <p className="cell-sub">{data.empty_message}</p>
  }

  return (
    <div className="cit-map-wrap" aria-label="Privacy-safe citizen neighbourhood map">
      <div className="cit-map-head">
        <strong>Neighbourhood Zone Map — {data.ward.name}</strong>
        <span className="cell-sub">
          <ShieldCheck size={12} style={{ verticalAlign: 'text-bottom', marginRight: 4 }} />
          Aggregate zones only · No individual pins
        </span>
      </div>

      <div ref={hostRef} className="leaflet-host" style={{ height, borderRadius: 8, overflow: 'hidden', border: '1px solid #D0D7DE' }} />

      <div className="cit-map-legend">
        <span><i className="leg-box leg-sufficient" /> Active reporting</span>
        <span><i className="leg-box" style={{ background: 'rgba(245,158,11,.28)', border: '1.5px solid #B54708' }} /> Area under review</span>
        <span><i className="leg-box leg-noreports" /> No reports observed</span>
        <span><i className="leg-box leg-insufficient" /> Insufficient data</span>
      </div>

      {selectedCell && (
        <div className="cit-map-cell-info" role="status">
          <strong>{selectedCell.zone_label} Zone ({selectedCell.cell_id})</strong>:{' '}
          {selectedCell.coverage_label} · Activity: {selectedCell.activity_level.toLowerCase()}
          {selectedCell.top_category ? ` · Main theme: ${selectedCell.top_category}` : ''}
          {selectedCell.needs_attention ? ' · Flagged for review' : ''}
        </div>
      )}

      <small className="cell-sub" style={{ display: 'block', marginTop: 6 }}>{data.disclaimer}</small>
    </div>
  )
}
