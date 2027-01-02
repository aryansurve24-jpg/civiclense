import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, Bot, Calculator, Clock, Cpu, ShieldCheck, SlidersHorizontal } from 'lucide-react'
import { ApiError } from '../../services/api'
import {
  calculateWhatIfScore,
  fetchAdminIntelligence,
  fetchOrganisationIntelligence,
  type AiIntelligenceResponse,
  type IntelligenceItem,
  type IntelligenceQuery,
  type ScoreCalculationResult,
} from '../../services/intelligenceApi'

export interface AiIntelligenceViewProps {
  mode: 'ORGANISATION' | 'PLATFORM_ADMIN'
  organisationId?: string
  onOpenMembers?: () => void
}

export default function AiIntelligenceView({
  mode,
  organisationId,
  onOpenMembers,
}: AiIntelligenceViewProps) {
  const [query, setQuery] = useState<IntelligenceQuery>({
    period: 'last_12_months',
    stateCity: 'all',
    wardCode: 'all',
    organisationId: 'all',
    category: 'all',
    severity: 'all',
    confidenceBand: 'all',
    weakOnly: false,
  })

  const [data, setData] = useState<AiIntelligenceResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)

  // Interactive canonical formula explorer (calls POST /api/score)
  const [showExplorer, setShowExplorer] = useState(false)
  const [showModelCard, setShowModelCard] = useState(false)
  const [likelihoodInput, setLikelihoodInput] = useState(0.82)
  const [propensityInput, setPropensityInput] = useState(0.24)
  const [severityInput, setSeverityInput] = useState(7.5)
  const [scoreResult, setScoreResult] = useState<ScoreCalculationResult | null>(null)
  const [scoreError, setScoreError] = useState<string | null>(null)

  const loadData = useCallback(async () => {
    if (mode === 'ORGANISATION' && !organisationId) return
    setLoading(true)
    setError(null)
    try {
      const resp =
        mode === 'ORGANISATION'
          ? await fetchOrganisationIntelligence(organisationId!, query)
          : await fetchAdminIntelligence(query)
      setData(resp)
      setSelectedId((prev) => {
        if (prev && resp.items.some((i) => i.candidate_id === prev)) return prev
        return resp.items[0]?.candidate_id ?? null
      })
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load AI Intelligence Centre.')
    } finally {
      setLoading(false)
    }
  }, [mode, organisationId, query])

  useEffect(() => {
    loadData()
  }, [loadData])

  // Run canonical backend formula whenever explorer is open and inputs change
  useEffect(() => {
    if (!showExplorer) return
    let active = true
    setScoreError(null)
    calculateWhatIfScore({
      issue_likelihood: likelihoodInput,
      reporting_propensity: propensityInput,
      severity_weight: severityInput,
    })
      .then((res) => {
        if (active) setScoreResult(res)
      })
      .catch((err) => {
        if (active) setScoreError(err instanceof ApiError ? err.message : 'Formula calculation failed.')
      })
    return () => {
      active = false
    }
  }, [showExplorer, likelihoodInput, propensityInput, severityInput])

  const selected: IntelligenceItem | null =
    data?.items.find((it) => it.candidate_id === selectedId) ?? null

  return (
    <div className="m3-intel-wrap">
      {error && (
        <div className="auth-alert auth-alert-error" role="alert">
          {error}
        </div>
      )}

      {loading && !data ? (
        <section className="panel" role="status">
          <p className="auth-card-sub">Loading two-model intelligence recommendations from backend API…</p>
        </section>
      ) : data && data.data_scope_note ? (
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2><Bot size={16} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />AI Intelligence Centre</h2>
              <p>{data.data_scope_note}</p>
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
          <>
            <section className="panel m3-header-panel" aria-label="Model transparency and calibration notice">
              <div className="panel-heading">
                <div>
                  <h2>
                    <Bot size={16} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />
                    AI Intelligence Centre — Model the Issue &amp; the Silence Separately
                  </h2>
                  <p>
                    Formula: <code>{data.formula}</code> · {data.scale_note}
                  </p>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {data.model_info && (
                    <button
                      type="button"
                      className={`gh-preset-btn ${showModelCard ? 'active' : ''}`}
                      onClick={() => setShowModelCard((v) => !v)}
                      aria-pressed={showModelCard}
                    >
                      <Cpu size={13} /> {showModelCard ? 'Hide ML model card' : 'ML model card'}
                    </button>
                  )}
                  <button
                    type="button"
                    className={`gh-preset-btn ${showExplorer ? 'active' : ''}`}
                    onClick={() => setShowExplorer((v) => !v)}
                    aria-pressed={showExplorer}
                  >
                    <Calculator size={13} /> {showExplorer ? 'Hide formula explorer' : 'What-if score explorer'}
                  </button>
                </div>
              </div>

              <div className="m3-notice-bar">
                <ShieldCheck size={14} />
                <span>
                  {data.model_info ? (
                    <>
                      <strong>Local ML active</strong> (<code>{data.model_info.algorithm}</code> · API key required: <strong>No</strong>) —{' '}
                    </>
                  ) : null}
                  {data.calibration_notice}
                </span>
              </div>

              {showModelCard && data.model_info && (
                <div className="m3-model-card" aria-label="Local scikit-learn model card">
                  <div className="m3-model-grid">
                    <div className="m3-model-box">
                      <small>{data.model_info.model_a.name}</small>
                      <div className="m3-metric-row">
                        <span>ROC-AUC <strong>{data.model_info.model_a.metrics.roc_auc.toFixed(3)}</strong></span>
                        <span>Brier <strong>{data.model_info.model_a.metrics.brier_score.toFixed(3)}</strong></span>
                        <span>Log loss <strong>{data.model_info.model_a.metrics.log_loss.toFixed(3)}</strong></span>
                        <span>ECE-10 <strong>{data.model_info.model_a.metrics.ece_10_bin.toFixed(3)}</strong></span>
                      </div>
                      <span className="cell-sub">
                        n_train={data.model_info.model_a.train_samples} · n_test={data.model_info.model_a.test_samples} · synthetic held-out split
                      </span>
                    </div>
                    <div className="m3-model-box">
                      <small>{data.model_info.model_b.name}</small>
                      <div className="m3-metric-row">
                        <span>ROC-AUC <strong>{data.model_info.model_b.metrics.roc_auc.toFixed(3)}</strong></span>
                        <span>Brier <strong>{data.model_info.model_b.metrics.brier_score.toFixed(3)}</strong></span>
                        <span>Log loss <strong>{data.model_info.model_b.metrics.log_loss.toFixed(3)}</strong></span>
                        <span>ECE-10 <strong>{data.model_info.model_b.metrics.ece_10_bin.toFixed(3)}</strong></span>
                      </div>
                      <span className="cell-sub">
                        n_train={data.model_info.model_b.train_samples} · n_test={data.model_info.model_b.test_samples} · {data.model_info.model_b.conditioned_on}
                      </span>
                    </div>
                  </div>
                  <p className="cell-sub" style={{ margin: '8px 0 0' }}>
                    {data.model_info.dataset_notice} (version <code>{data.model_info.pipeline_version}</code>, seed {data.model_info.random_seed})
                  </p>
                </div>
              )}

              {showExplorer && (
                <div className="m3-explorer-box" aria-label="Interactive priority formula explorer">
                  <div className="m3-explorer-controls">
                    <label>
                      <span>Model A · P(issue): <strong>{likelihoodInput.toFixed(2)}</strong></span>
                      <input type="range" min={0} max={1} step={0.01} value={likelihoodInput} onChange={(e) => setLikelihoodInput(Number(e.target.value))} />
                    </label>
                    <label>
                      <span>Model B · P(report | issue): <strong>{propensityInput.toFixed(2)}</strong></span>
                      <input type="range" min={0} max={1} step={0.01} value={propensityInput} onChange={(e) => setPropensityInput(Number(e.target.value))} />
                    </label>
                    <label>
                      <span>Severity weight (0–10): <strong>{severityInput.toFixed(1)}</strong></span>
                      <input type="range" min={0.5} max={10} step={0.5} value={severityInput} onChange={(e) => setSeverityInput(Number(e.target.value))} />
                    </label>
                  </div>
                  <div className="m3-explorer-out">
                    {scoreError ? (
                      <small className="cell-sub" style={{ color: '#B42318' }}>{scoreError}</small>
                    ) : scoreResult ? (
                      <>
                        <div><small>REPORTING GAP (1 − P)</small><strong>{scoreResult.reporting_gap.toFixed(2)}</strong></div>
                        <div><small>PRIORITY SCORE (0–10)</small><strong>{scoreResult.priority_score.toFixed(2)}</strong></div>
                        <span>{scoreResult.note}</span>
                      </>
                    ) : (
                      <small className="cell-sub">Calculating via POST /api/score…</small>
                    )}
                  </div>
                </div>
              )}

              <div className="m3-summary-grid">
                <div><small>CANDIDATES</small><strong>{data.summary.total_candidates}</strong></div>
                <div><small>HIGH PRIORITY</small><strong>{data.summary.high_priority_count}</strong></div>
                <div><small>HIGH GAP (≥0.55)</small><strong>{data.summary.high_gap_count}</strong></div>
                <div><small>INSUFFICIENT DATA</small><strong className="m3-violet">{data.summary.insufficient_data_count}</strong></div>
                <div><small>LOW CONFIDENCE</small><strong className="m3-amber">{data.summary.low_confidence_count}</strong></div>
                <div><small>STALE (&gt;14D)</small><strong>{data.summary.stale_evidence_count}</strong></div>
              </div>
            </section>

            <section className="panel" aria-label="Explainable candidate intelligence">
              <div className="map-filter-row" style={{ borderTop: 0, paddingLeft: 0, paddingRight: 0 }}>
                <label className="map-filter-item">
                  <span>Time window</span>
                  <select value={query.period} onChange={(e) => setQuery({ ...query, period: e.target.value as IntelligenceQuery['period'] })}>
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
                  <span>Ward</span>
                  <select value={query.wardCode} onChange={(e) => setQuery({ ...query, wardCode: e.target.value })}>
                    <option value="all">All authorised wards</option>
                    {data.filter_options.wards.map((w) => <option key={w.value} value={w.value}>{w.label}</option>)}
                  </select>
                </label>

                <label className="map-filter-item">
                  <span>Category</span>
                  <select value={query.category} onChange={(e) => setQuery({ ...query, category: e.target.value })}>
                    <option value="all">All categories</option>
                    <option value="Waste and sanitation">Waste &amp; sanitation</option>
                    <option value="Drainage">Drainage</option>
                    <option value="Roads and walkability">Roads &amp; walkability</option>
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
                  <span>Confidence band</span>
                  <select value={query.confidenceBand} onChange={(e) => setQuery({ ...query, confidenceBand: e.target.value })}>
                    <option value="all">All bands</option>
                    <option value="HIGH">High (≥75%)</option>
                    <option value="MEDIUM">Medium (60–74%)</option>
                    <option value="LOW">Low (&lt;60%)</option>
                    <option value="INSUFFICIENT_DATA">Insufficient data</option>
                  </select>
                </label>

                <label className="map-filter-item m3-check-item">
                  <span>Evidence flag</span>
                  <button
                    type="button"
                    className={`gh-preset-btn ${query.weakOnly ? 'active' : ''}`}
                    onClick={() => setQuery({ ...query, weakOnly: !query.weakOnly })}
                    aria-pressed={query.weakOnly}
                  >
                    <SlidersHorizontal size={12} /> Weak / stale only
                  </button>
                </label>
              </div>

              {data.items.length === 0 ? (
                <div className="issue-empty-state" role="status" style={{ marginTop: 12 }}>
                  <strong>No intelligence candidates match the active filters</strong>
                  <span>Widen the time window, confidence band, ward, or category filters above.</span>
                </div>
              ) : (
                <div className="m3-workspace">
                  <div className="table-scroll">
                    <table className="data-table ranked-table">
                      <thead>
                        <tr>
                          <th>Candidate</th>
                          <th>P(issue)</th>
                          <th>P(report)</th>
                          <th>Gap (1−P)</th>
                          <th>Severity</th>
                          <th>Priority (0–10)</th>
                          <th>Confidence</th>
                          <th>Flag</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.items.map((item) => {
                          const isSel = selected?.candidate_id === item.candidate_id
                          return (
                            <tr
                              key={item.candidate_id}
                              className={isSel ? 'ranked-row-selected' : undefined}
                              style={{ cursor: 'pointer' }}
                              onClick={() => setSelectedId(item.candidate_id)}
                            >
                              <td>
                                <strong>{item.candidate_id}</strong>
                                <div className="cell-sub">{item.ward_code} · {item.category}</div>
                              </td>
                              <td className="num-col">{item.issue_likelihood.toFixed(2)}</td>
                              <td className="num-col">{item.reporting_propensity.toFixed(2)}</td>
                              <td className="num-col"><strong>{item.reporting_gap.toFixed(2)}</strong></td>
                              <td className="num-col">{item.severity_weight.toFixed(1)}</td>
                              <td>
                                <span className={`prio-badge prio-${item.priority_band.toLowerCase()}`}>
                                  {item.priority_score.toFixed(2)}
                                </span>
                              </td>
                              <td>
                                <strong className="num-col">{Math.round(item.confidence_score)}%</strong>
                                <div className="cell-sub">{item.confidence_band.replace(/_/g, ' ')}</div>
                              </td>
                              <td>
                                {item.weak_evidence_flag ? (
                                  <span className="m3-flag-pill">
                                    <AlertTriangle size={11} /> {item.confidence_band === 'INSUFFICIENT_DATA' ? 'Insufficient' : item.confidence_band === 'LOW' ? 'Low conf' : 'Stale'}
                                  </span>
                                ) : (
                                  <span className="cell-sub">{item.evidence_freshness}</span>
                                )}
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>

                  {selected && (
                    <aside className="m3-detail-panel" aria-label="Selected candidate explainability panel">
                      <div className="m3-detail-head">
                        <span className={`prio-badge prio-${selected.priority_band.toLowerCase()}`}>
                          {selected.priority_band} PRIORITY · {selected.severity_level}
                        </span>
                        <h3>{selected.title}</h3>
                        <small>{selected.candidate_id} · {selected.cell_id} · {selected.ward_name}</small>
                      </div>

                      {selected.weak_evidence_flag && selected.weak_evidence_label && (
                        <div className="auth-alert auth-alert-info" role="status" style={{ margin: '10px 0' }}>
                          <AlertTriangle size={13} style={{ verticalAlign: 'text-bottom', marginRight: 5 }} />
                          <strong>{selected.weak_evidence_label}</strong>
                        </div>
                      )}

                      <div className="m2-score-strip">
                        <div>
                          <small>PRIORITY (0–10)</small>
                          <strong>{selected.priority_score.toFixed(2)}</strong>
                          <span>P(issue) × Gap × Severity</span>
                        </div>
                        <div>
                          <small>CONFIDENCE (SEPARATE)</small>
                          <strong>{Math.round(selected.confidence_score)}%</strong>
                          <span>{selected.confidence_band.replace(/_/g, ' ')}</span>
                        </div>
                      </div>

                      <div className="m3-factor-bars">
                        <div>
                          <label><span>Model A · Issue likelihood P(issue)</span><b>{selected.issue_likelihood.toFixed(2)}</b></label>
                          <div className="m3-bar-track"><div className="m3-bar-fill blue" style={{ width: `${selected.issue_likelihood * 100}%` }} /></div>
                        </div>
                        <div>
                          <label><span>Model B · Reporting propensity P(report | issue)</span><b>{selected.reporting_propensity.toFixed(2)}</b></label>
                          <div className="m3-bar-track"><div className="m3-bar-fill green" style={{ width: `${selected.reporting_propensity * 100}%` }} /></div>
                        </div>
                        <div>
                          <label><span>Reporting gap = 1 − P(report | issue)</span><b>{selected.reporting_gap.toFixed(2)}</b></label>
                          <div className="m3-bar-track"><div className="m3-bar-fill amber" style={{ width: `${selected.reporting_gap * 100}%` }} /></div>
                        </div>
                        <div>
                          <label><span>Severity weight (policy configurable)</span><b>{selected.severity_weight.toFixed(1)} / 10</b></label>
                          <div className="m3-bar-track"><div className="m3-bar-fill dark" style={{ width: `${selected.severity_weight * 10}%` }} /></div>
                        </div>
                      </div>

                      <div className="map-evidence-box">
                        <strong>Plain-language reason</strong>
                        <p>{selected.plain_language_reason}</p>
                        <strong>Recommended next step (Human-in-the-Loop)</strong>
                        <p>{selected.recommended_action}</p>
                      </div>

                      {(selected.model_a_contributions.length > 0 || selected.model_b_contributions.length > 0) && (
                        <div className="m3-contrib-box" aria-label="Local log-odds feature contributions">
                          <small className="m3-contrib-title">
                            Local feature contributions ({selected.model_source === 'sklearn_logreg' ? 'scikit-learn log-odds' : 'heuristic'})
                          </small>
                          <div className="m3-contrib-cols">
                            {selected.model_a_contributions.length > 0 && (
                              <div>
                                <b>Model A · P(issue)</b>
                                {selected.model_a_contributions.map((fc) => (
                                  <div className="m3-contrib-row" key={`a-${fc.feature}`}>
                                    <span>{fc.label}</span>
                                    <code className={fc.contribution >= 0 ? 'pos' : 'neg'}>
                                      {fc.contribution >= 0 ? '+' : ''}{fc.contribution.toFixed(2)}
                                    </code>
                                  </div>
                                ))}
                              </div>
                            )}
                            {selected.model_b_contributions.length > 0 && (
                              <div>
                                <b>Model B · P(report | issue)</b>
                                {selected.model_b_contributions.map((fc) => (
                                  <div className="m3-contrib-row" key={`b-${fc.feature}`}>
                                    <span>{fc.label}</span>
                                    <code className={fc.contribution >= 0 ? 'pos' : 'neg'}>
                                      {fc.contribution >= 0 ? '+' : ''}{fc.contribution.toFixed(2)}
                                    </code>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      )}

                      <div className="m2-signals-list">
                        <strong>
                          <Clock size={12} style={{ verticalAlign: 'text-bottom', marginRight: 4 }} />
                          Evidence sources &amp; freshness ({selected.evidence_freshness})
                        </strong>
                        {selected.evidence_signals.map((sig, idx) => (
                          <div className="m2-signal-item" key={`${sig.source}-${idx}`}>
                            <b>{sig.source}</b> <span>· {sig.observed_date} ({sig.freshness})</span>
                            <p>{sig.summary}</p>
                          </div>
                        ))}
                      </div>

                      <div className="m3-disclaimer-foot">
                        {selected.disclaimer}
                      </div>
                    </aside>
                  )}
                </div>
              )}

              <p className="cell-sub" style={{ marginTop: 12 }}>{data.synthetic_notice}</p>
            </section>
          </>
        )
      )}
    </div>
  )
}
