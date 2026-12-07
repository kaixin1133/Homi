import { Check } from 'lucide-react'
import type { ChoreCardData } from '../../types/chores-ui'
import { formatDueLabel, formatLateLabel, getChoreDayDiff } from '../../utils/chores/display'
import { ChoreAvatar } from './ui'

export interface ChoreCardProps {
  card: ChoreCardData
  assigneeName: string
  assigneeId: string | null
  currentDate: string
  /** Renders the subtle ring marking the signed-in member. */
  currentUserId?: string
  /** Optional "Missed yesterday"-style note for collapsed recurring rows. */
  missedNote?: string
  onOpen: (assignmentId: string) => void
  onToggle?: (assignmentId: string) => void
  /** Assign action for unassigned ("up for grabs") rows: explicit user action. */
  onAssign?: (choreId: string, dueDate: string) => void
}

/**
 * Chore row for the grouped To-do list. Friendly presentation: round checkbox
 * (dashed when the chore is up for grabs), natural due labels, "N days late"
 * in soft red for open late chores — never for completed ones — and a
 * fixed-colour member avatar. The "· N pts" part of the sub-label always
 * stays neutral. Statuses still derive from the existing engine output only.
 */
export function ChoreCard({ card, assigneeName, assigneeId, currentDate, currentUserId, missedNote, onOpen, onToggle, onAssign }: ChoreCardProps) {
  const { assignment, chore, status } = card
  const done = status === 'completed'
  const unassigned = assigneeId === null || assigneeName === 'Unassigned'
  const late = !done && getChoreDayDiff(assignment.dueDate, currentDate) < 0
  const dueLabel = done
    ? `Done · ${formatDueLabel(assignment.dueDate, currentDate)}`
    : late
      ? formatLateLabel(assignment.dueDate, currentDate)
      : formatDueLabel(assignment.dueDate, currentDate)

  return (
    <div className="chore-row">
      {onToggle !== undefined && !done ? (
        <button
          type="button"
          role="checkbox"
          aria-checked={false}
          aria-label={`Complete ${chore.title}`}
          onClick={() => onToggle(assignment.id)}
          className={`chore-row-check ${unassigned ? 'chore-row-check--open' : ''}`}
        >
          <Check size={12} strokeWidth={3} aria-hidden="true" />
        </button>
      ) : (
        <span
          role="checkbox"
          aria-checked={done}
          aria-label={done ? `Completed: ${chore.title}` : `Open: ${chore.title}`}
          className={`chore-row-check ${unassigned && !done ? 'chore-row-check--open' : ''}`}
          style={done ? { background: 'var(--chores-terracotta)', borderColor: 'var(--chores-terracotta)' } : undefined}
        >
          <Check size={12} strokeWidth={3} aria-hidden="true" />
        </span>
      )}
      <button
        type="button"
        onClick={() => {
          if (unassigned && onAssign !== undefined) {
            onAssign(assignment.choreId, assignment.dueDate)
            return
          }
          onOpen(assignment.id)
        }}
        aria-label={unassigned && onAssign !== undefined ? `Assign ${chore.title}` : `Open ${chore.title} details`}
        className="min-w-0 flex-1 rounded-none"
      >
        <span className="chore-row-title block truncate">{chore.title}</span>
        <span className="chore-row-due mt-0.5 block">
          {late ? <span className="chore-row-due--late">{dueLabel}</span> : dueLabel}
          <span> · {assignment.workloadPoints} pts</span>
          {missedNote !== undefined && (
            <span className="chore-row-missed"> · {missedNote}</span>
          )}
        </span>
      </button>
      {unassigned ? (
        onAssign !== undefined ? (
          <button
            type="button"
            onClick={() => onAssign(assignment.choreId, assignment.dueDate)}
            aria-label={`Assign ${chore.title}`}
            className="chore-pill chore-pill--pending shrink-0 transition-transform hover:scale-105"
            data-testid="assign-chore"
          >
            Up for grabs
          </button>
        ) : (
          <span className="chore-pill chore-pill--pending shrink-0">Up for grabs</span>
        )
      ) : (
        <span title={assigneeName} className="shrink-0">
          <ChoreAvatar memberId={assigneeId ?? ''} name={assigneeName} isCurrentUser={assigneeId === currentUserId} />
        </span>
      )}
    </div>
  )
}
