import { MapPin } from 'lucide-react'
import type { ApiRankedLocationItem } from '../../services/overviewApi'

export interface RankedPriorityLocationsProps {
  items: ApiRankedLocationItem[]
  selectedRefId: string | null
  onSelect: (item: ApiRankedLocationItem) => void
  selectionNotice?: string | null
  title?: string
  subtitle?: string
}

const STATUS_LABEL: Record<string, string> = {
  pending_inspection: 'Pending inspection',
  in_progress: 'In progress',
  verified: 'Verified',
  resolved: 'Resolved',
  deferred: 'Deferred',
}

/**
 * Reusable Ranked High-Priority Inspection Locations list backed strictly by the
 * backend `ranked_high_priority_locations` payload and ordering.
 * Priority (0–100) and Confidence (0–100) are always rendered separately.
 */
export default function RankedPriorityLocations({
  items,
  selectedRefId,
  onSelect,
  selectionNotice,
  title = 'Ranked High-Priority Inspection Locations',
  subtitle = 'Ordered by backend priority score (0–100). Select any row to focus and inspect it on the map above.',
}: RankedPriorityLocationsProps) {
  return (
    <section className="panel" aria-label={title}>
      <div className="panel-heading">
        <div>
          <h2>{title}</h2>
          <p>{subtitle}</p>
        </div>
        <span className="status-pill status-pending">
          {items.length} location{items.length === 1 ? '' : 's'}
        </span>
      </div>

      {selectionNotice && (
        <div className="auth-alert auth-alert-info" role="status" style={{ marginBottom: 12 }}>
          {selectionNotice}
        </div>
      )}

      {items.length === 0 ? (
        <div className="issue-empty-state" role="status">
          <strong>No high-priority locations match the current filters</strong>
          <span>Try widening the date window, ward, category, or status filters above.</span>
        </div>
      ) : (
        <div className="table-scroll">
          <table className="data-table ranked-table">
            <thead>
              <tr>
                <th>Rank</th>
                <th>Reference</th>
                <th>Ward</th>
                <th>Category</th>
                <th>Priority (0–100)</th>
                <th>Confidence (0–100)</th>
                <th>Freshness</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const refKey = item.candidate_id || item.id
                const isSelected =
                  selectedRefId !== null &&
                  (selectedRefId === item.candidate_id || selectedRefId === item.id || selectedRefId === item.incident_id)
                return (
                  <tr
                    key={`${item.rank}-${refKey}`}
                    className={isSelected ? 'ranked-row-selected' : undefined}
                    onClick={() => onSelect(item)}
                    style={{ cursor: 'pointer' }}
                  >
                    <td>
                      <strong className="rank-num">#{item.rank}</strong>
                    </td>
                    <td>
                      <strong>{item.candidate_id || item.id}</strong>
                      {item.incident_id && item.incident_id !== item.candidate_id && (
                        <div className="cell-sub">{item.incident_id}</div>
                      )}
                      <div className="cell-sub">{item.title}</div>
                    </td>
                    <td>
                      <strong>{item.ward_code}</strong>
                      <div className="cell-sub">{item.ward_name}</div>
                    </td>
                    <td>{item.category}</td>
                    <td>
                      <span className={`prio-badge prio-${item.priority.toLowerCase()}`}>
                        {item.priority}
                      </span>{' '}
                      <strong className="num-col">{Math.round(item.priority_score)}</strong>
                    </td>
                    <td>
                      <strong className="num-col">{Math.round(item.confidence_score)}%</strong>
                    </td>
                    <td>{item.evidence_freshness}</td>
                    <td>
                      <span>{STATUS_LABEL[item.status] || item.status}</span>
                      {item.inspection_status && (
                        <div className="cell-sub">{item.inspection_status.replace(/_/g, ' ')}</div>
                      )}
                    </td>
                    <td>
                      <button
                        type="button"
                        className={`tbl-btn ${isSelected ? 'tbl-btn-primary' : ''}`}
                        aria-pressed={isSelected}
                        onClick={(e) => {
                          e.stopPropagation()
                          onSelect(item)
                        }}
                      >
                        <MapPin size={12} /> {isSelected ? 'Focused' : 'Inspect'}
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
