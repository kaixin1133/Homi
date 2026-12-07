/**
 * Simplified settlement suggestions (PROJECT_CONTEXT.md Module 05).
 *
 * Given per-member net balances (from payments.ts calculateHouseholdBalances),
 * produces the fewest deterministic suggested transfers that settle all
 * debts while preserving every member's net position exactly:
 *
 * - All arithmetic in integer sen; never creates or destroys value.
 * - Σ net balances must equal 0 (guaranteed by construction upstream and
 *   asserted here).
 * - Greedy largest-creditor/largest-debtor matching: at each step the
 *   biggest debtor pays the biggest creditor (min of the two magnitudes).
 *   This terminates in at most n−1 transfers and preserves all net positions.
 * - Ties are broken by userId ordering, so identical inputs always yield
 *   identical suggestions.
 *
 * Suggestions are proposals only — they never create payment records.
 */
import type { MemberBalance } from './payments'

export interface SuggestedTransfer {
  /** Member who should pay money. */
  fromUserId: string
  /** Member who should receive money. */
  toUserId: string
  amountSen: number
}

export type SettlementIssueCode = 'INVALID_BALANCES' | 'NET_NOT_ZERO'

export interface SettlementValidationIssue {
  code: SettlementIssueCode
  message: string
}

export interface SettlementResult {
  suggestions: SuggestedTransfer[]
  issues: SettlementValidationIssue[]
  isValid: boolean
}

/**
 * Computes simplified settlement suggestions. Never throws; invalid input
 * (non-integer, non-finite, duplicate members, or a non-zero net total) is
 * reported as issues with an empty suggestion list.
 */
export function suggestSettlements(balances: MemberBalance[]): SettlementResult {
  const issues: SettlementValidationIssue[] = []

  const seen = new Set<string>()
  const nets = new Map<string, number>()
  for (const balance of balances) {
    if (typeof balance.userId !== 'string' || balance.userId === '') {
      issues.push({ code: 'INVALID_BALANCES', message: 'Every member balance needs a non-empty userId.' })
      continue
    }
    if (!Number.isInteger(balance.netSen) || !Number.isFinite(balance.netSen)) {
      issues.push({ code: 'INVALID_BALANCES', message: `Balance for ${balance.userId} must be an integer of sen.` })
      continue
    }
    if (seen.has(balance.userId)) {
      issues.push({ code: 'INVALID_BALANCES', message: `Member ${balance.userId} appears more than once.` })
      continue
    }
    seen.add(balance.userId)
    nets.set(balance.userId, balance.netSen)
  }
  if (issues.length > 0) {
    return { suggestions: [], issues, isValid: false }
  }

  const netTotal = [...nets.values()].reduce((acc, value) => acc + value, 0)
  if (netTotal !== 0) {
    return {
      suggestions: [],
      issues: [
        {
          code: 'NET_NOT_ZERO',
          message: `Member net balances total ${netTotal} sen but must total exactly 0.`,
        },
      ],
      isValid: false,
    }
  }

  // Working copies of debtors (negative) and creditors (positive).
  const debtors = [...nets.entries()]
    .filter(([, net]) => net < 0)
    .map(([userId, net]) => ({ userId, remaining: -net }))
    .sort((a, b) => b.remaining - a.remaining || (a.userId < b.userId ? -1 : 1))
  const creditors = [...nets.entries()]
    .filter(([, net]) => net > 0)
    .map(([userId, net]) => ({ userId, remaining: net }))
    .sort((a, b) => b.remaining - a.remaining || (a.userId < b.userId ? -1 : 1))

  const suggestions: SuggestedTransfer[] = []
  let di = 0
  let ci = 0
  while (di < debtors.length && ci < creditors.length) {
    const debtor = debtors[di]!
    const creditor = creditors[ci]!
    const amount = Math.min(debtor.remaining, creditor.remaining)
    if (amount > 0) {
      suggestions.push({ fromUserId: debtor.userId, toUserId: creditor.userId, amountSen: amount })
      debtor.remaining -= amount
      creditor.remaining -= amount
    }
    if (debtor.remaining === 0) di++
    if (creditor.remaining === 0) ci++
  }

  // Guard: greedy matching always settles both sides completely.
  if (debtors.some((d) => d.remaining !== 0) || creditors.some((c) => c.remaining !== 0)) {
    return {
      suggestions: [],
      issues: [{ code: 'INVALID_BALANCES', message: 'Internal inconsistency: greedy matching did not settle all balances.' }],
      isValid: false,
    }
  }

  return { suggestions, issues: [], isValid: true }
}
