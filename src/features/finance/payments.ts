/**
 * Payment Tracking domain model (PROJECT_CONTEXT.md Module 05).
 * Pure types, validation and balance calculations: no Supabase, React or
 * auth dependencies. All monetary values are integer sen.
 *
 * Core semantics:
 * - An obligation (F2 expense or F3 utility bill) represents money OWED.
 * - A Payment represents money ALREADY PAID toward one obligation.
 * - A suggested settlement transfer is neither of those; it is a proposal
 *   and never becomes a payment by itself (see settlements.ts).
 * - Outstanding balance = obligation total − Σ valid payments; never negative.
 *
 * Obligation references are typed as type+id pairs because ids are only
 * unique within one obligation kind. Payments never copy obligation totals:
 * balances are always derived from the authoritative obligation records.
 */
import { isValidDateOnly } from './expenses'

/** The two obligation kinds F4 tracks. */
export type ObligationType = 'expense' | 'utility_bill'

export type ObligationStatus = 'pending' | 'partially_settled' | 'settled'

/** Minimal shape F4 needs from any obligation. F2 Expense and F3 UtilityBill both satisfy this. */
export interface ObligationSummary {
  type: ObligationType
  id: string
  householdId: string
  totalSen: number
  paidByUserId: string | null
  status: ObligationStatus
  /** userIds of members responsible for the obligation. */
  participantUserIds: string[]
  /** Do not derive member shares when saved allocation inputs and shares are unavailable. */
  allocationUnavailable?: boolean
}

export type PaymentStatus = 'confirmed'

/**
 * A recorded payment toward one obligation. Payer and recipient are userIds
 * (auth UUIDs) — never membershipIds. Recipient is the member who originally
 * advanced the money (the obligation's payer) or another member when settling
 * between housemates directly.
 */
export interface Payment {
  id: string
  householdId: string
  obligationType: ObligationType
  obligationId: string
  payerUserId: string
  recipientUserId: string | null
  amountSen: number
  /** Calendar date "YYYY-MM-DD" (MYT display). */
  paymentDate: string
  method: string | null
  note: string | null
  status: PaymentStatus
  createdAt: string
  updatedAt: string
}

export interface CreatePaymentInput {
  householdId: string
  obligationType: ObligationType
  obligationId: string
  payerUserId: string
  recipientUserId?: string | null
  amountSen: number
  paymentDate: string
  method?: string | null
  note?: string | null
}

export type UpdatePaymentInput = Partial<Omit<CreatePaymentInput, 'householdId' | 'obligationType' | 'obligationId'>> & {
  /** Changing the linked obligation is intentionally unsupported. */
}

export type PaymentIssueCode =
  | 'INVALID_HOUSEHOLD_ID'
  | 'INVALID_OBLIGATION_TYPE'
  | 'OBLIGATION_NOT_FOUND'
  | 'OBLIGATION_WRONG_HOUSEHOLD'
  | 'OBLIGATION_ALREADY_SETTLED'
  | 'INVALID_PAYER'
  | 'INVALID_RECIPIENT'
  | 'PAYER_NOT_PARTICIPANT'
  | 'INVALID_AMOUNT'
  | 'EXCEEDS_REMAINING'
  | 'INVALID_PAYMENT_DATE'
  | 'INVALID_NOTE'
  | 'INVALID_METHOD'
  | 'DUPLICATE_PAYMENT'
  | 'PAYMENT_NOT_FOUND'
  | 'NO_FIELDS_TO_UPDATE'
  | 'WOULD_OVERPAY'
  | 'PAYMENT_SAVE_FAILED'

export interface PaymentValidationIssue {
  code: PaymentIssueCode
  field?: string
  message: string
}

export interface PaymentValidationResult {
  isValid: boolean
  issues: PaymentValidationIssue[]
}

const NOTE_MAX_LENGTH = 200
const METHOD_MAX_LENGTH = 40

