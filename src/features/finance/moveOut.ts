/**
 * Move-out settlement domain (PROJECT_CONTEXT.md Module 16).
 * Pure types, inclusion rules and the final-position calculation.
 * No Supabase, React or auth dependencies; integer sen throughout.
 *
 * Sign convention (documented): the settlement result `netSen` is from the
 * DEPARTING MEMBER's perspective —
 *   netSen < 0 → the departing member still OWES the household.
 *   netSen > 0 → the household OWES the departing member a refund/credit.
 *   netSen === 0 → fully settled.
 *
 * Inclusion rules (documented defaults where PROJECT_CONTEXT.md is silent):
 * - An obligation is included when it belongs to the household AND the
 *   departing member is a participant AND the obligation was incurred
 *   (expense date / issue date) on or before the move-out date.
 * - Obligations incurred after the move-out date are excluded — a member
 *   cannot owe for costs incurred after they left.
 * - Overlapping utility billing periods: the BILL's issue date governs
 *   inclusion (no proration — the specification defines no proration rule;
 *   inventing one would create unreproducible numbers). Documented as a
 *   limitation: bills issued before move-out covering days after it are
 *   fully included.
 * - Settled obligations are included (responsibility fully offset by
 *   payments) so the member's history is complete and traceable.
 * - Each obligation and payment is referenced, never copied, and counted
 *   exactly once (deduplicated by type+id / payment id).
 * - A calculated settlement is a summary, NOT a payment record; nothing is
 *   finalised or persisted here, and the member is not removed from the
 *   household (membership removal is an integration dependency).
 */
import { isValidDateOnly } from './expenses'
import type { Payment } from './payments'

export type MoveOutIssueCode =
  | 'INVALID_HOUSEHOLD_ID'
  | 'INVALID_MEMBER'
  | 'MEMBER_NOT_PARTICIPANT'
  | 'INVALID_SETTLEMENT_DATE'
  | 'DUPLICATE_OBLIGATION'
  | 'DUPLICATE_PAYMENT'
  | 'OBLIGATION_WRONG_HOUSEHOLD'
  | 'PAYMENT_WRONG_HOUSEHOLD'
  | 'INVALID_RECORD'

export interface MoveOutValidationIssue {
  code: MoveOutIssueCode
  field?: string
  message: string
}

export interface MoveOutValidationResult {
  isValid: boolean
  issues: MoveOutValidationIssue[]
}

export interface MoveOutObligation {
  type: 'expense' | 'utility_bill'
  id: string
  householdId: string
  totalSen: number
  incurredDate: string
  paidByUserId: string | null
  participantUserIds: string[]
  /** F1 allocation result shares, when available. */
  allocation?: { allocations: { userId: string; allocatedSen: number }[] } | null
  /** Excludes the obligation from settlement totals when no reliable member share exists. */
  allocationUnavailable?: boolean
}

export interface MoveOutInput {
  householdId: string
  departingUserId: string
  settlementDate: string
  obligations: MoveOutObligation[]
  payments: Payment[]
}

export interface MoveOutObligationLine {
  type: 'expense' | 'utility_bill'
  id: string
  totalSen: number
  /** The departing member's allocated share of the total (integer sen). */
  memberShareSen: number
  /** Payments made by the departing member toward this obligation. */
  memberPaidSen: number
  /** Payments made by other members toward this obligation. */
  othersPaidSen: number
  outstandingSen: number
  status: 'pending' | 'partially_settled' | 'settled'
}

export type MoveOutStatus = 'calculated' | 'finalized'

export interface MoveOutSettlement {
  departingUserId: string
  settlementDate: string
  /** Included obligation lines (traceable references, no copied records). */
  lines: MoveOutObligationLine[]
  /** Σ of the member's allocated shares across included obligations. */
  totalResponsibilitySen: number
  /** Σ of payments the member made toward included obligations. */
  totalMemberPaidSen: number
  /**
   * Final position from the member's perspective (see sign convention):
   * share − payments made + share of amounts the household still owes the
   * member's advanced obligations that others must repay.
   */
  netSen: number
  status: MoveOutStatus
}

