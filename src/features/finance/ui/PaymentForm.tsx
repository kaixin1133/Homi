import { useMemo, useRef, useState } from 'react'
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
import { ScanUpload } from './ScanUpload'
import { parseScanAmountToSen, normaliseScanDate, type ScanOutcome } from '../scan/scanTypes'
import type { ExpenseFormMember } from './ExpenseForm'
import { formatPaymentObligationLabel, type PaymentFormObligation } from './paymentLabels'

export interface PaymentFormProps {
  members: ExpenseFormMember[]
  householdId: string
  /** Authenticated user in production; the payment RPC rejects other payers. */
  currentUserId?: string
  /** Optional Smart Scan service override for tests/previews. */
  scanService?: unknown
  obligations: PaymentFormObligation[]
  /** Payments grouped for remaining-balance previews. */
  payments: Payment[]
  /** Pre-selected obligation (e.g. from a suggestion or bill detail). */
  initialObligation?: { type: ObligationSummary['type']; id: string; payerUserId?: string }
  /** Fired when the scanned document is of ANOTHER type. */
  onScanSwitch?: (target: 'expense' | 'bills' | 'payments') => void
  onSubmit: (input: CreatePaymentInput & { idempotencyKey: string }) => void | Promise<void>
  onCancel: () => void
}

/**
 * Record payment form (Part 9 view C). Shows a live remaining-balance
 * preview, blocks invalid amounts, and disables double submission.
 */
type PaymentScanOutcome = ScanOutcome<'payment'>

