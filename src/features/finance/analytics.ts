/**
 * Finance Analytics domain engine (PROJECT_CONTEXT.md Module 17).
 * Pure aggregation over F1–F5 records: no Supabase, React or auth.
 * Integer sen throughout; MYT date-only conventions ("YYYY-MM-DD").
 *
 * Accounting rules (traceable to the F2–F5 models):
 * - Obligations = F2 expenses + F3 utility bills (money OWED).
 * - Payments = F4 records (money PAID toward obligations; never new spending).
 * - Budgets = F5 planned amounts; what-if scenarios are excluded entirely
 *   (simulations are not outcomes); move-out calculations are excluded
 *   (summaries, not payments).
 * - Deduplication: obligations by type+id, payments by id — no double counting.
 * - Date attribution (documented rule): an obligation counts in the month of
 *   its expenseDate/issueDate (no proration of billing periods, consistent
 *   with F3/F5); a payment counts in the month of its paymentDate.
 */
import { isExpenseCategory, type ExpenseCategory } from './expenses'
import { isUtilityType, type UtilityType } from './utilityBills'
import { compareBudgets, type Budget, type BudgetCategory, type BudgetComparison } from './budgets'
import { isValidDateOnly } from './expenses'

/** Minimal obligation shape consumed by analytics. */
export interface AnalyticsObligation {
  type: 'expense' | 'utility_bill'
  id: string
  householdId: string
  totalSen: number
  incurredDate: string
  category?: ExpenseCategory
  utilityType?: UtilityType
  paidByUserId: string | null
  participantUserIds: string[]
  allocation?: { allocations: { userId: string; allocatedSen: number }[] } | null
  /** Excludes this obligation from member-responsibility shares when they cannot be reconstructed. */
  allocationUnavailable?: boolean
}

export type AnalyticsPayment = {
  id: string
  householdId: string
  obligationType: 'expense' | 'utility_bill'
  obligationId: string
  payerUserId: string
  amountSen: number
  paymentDate: string
}

export type AnalyticsDateRange = { start: string; end: string }

export type AnalyticsIssueCode =
  | 'EMPTY_RANGE'
  | 'REVERSED_RANGE'
  | 'INVALID_DATE'
  | 'INVALID_RECORD'
  | 'DUPLICATE_OBLIGATION'
  | 'DUPLICATE_PAYMENT'

export interface AnalyticsValidationIssue {
  code: AnalyticsIssueCode
  message: string
}

export interface AnalyticsValidationResult {
  isValid: boolean
  issues: AnalyticsValidationIssue[]
}

export const MONTH_LABELS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
] as const

/** "2026-12" for a "2026-12-05" date; null when invalid. */
export function monthKey(date: string): string | null {
  if (!isValidDateOnly(date)) return null
  return date.slice(0, 7)
}

/** Human label "Dec 2026" for a "2026-12" key. */
export function monthLabel(key: string): string {
  const [year, month] = key.split('-').map(Number)
  if (!year || !month || month < 1 || month > 12) return key
  return `${MONTH_LABELS[month - 1]} ${year}`
}

/** Validates a date range: both valid, non-empty, start ≤ end. */
export function validateDateRange(range: AnalyticsDateRange): AnalyticsValidationResult {
  const issues: AnalyticsValidationIssue[] = []
  if (!isValidDateOnly(range.start)) {
    issues.push({ code: 'INVALID_DATE', message: 'Range start must be a valid YYYY-MM-DD date.' })
  }
  if (!isValidDateOnly(range.end)) {
    issues.push({ code: 'INVALID_DATE', message: 'Range end must be a valid YYYY-MM-DD date.' })
  }
  if (issues.length === 0 && range.start > range.end) {
    issues.push({ code: 'REVERSED_RANGE', message: 'The range start cannot be after its end.' })
  }
  return { isValid: issues.length === 0, issues }
}

/**
 * Deduplicates and filters records into the analytics window.
 * Invalid monetary values are NOT silently omitted: they are surfaced as
 * issues and excluded from totals so totals stay exact.
 */