/** Validates the settlement input shape and duplicate references. */
export function validateMoveOutInput(input: MoveOutInput): MoveOutValidationResult {
  const issues: MoveOutValidationIssue[] = []
  if (typeof input.householdId !== 'string' || input.householdId === '') {
    issues.push({ code: 'INVALID_HOUSEHOLD_ID', field: 'householdId', message: 'A household id is required.' })
  }
  if (typeof input.departingUserId !== 'string' || input.departingUserId === '') {
    issues.push({ code: 'INVALID_MEMBER', field: 'departingUserId', message: 'The departing member (userId) is required.' })
  }
  if (!isValidDateOnly(input.settlementDate)) {
    issues.push({ code: 'INVALID_SETTLEMENT_DATE', field: 'settlementDate', message: 'Settlement date must be a valid YYYY-MM-DD date.' })
  }

  const seenObligations = new Set<string>()
  for (const obligation of input.obligations) {
    const key = `${obligation.type}:${obligation.id}`
    if (seenObligations.has(key)) {
      issues.push({
        code: 'DUPLICATE_OBLIGATION',
        field: 'obligations',
        message: `Obligation ${key} is referenced more than once.`,
      })
    }
    seenObligations.add(key)
    if (obligation.householdId !== input.householdId) {
      issues.push({ code: 'OBLIGATION_WRONG_HOUSEHOLD', field: 'obligations', message: `Obligation ${key} belongs to a different household.` })
    }
    if (input.departingUserId && !obligation.participantUserIds.includes(input.departingUserId)) {
      issues.push({
        code: 'MEMBER_NOT_PARTICIPANT',
        field: 'obligations',
        message: `The departing member is not a participant of ${key}.`,
      })
    }
    if (!isValidDateOnly(obligation.incurredDate) || !Number.isInteger(obligation.totalSen) || obligation.totalSen < 0) {
      issues.push({ code: 'INVALID_RECORD', field: 'obligations', message: `Obligation ${key} has invalid data.` })
    }
  }

  const seenPayments = new Set<string>()
  for (const payment of input.payments) {
    if (seenPayments.has(payment.id)) {
      issues.push({ code: 'DUPLICATE_PAYMENT', field: 'payments', message: `Payment ${payment.id} is referenced more than once.` })
    }
    seenPayments.add(payment.id)
    if (payment.householdId !== input.householdId) {
      issues.push({ code: 'PAYMENT_WRONG_HOUSEHOLD', field: 'payments', message: `Payment ${payment.id} belongs to a different household.` })
    }
    if (!seenObligations.has(`${payment.obligationType}:${payment.obligationId}`)) {
      // Payment references an obligation not included in this settlement.
      // Not an error by itself — it simply does not affect the calculation.
      continue
    }
    if (!Number.isInteger(payment.amountSen) || payment.amountSen <= 0) {
      issues.push({ code: 'INVALID_RECORD', field: 'payments', message: `Payment ${payment.id} has invalid data.` })
    }
  }
  return { isValid: issues.length === 0, issues }
}

/**
 * Calculates the departing member's final position.
 *
 * Per included obligation (deduplicated by type+id):
 * - memberShare = F1 allocation share of the member, else an equal share
 *   of the total across participants (deterministic; last participant
 *   absorbs the rounding remainder so shares sum exactly to the total).
 * - The obligation's payer has effectively advanced everyone's share, so:
 *   - the departing member's net decreases by their share;
 *   - if the departing member IS the payer, their net increases by the
 *     full total and decreases by every OTHER participant's share as those
 *     shares are considered owed to them until repaid — simplified here to:
 *     the payer nets (total − others' shares) = own share, consistent with
 *     the F4 household model where the payer's advance nets against their
 *     own share.
 * - Payments are transfers (F4 semantics): a payment by the departing
 *   member increases their net; a payment by others toward an obligation
 *   the departing member advanced decreases their net.
 */
