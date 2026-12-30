import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import ContributionHeader from '../contribution/ContributionHeader'
import ContributionSummary from '../contribution/ContributionSummary'
import BusiestDay from '../contribution/BusiestDay'
import StreakStatistics from '../contribution/StreakStatistics'
import ContributionHeatmap from '../contribution/ContributionHeatmap'
import type { TruckInspectionReport } from '../GarbageTruck3D'
import { calculateFillPercentage } from '../../services/dashboardRules'
import type {
  ContributionPanelData,
  DashboardContributionDay,
  SecondaryStat,
} from '../../types/dashboard'

const GarbageTruck3D = lazy(() => import('../GarbageTruck3D'))

const FILL_PRESETS = [0, 25, 50, 75, 100] as const

export interface ContributionPanelProps {
  data: ContributionPanelData
  secondaryStats: SecondaryStat[]
  syntheticNotice: string
  periodResetKey: string
  periodSuffix?: string
  methodologyNote?: string
  /** Set false on operational/governance views so the 3D truck stays Citizen-focused */
  showTruck?: boolean
}

/**
 * Single reusable GitHub-style contribution panel shared by Citizen, Organisation, and Admin dashboards.
 * Reuses the existing GarbageTruck3D component untouched — truck fill strictly reflects verified waste handled (kg).
 */
