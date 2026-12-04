import { CalendarDays, CheckCircle2, Repeat, Sparkles, User } from 'lucide-react'
import type { ChoreCardData } from '../../types/chores-ui'
import {
  formatChoreDateLabel,
  getRecurrenceSummary,
  getRelativeDaysLabel,
} from '../../utils/chores/display'
import { Button, Modal, StatusIndicator, type StatusTone } from '../ui'

export interface ChoreDetailProps {
  card: ChoreCardData
  assigneeName: string
  currentDate: string
  description?: string
  onClose: () => void
  onComplete: (assignmentId: string) => void
  /** Receives the assignment id of the chore being viewed. */
  onEdit: (choreId: string) => void
}

const STATUS_TONES: Record<ChoreCardData['status'], StatusTone> = {
  pending: 'info',
  completed: 'success',
  overdue: 'danger',
}

const STATUS_HINTS: Record<ChoreCardData['status'], string> = {
  pending: 'Still to be done.',
  completed: 'Completed — points have been awarded.',
  overdue: 'Past its due date and still open.',
}

export function ChoreDetail({ card, assigneeName, currentDate, description, onClose, onComplete, onEdit }: ChoreDetailProps) {
  const { assignment, chore, status } = card
  return (
    <Modal
      open
      onClose={onClose}
      title={chore.title}
      confirmLabel={status === 'completed' ? undefined : 'Mark as completed'}
      onConfirm={status === 'completed' ? undefined : () => onComplete(assignment.id)}
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <StatusIndicator tone={STATUS_TONES[status]}>{status}</StatusIndicator>
          <p className="text-xs text-forest/60">{STATUS_HINTS[status]}</p>
        </div>
        {description !== undefined && description !== '' && (
          <p className="text-sm text-forest/80">{description}</p>
        )}
        <dl className="space-y-2.5 text-sm">
          <div className="flex items-center gap-2">
            <User size={15} aria-hidden="true" className="shrink-0 text-sage" />
            <dt className="w-32 shrink-0 text-forest/60">Assigned to</dt>
            <dd className="min-w-0 truncate font-medium text-forest">{assigneeName}</dd>
          </div>
          <div className="flex items-center gap-2">
            <CalendarDays size={15} aria-hidden="true" className="shrink-0 text-sage" />
            <dt className="w-32 shrink-0 text-forest/60">Due date</dt>
            <dd className="min-w-0 truncate font-medium text-forest">
              {formatChoreDateLabel(assignment.dueDate)} · {getRelativeDaysLabel(assignment.dueDate, currentDate)}
            </dd>
          </div>
          <div className="flex items-center gap-2">
            <Repeat size={15} aria-hidden="true" className="shrink-0 text-sage" />
            <dt className="w-32 shrink-0 text-forest/60">Recurrence</dt>
            <dd className="min-w-0 truncate font-medium text-forest">
              {getRecurrenceSummary(chore.recurrence, chore.startDate)}
            </dd>
          </div>
          <div className="flex items-center gap-2">
            <Sparkles size={15} aria-hidden="true" className="shrink-0 text-sage" />
            <dt className="w-32 shrink-0 text-forest/60">Workload points</dt>
            <dd className="min-w-0 truncate font-medium text-forest">
              {assignment.workloadPoints} {assignment.workloadPoints === 1 ? 'point' : 'points'}
            </dd>
          </div>
          {assignment.completedDate !== null && (
            <div className="flex items-center gap-2">
              <CheckCircle2 size={15} aria-hidden="true" className="shrink-0 text-emerald-600" />
              <dt className="w-32 shrink-0 text-forest/60">Completed on</dt>
              <dd className="min-w-0 truncate font-medium text-forest">
                {formatChoreDateLabel(assignment.completedDate)}
              </dd>
            </div>
          )}
        </dl>
        <div className="flex justify-end gap-2 border-t border-forest/10 pt-3">
          <Button variant="secondary" onClick={() => onEdit(chore.id)}>
            Edit chore
          </Button>
        </div>
      </div>
    </Modal>
  )
}
