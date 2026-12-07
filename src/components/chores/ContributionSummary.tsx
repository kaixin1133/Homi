import type { ContributionRow } from '../../types/chores-ui'
import { ChoreAvatar, ChorePanel, ChorePill } from './ui'

export interface ContributionSummaryProps {
  rows: ContributionRow[]
  currentUserId: string
}

/**
 * Team view: earned vs to-do points per member, computed by
 * buildContributionSummaries (never by this component). Avatars use the fixed
 * member colours; the meter animates via CSS transition.
 */
export function ContributionSummaryBoard({ rows, currentUserId }: ContributionSummaryProps) {
  const maxTotal = Math.max(1, ...rows.map((r) => r.summary.totalAssignedPoints))
  return (
    <ChorePanel label="Everyone's contribution">
      {rows.length === 0 ? (
        <p className="py-4 text-center text-sm text-[var(--chores-text-soft)]">
          No household members yet.
        </p>
      ) : (
        <ul className="space-y-4">
          {rows.map(({ member, summary }) => {
            const isMe = member.id === currentUserId
            return (
              <li key={member.id} data-testid={`contribution-${member.id}`}>
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <ChoreAvatar memberId={member.id} name={member.name} isCurrentUser={isMe} />
                    <p className="truncate text-sm text-[var(--chores-charcoal)]">
                      {member.name}
                      {isMe && <ChorePill variant="you">You</ChorePill>}
                    </p>
                  </div>
                  <p className="shrink-0 text-xs text-[var(--chores-text-soft)]">
                    {summary.completedPoints} earned · {summary.outstandingPoints} to do
                  </p>
                </div>
                <div
                  className="chore-meter mt-2"
                  role="img"
                  aria-label={`${member.name}: ${summary.completedPoints} of ${summary.totalAssignedPoints} assigned points completed`}
                >
                  <div
                    className="chore-meter-fill"
                    style={{ width: `${(summary.completedPoints / maxTotal) * 100}%` }}
                  />
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </ChorePanel>
  )
}