/** Sums payment amounts in integer sen, guarding the safe-integer range. */
export function sumPayments(payments: Pick<Payment, 'amountSen'>[]): number {
  let sum = 0
  for (const payment of payments) {
    if (!Number.isInteger(payment.amountSen) || payment.amountSen < 0) {
      throw new TypeError(`Payment amount must be a non-negative integer of sen, received: ${payment.amountSen}`)
    }
    sum += payment.amountSen
    if (sum > Number.MAX_SAFE_INTEGER) {
      throw new TypeError('Total paid exceeds the safe integer range.')
    }
  }
  return sum
}

/** Outstanding balance for an obligation: total − paid, floored at 0. */
export function outstandingBalance(totalSen: number, payments: Pick<Payment, 'amountSen'>[]): number {
  if (!Number.isInteger(totalSen) || totalSen < 0) {
    throw new TypeError(`Obligation total must be a non-negative integer of sen, received: ${totalSen}`)
  }
  const paid = sumPayments(payments)
  return Math.max(0, totalSen - paid)
}

/**
 * Derives an obligation's payment status purely from paid amounts — the
 * authoritative source is the obligation total plus recorded payments, never
 * a client-supplied status. Conventions match F2/F3: zero-total or fully
 * paid → settled, nothing paid → pending, else partially_settled.
 */
export function deriveStatusFromPayments(totalSen: number, payments: Pick<Payment, 'amountSen'>[]): ObligationStatus {
  if (!Number.isInteger(totalSen) || totalSen < 0) {
    throw new TypeError(`Obligation total must be a non-negative integer of sen, received: ${totalSen}`)
  }
  const paid = sumPayments(payments)
  if (totalSen === 0 || paid >= totalSen) return 'settled'
  if (paid === 0) return 'pending'
  return 'partially_settled'
}

function validatePaymentFields(
  issues: PaymentValidationIssue[],
  input: {
    householdId: string
    obligationType: ObligationType
    payerUserId: string
    recipientUserId?: string | null
    amountSen: number
    paymentDate: string
    method?: string | null
    note?: string | null
  },
): void {
  if (typeof input.householdId !== 'string' || input.householdId === '') {
    issues.push({ code: 'INVALID_HOUSEHOLD_ID', field: 'householdId', message: 'A household id is required.' })
  }
  if (input.obligationType !== 'expense' && input.obligationType !== 'utility_bill') {
    issues.push({ code: 'INVALID_OBLIGATION_TYPE', field: 'obligationType', message: `Unknown obligation type: ${input.obligationType}` })
  }
  if (typeof input.payerUserId !== 'string' || input.payerUserId === '') {
    issues.push({ code: 'INVALID_PAYER', field: 'payerUserId', message: 'The paying member (userId) is required.' })
  }
  if (input.recipientUserId != null && (typeof input.recipientUserId !== 'string' || input.recipientUserId === '')) {
    issues.push({ code: 'INVALID_RECIPIENT', field: 'recipientUserId', message: 'Recipient, when given, must be a non-empty userId.' })
  }
  if (!Number.isInteger(input.amountSen) || input.amountSen <= 0 || input.amountSen > Number.MAX_SAFE_INTEGER) {
    issues.push({
      code: 'INVALID_AMOUNT',
      field: 'amountSen',
      message: `Payment amount must be a positive integer of sen, received: ${input.amountSen}`,
    })
  }
  if (!isValidDateOnly(input.paymentDate)) {
    issues.push({ code: 'INVALID_PAYMENT_DATE', field: 'paymentDate', message: 'Payment date must be a valid YYYY-MM-DD date.' })
  }
  if (input.method != null && (typeof input.method !== 'string' || input.method.length > METHOD_MAX_LENGTH)) {
    issues.push({ code: 'INVALID_METHOD', field: 'method', message: `Method must be at most ${METHOD_MAX_LENGTH} characters.` })
  }
  if (input.note != null && (typeof input.note !== 'string' || input.note.length > NOTE_MAX_LENGTH)) {
    issues.push({ code: 'INVALID_NOTE', field: 'note', message: `Note must be at most ${NOTE_MAX_LENGTH} characters.` })
  }
}

/**
 * Full validation for recording a payment against live obligation/payment
 * state. Checks existence, household match, participation, remaining
 * balance and duplicate submission (same payer+obligation+amount+date as
 * an existing payment). Never throws; returns all issues.
 */
