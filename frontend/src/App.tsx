import { lazy, Suspense, useCallback, useState } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { Activity, AlertTriangle, BarChart3, Bot, ChevronDown, ClipboardCheck, Leaf, Map, Menu, Mic, Route as RouteIcon, Search, Settings, ShieldCheck, Users, X } from 'lucide-react'
import { modules, candidates } from './data/demo'
import {
  DAILY_BENCHMARK_KG,
  SYNTHETIC_CONTRIBUTIONS,
  SYNTHETIC_CONTRIBUTION_STATS,
  type ContributionDay,
} from './data/contributions'
import type { TruckInspectionReport } from './components/GarbageTruck3D'
import ContributionHeader from './components/contribution/ContributionHeader'
import ContributionSummary from './components/contribution/ContributionSummary'
import BusiestDay from './components/contribution/BusiestDay'
import StreakStatistics from './components/contribution/StreakStatistics'
import ContributionHeatmap from './components/contribution/ContributionHeatmap'
import { AuthProvider } from './contexts/AuthContext'
import ProtectedRoute from './components/auth/ProtectedRoute'
import LoginLandingPage from './pages/LoginLandingPage'
import PortalLoginPage from './pages/PortalLoginPage'
import CitizenRegisterPage from './pages/CitizenRegisterPage'
import OrganisationRegisterPage from './pages/OrganisationRegisterPage'
import { ForgotPasswordPage, ResetPasswordPage } from './pages/PasswordRecoveryPages'
import AcceptInvitationPage from './pages/AcceptInvitationPage'
import CitizenDashboardPage from './pages/CitizenDashboardPage'
import OrganisationDashboardPage from './pages/OrganisationDashboardPage'
import AdminDashboardPage from './pages/AdminDashboardPage'

const GarbageTruck3D = lazy(() => import('./components/GarbageTruck3D'))

const icons: Record<string, any> = {
  overview: Activity, map: Map, intelligence: Bot, inspections: ClipboardCheck,
  analytics: BarChart3, routes: RouteIcon, citizen: Mic
}

const FILL_PRESETS = [0, 25, 50, 75, 100] as const

