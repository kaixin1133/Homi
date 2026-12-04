import { CalendarDays, Repeat, User } from 'lucide-react'
import type { ChoreCardData } from '../../types/chores-ui'
import {
  formatChoreDateLabel,
  getRelativeDaysLabel,
  getRecurrenceSummary,
} from '../../utils/chores/display'
import { StatusIndicator, type StatusTone } from '../ui'

export interface ChoreCardProps {
  card: ChoreCardData
  assigneeName: string
  currentDate: string
  /** Optional description text shown under the title. */
  description?: string
  onOpen: (assignmentId: string) => void
}

const STATUS_TONES: Record<ChoreCardData['status'], StatusTone> = {
  pending: 'info',
  completed: 'success',
  overdue: 'danger',
}

export function ChoreCard({ card, assigneeName, currentDate, description, onOpen }: ChoreCardProps) {
  const { assignment, chore, status } = card
  return (
    <button
      type="button"
      onClick={() => onOpen(assignment.id)}
      aria-label={`Open ${chore.title} details`}
      className="w-full rounded-card border border-forest/10 bg-surface p-4 text-left shadow-sm transition-colors hover:border-sage/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-forest">{chore.title}</p>
          {description !== undefined && description !== '' && (
            <p className="mt-0.5 line-clamp-2 text-xs text-forest/60">{description}</p>
          )}
        </div>
        <StatusIndicator tone={STATUS_TONES[status]}>{status}</StatusIndicator>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-xs text-forest/70">
        <div className="flex min-w-0 items-center gap-1.5">
          <User size={14} aria-hidden="true" className="shrink-0 text-sage" />
          <dt className="sr-only">Assigned to</dt>
          <dd className="truncate">{assigneeName}</dd>
        </div>
        <div className="flex min-w-0 items-center gap-1.5">
          <CalendarDays size={14} aria-hidden="true" className="shrink-0 text-sage" />
          <dt className="sr-only">Due date</dt>
          <dd className="truncate">
            {formatChoreDateLabel(assignment.dueDate)}
            <span className="text-forest/50"> · {getRelativeDaysLabel(assignment.dueDate, currentDate)}</span>
          </dd>
        </div>
        <div className="flex min-w-0 items-center gap-1.5">
          <Repeat size={14} aria-hidden="true" className="shrink-0 text-sage" />
          <dt className="sr-only">Recurrence</dt>
          <dd className="truncate">{getRecurrenceSummary(chore.recurrence, chore.startDate)}</dd>
        </div>
        <div className="flex min-w-0 items-center justify-end">
          <dt className="sr-only">Workload points</dt>
          <dd className="truncate font-medium text-forest">
            {assignment.workloadPoints} {assignment.workloadPoints === 1 ? 'point' : 'points'}
          </dd>
        </div>
      </dl>
    </button>
  )
}
