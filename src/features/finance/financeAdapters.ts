import { calculateActualSpending } from './budgets'
import type { BudgetCategory, BudgetObligation } from './budgets'
import type { AnalyticsObligation } from './analytics'
import type { MoveOutObligation } from './moveOut'
import { deriveExpenseStatus, type Expense } from './expenses'
import type { ExpenseRow, ExpenseAllocationRow } from './services/expenseService'
import type { FinanceMember } from './financeContext'
import type { UtilityBillRow } from './services/billBudgetService'
import type { UtilityBill } from './utilityBills'

export type ExpenseWithAllocations = ExpenseRow & { allocations: ExpenseAllocationRow[] }
export type { FinanceMember }
/**
 * Converts a persisted expense row into the domain Expense shape the UI
 * components consume. Status is DERIVED from payments — the service row has
 * no client-settable status.
 */
export function toDomainExpense(row: ExpenseWithAllocations, paidSen: number): Expense {
  return {
    id: row.id,
    householdId: row.householdId,
    description: row.title,
    category: row.category,
    totalSen: row.totalSen,
    expenseDate: row.expenseDate,
    dueDate: row.dueDate,
      paidByUserId: row.paidByUserId,
    participants: row.allocations.map((a) => ({ userId: a.userId })),
    status: deriveExpenseStatus({ status: 'pending', totalSen: row.totalSen }, paidSen),
    allocation: {
      method: row.allocations[0]?.allocationMethod ?? 'equal',
      totalSen: row.totalSen,
      allocations: row.allocations.map((a) => ({ userId: a.userId, allocatedSen: a.allocatedSen })),
    },
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}


/** Builds a per-obligation paid-sen map from persisted payment rows. */
export function paymentsByExpenseMap(
  payments: { obligationType: 'expense' | 'utility_bill'; obligationId: string; amountSen: number }[],
): Map<string, number> {
  const map = new Map<string, number>()
  for (const payment of payments) {
    if (payment.obligationType !== 'expense') continue
    map.set(payment.obligationId, (map.get(payment.obligationId) ?? 0) + payment.amountSen)
  }
  return map
}

/** Same, for utility bills. */
export function paymentsByBillMap(
  payments: { obligationType: 'expense' | 'utility_bill'; obligationId: string; amountSen: number }[],
): Map<string, number> {
  const map = new Map<string, number>()
  for (const payment of payments) {
    if (payment.obligationType !== 'utility_bill') continue
    map.set(payment.obligationId, (map.get(payment.obligationId) ?? 0) + payment.amountSen)
  }
  return map
}
/** Converts a persisted bill row into the domain shape the UI components use. */
export function toDomainBill(row: UtilityBillRow, paidSen: number): UtilityBill {
  return {
    id: row.id,
    householdId: row.householdId,
    utilityType: row.utilityType,
    description: row.description,
    totalSen: row.totalSen,
    periodStart: row.periodStart,
    periodEnd: row.periodEnd,
    issueDate: row.issueDate,
    dueDate: row.dueDate,
    paidByUserId: row.paidByUserId,
    participants: row.participants.map((p) => ({ userId: p.userId, occupancyDays: p.occupancyDays })),
    allocationInputAvailable: row.allocationInputAvailable,
    allocationSharesComplete: row.allocationSharesComplete,
    allocation: row.allocations.length > 0 ? {
      method: row.allocations[0]!.method,
      totalSen: row.totalSen,
      allocations: row.allocations.map((a) => ({ userId: a.userId, allocatedSen: a.allocatedSen })),
    } : null,
    // Persisted status reflects recorded payments (synced by the payment RPC).
    status: row.status,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    // Outstanding amount is exposed through the paid map in the UI.
    ...({ paidSen } as object),
  } as UtilityBill
}


// ---- Production section adapters (F5/F6 parity) ---------------------------

interface FinanceDataSnapshotLike {
  expenses: { id: string; householdId: string; category: string; expenseDate: string; totalSen: number; createdBy: string; paidByUserId?: string | null; allocations: { userId: string; allocatedSen: number }[] }[]
  bills: { id: string; householdId: string; utilityType: string; issueDate: string; totalSen: number; paidByUserId: string; participants?: ({ userId: string } | string)[]; allocations?: { userId: string; allocatedSen: number }[]; allocationInputAvailable?: boolean; allocationSharesComplete?: boolean }[]
}

interface BudgetLike {
  category: string
  periodStart: string
  periodEnd: string
  plannedSen: number
}

/** Analytics combines same-category budgets only when their periods are disjoint. */
export function aggregateAnalyticsBudgets(budgets: BudgetLike[]): {
  budgets: { category: string; plannedSen: number }[]
  overlappingCategories: string[]
} {
  const groups = new Map<string, BudgetLike[]>()
  for (const budget of budgets) {
    const list = groups.get(budget.category) ?? []
    list.push(budget)
    groups.set(budget.category, list)
  }
  const aggregated: { category: string; plannedSen: number }[] = []
  const overlappingCategories: string[] = []
  for (const [category, entries] of groups) {
    const ordered = entries.slice().sort((a, b) => a.periodStart.localeCompare(b.periodStart) || a.periodEnd.localeCompare(b.periodEnd))
    const overlaps = ordered.some((entry, index) => index > 0 && entry.periodStart <= ordered[index - 1]!.periodEnd)
    if (overlaps) {
      overlappingCategories.push(category)
      continue
    }
    aggregated.push({ category, plannedSen: ordered.reduce((sum, entry) => sum + entry.plannedSen, 0) })
  }
  return { budgets: aggregated, overlappingCategories: overlappingCategories.sort() }
}

/** Maps real rows into Analytics obligation shape (F6 parity). */
export function toAnalyticsObligations(snapshot: FinanceDataSnapshotLike): AnalyticsObligation[] {
  // FinanceDataSnapshotLike carries string categories; the analytics module
  // narrows internally via isExpenseCategory/isUtilityType.
  return [
    ...snapshot.expenses.map((expense) => ({
      type: 'expense' as const,
      id: expense.id,
      householdId: expense.householdId,
      totalSen: expense.totalSen,
      incurredDate: expense.expenseDate,
      category: expense.category,
      paidByUserId: expense.paidByUserId ?? null,
      participantUserIds: expense.allocations.map((a) => a.userId),
      allocation: expense.allocations.length > 0
        ? { allocations: expense.allocations.map((a) => ({ userId: a.userId, allocatedSen: a.allocatedSen })) }
        : null,
      allocationUnavailable: expense.paidByUserId == null,
    })),
    ...snapshot.bills.map((bill) => ({
      type: 'utility_bill' as const,
      id: bill.id,
      householdId: bill.householdId,
      totalSen: bill.totalSen,
      incurredDate: bill.issueDate,
      utilityType: bill.utilityType,
      paidByUserId: bill.paidByUserId,
      participantUserIds: (bill.participants ?? []).map((p) => typeof p === 'string' ? p : p.userId),
      allocation: bill.allocations?.length ? { allocations: bill.allocations.map((a) => ({ userId: a.userId, allocatedSen: a.allocatedSen })) } : null,
      allocationUnavailable: bill.allocationInputAvailable === false && bill.allocationSharesComplete !== true,
    })),
  ] as AnalyticsObligation[]
}

/** Maps real rows into MoveOut obligation shape (F5 parity). */
export function toMoveOutObligations(snapshot: FinanceDataSnapshotLike): MoveOutObligation[] {
  return [
    ...snapshot.expenses.map((expense) => ({
      type: 'expense' as const,
      id: expense.id,
      householdId: expense.householdId,
      totalSen: expense.totalSen,
      incurredDate: expense.expenseDate,
      paidByUserId: expense.paidByUserId ?? null,
      participantUserIds: expense.allocations.map((a) => a.userId),
      allocation: expense.allocations.length > 0
        ? { allocations: expense.allocations.map((a) => ({ userId: a.userId, allocatedSen: a.allocatedSen })) }
        : null,
      allocationUnavailable: expense.paidByUserId == null,
    })),
    ...snapshot.bills.map((bill) => ({
      type: 'utility_bill' as const,
      id: bill.id,
      householdId: bill.householdId,
      totalSen: bill.totalSen,
      incurredDate: bill.issueDate,
      paidByUserId: bill.paidByUserId,
      // Real bill participants — required for move-out member shares.
      participantUserIds: (bill.participants ?? []).map((p) => typeof p === 'string' ? p : p.userId),
      allocation: bill.allocations?.length ? { allocations: bill.allocations.map((a) => ({ userId: a.userId, allocatedSen: a.allocatedSen })) } : null,
      allocationUnavailable: bill.allocationInputAvailable === false && bill.allocationSharesComplete !== true,
    })),
  ]
}

/** Budget-scoped actual spending (same derivation as the preview). */
/**
 * Actual spending per budget CATEGORY using each budget's own period window.
 * Per-period aggregation (not one union window) so a budget's actuals only
 * count obligations from its own period — same rule as the Budget section.
 * When several budgets share a category, their period actuals are summed.
 */
export function budgetActualByCategory(snapshot: FinanceDataSnapshotLike, budgets: BudgetLike[]): Map<string, number> {
  const obligations: BudgetObligation[] = [
    ...snapshot.expenses.map((expense) => ({
      type: 'expense' as const,
      id: expense.id,
      incurredDate: expense.expenseDate,
      expenseCategory: expense.category as BudgetObligation['expenseCategory'],
      totalSen: expense.totalSen,
    })),
    ...snapshot.bills.map((bill) => ({
      type: 'utility_bill' as const,
      id: bill.id,
      incurredDate: bill.issueDate,
      utilityType: bill.utilityType as BudgetObligation['utilityType'],
      totalSen: bill.totalSen,
    })),
  ]

  // Analytics combines non-overlapping periods per category. Legacy overlaps
  // are merged into a union so one obligation is never counted twice.
  const periodsByCategory = new Map<string, { start: string; end: string }[]>()
  for (const budget of budgets) {
    if (budget.periodEnd < budget.periodStart) continue
    const periods = periodsByCategory.get(budget.category) ?? []
    periods.push({ start: budget.periodStart, end: budget.periodEnd })
    periodsByCategory.set(budget.category, periods)
  }

  const totals = new Map<string, number>()
  for (const [category, periods] of periodsByCategory) {
    const ordered = periods.sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end))
    const merged: { start: string; end: string }[] = []
    for (const period of ordered) {
      const previous = merged.at(-1)
      if (previous && period.start <= previous.end) {
        previous.end = previous.end > period.end ? previous.end : period.end
      } else {
        merged.push({ ...period })
      }
    }
    const total = merged.reduce((sum, period) => {
      const actual = calculateActualSpending(obligations, period.start, period.end)
      return sum + (actual.get(category as BudgetCategory) ?? 0)
    }, 0)
    totals.set(category, total)
  }
  return totals
}

/** Maps a persisted budget row into the domain Budget shape. */
export function toDomainBudget(row: {
  id: string
  householdId: string
  category: string
  plannedSen: number
  periodStart: string
  periodEnd: string
  note: string | null
}, loadedAt: string): import('./budgets').Budget {
  return {
    id: row.id,
    householdId: row.householdId,
    category: row.category as import('./budgets').BudgetCategory,
    plannedSen: row.plannedSen,
    periodStart: row.periodStart,
    periodEnd: row.periodEnd,
    note: row.note,
    createdAt: loadedAt,
    updatedAt: loadedAt,
  }
}