function ContributionDashboardSection() {
  const [fillPercentage, setFillPercentage] = useState(50)
  const [displayFill, setDisplayFill] = useState(50)
  const [selectedDay, setSelectedDay] = useState<ContributionDay | null>(null)
  const [showGlass, setShowGlass] = useState(true)
  const [showAccumulation, setShowAccumulation] = useState(true)
  const [showControls, setShowControls] = useState(false)
  const [showInfo, setShowInfo] = useState(false)
  const [report, setReport] = useState<TruckInspectionReport | null>(null)

  const handleInspect = useCallback((data: TruckInspectionReport) => {
    setReport(data)
  }, [])

  const handleDisplayFillChange = useCallback((val: number) => {
    setDisplayFill(val)
  }, [])

  const handleSelectDay = useCallback((day: ContributionDay) => {
    setSelectedDay(day)
    const nextFill = Math.min(100, Math.round((day.wasteKg / DAILY_BENCHMARK_KG) * 100))
    setFillPercentage(nextFill)
  }, [])

  const handleManualFill = useCallback((val: number) => {
    setSelectedDay(null)
    setFillPercentage(val)
  }, [])

  const simulatedKg = (DAILY_BENCHMARK_KG * displayFill) / 100
  const stats = SYNTHETIC_CONTRIBUTION_STATS

  return (
    <section className="gh-contrib-section" aria-label="Personal waste contribution statistics">
      <ContributionHeader
        totalContributions={stats.totalContributions}
        showControls={showControls}
        onToggleControls={() => setShowControls((v) => !v)}
        showGlass={showGlass}
        onToggleGlass={() => setShowGlass((v) => !v)}
        showAccumulation={showAccumulation}
        onToggleAccumulation={() => setShowAccumulation((v) => !v)}
        showInfo={showInfo}
        onToggleInfo={() => setShowInfo((v) => !v)}
      />

      {showControls && (
        <div className="gh-truck-controls-bar" aria-label="Waste container fill level controls">
          <div className="gh-presets" role="group" aria-label="Fill level presets">
            {FILL_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                className={`gh-preset-btn ${fillPercentage === preset ? 'active' : ''}`}
                onClick={() => handleManualFill(preset)}
                aria-pressed={fillPercentage === preset}
              >
                {preset}%
              </button>
            ))}
          </div>
          <label className="gh-slider-wrap">
            <span>Fill level</span>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={fillPercentage}
              onChange={(e) => handleManualFill(Number(e.target.value))}
              aria-label="Fill percentage"
            />
            <strong>{displayFill}%</strong>
          </label>
          <span className="gh-live-kg">
            {simulatedKg.toFixed(1)} / {DAILY_BENCHMARK_KG.toFixed(1)} kg
          </span>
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

      <div className="gh-hero-grid">
        <div className="gh-truck-col">
          <Suspense fallback={
            <div className="truck3d-loading" style={{ background: '#ffffff' }} role="status" aria-live="polite">
              <div className="truck3d-spinner" aria-hidden="true" />
              <div className="truck3d-loading-copy">
                <strong>Preparing 3D viewer…</strong>
                <span>Lazy-loading Three.js preview component</span>
              </div>
            </div>
          }>
            <GarbageTruck3D
              fillPercentage={fillPercentage}
              onDisplayFillChange={handleDisplayFillChange}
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

          {selectedDay && (
            <div className="gh-selected-day-bar" role="status">
              <span>
                <strong>{selectedDay.label}</strong>: {selectedDay.count}{' '}
                {selectedDay.count === 1 ? 'contribution' : 'contributions'} ·{' '}
                {selectedDay.wasteKg.toFixed(1)} kg ({displayFill}% of daily benchmark) ·{' '}
                {selectedDay.category}
              </span>
              <button
                type="button"
                className="gh-link-btn"
                onClick={() => handleManualFill(50)}
              >
                Reset
              </button>
            </div>
          )}
        </div>

        <aside className="gh-right-stats" aria-label="Annual contribution summary">
          <ContributionSummary
            totalContributions={stats.totalContributions}
            dateRangeLabel={stats.dateRangeLabel}
          />
          <BusiestDay
            count={stats.busiestDay.count}
            dateLabel={stats.busiestDay.shortLabel}
          />
        </aside>
      </div>

      <StreakStatistics
        longestStreak={stats.longestStreak}
        currentStreak={stats.currentStreak}
      />

      <ContributionHeatmap
        days={SYNTHETIC_CONTRIBUTIONS}
        selectedDate={selectedDay?.date ?? null}
        onSelectDay={handleSelectDay}
      />
    </section>
  )
}

