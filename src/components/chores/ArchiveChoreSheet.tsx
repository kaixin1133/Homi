import { useState } from 'react'
import type { Chore, ChoreAssignment } from '../../types/chores'
import { ChoreButton, ChoreSheet } from './ui'

export interface ArchiveChoreSheetProps {
  chore: Chore
  /** The chore's open assignments (shown so the user sees what is retired). */
  openAssignments: ChoreAssignment[]
  assigneeName: (memberId: string | null) => string
  onClose: () => void
  onConfirm: () => void
}

/**
 * Explicit confirmation before archiving: Cancel keeps everything unchanged;
 * Confirm archives the chore — open assignments are retired, completed
 * history and earned points are always kept.
 */
export function ArchiveChoreSheet({ chore, openAssignments, assigneeName, onClose, onConfirm }: ArchiveChoreSheetProps) {
  const [busy, setBusy] = useState(false)
  return (
    <ChoreSheet open onClose={onClose} title="Archive this chore?">
      <div className="space-y-4">
        <p className="text-sm leading-relaxed text-[var(--chores-charcoal)]">
          <strong>{chore.title}</strong> will be tucked away. It stops appearing in your lists
          and schedule, and no new occurrences are created for it.
        </p>
        {openAssignments.length > 0 && (
          <div className="rounded-xl bg-[var(--chores-sand-tint)] px-3.5 py-3">
            <p className="text-xs text-[var(--chores-text-faint)]">
              {openAssignments.length === 1 ? 'One unfinished to-do' : `${openAssignments.length} unfinished to-dos`}{' '}
              will be removed with it:
            </p>
            <ul className="mt-1.5 space-y-1">
              {openAssignments.map((a) => (
                <li key={a.id} className="text-sm text-[var(--chores-charcoal)]">
                  {assigneeName(a.assigneeId)} · {a.dueDate}
                </li>
              ))}
            </ul>
          </div>
        )}
        <p className="text-xs leading-relaxed text-[var(--chores-text-faint)]">
          Completed history and everyone&apos;s earned points are always kept.
        </p>
        <div className="flex justify-end gap-2 border-t border-[var(--chores-hairline)] pt-4">
          <ChoreButton variant="quiet" onClick={onClose} disabled={busy}>
            Keep it
          </ChoreButton>
          <ChoreButton
            data-testid="confirm-archive"
            onClick={() => {
              setBusy(true)
              onConfirm()
            }}
            disabled={busy}
            aria-label={`Archive ${chore.title}`}
          >
            Archive chore
          </ChoreButton>
        </div>
      </div>
    </ChoreSheet>
  )
}
