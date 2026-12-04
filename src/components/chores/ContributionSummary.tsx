import { CheckCircle2, ListTodo } from 'lucide-react'
import type { ContributionRow } from '../../types/chores-ui'
import { Card } from '../ui'

export interface ContributionSummaryProps {
  rows: ContributionRow[]
  currentUserId: string
}

/**
 * Contribution board: completed vs outstanding points per member, computed by
 * buildContributionSummaries (never by this component).
 */
export function ContributionSummaryBoard({ rows, currentUserId }: ContributionSummaryProps) {
  const maxTotal = Math.max(1, ...rows.map((r) => r.summary.totalAssignedPoints))
  return (
    <Card title="Contribution points">
      <p className="mb-3 text-xs text-forest/60">
        Completed points are earned work — they are awarded only when a chore is marked completed.
        Outstanding points are workload still to be done.
      </p>
      {rows.length === 0 ? (
        <p className="py-4 text-center text-sm text-forest/60">No household members yet.</p>
      ) : (
        <ul className="space-y-3">
          {rows.map(({ member, summary }) => (
            <li key={member.id} data-testid={`contribution-${member.id}`}>
              <div className="flex items-center justify-between gap-3">
                <p className="flex min-w-0 items-center gap-2 truncate text-sm font-medium text-forest">
                  {member.name}
                  {member.id === currentUserId && (
                    <span className="shrink-0 rounded-full bg-mint px-2 py-0.5 text-xs font-semibold text-forest">
                      You
                    </span>
                  )}
                </p>
                <p className="shrink-0 text-xs font-semibold text-forest/70">
                  {summary.completedPoints} completed · {summary.outstandingPoints} outstanding
                </p>
              </div>
              <div
                className="mt-1.5 h-2 overflow-hidden rounded-full bg-cream"
                role="img"
                aria-label={`${member.name}: ${summary.completedPoints} of ${summary.totalAssignedPoints} assigned points completed`}
              >
                <div
                  className="h-full rounded-full bg-sage"
                  style={{ width: `${(summary.completedPoints / maxTotal) * 100}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-4 flex items-center justify-between border-t border-forest/10 pt-3 text-xs text-forest/60">
        <span className="flex items-center gap-1.5">
          <CheckCircle2 size={14} aria-hidden="true" className="text-sage" />
          Completed = earned
        </span>
        <span className="flex items-center gap-1.5">
          <ListTodo size={14} aria-hidden="true" className="text-sage" />
          Outstanding = still to do
        </span>
      </div>
    </Card>
  )
}
