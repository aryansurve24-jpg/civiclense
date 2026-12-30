import { ShieldCheck, Bot, CheckCircle2, XCircle, SlidersHorizontal } from 'lucide-react'
import type { AiRecommendationRecord } from '../../types/aiReview'

export interface AiReviewPlaceholderProps {
  items: AiRecommendationRecord[]
}

/**
 * Architectural preview for future Human-in-the-Loop AI decision review.
 * No automated AI engine runs here — every consequential recommendation requires explicit human
 * review (Approve / Reject / Modify) with full audit logging.
 */
export default function AiReviewPlaceholder({ items }: AiReviewPlaceholderProps) {
  return (
    <section className="panel" aria-label="Future Human-in-the-Loop AI Review Architecture">
      <div className="panel-heading">
        <div>
          <h2><Bot size={16} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />Human-in-the-Loop Review Queue (Architecture Preview)</h2>
          <p>Placeholder workflow prepared for future AI-assisted recommendations — no autonomous approvals enabled.</p>
        </div>
        <span className="status-pill status-pending">Read-only schema preview</span>
      </div>

      <div className="ai-hitl-list">
        {items.map((item) => (
          <article className="ai-hitl-card" key={item.id}>
            <div className="ai-hitl-top">
              <div>
                <span className="ai-hitl-type">{item.recommendationType.replace(/_/g, ' ')} · {item.scope.wardCode}</span>
                <h3>{item.title}</h3>
                <p>{item.rationale}</p>
              </div>
              <div className="ai-hitl-scores">
                <div><small>PRIORITY</small><strong>{Math.round(item.priorityScore)}</strong></div>
                <div><small>CONFIDENCE</small><strong>{item.confidenceScore}%</strong></div>
              </div>
            </div>

            <div className="ai-hitl-evidence">
              {item.supportingEvidence.map((ev) => (
                <span key={ev.id} className="ai-ev-chip">
                  <b>{ev.sourceType.replace(/_/g, ' ')}:</b> {ev.summary} ({ev.freshness})
                </span>
              ))}
            </div>

            <div className="ai-hitl-footer">
              <span className="cell-sub">
                <ShieldCheck size={13} style={{ verticalAlign: 'text-bottom' }} /> Status: <b>{item.reviewStatus}</b> · Audit log target: <code>audit_logs</code>
              </span>
              <div className="table-actions">
                <button type="button" className="tbl-btn" disabled title="AI engine not enabled in this phase">
                  <CheckCircle2 size={12} /> Approve
                </button>
                <button type="button" className="tbl-btn" disabled title="AI engine not enabled in this phase">
                  <SlidersHorizontal size={12} /> Modify
                </button>
                <button type="button" className="tbl-btn tbl-btn-danger" disabled title="AI engine not enabled in this phase">
                  <XCircle size={12} /> Reject
                </button>
              </div>
            </div>
          </article>
        ))}
      </div>
    </section>
  )
}
