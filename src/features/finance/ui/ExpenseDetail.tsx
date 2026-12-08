import { Button } from '../../../components/ui/Button'
import { Card } from '../../../components/ui/Card'
import { Modal } from '../../../components/ui/Modal'
import { PageHeader } from '../../../components/ui/PageHeader'
import { StatusIndicator } from '../../../components/ui/StatusIndicator'
import { formatMYR } from '../../../utils/currency'
import type { Expense } from '../expenses'
import { AllocationBreakdown } from './AllocationBreakdown'
import { CATEGORY_LABELS, STATUS_LABELS, STATUS_TONES, formatDueLabel, formatExpenseDate } from './display'

export interface ExpenseDetailProps {
  expense: Expense
  memberNames: Record<string, string>
  onBack: () => void
  onEdit: () => void
  onDelete: () => void
}

/**
 * Expense detail view (PROJECT_CONTEXT.md Module 03): full information,
 * participants, allocation breakdown and settlement status.
 */
export function ExpenseDetail({ expense, memberNames, onBack, onEdit, onDelete }: ExpenseDetailProps) {
  const nameOf = (userId: string) => memberNames[userId] ?? userId
  const dueLabel = formatDueLabel(expense.dueDate)
  return (
    <div className="space-y-4">
      <PageHeader
        title="Expense details"
        actions={
          <Button variant="secondary" onClick={onBack}>
            Back
          </Button>
        }
      />
      <Card title={expense.description}>
        <dl className="space-y-3 text-sm">
          <div className="flex justify-between gap-3">
            <dt className="text-forest/60">Total</dt>
            <dd className="font-bold">{formatMYR(expense.totalSen)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-forest/60">Category</dt>
            <dd>{CATEGORY_LABELS[expense.category]}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-forest/60">Paid by</dt>
            <dd>{expense.paidByUserId ? nameOf(expense.paidByUserId) : 'Not recorded in this schema'}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-forest/60">Expense date</dt>
            <dd>{formatExpenseDate(expense.expenseDate)}</dd>
          </div>
          {expense.dueDate && (
            <div className="flex justify-between gap-3">
              <dt className="text-forest/60">Due date</dt>
              <dd>
                {formatExpenseDate(expense.dueDate)}
                {dueLabel && <span className="ml-2 text-xs text-forest/60">({dueLabel})</span>}
              </dd>
            </div>
          )}
          <div className="flex items-center justify-between gap-3">
            <dt className="text-forest/60">Status</dt>
            <dd>
              <StatusIndicator tone={STATUS_TONES[expense.status]}>{STATUS_LABELS[expense.status]}</StatusIndicator>
            </dd>
          </div>
        </dl>
      </Card>

      <Card title="Participants">
        <ul className="flex flex-wrap gap-2">
          {expense.participants.map((participant) => (
            <li key={participant.userId} className="rounded-control bg-mint px-3 py-1.5 text-sm font-medium">
              {nameOf(participant.userId)}
            </li>
          ))}
        </ul>
      </Card>

      {expense.allocation && (
        <AllocationBreakdown allocation={expense.allocation} memberNames={memberNames} />
      )}

      <div className="flex gap-3">
        <Button onClick={onEdit} className="flex-1">
          Edit
        </Button>
        <Button variant="secondary" onClick={onDelete} className="flex-1">
          Delete
        </Button>
      </div>
    </div>
  )
}

export interface DeleteExpenseDialogProps {
  open: boolean
  expense: Expense | null
  onCancel: () => void
  onConfirm: () => void
}

/**
 * Deletion confirmation. Deletion of expenses with recorded settlement
 * history is a financial-integrity decision owned by the payments feature;
 * this dialog only confirms intent and defers integrity rules to the
 * future persistence layer.
 */
export function DeleteExpenseDialog({ open, expense, onCancel, onConfirm }: DeleteExpenseDialogProps) {
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title="Delete expense"
      confirmLabel="Delete"
      confirmVariant="primary"
      onConfirm={onConfirm}
    >
      <p className="text-sm text-forest/80">
        Delete{' '}
        <span className="font-semibold">
          “{expense?.description}” ({expense ? formatMYR(expense.totalSen) : ''})
        </span>
        ? This action cannot be undone.
      </p>
    </Modal>
  )
}