export function prepareRecords(
  obligations: AnalyticsObligation[],
  payments: AnalyticsPayment[],
  range: AnalyticsDateRange,
): { obligations: AnalyticsObligation[]; payments: AnalyticsPayment[]; validation: AnalyticsValidationResult } {
  const issues: AnalyticsValidationIssue[] = []
  const rangeCheck = validateDateRange(range)
  issues.push(...rangeCheck.issues)

  const seenObligations = new Set<string>()
  const keptObligations: AnalyticsObligation[] = []
  for (const obligation of obligations) {
    const key = `${obligation.type}:${obligation.id}`
    if (seenObligations.has(key)) {
      issues.push({ code: 'DUPLICATE_OBLIGATION', message: `Obligation ${key} appears more than once; only the first is counted.` })
      continue
    }
    seenObligations.add(key)
    if (!Number.isInteger(obligation.totalSen) || obligation.totalSen < 0 || obligation.totalSen > Number.MAX_SAFE_INTEGER) {
      issues.push({ code: 'INVALID_RECORD', message: `Obligation ${key} has an invalid total and is excluded from totals.` })
      continue
    }
    if (isValidDateOnly(obligation.incurredDate) && obligation.incurredDate >= range.start && obligation.incurredDate <= range.end) {
      keptObligations.push(obligation)
    }
  }

  const seenPayments = new Set<string>()
  const keptPayments: AnalyticsPayment[] = []
  for (const payment of payments) {
    if (seenPayments.has(payment.id)) {
      issues.push({ code: 'DUPLICATE_PAYMENT', message: `Payment ${payment.id} appears more than once; only the first is counted.` })
      continue
    }
    seenPayments.add(payment.id)
    if (!Number.isInteger(payment.amountSen) || payment.amountSen <= 0 || payment.amountSen > Number.MAX_SAFE_INTEGER) {
      issues.push({ code: 'INVALID_RECORD', message: `Payment ${payment.id} has an invalid amount and is excluded from totals.` })
      continue
    }
    if (isValidDateOnly(payment.paymentDate) && payment.paymentDate >= range.start && payment.paymentDate <= range.end) {
      keptPayments.push(payment)
    }
  }

  return { obligations: keptObligations, payments: keptPayments, validation: { isValid: issues.length === 0, issues } }
}

export interface HouseholdSummary {
  totalObligationSen: number
  expenseSen: number
  utilitySen: number
  totalPaymentSen: number
  outstandingSen: number
  unsettledCount: number
  settledCount: number
  obligationCount: number
  paymentCount: number
}

/** Household financial summary for the prepared records. */
export function householdSummary(obligations: AnalyticsObligation[], payments: AnalyticsPayment[]): HouseholdSummary {
  const totalObligationSen = obligations.reduce((acc, o) => acc + o.totalSen, 0)
  const expenseSen = obligations.filter((o) => o.type === 'expense').reduce((acc, o) => acc + o.totalSen, 0)
  const utilitySen = obligations.filter((o) => o.type === 'utility_bill').reduce((acc, o) => acc + o.totalSen, 0)
  const totalPaymentSen = payments.reduce((acc, p) => acc + p.amountSen, 0)
  let outstandingSen = 0
  let unsettledCount = 0
  let settledCount = 0
  for (const obligation of obligations) {
    const paid = payments
      .filter((p) => p.obligationType === obligation.type && p.obligationId === obligation.id)
      .reduce((acc, p) => acc + p.amountSen, 0)
    const remaining = Math.max(0, obligation.totalSen - paid)
    outstandingSen += remaining
    if (remaining === 0 && obligation.totalSen > 0) settledCount++
    else if (obligation.totalSen > 0) unsettledCount++
  }
  return {
    totalObligationSen,
    expenseSen,
    utilitySen,
    totalPaymentSen,
    outstandingSen,
    unsettledCount,
    settledCount,
    obligationCount: obligations.length,
    paymentCount: payments.length,
  }
}

export interface MonthlyPoint {
  month: string
  obligationsSen: number
  paymentsSen: number
}

/**
 * Monthly trend. Months with no activity are included as zero rows between
 * the first and last active months so the chart shows continuous time.
 */
