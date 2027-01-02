import { useCallback, useEffect, useMemo, useState } from 'react'
import { BarChart3, ShieldCheck } from 'lucide-react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { ApiError } from '../../services/api'
import {
  fetchAdminAnalytics,
  fetchOrganisationAnalytics,
  type AnalyticsEvaluationResponse,
} from '../../services/analyticsApi'

export interface EquityAnalyticsViewProps {
  mode: 'ORGANISATION' | 'PLATFORM_ADMIN'
  organisationId?: string
}

type ViewMode = 'compare' | 'baseline' | 'civiclens'

export default function EquityAnalyticsView({ mode, organisationId }: EquityAnalyticsViewProps) {
  const [k, setK] = useState(8)
  const [viewMode, setViewMode] = useState<ViewMode>('compare')
  const [data, setData] = useState<AnalyticsEvaluationResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const loadEval = useCallback(async () => {
    if (mode === 'ORGANISATION' && !organisationId) return
    setLoading(true)
    setError(null)
    try {
      const resp =
        mode === 'ORGANISATION'
          ? await fetchOrganisationAnalytics(organisationId!, k)
          : await fetchAdminAnalytics(k)
      setData(resp)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load equity evaluation.')
    } finally {
      setLoading(false)
    }
  }, [mode, organisationId, k])

  useEffect(() => {
    loadEval()
  }, [loadEval])

  const displayedRows = useMemo(() => {
    if (!data) return []
    const rows = [...data.rows]
    if (viewMode === 'baseline') {
      rows.sort((a, b) => a.baseline_rank - b.baseline_rank)
    } else {
      rows.sort((a, b) => a.civiclens_rank - b.civiclens_rank)
    }
    return rows
  }, [data, viewMode])

  const zoneChartData = useMemo(
    () =>
      data
        ? data.zone_equity.map((z) => ({
            zone: z.zone_label,
            Baseline: Number((z.baseline_recall_at_k * 100).toFixed(1)),
            CIVICLENS: Number((z.civiclens_recall_at_k * 100).toFixed(1)),
          }))
        : [],
    [data]
  )

  return (
    <div className="m5-wrap">
      {error && <div className="auth-alert auth-alert-error" role="alert">{error}</div>}

      {loading && !data ? (
        <section className="panel" role="status">
          <p className="auth-card-sub">Computing baseline vs. CIVICLENS evaluation metrics…</p>
        </section>
      ) : (
        data && (
          <>
            <section className="panel" aria-label="Equity and performance evaluation header">
              <div className="panel-heading">
                <div>
                  <h2>
                    <BarChart3 size={16} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />
                    Equity &amp; Performance Analytics — One Ward, Two Approaches
                  </h2>
                  <p>Reports-Only Baseline (complaint count &amp; recency) vs. CIVICLENS (evidence + reporting gap + severity) on the exact same held-out synthetic ward ground truth.</p>
                </div>
                <span className="status-pill status-active">{data.measurement_tag}</span>
              </div>

              <div className="m3-notice-bar">
                <ShieldCheck size={14} />
                <span>{data.benchmark_notice}</span>
              </div>

              <div className="m5-toolbar">
                <div className="gh-presets" role="group" aria-label="Top-K inspection budget">
                  <span className="cell-sub" style={{ marginRight: 6 }}>Inspection budget:</span>
                  {data.available_k.map((kv) => (
                    <button
                      key={kv}
                      type="button"
                      className={`gh-preset-btn ${k === kv ? 'active' : ''}`}
                      onClick={() => setK(kv)}
                      aria-pressed={k === kv}
                    >
                      Top-{kv}
                    </button>
                  ))}
                </div>
                <div className="gh-presets" role="group" aria-label="Ranking view toggle">
                  {([
                    ['compare', 'Side-by-side'],
                    ['baseline', 'Reports-Only Baseline'],
                    ['civiclens', 'CIVICLENS Ranking'],
                  ] as Array<[ViewMode, string]>).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      className={`gh-preset-btn ${viewMode === val ? 'active' : ''}`}
                      onClick={() => setViewMode(val)}
                      aria-pressed={viewMode === val}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="m5-kpi-grid">
                <div className="m5-kpi">
                  <small>ISSUE COVERAGE @ TOP-{data.k}</small>
                  <strong>{data.civiclens.coverage_pct}%</strong>
                  <span>Baseline: {data.baseline.coverage_pct}% ({data.coverage_gain_pct_pts >= 0 ? '+' : ''}{data.coverage_gain_pct_pts} pts)</span>
                </div>
                <div className="m5-kpi">
                  <small>PRECISION @ {data.k}</small>
                  <strong>{(data.civiclens.precision_at_k * 100).toFixed(1)}%</strong>
                  <span>Baseline: {(data.baseline.precision_at_k * 100).toFixed(1)}% ({data.precision_delta >= 0 ? '+' : ''}{(data.precision_delta * 100).toFixed(1)} pts)</span>
                </div>
                <div className="m5-kpi">
                  <small>RECALL @ {data.k}</small>
                  <strong>{(data.civiclens.recall_at_k * 100).toFixed(1)}%</strong>
                  <span>Baseline: {(data.baseline.recall_at_k * 100).toFixed(1)}% ({data.recall_delta >= 0 ? '+' : ''}{(data.recall_delta * 100).toFixed(1)} pts)</span>
                </div>
                <div className="m5-kpi highlight">
                  <small>HIDDEN ISSUES FOUND</small>
                  <strong>{data.civiclens.unreported_true_found} / {data.civiclens.total_unreported_true}</strong>
                  <span>Baseline found: {data.baseline.unreported_true_found} / {data.baseline.total_unreported_true}</span>
                </div>
                <div className="m5-kpi">
                  <small>ZONE EQUITY GAP (↓ BETTER)</small>
                  <strong>{(data.civiclens_equity_gap * 100).toFixed(1)}%</strong>
                  <span>Baseline gap: {(data.baseline_equity_gap * 100).toFixed(1)}% ({data.equity_gap_reduction >= 0 ? '−' : '+'}{Math.abs(data.equity_gap_reduction * 100).toFixed(1)} pts)</span>
                </div>
              </div>
            </section>

            <div className="ops-two-col">
              <section className="panel">
                <div className="panel-heading">
                  <div>
                    <h2>Recall@K Curve (K = 3–12)</h2>
                    <p>Measured — synthetic held-out ground truth ({data.civiclens.total_true_issues} true issues)</p>
                  </div>
                </div>
                <ResponsiveContainer width="100%" height={240}>
                  <LineChart data={data.k_curve}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E5E8EC" />
                    <XAxis dataKey="k" tickFormatter={(v) => `Top-${v}`} tick={{ fontSize: 11, fill: '#57606A' }} />
                    <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 11, fill: '#57606A' }} />
                    <Tooltip formatter={(v: number) => `${v}%`} labelFormatter={(l) => `Top-${l}`} />
                    <Legend />
                    <Line type="monotone" dataKey="baseline_recall" name="Reports-Only Baseline" stroke="#656D76" strokeWidth={2} />
                    <Line type="monotone" dataKey="civiclens_recall" name="CIVICLENS" stroke="#216E39" strokeWidth={2.5} />
                  </LineChart>
                </ResponsiveContainer>
              </section>

              <section className="panel">
                <div className="panel-heading">
                  <div>
                    <h2>Zone Recall Disparity (Top-{data.k})</h2>
                    <p>Measured — aggregate zones only (no resident attributes)</p>
                  </div>
                </div>
                <ResponsiveContainer width="100%" height={240}>
                  <BarChart data={zoneChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E5E8EC" />
                    <XAxis dataKey="zone" tick={{ fontSize: 11, fill: '#57606A' }} />
                    <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 11, fill: '#57606A' }} />
                    <Tooltip formatter={(v: number) => `${v}%`} />
                    <Legend />
                    <Bar dataKey="Baseline" name="Reports-Only Baseline" fill="#8C959F" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                    <Bar dataKey="CIVICLENS" name="CIVICLENS" fill="#216E39" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </section>
            </div>

            <div className="ops-two-col">
              <section className="panel">
                <div className="panel-heading">
                  <div>
                    <h2>Duplicate Workload Reduction</h2>
                    <p>Measured directly from scoped operational repository ({data.duplicate_efficiency.source_scope})</p>
                  </div>
                </div>
                <div className="mini-stat-grid">
                  <div><small>Linked raw reports</small><strong>{data.duplicate_efficiency.total_raw_reports_linked}</strong></div>
                  <div><small>Clustered cases</small><strong>{data.duplicate_efficiency.unique_clustered_cases}</strong></div>
                  <div><small>Duplicates collapsed</small><strong>{data.duplicate_efficiency.duplicates_collapsed}</strong></div>
                  <div><small>Reduction %</small><strong>{data.duplicate_efficiency.reduction_pct}%</strong></div>
                </div>
              </section>

              <section className="panel">
                <div className="panel-heading">
                  <div>
                    <h2>Route Efficiency</h2>
                    <p>Honest placeholder — no unmeasured savings claimed</p>
                  </div>
                  <span className="status-pill status-pending">Not measured yet</span>
                </div>
                <div className="issue-empty-state">
                  <strong>Pending optional Module 6 (Route Planner)</strong>
                  <span>{data.duplicate_efficiency.route_efficiency_note}</span>
                </div>
              </section>
            </div>

            <section className="panel" aria-label="Held-out ground-truth ranking comparison table">
              <div className="panel-heading">
                <div>
                  <h2>Held-Out Ground-Truth Comparison ({displayedRows.length} simulated locations)</h2>
                  <p>
                    Showing {viewMode === 'baseline' ? 'Reports-Only Baseline order' : 'CIVICLENS priority order'}. Both methods evaluate the exact same ground-truth records.
                  </p>
                </div>
              </div>
              <div className="table-scroll">
                <table className="data-table ranked-table">
                  <thead>
                    <tr>
                      <th>Issue</th>
                      <th>Zone Group</th>
                      <th>Reported?</th>
                      <th>True Issue?</th>
                      <th>Priority (0–10)</th>
                      <th>Baseline Rank</th>
                      <th>CIVICLENS Rank</th>
                      <th>Top-{data.k} Coverage</th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayedRows.map((r) => (
                      <tr key={r.issue_id}>
                        <td>
                          <strong>{r.issue_id}</strong>
                          <div className="cell-sub">{r.title} · {r.category}</div>
                        </td>
                        <td>{r.zone_label}</td>
                        <td>
                          {r.reported_flag ? `${r.report_count} report(s)` : <span className="m3-flag-pill">Unreported (0)</span>}
                        </td>
                        <td>
                          <span className={`m5-truth ${r.is_true_issue ? 'true' : 'false'}`}>
                            {r.is_true_issue ? 'Yes' : 'No (noise)'}
                          </span>
                        </td>
                        <td className="num-col"><strong>{r.civiclens_priority.toFixed(2)}</strong></td>
                        <td className="num-col">#{r.baseline_rank}</td>
                        <td className="num-col"><strong>#{r.civiclens_rank}</strong></td>
                        <td>
                          {r.in_civiclens_top_k && r.in_baseline_top_k ? (
                            <span className="status-pill status-active">Both</span>
                          ) : r.in_civiclens_top_k ? (
                            <span className="m5-only-cl">CIVICLENS only</span>
                          ) : r.in_baseline_top_k ? (
                            <span className="m5-only-base">Baseline only</span>
                          ) : (
                            <span className="cell-sub">Outside Top-{data.k}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )
      )}
    </div>
  )
}
