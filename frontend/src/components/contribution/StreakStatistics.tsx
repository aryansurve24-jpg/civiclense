export interface StreakInfo {
  days: number
  startLabel: string
  endLabel: string
}

export interface StreakStatisticsProps {
  longestStreak: StreakInfo
  currentStreak: StreakInfo
}

export default function StreakStatistics({
  longestStreak,
  currentStreak,
}: StreakStatisticsProps) {
  return (
    <div className="gh-streaks">
      <div className="gh-streak-item">
        <div className="gh-stat-label">Longest streak</div>
        <div className="gh-stat-inline">
          <span className="gh-stat-number gh-stat-number-md">{longestStreak.days}</span>
          <span className="gh-stat-meta">
            <span className="gh-stat-unit">{longestStreak.days === 1 ? 'day' : 'days'}</span>
            <span className="gh-stat-date">
              {longestStreak.startLabel} – {longestStreak.endLabel}
            </span>
          </span>
        </div>
      </div>

      <div className="gh-streak-divider" aria-hidden="true" />

      <div className="gh-streak-item">
        <div className="gh-stat-label">Current streak</div>
        <div className="gh-stat-inline">
          <span className="gh-stat-number gh-stat-number-md">{currentStreak.days}</span>
          <span className="gh-stat-meta">
            <span className="gh-stat-unit">{currentStreak.days === 1 ? 'day' : 'days'}</span>
            <span className="gh-stat-date">
              {currentStreak.startLabel} – {currentStreak.endLabel}
            </span>
          </span>
        </div>
      </div>
    </div>
  )
}
