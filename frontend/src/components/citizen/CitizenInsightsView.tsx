import { Bot, Scale, ShieldCheck } from 'lucide-react'
import IssueDistributionChart from '../dashboard/IssueDistributionChart'
import type { CitizenOverviewResponse } from '../../services/overviewApi'

export interface CitizenInsightsViewProps {
  overview: CitizenOverviewResponse | null
  loading: boolean
  onGoToReport: () => void
  onGoToCleanup: () => void
  onGoToAccount: () => void
}

/**
 * Citizen-safe adaptation of Module 3 (AI explainability) and Module 5 (equity):
 * Shows aggregate ward health, reporting coverage, issue distribution, and a
 * plain-language explanation of how CIVICLENS protects silent areas — with ZERO
 * internal site scores, unverified addresses, or other citizens' data.
 */
export default function CitizenInsightsView({
  overview,
  loading,
  onGoToReport,
  onGoToCleanup,
  onGoToAccount,
}: CitizenInsightsViewProps) {
  if (loading && !overview) {
    return (
      <section className="panel" role="status">
        <p className="auth-card-sub">Loading ward insights…</p>
      </section>
    )
  }

  const wardAgg = overview?.ward_overview ?? null
  const contrib = overview?.contribution

  return (
    <div className="m3-intel-wrap">
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>
              <Scale size={16} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />
              Ward Equity &amp; Transparency Insights
            </h2>
            <p>Aggregate neighbourhood health, reporting silence alerts, and your civic balance.</p>
          </div>
          <span className="status-pill status-active">
            <ShieldCheck size={12} style={{ verticalAlign: 'text-bottom', marginRight: 4 }} />
            Aggregate only · No PII
          </span>
        </div>

        {!wardAgg ? (
          <div className="ward-empty-box">
            <p>Associate your personal ward in Account Details to view ward-level insights.</p>
            <button type="button" className="auth-btn-primary" onClick={onGoToAccount}>
              Select your ward
            </button>
          </div>
        ) : (
          <>
            <div className="citizen-ward-kpis">
              <div className="mini-kpi">
                <small>WARD HEALTH</small>
                <strong className={`health-text health-${wardAgg.health_status.toLowerCase()}`}>
                  {wardAgg.health_status.replace(/_/g, ' ')}
                </strong>
                <span>{wardAgg.health_score !== null ? `${wardAgg.health_score}/100` : 'Score withheld'}</span>
              </div>
              <div className="mini-kpi">
                <small>REPORTING COVERAGE</small>
                <strong className={`cov-text cov-${wardAgg.reporting_coverage.toLowerCase()}`}>
                  {wardAgg.reporting_coverage.replace(/_/g, ' ')}
                </strong>
                <span>{wardAgg.is_under_reporting ? 'Below 50% baseline' : 'Tracked separately'}</span>
              </div>
              <div className="mini-kpi">
                <small>MY REPORTS</small>
                <strong>{contrib?.reports_submitted ?? 0}</strong>
                <span>{contrib?.reports_verified ?? 0} verified</span>
              </div>
              <div className="mini-kpi">
                <small>MY CLEANUPS</small>
                <strong>{contrib?.field_activities_completed ?? 0}</strong>
                <span>Completed field work</span>
              </div>
              <div className="mini-kpi">
                <small>VERIFIED WASTE</small>
                <strong>{(contrib?.verified_waste_kg ?? 0).toFixed(1)} kg</strong>
                <span>Truck fill driver</span>
              </div>
            </div>

            {wardAgg.is_under_reporting && (
              <div className="auth-alert auth-alert-info" role="status" style={{ marginTop: 12 }}>
                <strong>Your ward currently shows an under-reporting signal.</strong> Fewer reports than
                expected are reaching teams — reporting real issues you notice helps keep your area visible.
              </div>
            )}

            <div className="citizen-ward-issues">
              <IssueDistributionChart
                items={wardAgg.issue_distribution}
                metric="candidates"
                compact
                title={`Aggregate issue themes — ${wardAgg.ward_code} (${wardAgg.ward_name})`}
              />
            </div>

            <div className="m4-actions" style={{ marginTop: 14 }}>
              <button type="button" className="auth-btn-primary" onClick={onGoToReport}>
                Report an issue
              </button>
              <button type="button" className="auth-btn-secondary" onClick={onGoToCleanup}>
                Join a cleanup drive
              </button>
            </div>
          </>
        )}
      </section>

      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>
              <Bot size={16} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />
              How CIVICLENS Fairly Prioritises Your Ward
            </h2>
            <p>Plain-language overview of our local two-model fairness design (zero personal profiling)</p>
          </div>
        </div>
        <div className="cit-explain-grid">
          <div className="m3-model-box">
            <small>1. Model A — Issue Likelihood</small>
            <p className="cell-sub">
              Estimates how likely an area has a genuine waste, drainage, road, or lighting issue using
              physical observation signals, recency, and corroborating reports.
            </p>
          </div>
          <div className="m3-model-box">
            <small>2. Model B — Reporting Silence</small>
            <p className="cell-sub">
              Estimates whether a real issue in a ward tends to go unreported (using aggregate ward baseline
              and street visibility — never resident demographics).
            </p>
          </div>
          <div className="m3-model-box">
            <small>3. Human Verification First</small>
            <p className="cell-sub">
              Every candidate and every logged citizen cleanup stays subject to human review before
              enforcement, dispatch, or counting toward verified waste handled (kg).
            </p>
          </div>
        </div>
      </section>
    </div>
  )
}