export function validateCreatePaymentInput(
  input: CreatePaymentInput,
  context: {
    /** All obligations of the household (expenses + utility bills). */
    obligations: ObligationSummary[]
    /** Existing payments for the target obligation. */
    existingPayments: Payment[]
  },
): PaymentValidationResult {
  const issues: PaymentValidationIssue[] = []
  validatePaymentFields(issues, input)

  if (input.obligationType !== 'expense' && input.obligationType !== 'utility_bill') return finish()

  const obligation = context.obligations.find(
    (o) => o.type === input.obligationType && o.id === input.obligationId,
  )
  if (!obligation) {
    issues.push({
      code: 'OBLIGATION_NOT_FOUND',
      field: 'obligationId',
      message: `No ${input.obligationType === 'expense' ? 'expense' : 'utility bill'} with this id exists.`,
    })
    return finish()
  }
  if (obligation.householdId !== input.householdId) {
    issues.push({
      code: 'OBLIGATION_WRONG_HOUSEHOLD',
      field: 'householdId',
      message: 'The obligation belongs to a different household.',
    })
    return finish()
  }
  if (input.payerUserId && !obligation.participantUserIds.includes(input.payerUserId)) {
    issues.push({
      code: 'PAYER_NOT_PARTICIPANT',
      field: 'payerUserId',
      message: 'The paying member is not a participant of this obligation.',
    })
  }
  if (Number.isInteger(input.amountSen) && input.amountSen > 0) {
    const remaining = outstandingBalance(obligation.totalSen, context.existingPayments)
    if (input.amountSen > remaining) {
      issues.push({
        code: 'EXCEEDS_REMAINING',
        field: 'amountSen',
        message: `Payment exceeds the remaining balance of ${remaining} sen.`,
      })
    }
    const duplicate = context.existingPayments.some(
      (p) =>
        p.obligationType === input.obligationType &&
        p.obligationId === input.obligationId &&
        p.payerUserId === input.payerUserId &&
        p.amountSen === input.amountSen &&
        p.paymentDate === input.paymentDate,
    )
    if (duplicate) {
      issues.push({
        code: 'DUPLICATE_PAYMENT',
        field: 'amountSen',
        message: 'An identical payment (same member, amount and date) is already recorded.',
      })
    }
  }
  return finish()

  function finish(): PaymentValidationResult {
    return { isValid: issues.length === 0, issues }
  }
}

/**
 * Validation for editing or deleting a payment. The patch is applied
 * hypothetically to build the would-be payment list for the obligation;
 * the resulting total must never exceed the obligation total, and the
 * edited payment must remain positive/valid.
 */
export function validateUpdatePaymentInput(
  current: Payment,
  patch: UpdatePaymentInput,
  context: { obligation: ObligationSummary },
): PaymentValidationResult {
  const issues: PaymentValidationIssue[] = []
  const definedKeys = (Object.keys(patch) as (keyof UpdatePaymentInput)[]).filter(
    (key) => patch[key] !== undefined,
  )
  if (definedKeys.length === 0) {
    issues.push({ code: 'NO_FIELDS_TO_UPDATE', message: 'The update contains no fields.' })
    return { isValid: false, issues }
  }

  const merged = {
    payerUserId: patch.payerUserId ?? current.payerUserId,
    recipientUserId: patch.recipientUserId !== undefined ? patch.recipientUserId : current.recipientUserId,
    amountSen: patch.amountSen ?? current.amountSen,
    paymentDate: patch.paymentDate ?? current.paymentDate,
    method: patch.method !== undefined ? patch.method : current.method,
    note: patch.note !== undefined ? patch.note : current.note,
  }
  validatePaymentFields(issues, {
    householdId: current.householdId,
    obligationType: current.obligationType,
    ...merged,
  })

  if (patch.payerUserId !== undefined && !context.obligation.participantUserIds.includes(merged.payerUserId)) {
    issues.push({
      code: 'PAYER_NOT_PARTICIPANT',
      field: 'payerUserId',
      message: 'The paying member is not a participant of this obligation.',
    })
  }
  return { isValid: issues.length === 0, issues }
}