export function monthlyTrend(obligations: AnalyticsObligation[], payments: AnalyticsPayment[]): MonthlyPoint[] {
  const keys = new Set<string>()
  for (const obligation of obligations) {
    const key = monthKey(obligation.incurredDate)
    if (key) keys.add(key)
  }
  for (const payment of payments) {
    const key = monthKey(payment.paymentDate)
    if (key) keys.add(key)
  }
  if (keys.size === 0) return []

  const sorted = [...keys].sort()
  // Fill continuous months between first and last active month (max 24 guard).
  const [startYear, startMonth] = sorted[0]!.split('-').map(Number)
  const [endYear, endMonth] = sorted[sorted.length - 1]!.split('-').map(Number)
  const filled: string[] = []
  let year = startYear!
  let month = startMonth!
  for (let guard = 0; guard < 24; guard++) {
    filled.push(`${year}-${String(month).padStart(2, '0')}`)
    if (year === endYear && month === endMonth) break
    month++
    if (month > 12) {
      month = 1
      year++
    }
  }

  const obligationsByMonth = new Map<string, number>()
  for (const obligation of obligations) {
    const key = monthKey(obligation.incurredDate)
    if (key) obligationsByMonth.set(key, (obligationsByMonth.get(key) ?? 0) + obligation.totalSen)
  }
  const paymentsByMonth = new Map<string, number>()
  for (const payment of payments) {
    const key = monthKey(payment.paymentDate)
    if (key) paymentsByMonth.set(key, (paymentsByMonth.get(key) ?? 0) + payment.amountSen)
  }
  return filled.map((month) => ({
    month,
    obligationsSen: obligationsByMonth.get(month) ?? 0,
    paymentsSen: paymentsByMonth.get(month) ?? 0,
  }))
}

export interface CategorySlice {
  /** Analytics category key: expense category or utility:<type>. */
  category: string
  label: string
  totalSen: number
  /** Integer share percent of the combined total; 0 when total is 0. */
  percent: number
}

/**
 * Category distribution. Expenses use their expense category; utility bills
 * use utility:<type> — kept distinct from same-named expense categories.
 */
export function categoryBreakdown(obligations: AnalyticsObligation[]): CategorySlice[] {
  const totals = new Map<string, number>()
  let grand = 0
  for (const obligation of obligations) {
    let key: string | null = null
    if (obligation.type === 'expense' && obligation.category && isExpenseCategory(obligation.category)) {
      key = obligation.category
    } else if (obligation.type === 'utility_bill' && obligation.utilityType && isUtilityType(obligation.utilityType)) {
      key = `utility:${obligation.utilityType}`
    }
    if (!key) continue
    totals.set(key, (totals.get(key) ?? 0) + obligation.totalSen)
    grand += obligation.totalSen
  }
  return [...totals.keys()].sort().map((key) => {
    const totalSen = totals.get(key) ?? 0
    const label = key.startsWith('utility:')
      ? `Utility — ${key.slice('utility:'.length).charAt(0).toUpperCase()}${key.slice('utility:'.length + 1)}`
      : key.charAt(0).toUpperCase() + key.slice(1).replace(/_/g, ' ')
    return {
      category: key,
      label,
      totalSen,
      percent: grand === 0 ? 0 : Math.round((totalSen / grand) * 100),
    }
  })
}

export interface PaymentAnalytics {
  totalSen: number
  count: number
  byMember: { userId: string; totalSen: number; count: number }[]
  byObligationType: { type: 'expense' | 'utility_bill'; totalSen: number; count: number }[]
  monthly: { month: string; paymentsSen: number }[]
}

/** Payment activity analytics for the prepared payments. */
export function paymentAnalytics(payments: AnalyticsPayment[]): PaymentAnalytics {
  const byMember = new Map<string, { totalSen: number; count: number }>()
  const byType = new Map<string, { totalSen: number; count: number }>()
  const monthly = new Map<string, number>()
  let totalSen = 0
  for (const payment of payments) {
    totalSen += payment.amountSen
    const member = byMember.get(payment.payerUserId) ?? { totalSen: 0, count: 0 }
    member.totalSen += payment.amountSen
    member.count++
    byMember.set(payment.payerUserId, member)
    const type = byType.get(payment.obligationType) ?? { totalSen: 0, count: 0 }
    type.totalSen += payment.amountSen
    type.count++
    byType.set(payment.obligationType, type)
    const key = monthKey(payment.paymentDate)
    if (key) monthly.set(key, (monthly.get(key) ?? 0) + payment.amountSen)
  }
  return {
    totalSen,
    count: payments.length,
    byMember: [...byMember.keys()].sort().map((userId) => ({ userId, ...byMember.get(userId)! })),
    byObligationType: [...byType.keys()].sort().map((type) => ({
      type: type as 'expense' | 'utility_bill',
      ...byType.get(type)!,
    })),
    monthly: [...monthly.keys()].sort().map((month) => ({ month, paymentsSen: monthly.get(month) ?? 0 })),
  }
}