function LegacyOverviewShell() {
  const [active, setActive] = useState('overview')
  const [mobileOpen, setMobileOpen] = useState(false)
  const current = modules.find(m=>m.id===active)!
  return <div className="app-shell">
    <aside className={`sidebar ${mobileOpen?'open':''}`}>
      <div className="brand"><div className="brand-mark"><Leaf size={21}/></div><div><b>CIVICLENS</b><small>URBAN INTELLIGENCE</small></div><button className="mobile-close" onClick={()=>setMobileOpen(false)}><X size={18}/></button></div>
      <div className="ward-select"><span className="ward-icon"><Map size={16}/></span><span><small>ACTIVE WARD</small><b>Demo Ward 07</b></span><ChevronDown size={15}/></div>
      {['CORE','OPTIONAL'].map(group=><div className="nav-group" key={group}><p>{group} MODULES</p>{modules.filter(m=>m.group===group).map(m=>{const Icon=icons[m.id];return <button key={m.id} className={`nav-item ${active===m.id?'active':''}`} onClick={()=>{setActive(m.id);setMobileOpen(false)}}><Icon size={17}/><span>{m.label}</span>{group==='OPTIONAL'&&<em>Optional</em>}</button>})}</div>)}
      <div className="sidebar-bottom"><div className="privacy-note"><ShieldCheck size={17}/><span><b>Privacy-first intelligence</b><small>Aggregate demo data only</small></span></div><button className="nav-item"><Settings size={17}/>Settings</button><div className="profile"><div className="avatar">AS</div><span><b>Ward Administrator</b><small>Demo account</small></span></div></div>
    </aside>
    {mobileOpen&&<div className="scrim" onClick={()=>setMobileOpen(false)}/>}
    <main className="main-area">
      <header className="topbar"><button className="menu-btn" onClick={()=>setMobileOpen(true)}><Menu/></button><div className="crumb">CIVICLENS <span>/</span> {current.label}</div><div className="top-actions"><button className="icon-btn"><Search size={18}/></button><div className="ward-pill"><span className="live-dot"/> Demo environment</div><div className="avatar">AS</div></div></header>
      <div className="page-content">
        <div className="page-heading"><div><div className="eyebrow">SUNDAY, 27 DECEMBER 2026 · DEMONSTRATION DATA</div><h1>{active==='overview'?'Good morning, Ward Team.':current.label}</h1><p>{active==='overview'?'Here is your community impact and ward activity at a glance.':'Explore this module using synthetic demonstration records.'}</p></div><button className="date-button">Last 12 months <ChevronDown size={15}/></button></div>
        {active==='overview'?<>
          <div className="stats-row">
            <div className="stat-card"><span className="stat-icon green"><Activity/></span><small>TOTAL CANDIDATES</small><strong>18</strong><em>Across this demo ward</em></div>
            <div className="stat-card"><span className="stat-icon amber"><AlertTriangle/></span><small>HIGH PRIORITY</small><strong>05</strong><em>Require evidence review</em></div>
            <div className="stat-card"><span className="stat-icon blue"><ClipboardCheck/></span><small>PENDING INSPECTIONS</small><strong>07</strong><em>Awaiting field verification</em></div>
            <div className="stat-card"><span className="stat-icon violet"><Users/></span><small>UNDER-REPORTING ZONES</small><strong>03</strong><em>Potential coverage gaps</em></div>
          </div>
          <ContributionDashboardSection/>
          <section className="panel"><div className="panel-heading"><div><h2>Priority inspection candidates</h2><p>Evidence-backed locations requiring human verification</p></div><button className="text-button" onClick={()=>setActive('inspections')}>View all →</button></div><div className="candidate-list">{candidates.map(c=><div className="candidate-row" key={c.id}><div className="candidate-dot"/><div className="candidate-info"><b>{c.title}</b><small>{c.id} · {c.type} · {c.zone} zone</small></div><div className="priority"><b>{c.priority.toFixed(2)}</b><small>Priority</small></div><div className="confidence"><b>{c.confidence}%</b><small>Confidence</small></div><span className="status">{c.status}</span></div>)}</div></section>
          <div className="footnote"><ShieldCheck size={15}/> Predictions are inspection candidates, not confirmed civic issues. All values shown are synthetic demo data.</div>
        </>:<section className="panel placeholder-panel"><div className="placeholder-icon">{(()=>{const Icon=icons[active];return <Icon size={28}/>})()}</div><h2>{current.label}</h2><p>This module is scaffolded in the navigation. Its workflow, data model and acceptance criteria are documented in the project checklists.</p><div className="placeholder-callout"><b>{current.group==='OPTIONAL'?'Optional extension':'Core module'}</b><span>{active==='routes'?'Plan approved inspection visits after the core detection and evaluation pipeline is reliable.':active==='citizen'?'Add accessible, multilingual reporting as an optional intake channel.':'Implement this module in sequence using its checklist and synthetic demo data.'}</span></div></section>}
      </div>
    </main>
  </div>
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/" element={<Navigate to="/login" replace />} />
          <Route path="/login" element={<LoginLandingPage />} />
          <Route path="/login/citizen" element={<PortalLoginPage portal="CITIZEN" />} />
          <Route path="/login/organisation" element={<PortalLoginPage portal="ORGANISATION" />} />
          <Route path="/login/admin" element={<PortalLoginPage portal="PLATFORM_ADMIN" />} />
          <Route path="/register/citizen" element={<CitizenRegisterPage />} />
          <Route path="/register/organisation" element={<OrganisationRegisterPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/invitation/accept" element={<AcceptInvitationPage />} />

          <Route
            path="/dashboard/citizen"
            element={
              <ProtectedRoute allow="CITIZEN">
                <CitizenDashboardPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/dashboard/organisation"
            element={
              <ProtectedRoute allow="ORGANISATION">
                <OrganisationDashboardPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/dashboard/admin"
            element={
              <ProtectedRoute allow="PLATFORM_ADMIN">
                <AdminDashboardPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/overview-demo"
            element={
              <ProtectedRoute allow="CITIZEN">
                <LegacyOverviewShell />
              </ProtectedRoute>
            }
          />
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  )
}
