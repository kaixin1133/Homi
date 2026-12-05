import { useMemo, useState } from 'react'
import { Button } from '../../../components/ui/Button'
import { Card } from '../../../components/ui/Card'
import { SelectInput, TextInput } from '../../../components/ui/Input'
import {
  outstandingBalance,
  validateCreatePaymentInput,
  type CreatePaymentInput,
  type ObligationSummary,
  type Payment,
  type PaymentValidationIssue,
} from '../payments'
import { formatMYR, parseMYRToSen, todayInMYT } from './display'
import type { ExpenseFormMember } from './ExpenseForm'

export interface PaymentFormProps {
  members: ExpenseFormMember[]
  householdId: string
  obligations: ObligationSummary[]
  /** Payments grouped for remaining-balance previews. */
  payments: Payment[]
  /** Pre-selected obligation (e.g. from a suggestion or bill detail). */
  initialObligation?: { type: ObligationSummary['type']; id: string; payerUserId?: string }
  onSubmit: (input: CreatePaymentInput) => void
  onCancel: () => void
}

/**
 * Record payment form (Part 9 view C). Shows a live remaining-balance
 * preview, blocks invalid amounts, and disables double submission.
 */
export function PaymentForm({ members, householdId, obligations, payments, initialObligation, onSubmit, onCancel }: PaymentFormProps) {
  const [obligationKey, setObligationKey] = useState(
    initialObligation ? `${initialObligation.type}:${initialObligation.id}` : obligations[0] ? `${obligations[0].type}:${obligations[0].id}` : '',
  )
  const [payerUserId, setPayerUserId] = useState(initialObligation?.payerUserId ?? members[0]?.userId ?? '')
  const [amountText, setAmountText] = useState('')
  const [paymentDate, setPaymentDate] = useState(todayInMYT())
  const [note, setNote] = useState('')
  const [submittedIssues, setSubmittedIssues] = useState<PaymentValidationIssue[]>([])
  const [submitting, setSubmitting] = useState(false)

  const [type, id] = obligationKey.split(':') as [ObligationSummary['type'] | '', string]
  const obligation = obligations.find((o) => o.type === type && o.id === id)
  const existingForObligation = obligation
    ? payments.filter((p) => p.obligationType === obligation.type && p.obligationId === obligation.id)
    : []
  const remaining = obligation ? outstandingBalance(obligation.totalSen, existingForObligation) : null

  const amountSen = parseMYRToSen(amountText)
  const amountInvalid = amountText !== '' && amountSen === null

  const preview = useMemo(() => {
    if (!obligation || remaining === null) return null
    if (amountSen === null || amountSen <= 0) return null
    const after = Math.max(0, remaining - amountSen)
    return { after, fullySettled: amountSen >= remaining }
  }, [obligation, remaining, amountSen])

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    if (submitting) return // duplicate-submission guard: ignore re-entry while processing
    if (!obligation) {
      setSubmittedIssues([{ code: 'OBLIGATION_NOT_FOUND', field: 'obligationId', message: 'Select an obligation to pay toward.' }])
      return
    }
    if (amountSen === null) {
      setSubmittedIssues([{ code: 'INVALID_AMOUNT', field: 'amountSen', message: 'Enter a valid amount in MYR.' }])
      return
    }
    // Validate against the latest obligation + payment state before mutating.
    const result = validateCreatePaymentInput(
      {
        householdId,
        obligationType: obligation.type,
        obligationId: obligation.id,
        payerUserId,
        amountSen,
        paymentDate,
        note: note === '' ? null : note,
      },
      { obligations, existingPayments: existingForObligation },
    )
    if (!result.isValid) {
      setSubmittedIssues(result.issues)
      return
    }
    setSubmittedIssues([])
    setSubmitting(true)
    onSubmit({
      householdId,
      obligationType: obligation.type,
      obligationId: obligation.id,
      payerUserId,
      amountSen,
      paymentDate,
      note: note === '' ? null : note,
    })
  }

  const issueFor = (field: string) => submittedIssues.find((issue) => issue.field === field)?.message

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      <Card title="Record payment">
        <div className="space-y-4">
          <SelectInput
            label="Obligation"
            value={obligationKey}
            onChange={(e) => setObligationKey(e.target.value)}
            error={issueFor('obligationId')}
          >
            {obligations.map((o) => (
              <option key={`${o.type}:${o.id}`} value={`${o.type}:${o.id}`}>
                {o.type === 'expense' ? 'Expense' : 'Utility bill'} — {o.id} ({formatMYR(o.totalSen)})
              </option>
            ))}
          </SelectInput>
          {remaining !== null && (
            <p className="text-sm text-forest/70">
              Remaining balance: <span className="font-semibold text-forest">{formatMYR(remaining)}</span>
            </p>
          )}
          <div className="grid grid-cols-2 gap-3">
            <SelectInput
              label="Paid by"
              value={payerUserId}
              onChange={(e) => setPayerUserId(e.target.value)}
              error={issueFor('payerUserId')}
            >
              {members.map((m) => (
                <option key={m.userId} value={m.userId}>{m.displayName}</option>
              ))}
            </SelectInput>
            <TextInput
              label="Amount (RM)"
              type="text"
              inputMode="decimal"
              value={amountText}
              onChange={(e) => setAmountText(e.target.value)}
              error={amountInvalid ? 'Enter an amount like 123.45.' : issueFor('amountSen')}
              placeholder="0.00"
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <TextInput
              label="Payment date"
              type="date"
              value={paymentDate}
              onChange={(e) => setPaymentDate(e.target.value)}
              error={issueFor('paymentDate')}
              required
            />
            <TextInput
              label="Note (optional)"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              error={issueFor('note')}
              placeholder="e.g. bank transfer ref"
              maxLength={200}
            />
          </div>
          {preview && (
            <p className="rounded-control bg-mint px-3 py-2 text-sm text-forest">
              {preview.fullySettled
                ? `This settles the obligation fully. Remaining after: ${formatMYR(0)}`
                : `Remaining after this payment: ${formatMYR(preview.after)}`}
            </p>
          )}
        </div>
      </Card>

      {submittedIssues.length > 0 && (
        <div role="alert" className="rounded-card bg-red-50 p-3 text-sm text-red-800">
          <p className="font-semibold">Please fix the following:</p>
          <ul className="mt-1 list-disc pl-5">
            {submittedIssues.map((issue, index) => (
              <li key={index}>{issue.message}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex gap-3">
        <Button type="submit" className="flex-1" disabled={submitting} loading={submitting}>
          Record payment
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  )
}
