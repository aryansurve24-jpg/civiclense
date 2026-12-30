import { lazy, Suspense, useEffect, useState } from 'react'
import { Eye, Layers, Truck } from 'lucide-react'
import type { ApiEnvironmentalImpact } from '../../services/overviewApi'

const GarbageTruck3D = lazy(() => import('../GarbageTruck3D'))

export interface OrganisationTruckPanelProps {
  impact: ApiEnvironmentalImpact
}

/**
 * Compact Organisation Environmental Impact panel reusing the existing GarbageTruck3D
 * component and GLB models without modifying them. Fill strictly reflects verified
 * completed field activities (never reports, candidates, or unverified activities).
 */
export default function OrganisationTruckPanel({ impact }: OrganisationTruckPanelProps) {
  const [displayFill, setDisplayFill] = useState(impact.fill_percentage)
  const [showGlass, setShowGlass] = useState(true)
  const [showAccumulation, setShowAccumulation] = useState(true)

  useEffect(() => {
    setDisplayFill(impact.fill_percentage)
  }, [impact.fill_percentage])

  return (
    <section className="panel org-impact-panel" aria-label="Organisation Environmental Impact">
      <div className="panel-heading">
        <div>
          <h2>
            <Truck size={16} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />
            Organisation Environmental Impact
          </h2>
          <p>
            Verified physical waste handled across {impact.scope_label} ({impact.period_label}).
          </p>
        </div>
        <div className="org-impact-toggles">
          <button
            type="button"
            className={`gh-preset-btn ${showGlass ? 'active' : ''}`}
            onClick={() => setShowGlass((v) => !v)}
            aria-pressed={showGlass}
          >
            <Eye size={12} /> Glass: {showGlass ? 'On' : 'Off'}
          </button>
          <button
            type="button"
            className={`gh-preset-btn ${showAccumulation ? 'active' : ''}`}
            onClick={() => setShowAccumulation((v) => !v)}
            aria-pressed={showAccumulation}
          >
            <Layers size={12} /> Surface: {showAccumulation ? 'On' : 'Off'}
          </button>
        </div>
      </div>

      <div className="org-impact-grid">
        <div className="org-impact-truck">
          <Suspense
            fallback={
              <div className="truck3d-loading" style={{ background: '#ffffff', minHeight: 230 }} role="status">
                <div className="truck3d-spinner" aria-hidden="true" />
                <div className="truck3d-loading-copy">
                  <strong>Loading 3D viewer…</strong>
                  <span>Reusing GarbageTruck3D asset</span>
                </div>
              </div>
            }
          >
            <GarbageTruck3D
              fillPercentage={impact.fill_percentage}
              onDisplayFillChange={setDisplayFill}
              showGlassOverlay={showGlass}
              showAccumulationLayer={showAccumulation}
              backgroundColor="#ffffff"
              cameraDistanceScale={0.92}
              showControls={false}
              height={240}
              className="gh-truck-canvas"
            />
          </Suspense>
        </div>

        <div className="org-impact-stats">
          <div className="org-impact-stat">
            <small>VERIFIED WASTE HANDLED</small>
            <strong>{impact.verified_waste_kg.toFixed(1)} kg</strong>
            <span>Verified completed field activities only</span>
          </div>
          <div className="org-impact-stat">
            <small>COMPLETED FIELD ACTIVITIES</small>
            <strong>{impact.completed_field_activities.toLocaleString()}</strong>
            <span>Reports & pending inspections excluded</span>
          </div>
          <div className="org-impact-stat">
            <small>REFERENCE CAPACITY</small>
            <strong>{impact.reference_capacity_kg.toFixed(0)} kg</strong>
            <span>Configurable period benchmark</span>
          </div>
          <div className="org-impact-stat highlight">
            <small>CURRENT FILL LEVEL</small>
            <strong>{displayFill}%</strong>
            <span>Clamped 0–100% ({impact.fill_percentage}% target)</span>
          </div>
        </div>
      </div>
    </section>
  )
}
