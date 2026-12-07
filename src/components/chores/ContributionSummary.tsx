import type { ContributionRow } from '../../types/chores-ui'
import { ChoreAvatar, ChorePanel, ChorePill } from './ui'

export interface ContributionSummaryProps {
  rows: ContributionRow[]
  currentUserId: string
  /**
   * Repository-authoritative all-time totals (former members included).
   * When present, each member's earned points come from here — the
   * server's permanent record — instead of the session snapshot.
   */
  authoritativeTotals?: Array<{
    memberId: string
    completedCount: number
    completedPoints: number
    outstandingPoints: number
  }>
}

/**
 * Team view: earned vs to-do points per member, computed by
 * buildContributionSummaries (never by this component). Avatars use the fixed
 * member colours; the meter animates via CSS transition. When
 * authoritativeTotals is available it ALSO lists former members' completed
 * history (from the all-time server record), which the household view cannot
 * name — they are shown with a "Former member" label, never a fabricated
 * name.
 */
export function ContributionSummaryBoard({ rows, currentUserId, authoritativeTotals }: ContributionSummaryProps) {
  const maxTotal = Math.max(
    1,
    ...rows.map((r) => r.summary.totalAssignedPoints),
    ...(authoritativeTotals?.map((t) => t.completedPoints + t.outstandingPoints) ?? []),
  )
  const memberIds = new Set(rows.map((r) => r.member.id))
  const formerMembers = (authoritativeTotals ?? []).filter((t) => !memberIds.has(t.memberId) && t.completedPoints > 0)
  return (
    <ChorePanel label="Everyone's contribution">
      {rows.length === 0 && formerMembers.length === 0 ? (
        <p className="py-4 text-center text-sm text-[var(--chores-text-soft)]">
          No household members yet.
        </p>
      ) : (
        <ul className="space-y-4">
          {rows.map(({ member, summary }) => {
            const isMe = member.id === currentUserId
            const authoritative = authoritativeTotals?.find((t) => t.memberId === member.id)
            const earned = authoritative?.completedPoints ?? summary.completedPoints
            const outstanding = authoritative?.outstandingPoints ?? summary.outstandingPoints
            const total = earned + outstanding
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
                    {earned} earned · {outstanding} to do
                  </p>
                </div>
                <div
                  className="chore-meter mt-2"
                  role="img"
                  aria-label={`${member.name}: ${earned} of ${total} assigned points completed`}
                >
                  <div
                    className="chore-meter-fill"
                    style={{ width: `${(earned / maxTotal) * 100}%` }}
                  />
                </div>
              </li>
            )
          })}
          {formerMembers.map((former) => (
            <li key={former.memberId} data-testid={`contribution-former-${former.memberId}`}>
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <ChoreAvatar memberId={former.memberId} name="F" isCurrentUser={false} />
                  <p className="truncate text-sm text-[var(--chores-text-soft)]">
                    Former member
                    <ChorePill variant="attention">moved out</ChorePill>
                  </p>
                </div>
                <p className="shrink-0 text-xs text-[var(--chores-text-faint)]">
                  {former.completedPoints} earned while here
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </ChorePanel>
  )
}