export function PaymentForm({ members, householdId, currentUserId, obligations, payments, initialObligation, scanService, onScanSwitch, onSubmit, onCancel }: PaymentFormProps) {
  const [obligationKey, setObligationKey] = useState(
    initialObligation ? `${initialObligation.type}:${initialObligation.id}` : obligations[0] ? `${obligations[0].type}:${obligations[0].id}` : '',
  )
  const [payerUserId, setPayerUserId] = useState(currentUserId ?? initialObligation?.payerUserId ?? members[0]?.userId ?? '')
  const idempotencyKeys = useRef(new Map<string, string>())
  const [amountText, setAmountText] = useState('')
  const [paymentDate, setPaymentDate] = useState(todayInMYT())
  const [note, setNote] = useState('')
  const [submittedIssues, setSubmittedIssues] = useState<PaymentValidationIssue[]>([])
  const [submitting, setSubmitting] = useState(false)
  const [suggestedObligations, setSuggestedObligations] = useState<typeof obligations>([])
  const [scanStatusWarning, setScanStatusWarning] = useState<string | null>(null)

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

  // Smart Scan prefill (Part 4): populates amount, date, method and notes.
  // A scanned receipt is supporting evidence — never proof of success. The
  // transaction status from the document is surfaced prominently; nothing is
  // marked settled and no payment record is created by scanning.
  const handlePaymentScanError = (error: { code: string; message: string }) => {
    setSubmittedIssues((prev) => [
      ...prev,
      { code: 'SCAN_ERROR', field: 'scan', message: error.message } as never,
    ])
  }

  const handlePaymentScanDetected = (result: { detectedDocumentType: string; extractedFields: Record<string, { value: unknown }> | null }) => {
    // Route the detected document's fields through the payment prefill.
    if (result.detectedDocumentType !== 'payment') return
    const f = result.extractedFields ?? {}
    handlePaymentScan({
      success: true,
      mode: 'payment',
      fields: {
        amountSen: { value: (f.amount?.value as number | null) ?? null },
        date: { value: (f.date?.value as string | null) ?? null },
        time: { value: (f.time?.value as string | null) ?? null },
        payerName: { value: (f.payer_name?.value as string | null) ?? null },
        recipientName: { value: (f.recipient_name?.value as string | null) ?? null },
        reference: { value: (f.reference?.value as string | null) ?? null },
        method: { value: (f.method?.value as string | null) ?? null },
        transactionStatus: { value: (f.transaction_status?.value as 'successful' | 'pending' | 'failed' | 'unknown' | null) ?? null },
        currency: { value: (f.currency?.value as string | null) ?? null },
      } as never,
      warnings: [],
      missingFields: [],
    } as never)
  }

  const handlePaymentScan = (outcome: PaymentScanOutcome) => {
    if (!outcome.success) return
    const fields = outcome.fields
    const scanAmount = parseScanAmountToSen(fields.amountSen?.value ?? null)
    const scanDate = normaliseScanDate(fields.date?.value)
    const scanMethod = fields.method?.value
    const scanNote = fields.reference?.value
    if (scanAmount !== null) setAmountText((scanAmount / 100).toFixed(2))
    if (scanDate) setPaymentDate(scanDate)
    if (scanMethod) setNote(`${fields.method?.value ?? ''} ref: ${scanNote ?? 'n/a'}`.trim())
    else if (scanNote) setNote(scanNote)
    // Suggest the closest obligation by amount/date match — never auto-link.
    const statusValue = fields.transactionStatus?.value
    if (statusValue && statusValue !== 'successful') {
      setScanStatusWarning(
        `The document says this transaction is "${statusValue}". Do not record it as a completed payment unless you have confirmed it separately.`,
      )
    } else {
      setScanStatusWarning(null)
    }
    // Suggest obligations whose remaining balance equals the scanned amount.
    const suggestions = obligations
      .filter((o) => {
        const remaining = o.totalSen - payments
          .filter((p) => p.obligationType === o.type && p.obligationId === o.id)
          .reduce((acc, p) => acc + p.amountSen, 0)
        return scanAmount !== null && remaining === scanAmount
      })
      .slice(0, 3)
    setSuggestedObligations(suggestions)
  }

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
    const commandKey = JSON.stringify({
      householdId,
      obligationType: obligation.type,
      obligationId: obligation.id,
      payerUserId,
      amountSen,
      paymentDate,
      note: note === '' ? null : note,
    })
    let idempotencyKey = idempotencyKeys.current.get(commandKey)
    if (!idempotencyKey) {
      idempotencyKey = crypto.randomUUID()
      idempotencyKeys.current.set(commandKey, idempotencyKey)
    }
    void Promise.resolve(onSubmit({
      householdId,
      obligationType: obligation.type,
      obligationId: obligation.id,
      payerUserId,
      amountSen,
      paymentDate,
      note: note === '' ? null : note,
      idempotencyKey,
    })).catch(() => {
      setSubmittedIssues([{ code: 'PAYMENT_SAVE_FAILED', field: 'payment', message: 'Supabase did not confirm this payment. Refresh Payments before retrying; your form data is preserved.' }])
    }).finally(() => setSubmitting(false))
  }

  const issueFor = (field: string) => submittedIssues.find((issue) => issue.field === field)?.message

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      <ScanUpload
        householdId={householdId}
        hostLabel='Payments'
        service={scanService as never}
        onDetected={handlePaymentScanDetected}
        onError={handlePaymentScanError}
        onSwitchRequested={(target) => onScanSwitch?.(target === 'utility_bill' ? 'bills' : target === 'payment' ? 'payments' : 'expense')}
      />
      {scanStatusWarning && (
        <div role="alert" className="rounded-card bg-[#F3E4DC] p-3 text-sm text-[#B87961]">
          {scanStatusWarning}
        </div>
      )}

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
                {formatPaymentObligationLabel(o)}
              </option>
            ))}
          </SelectInput>
          {remaining !== null && (
            <p className="text-sm text-forest/70">
              Remaining balance: <span className="font-semibold text-forest">{formatMYR(remaining)}</span>
            </p>
          )}
          {suggestedObligations.length > 0 && (
            <div className="rounded-control border border-[#A99A88]/40 bg-[#F7F4ED] p-3">
              <p className="text-xs font-medium text-forest">Possible matches for this amount:</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {suggestedObligations.map((o) => (
                  <button
                    key={`${o.type}:${o.id}`}
                    type="button"
                    onClick={() => setObligationKey(`${o.type}:${o.id}`)}
                    className="min-h-touch rounded-control border border-[#B87961]/50 bg-[#B87961]/10 px-3 text-xs font-medium text-[#B87961]"
                  >
                    {formatPaymentObligationLabel(o)}
                  </button>
                ))}
              </div>
              <p className="mt-1.5 text-xs text-forest/50">Suggestions only — confirm the link before saving.</p>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <SelectInput
              label="Paid by"
              value={payerUserId}
              onChange={(e) => setPayerUserId(e.target.value)}
              disabled={currentUserId !== undefined}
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