/** Completion rate: settled obligations / total non-zero obligations, integer percent. */
export function paymentCompletionRate(summary: HouseholdSummary): number {
  const total = summary.settledCount + summary.unsettledCount
  if (total === 0) return 0
  return Math.round((summary.settledCount / total) * 100)
}

export interface MemberResponsibility {
  userId: string
  /** Σ F1 allocation shares (or equal shares) across obligations they participate in. */
  allocatedSen: number
  /** Σ payments the member actually made. */
  paidSen: number
  /** outstanding = allocated − (payments toward others' obligations); net = paid − allocated. */
  netSen: number
}

/**
 * Member contribution distribution. Uses F1 allocation shares when present
 * (equal split otherwise) and F4 payment semantics: amount paid ≠
 * responsibility — the net position distinguishes them.
 */
export function memberResponsibility(obligations: AnalyticsObligation[], payments: AnalyticsPayment[]): MemberResponsibility[] {
  const allocated = new Map<string, number>()
  const paid = new Map<string, number>()

  for (const obligation of obligations) {
    if (obligation.participantUserIds.length === 0) continue
    if (obligation.allocationUnavailable) continue
    const shares = new Map<string, number>()
    if (obligation.allocation && obligation.allocation.allocations.length > 0) {
      const relevant = obligation.allocation.allocations.filter((a) =>
        obligation.participantUserIds.includes(a.userId),
      )
      for (const entry of relevant) shares.set(entry.userId, (shares.get(entry.userId) ?? 0) + entry.allocatedSen)
    } else {
      const base = Math.floor(obligation.totalSen / obligation.participantUserIds.length)
      obligation.participantUserIds.forEach((userId, index) => {
        const share =
          index === obligation.participantUserIds.length - 1
            ? obligation.totalSen - base * (obligation.participantUserIds.length - 1)
            : base
        shares.set(userId, (shares.get(userId) ?? 0) + share)
      })
    }
    for (const [userId, share] of shares) {
      allocated.set(userId, (allocated.get(userId) ?? 0) + share)
    }
    for (const payment of payments.filter((p) => p.obligationType === obligation.type && p.obligationId === obligation.id)) {
      paid.set(payment.payerUserId, (paid.get(payment.payerUserId) ?? 0) + payment.amountSen)
    }
  }

  const userIds = [...new Set([...allocated.keys(), ...paid.keys()])].sort()
  return userIds.map((userId) => {
    const allocatedSen = allocated.get(userId) ?? 0
    const paidSen = paid.get(userId) ?? 0
    return { userId, allocatedSen, paidSen, netSen: paidSen - allocatedSen }
  })
}

/** Budget-versus-actual analytics reusing the F5 comparison engine. */
export function budgetAnalytics(
  budgets: Pick<Budget, 'category' | 'plannedSen'>[],
  actualByCategory: Map<BudgetCategory, number>,
): BudgetComparison[] {
  return compareBudgets(budgets, actualByCategory)
}

export interface Insight {
  kind: 'trend' | 'category' | 'budget' | 'outstanding' | 'payment'
  message: string
}

