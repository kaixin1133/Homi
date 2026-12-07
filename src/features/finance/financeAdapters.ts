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
    participants: [],
    allocation: null,
    // Persisted status reflects recorded payments (synced by the payment RPC).
    status: row.status,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    // Outstanding amount is exposed through the paid map in the UI.
    ...({ paidSen } as object),
  } as UtilityBill
}

