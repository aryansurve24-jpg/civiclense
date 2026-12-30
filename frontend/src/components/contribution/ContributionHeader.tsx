import { ChevronDown, Eye, Info } from 'lucide-react'

export interface ContributionHeaderProps {
  totalContributions: number
  periodSuffix?: string
  showControls: boolean
  onToggleControls: () => void
  showGlass: boolean
  onToggleGlass: () => void
  showAccumulation: boolean
  onToggleAccumulation: () => void
  showInfo: boolean
  onToggleInfo: () => void
  showTruckTools?: boolean
}

export default function ContributionHeader({
  totalContributions,
  periodSuffix = 'in the last year',
  showControls,
  onToggleControls,
  showGlass,
  onToggleGlass,
  showAccumulation,
  onToggleAccumulation,
  showInfo,
  onToggleInfo,
  showTruckTools = true,
}: ContributionHeaderProps) {
  return (
    <header className="gh-contrib-header">
      <div className="gh-contrib-title-wrap">
        <h2 className="gh-contrib-title">
          {totalContributions.toLocaleString()} contributions {periodSuffix}
        </h2>
        <span className="gh-demo-inline">Synthetic demo data</span>
      </div>

      {showTruckTools && (
        <div className="gh-header-controls">
          <div className="gh-segmented" role="group" aria-label="3D container display options">
            <button
              type="button"
              className={`gh-seg-btn ${showGlass ? 'active' : ''}`}
              onClick={onToggleGlass}
              aria-pressed={showGlass}
              title="Toggle translucent green viewing glass"
            >
              <Eye size={13} /> Glass
            </button>
            <button
              type="button"
              className={`gh-seg-btn ${showAccumulation ? 'active' : ''}`}
              onClick={onToggleAccumulation}
              aria-pressed={showAccumulation}
              title="Toggle fill-boundary waste accumulation layer"
            >
              Surface
            </button>
            <button
              type="button"
              className={`gh-seg-btn ${showInfo ? 'active' : ''}`}
              onClick={onToggleInfo}
              aria-pressed={showInfo}
              title="Show 3D GLB model inspection metadata"
            >
              <Info size={13} /> Info
            </button>
          </div>

          <button
            type="button"
            className="gh-settings-btn"
            onClick={onToggleControls}
            aria-expanded={showControls}
          >
            Truck controls <ChevronDown size={13} />
          </button>
        </div>
      )}
    </header>
  )
}