/** Derived-period helpers. */
export function shiftMonthBack(range: AnalyticsDateRange, months: number): AnalyticsDateRange {
  const [year, month] = range.start.split('-').map(Number)
  const date = new Date(Date.UTC(year!, month! - 1, 1))
  date.setUTCMonth(date.getUTCMonth() - months)
  const end = new Date(Date.UTC(year!, month!, 0))
  end.setUTCMonth(end.getUTCMonth() - months)
  const fmt = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-01`
  const endFmt = `${end.getUTCFullYear()}-${String(end.getUTCMonth() + 1).padStart(2, '0')}-${String(end.getUTCDate()).padStart(2, '0')}`
  return { start: fmt(date), end: endFmt }
}

/**
 * Rule-based insights (Module 17). Every insight derives from the computed
 * analytics; missing comparison periods and zero baselines are handled
 * without misleading percentages.
 */
export function generateInsights(args: {
  current: HouseholdSummary
  previous: HouseholdSummary | null
  currentTrend: MonthlyPoint[]
  categories: CategorySlice[]
  budgets: BudgetComparison[]
}): Insight[] {
  const insights: Insight[] = []
  const { current, previous, currentTrend, categories, budgets } = args

  // Trend: compare the last active month with the one before it.
  const active = currentTrend.filter((point) => point.obligationsSen > 0)
  if (active.length >= 2) {
    const last = active[active.length - 1]!
    const before = active[active.length - 2]!
    if (last.obligationsSen > before.obligationsSen) {
      insights.push({
        kind: 'trend',
        message: `Obligations in ${monthLabel(last.month)} were higher than ${monthLabel(before.month)}.`,
      })
    } else if (last.obligationsSen < before.obligationsSen) {
      insights.push({
        kind: 'trend',
        message: `Obligations in ${monthLabel(last.month)} were lower than ${monthLabel(before.month)}.`,
      })
    } else {
      insights.push({ kind: 'trend', message: `Obligations in ${monthLabel(last.month)} were unchanged from the previous month.` })
    }
  }

  // Largest category, only when there is something to compare.
  if (categories.length > 1) {
    const largest = [...categories].sort((a, b) => b.totalSen - a.totalSen)[0]!
    insights.push({ kind: 'category', message: `${largest.label} is the largest obligation category (${largest.percent}% of the total).` })
  }

  // Over-budget categories.
  const over = budgets.filter((b) => b.status === 'over_budget')
  if (over.length > 0) {
    insights.push({
      kind: 'budget',
      message: `${over.length} budget categor${over.length === 1 ? 'y has' : 'ies have'} been exceeded, starting with ${over[0]!.category}.`,
    })
  }
  const tight = budgets.filter((b) => b.status === 'partially_used' && b.percentConsumed >= 80)
  if (tight.length > 0) {
    insights.push({ kind: 'budget', message: `${tight[0]!.category} has used ${tight[0]!.percentConsumed}% of its budget.` })
  }
  if (budgets.length === 0) {
    insights.push({ kind: 'budget', message: 'No budgets exist yet, so budget performance cannot be assessed.' })
  }

  // Outstanding obligations.
  if (current.unsettledCount > 0) {
    insights.push({
      kind: 'outstanding',
      message: `${current.unsettledCount} obligation${current.unsettledCount === 1 ? ' remains' : 's remain'} outstanding.`,
    })
  } else if (current.obligationCount > 0) {
    insights.push({ kind: 'outstanding', message: 'All obligations in this period are fully settled.' })
  }

  // Payment comparison against the previous period (zero-baseline safe).
  if (previous && previous.totalPaymentSen > 0) {
    if (current.totalPaymentSen > previous.totalPaymentSen) {
      insights.push({ kind: 'payment', message: 'More payments were recorded than in the previous period.' })
    } else if (current.totalPaymentSen < previous.totalPaymentSen) {
      insights.push({ kind: 'payment', message: 'Fewer payments were recorded than in the previous period.' })
    } else {
      insights.push({ kind: 'payment', message: 'Payment activity matched the previous period.' })
    }
  }
  return insights
}

/**
 * Monetary payment completion rate: payments made ÷ total obligations × 100.
 * Measures MONEY settled, not record counts.
 */
export function monetaryCompletionRate(totalObligationSen: number, totalPaymentSen: number): number {
  if (!Number.isInteger(totalObligationSen) || totalObligationSen < 0 || !Number.isInteger(totalPaymentSen) || totalPaymentSen < 0) {
    throw new TypeError('Completion inputs must be non-negative integer sen')
  }
  if (totalObligationSen === 0) return 0
  return Math.min(100, Math.round((Math.min(totalPaymentSen, totalObligationSen) / totalObligationSen) * 100))
}

/**
 * Record completion rate: fully settled obligation records ÷ total
 * obligation records × 100. Measures COUNTS, never money — and must never
 * be labelled as a monetary payment completion rate.
 */
export function recordCompletionRate(settledCount: number, totalCount: number): number {
  if (!Number.isInteger(settledCount) || settledCount < 0 || !Number.isInteger(totalCount) || totalCount < 0) {
    throw new TypeError('Completion counts must be non-negative integers')
  }
  if (totalCount === 0) return 0
  return Math.round((settledCount / totalCount) * 100)
}
