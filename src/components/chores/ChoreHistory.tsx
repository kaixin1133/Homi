import type { ChoreHistoryEntry } from '../../types/chores-ui'
import { ChoreAvatar, ChoreEmpty, ChorePanel, ChorePointsChip } from './ui'
import { formatChoreDateLabel } from '../../utils/chores/display'

export interface ChoreHistoryProps {
  entries: ChoreHistoryEntry[]
}

/** Team view: recent completions — one row per finished chore, with avatars. */
export function ChoreHistory({ entries }: ChoreHistoryProps) {
  return (
    <ChorePanel label="History">
      {entries.length === 0 ? (
        <ChoreEmpty
          title="Nothing finished yet"
          description="When household members finish chores, the history will appear here."
          art="leaf"
        />
      ) : (
        <ol className="space-y-3">
          {entries.map(({ assignment, chore, member }) => (
            <li key={assignment.id} className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <ChoreAvatar memberId={member.id} name={member.name} />
                <div className="min-w-0">
                  <p className="truncate text-sm text-[var(--chores-charcoal)]">{chore.title}</p>
                  <p className="text-xs text-[var(--chores-text-faint)]">
                    {member.name} · {formatChoreDateLabel(assignment.completedDate!)}
                  </p>
                </div>
              </div>
              <ChorePointsChip points={assignment.workloadPoints} earned />
            </li>
          ))}
        </ol>
      )}
    </ChorePanel>
  )
}
