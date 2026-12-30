/**
 * Architecture contract for future Human-in-the-Loop AI-assisted civic recommendations.
 * No AI decision engine is active yet; all consequential decisions must be reviewed by an
 * authorised human and recorded in the audit log.
 */
export type AiReviewStatus =
  | 'pending_human_review'
  | 'approved'
  | 'rejected'
  | 'modified'

export interface AiEvidenceItem {
  id: string
  sourceType: 'citizen_report' | 'field_observation' | 'openstreetmap' | 'coverage_audit'
  summary: string
  freshness: string
}

export interface AiRecommendationRecord {
  id: string
  createdAt: string
  recommendationType: 'inspection_priority' | 'coverage_gap_flag' | 'resource_allocation'
  title: string
  rationale: string
  supportingEvidence: AiEvidenceItem[]
  /** Priority score derived separately from confidence — never combined into one hidden value */
  priorityScore: number
  /** Independent confidence indicator (0–100) */
  confidenceScore: number
  scope: {
    state: string
    city: string
    wardCode: string
    organisationId?: string
  }
  reviewStatus: AiReviewStatus
  reviewedBy?: string | null
  reviewedAt?: string | null
  modificationNote?: string | null
  auditLogRef?: string | null
}

export interface HumanReviewDecisionPayload {
  recommendationId: string
  decision: 'approved' | 'rejected' | 'modified'
  note: string
  modifiedPriorityScore?: number
}
