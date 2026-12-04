import { CheckCircle2 } from 'lucide-react'
import type { ChoreHistoryEntry } from '../../types/chores-ui'
import { Card, EmptyState } from '../ui'
import { formatChoreDateLabel } from '../../utils/chores/display'

export interface ChoreHistoryProps {
  entries: ChoreHistoryEntry[]
}

/** Recent completion history — one row per completed assignment. */
export function ChoreHistory({ entries }: ChoreHistoryProps) {
  return (
    <Card title="Completion history">
      {entries.length === 0 ? (
        <EmptyState
          title="No completions yet"
          description="When household members complete chores, the history will appear here."
        />
      ) : (
        <ol className="space-y-2.5">
          {entries.map(({ assignment, chore, member }) => (
            <li key={assignment.id} className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <CheckCircle2 size={16} aria-hidden="true" className="shrink-0 text-sage" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-forest">{chore.title}</p>
                  <p className="text-xs text-forest/60">
                    {member.name} · completed {formatChoreDateLabel(assignment.completedDate!)} (due {formatChoreDateLabel(assignment.dueDate)})
                  </p>
                </div>
              </div>
              <span className="shrink-0 rounded-full bg-mint px-2 py-0.5 text-xs font-medium text-forest">
                +{assignment.workloadPoints} pts
              </span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  )
}