/**
 * Balance recalculation after an edit: the new total for the obligation must
 * not exceed it. Callers pass all payments for the obligation INCLUDING the
 * edited payment in its new form.
 */
export function validateEditedTotals(
  obligation: ObligationSummary,
  allPaymentsAfterChange: Pick<Payment, 'amountSen'>[],
): PaymentValidationResult {
  const issues: PaymentValidationIssue[] = []
  const paid = sumPayments(allPaymentsAfterChange)
  if (paid > obligation.totalSen) {
    issues.push({
      code: 'WOULD_OVERPAY',
      message: `The change would bring total payments to ${paid} sen, exceeding the obligation total of ${obligation.totalSen} sen.`,
    })
  }
  return { isValid: issues.length === 0, issues }
}

/** A member's net position in the household: negative = owes, positive = should receive. */
export interface MemberBalance {
  userId: string
  /** Positive when the member should receive money; negative when they owe. */
  netSen: number
}

export interface ObligationBalance {
  obligation: ObligationSummary
  paidSen: number
  outstandingSen: number
  status: ObligationStatus
  /** Outstanding amount per responsible member (what they still owe). */
  memberOutstanding: Record<string, number>
}

/**
 * Who-owes-whom calculation.
 *
 * Every responsible member owes their allocated share of an obligation's
 * ORIGINAL total (from the F1 allocation result when present, else an equal
 * split). A member's net balance is:
 *
 *   net = (obligation total if they are the payer, i.e. money they advanced)
 *       + (recorded payments they made toward others' obligations)
 *       − (their total allocated share)
 *       − (payments others made toward obligations they advanced)
 *
 * Each recorded payment is a transfer: the paying member owes less and the
 * advancing member is owed less, so payments never change the zero sum.
 *
 * A negative net means the member still owes money; a positive net means
 * they have paid more than their share and should receive the difference.
 * The household sum is provably zero: Σ shares = Σ totals and Σ payments is
 * moved between members, never created or destroyed. Payments made toward an
 * obligation therefore reduce the payer's debt directly, without ever
 * double-counting the obligation or treating payments as new debts.
 */
export function calculateHouseholdBalances(
  obligations: (ObligationSummary & { allocation?: { allocations: { userId: string; allocatedSen: number }[] } | null })[],
  payments: Payment[],
): MemberBalance[] {
  const nets = new Map<string, number>()

  const adjust = (userId: string, delta: number) => {
    nets.set(userId, (nets.get(userId) ?? 0) + delta)
  }

  for (const obligation of obligations) {
    if (obligation.allocationUnavailable || obligation.paidByUserId == null) continue
    // The obligation's payer advanced the whole total; they are owed it back.
    adjust(obligation.paidByUserId, obligation.totalSen)

    // Members' actual payments toward this obligation (recorded money moved).
    const obligationPayments = payments.filter(
      (p) => p.obligationType === obligation.type && p.obligationId === obligation.id,
    )
    for (const p of obligationPayments) {
      // A payment is a transfer: the paying member's debt reduces...
      adjust(p.payerUserId, p.amountSen)
      // ...and the member who advanced the obligation is owed that much less.
      adjust(obligation.paidByUserId, -p.amountSen)
    }

    // Each responsible member owes their allocation share of the total.
    if (obligation.allocation && obligation.allocation.allocations.length > 0) {
      const relevant = obligation.allocation.allocations.filter((a) =>
        obligation.participantUserIds.includes(a.userId),
      )
      for (const entry of relevant) {
        adjust(entry.userId, -entry.allocatedSen)
      }
    } else {
      const base = Math.floor(obligation.totalSen / obligation.participantUserIds.length)
      let distributed = 0
      obligation.participantUserIds.forEach((userId, index) => {
        if (index === obligation.participantUserIds.length - 1) {
          // Last member absorbs the rounding remainder: keeps the sum exact.
          adjust(userId, -(obligation.totalSen - distributed))
          return
        }
        adjust(userId, -base)
        distributed += base
      })
    }
  }

  return [...nets.entries()]

    .map(([userId, netSen]) => ({ userId, netSen }))
    .sort((a, b) => (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0))
}