export function calculateMoveOutSettlement(input: MoveOutInput): {
  settlement: MoveOutSettlement
  validation: MoveOutValidationResult
} {
  const validation = validateMoveOutInput(input)
  if (!validation.isValid) {
    return {
      settlement: {
        departingUserId: input.departingUserId,
        settlementDate: input.settlementDate,
        lines: [],
        totalResponsibilitySen: 0,
        totalMemberPaidSen: 0,
        netSen: 0,
        status: 'calculated',
      },
      validation,
    }
  }

  const isDeparting = (userId: string) => userId === input.departingUserId

  // Which payments belong to included obligations, deduplicated by id.
  const obligationKeys = new Set(input.obligations.map((o) => `${o.type}:${o.id}`))
  const relevantPayments = input.payments.filter(
    (p) => obligationKeys.has(`${p.obligationType}:${p.obligationId}`),
  )

  const lines: MoveOutObligationLine[] = []
  let net = 0
  let totalResponsibility = 0
  let totalMemberPaid = 0

  for (const obligation of input.obligations) {
    // Inclusion rule: incurred on or before the move-out date.
    if (obligation.incurredDate > input.settlementDate) continue
    if (obligation.allocationUnavailable || obligation.paidByUserId == null) continue

    const key = `${obligation.type}:${obligation.id}`
    const obligationPayments = relevantPayments.filter(
      (p) => `${p.obligationType}:${p.obligationId}` === key,
    )
    const paidSen = obligationPayments.reduce((acc, p) => acc + p.amountSen, 0)
    const memberPaidSen = obligationPayments
      .filter((p) => isDeparting(p.payerUserId))
      .reduce((acc, p) => acc + p.amountSen, 0)
    const othersPaidSen = paidSen - memberPaidSen

    // Member's allocated share: F1 allocation when available, else equal split.
    let memberShare: number
    if (obligation.allocation && obligation.allocation.allocations.length > 0) {
      const relevant = obligation.allocation.allocations.filter((a) =>
        obligation.participantUserIds.includes(a.userId),
      )
      const memberEntry = relevant.find((a) => isDeparting(a.userId))
      // Missing allocation data for the member falls back to an equal share
      // of the allocated total rather than zero (conservative default).
      const allocatedTotal = relevant.reduce((acc, a) => acc + a.allocatedSen, 0)
      if (memberEntry) {
        memberShare = memberEntry.allocatedSen
      } else {
        // Conservative default: an equal share of the allocated total across
        // all participants of the obligation.
        memberShare = Math.floor(allocatedTotal / obligation.participantUserIds.length)
      }
    } else {
      const base = Math.floor(obligation.totalSen / obligation.participantUserIds.length)
      const index = obligation.participantUserIds.indexOf(input.departingUserId)
      const last = index === obligation.participantUserIds.length - 1
      memberShare = last
        ? obligation.totalSen - base * (obligation.participantUserIds.length - 1)
        : base
    }

    const outstandingSen = Math.max(0, obligation.totalSen - paidSen)
    const status: MoveOutObligationLine['status'] =
      outstandingSen === 0 ? 'settled' : paidSen === 0 ? 'pending' : 'partially_settled'

    lines.push({
      type: obligation.type,
      id: obligation.id,
      totalSen: obligation.totalSen,
      memberShareSen: memberShare,
      memberPaidSen,
      othersPaidSen,
      outstandingSen,
      status,
    })

    totalResponsibility += memberShare
    totalMemberPaid += memberPaidSen

    // Net effects (sign convention: from the departing member's perspective).
    if (isDeparting(obligation.paidByUserId)) {
      // Member advanced the whole obligation: others owe the member their
      // shares (reduced by others' payments); the member's own share cancels.
      const othersShare = obligation.totalSen - memberShare
      net += othersShare - othersPaidSen
    } else {
      // Someone else advanced it: the member owes their share, reduced by
      // the payments the member has already made toward it.
      net -= memberShare - memberPaidSen
    }
  }

  return {
    settlement: {
      departingUserId: input.departingUserId,
      settlementDate: input.settlementDate,
      lines,
      totalResponsibilitySen: totalResponsibility,
      totalMemberPaidSen: totalMemberPaid,
      netSen: net,
      status: 'calculated',
    },
    validation,
  }
}

/** Wording helper for the UI: translates the signed net into clear language. */
export type MoveOutOutcome =
  | { kind: 'owes'; amountSen: number }
  | { kind: 'receives'; amountSen: number }
  | { kind: 'settled' }

export function moveOutOutcome(netSen: number): MoveOutOutcome {
  if (!Number.isInteger(netSen)) {
    throw new TypeError(`Net settlement must be an integer of sen, received: ${netSen}`)
  }
  if (netSen < 0) return { kind: 'owes', amountSen: -netSen }
  if (netSen > 0) return { kind: 'receives', amountSen: netSen }
  return { kind: 'settled' }
}
