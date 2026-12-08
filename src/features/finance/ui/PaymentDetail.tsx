import { Button } from '../../../components/ui/Button'
import { Card } from '../../../components/ui/Card'
import { Modal } from '../../../components/ui/Modal'
import { PageHeader } from '../../../components/ui/PageHeader'
import { formatMYR } from '../../../utils/currency'
import type { ObligationSummary, Payment } from '../payments'
import { OBLIGATION_LABELS } from './display'
import { formatExpenseDate } from './display'

export interface PaymentDetailProps {
  payment: Payment
  obligation?: ObligationSummary
  remainingAfterSen: number
  memberNames: Record<string, string>
  onBack: () => void
  onEdit?: () => void
  onDelete?: () => void
}

/** Payment detail view (Part 9 view D). */
export function PaymentDetail({ payment, obligation, remainingAfterSen, memberNames, onBack, onEdit, onDelete }: PaymentDetailProps) {
  const nameOf = (userId: string) => memberNames[userId] ?? userId
  return (
    <div className="space-y-4">
      <PageHeader
        title="Payment details"
        actions={<Button variant="secondary" onClick={onBack}>Back</Button>}
      />
      <Card title="Payment">
        <p className="mb-2 text-lg font-bold">{formatMYR(payment.amountSen)}</p>
        <dl className="space-y-3 text-sm">
          <div className="flex justify-between gap-3">
            <dt className="text-forest/60">Obligation</dt>
            <dd>
              {OBLIGATION_LABELS[payment.obligationType]} — {payment.obligationId}
              {obligation && ` (${formatMYR(obligation.totalSen)})`}
            </dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-forest/60">Paid by</dt>
            <dd>{nameOf(payment.payerUserId)}</dd>
          </div>
          {payment.recipientUserId && (
            <div className="flex justify-between gap-3">
              <dt className="text-forest/60">Recipient</dt>
              <dd>{nameOf(payment.recipientUserId)}</dd>
            </div>
          )}
          <div className="flex justify-between gap-3">
            <dt className="text-forest/60">Date</dt>
            <dd>{formatExpenseDate(payment.paymentDate)}</dd>
          </div>
          {payment.note && (
            <div className="flex justify-between gap-3">
              <dt className="text-forest/60">Note</dt>
              <dd className="max-w-[60%] text-right">{payment.note}</dd>
            </div>
          )}
          <div className="flex justify-between gap-3">
            <dt className="text-forest/60">Obligation remaining after</dt>
            <dd className="font-semibold">{formatMYR(remainingAfterSen)}</dd>
          </div>
        </dl>
      </Card>
      {(onEdit || onDelete) && (
        <div className="flex gap-3">
          {onEdit && <Button onClick={onEdit} className="flex-1">Edit</Button>}
          {onDelete && <Button variant="secondary" onClick={onDelete} className="flex-1">Delete</Button>}
        </div>
      )}
    </div>
  )
}

export interface DeletePaymentDialogProps {
  open: boolean
  payment: Payment | null
  onCancel: () => void
  onConfirm: () => void
}

/** Deletion confirmation for payment records. */
export function DeletePaymentDialog({ open, payment, onCancel, onConfirm }: DeletePaymentDialogProps) {
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title="Delete payment record"
      confirmLabel="Delete"
      onConfirm={onConfirm}
    >
      <p className="text-sm text-forest/80">
        Delete the <span className="font-semibold">{payment ? formatMYR(payment.amountSen) : ''}</span> payment
        {payment ? ` from ${formatExpenseDate(payment.paymentDate)}` : ''}? The obligation's outstanding balance will
        be recalculated. This action cannot be undone.
      </p>
    </Modal>
  )
}