export default function ContributionPanel({
  data,
  secondaryStats,
  syntheticNotice,
  periodResetKey,
  periodSuffix = 'in the last year',
  methodologyNote,
  showTruck = true,
}: ContributionPanelProps) {
  const [selectedDay, setSelectedDay] = useState<DashboardContributionDay | null>(null)
  const [manualFillOverride, setManualFillOverride] = useState<number | null>(null)
  const [displayFill, setDisplayFill] = useState(data.fillPercentage)
  const [showGlass, setShowGlass] = useState(true)
  const [showAccumulation, setShowAccumulation] = useState(true)
  const [showControls, setShowControls] = useState(false)
  const [showInfo, setShowInfo] = useState(false)
  const [report, setReport] = useState<TruckInspectionReport | null>(null)

  // Clear selected day / override whenever filters or period change so truck stays consistent with stats
  useEffect(() => {
    setSelectedDay(null)
    setManualFillOverride(null)
  }, [periodResetKey])

  const activeWasteKg = selectedDay ? selectedDay.verifiedWasteKg : data.verifiedWasteKg
  const activeCapacityKg = selectedDay ? data.dailyReferenceCapacityKg : data.referenceCapacityKg
  const derivedFill = calculateFillPercentage(activeWasteKg, activeCapacityKg)
  const targetFill = manualFillOverride !== null ? manualFillOverride : derivedFill

  const handleSelectDay = useCallback((day: DashboardContributionDay) => {
    setManualFillOverride(null)
    setSelectedDay(day)
  }, [])

  const handleManualFill = useCallback((val: number) => {
    setSelectedDay(null)
    setManualFillOverride(val)
  }, [])

  const handleInspect = useCallback((info: TruckInspectionReport) => {
    setReport(info)
  }, [])

  return (
    <section className="gh-contrib-section" aria-label="Contribution activity and verified waste panel">
      <ContributionHeader
        totalContributions={data.totalContributions}
        periodSuffix={periodSuffix}
        showControls={showTruck ? showControls : false}
        onToggleControls={() => showTruck && setShowControls((v) => !v)}
        showGlass={showGlass}
        onToggleGlass={() => setShowGlass((v) => !v)}
        showAccumulation={showAccumulation}
        onToggleAccumulation={() => setShowAccumulation((v) => !v)}
        showInfo={showInfo}
        onToggleInfo={() => setShowInfo((v) => !v)}
        showTruckTools={showTruck}
      />

      {showControls && (
        <div className="gh-truck-controls-bar" aria-label="Truck fill preview controls">
          <div className="gh-presets" role="group" aria-label="Fill level presets">
            {FILL_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                className={`gh-preset-btn ${targetFill === preset ? 'active' : ''}`}
                onClick={() => handleManualFill(preset)}
                aria-pressed={targetFill === preset}
              >
                {preset}%
              </button>
            ))}
          </div>
          <label className="gh-slider-wrap">
            <span>Preview fill</span>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={targetFill}
              onChange={(e) => handleManualFill(Number(e.target.value))}
              aria-label="Preview fill percentage"
            />
            <strong>{displayFill}%</strong>
          </label>
          <span className="gh-live-kg">
            {manualFillOverride !== null
              ? 'Manual preview'
              : `${activeWasteKg.toFixed(1)} / ${activeCapacityKg.toFixed(1)} kg verified`}
          </span>
          {manualFillOverride !== null && (
            <button
              type="button"
              className="gh-link-btn"
              onClick={() => setManualFillOverride(null)}
            >
              Sync to data
            </button>
          )}
        </div>
      )}

      {showInfo && (
        <div className="gh-inspect-panel" aria-label="GLB model inspection summary">
          {report ? (
            <>
              <div className="truck-inspect-grid">
                <div><small>EMPTY TRUCK ASSET</small><b>{report.truck.url}</b></div>
                <div><small>TRUCK GEOMETRY</small><b>{report.truck.vertexCount.toLocaleString()} verts · {report.truck.triangleCount.toLocaleString()} tris</b></div>
                <div><small>GARBAGE ASSET</small><b>{report.garbage?.url ?? '—'}</b></div>
                <div><small>GARBAGE GEOMETRY</small><b>{report.garbage ? `${report.garbage.vertexCount.toLocaleString()} verts · ${report.garbage.triangleCount.toLocaleString()} tris` : '—'}</b></div>
              </div>
              <div className="truck-inspect-textures">
                {report.truck.textures.map((t) => (
                  <span key={`truck-${t.slot}`} className={`tex-pill ${t.loaded ? 'ok' : 'warn'}`}>
                    truck {t.slot}: {t.width}×{t.height}
                  </span>
                ))}
                {report.garbage?.textures.map((t) => (
                  <span key={`garbage-${t.slot}`} className={`tex-pill ${t.loaded ? 'ok' : 'warn'}`}>
                    garbage {t.slot}: {t.width}×{t.height}
                  </span>
                ))}
              </div>
            </>
          ) : (
            <p className="truck-inspect-empty">Waiting for both GLB models to finish loading…</p>
          )}
        </div>
      )}

      {showTruck ? (
        <div className="gh-hero-grid">
          <div className="gh-truck-col">
            <Suspense
              fallback={
                <div className="truck3d-loading" style={{ background: '#ffffff' }} role="status" aria-live="polite">
                  <div className="truck3d-spinner" aria-hidden="true" />
                  <div className="truck3d-loading-copy">
                    <strong>Preparing 3D viewer…</strong>
                    <span>Lazy-loading Three.js preview component</span>
                  </div>
                </div>
              }
            >
              <GarbageTruck3D
                fillPercentage={targetFill}
                onDisplayFillChange={setDisplayFill}
                showGlassOverlay={showGlass}
                showAccumulationLayer={showAccumulation}
                onInspect={handleInspect}
                backgroundColor="#ffffff"
                cameraDistanceScale={0.88}
                showControls={false}
                height={320}
                className="gh-truck-canvas"
              />
            </Suspense>

            <div className="gh-selected-day-bar" role="status">
              {selectedDay ? (
                <>
                  <span>
                    <strong>{selectedDay.label}</strong>: {selectedDay.reportsSubmitted} reports ·{' '}
                    {selectedDay.fieldActivitiesCompleted} field activities ·{' '}
                    <strong>{selectedDay.verifiedWasteKg.toFixed(1)} kg</strong> verified waste ({displayFill}% of{' '}
                    {activeCapacityKg} kg daily capacity)
                  </span>
                  <button type="button" className="gh-link-btn" onClick={() => setSelectedDay(null)}>
                    Show full period
                  </button>
                </>
              ) : (
                <span>
                  Truck fill (<strong>{displayFill}%</strong>) reflects verified waste handled (
                  <strong>{activeWasteKg.toFixed(1)} kg</strong> / {activeCapacityKg} kg capacity) — never report counts.
                </span>
              )}
            </div>
          </div>

          <aside className="gh-right-stats" aria-label="Contribution summary">
            <ContributionSummary
              totalContributions={data.totalContributions}
              dateRangeLabel={data.dateRangeLabel}
            />
            <BusiestDay count={data.busiestDay.count} dateLabel={data.busiestDay.shortLabel} />
          </aside>
        </div>
      ) : (
        <div className="gh-compact-summary-row">
          <ContributionSummary
            totalContributions={data.totalContributions}
            dateRangeLabel={data.dateRangeLabel}
          />
          <BusiestDay count={data.busiestDay.count} dateLabel={data.busiestDay.shortLabel} />
        </div>
      )}

      <StreakStatistics longestStreak={data.longestStreak} currentStreak={data.currentStreak} />

      {secondaryStats.length > 0 && (
        <div className="gh-secondary-stats" role="region" aria-label="Detailed contribution breakdown">
          {secondaryStats.map((stat) => (
            <div className="gh-secondary-stat" key={stat.id}>
              <span>{stat.label}</span>
              <strong>{stat.value}</strong>
              {stat.helper && <small>{stat.helper}</small>}
            </div>
          ))}
        </div>
      )}

      <ContributionHeatmap
        days={data.days}
        selectedDate={selectedDay?.date ?? null}
        onSelectDay={handleSelectDay}
        methodologyNote={methodologyNote}
      />

      <div className="gh-synthetic-strip">{syntheticNotice}</div>
    </section>
  )
}
