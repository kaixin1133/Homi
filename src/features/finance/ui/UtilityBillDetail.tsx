import { Button } from '../../../components/ui/Button'
import { Card } from '../../../components/ui/Card'
import { Modal } from '../../../components/ui/Modal'
import { PageHeader } from '../../../components/ui/PageHeader'
import { StatusIndicator } from '../../../components/ui/StatusIndicator'
import { formatMYR } from '../../../utils/currency'
import type { UtilityBill } from '../utilityBills'
import { AllocationBreakdown } from './AllocationBreakdown'
import { UTILITY_TYPE_LABELS, UTILITY_STATUS_LABELS } from './display'
import { formatDueLabel, formatExpenseDate } from './display'
import { AllocationDataWarning } from './AllocationDataWarning'

const STATUS_TONES = { pending: 'warning', partially_settled: 'info', settled: 'success' } as const

export interface UtilityBillDetailProps {
  bill: UtilityBill
  memberNames: Record<string, string>
  onBack: () => void
  onEdit: () => void
  onDelete: () => void
}

/** Utility bill detail view with member-by-member allocation breakdown. */
export function UtilityBillDetail({ bill, memberNames, onBack, onEdit, onDelete }: UtilityBillDetailProps) {
  const nameOf = (userId: string) => memberNames[userId] ?? userId
  const dueLabel = formatDueLabel(bill.dueDate)
  return (
    <div className="space-y-4">
      <PageHeader
        title="Bill details"
        actions={
          <Button variant="secondary" onClick={onBack}>Back</Button>
        }
      />
      <Card title={bill.description}>
        <dl className="space-y-3 text-sm">
          <div className="flex justify-between gap-3">
            <dt className="text-forest/60">Utility</dt>
            <dd>{UTILITY_TYPE_LABELS[bill.utilityType]}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-forest/60">Total</dt>
            <dd className="font-bold">{formatMYR(bill.totalSen)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-forest/60">Billing period</dt>
            <dd>{formatExpenseDate(bill.periodStart)} – {formatExpenseDate(bill.periodEnd)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-forest/60">Issued</dt>
            <dd>{formatExpenseDate(bill.issueDate)}</dd>
          </div>
          {bill.dueDate && (
            <div className="flex justify-between gap-3">
              <dt className="text-forest/60">Due</dt>
              <dd>
                {formatExpenseDate(bill.dueDate)}
                {dueLabel && <span className="ml-2 text-xs text-forest/60">({dueLabel})</span>}
              </dd>
            </div>
          )}
          <div className="flex justify-between gap-3">
            <dt className="text-forest/60">Paid by</dt>
            <dd>{nameOf(bill.paidByUserId)}</dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-forest/60">Status</dt>
            <dd>
              <StatusIndicator tone={STATUS_TONES[bill.status]}>{UTILITY_STATUS_LABELS[bill.status]}</StatusIndicator>
            </dd>
          </div>
        </dl>
      </Card>

      <AllocationDataWarning bills={[{
        id: bill.id,
        description: bill.description,
        allocationInputAvailable: bill.allocationInputAvailable,
        allocationSharesComplete: bill.allocationSharesComplete,
        allocations: bill.allocation?.allocations.map((allocation) => ({
          userId: allocation.userId,
          allocatedSen: allocation.allocatedSen,
          method: bill.allocation!.method,
        })) ?? [],
      }]} />

      <Card title="Participants">
        <ul className="flex flex-wrap gap-2">
          {bill.participants.map((participant) => (
            <li key={participant.userId} className="rounded-control bg-mint px-3 py-1.5 text-sm font-medium">
              {nameOf(participant.userId)}
            </li>
          ))}
        </ul>
      </Card>

      {bill.allocation && <AllocationBreakdown allocation={bill.allocation} memberNames={memberNames} />}

      <div className="flex gap-3">
        <Button onClick={onEdit} className="flex-1" disabled={bill.allocationInputAvailable === false}>
          {bill.allocationInputAvailable === false ? 'Edit unavailable' : 'Edit'}
        </Button>
        <Button variant="secondary" onClick={onDelete} className="flex-1">Delete</Button>
      </div>
    </div>
  )
}

export interface DeleteUtilityBillDialogProps {
  open: boolean
  bill: UtilityBill | null
  /** False when deletion is blocked by financial-integrity rules. */
  canDelete: boolean
  blockReason?: string
  onCancel: () => void
  onConfirm: () => void
}

/**
 * Deletion confirmation. Bills with settlement history cannot be confirmed
 * (financial-integrity gate from validateUtilityBillDeletion).
 */
export function DeleteUtilityBillDialog({ open, bill, canDelete, blockReason, onCancel, onConfirm }: DeleteUtilityBillDialogProps) {
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={canDelete ? 'Delete utility bill' : 'Deletion blocked'}
      confirmLabel={canDelete ? 'Delete' : 'Close'}
      onConfirm={canDelete ? onConfirm : onCancel}
    >
      {canDelete ? (
        <p className="text-sm text-forest/80">
          Delete <span className="font-semibold">“{bill?.description}” ({bill ? formatMYR(bill.totalSen) : ''})</span>?
          This action cannot be undone.
        </p>
      ) : (
        <p className="text-sm text-forest/80">{blockReason ?? 'This bill cannot be deleted.'}</p>
      )}
    </Modal>
  )
}
