/**
 * Finance persistence service — updates (Stage 2C section 4).
 * Update operations for expenses and utility bills. Every update is
 * household-scoped (the where clause always includes household_id so a
 * foreign household id can never touch another household's record), and
 * allocation changes re-verify exact reconciliation through the deferred DB
 * triggers (00010/00011).
 */
import { getFinanceSupabase } from './financeClient'
import { classifyFinanceError, type FinanceServiceError } from '../serviceErrors'
import type { FinanceExpenseAllocationRow, FinanceExpenseRow } from '../financeDatabase.types'
import type { ExpenseRow } from './expenseService'
import type { UtilityBillRow } from './billBudgetService'
import type { ExpenseCategory } from '../domain.types'

export interface UpdateExpenseCommand {
  householdId: string
  expenseId: string
  title?: string
  description?: string | null
  category?: ExpenseCategory
  expenseDate?: string
  dueDate?: string | null
  /** When total or allocations change, the full new allocation set must be
   * supplied and reconcile exactly to the (new) total — validated by the
   * deferred DB trigger on mismatch. */
  totalSen?: number
  allocations?: { userId: string; allocatedSen: number; method: FinanceExpenseAllocationRow['allocation_method'] }[]
}

function toExpenseRow(db: FinanceExpenseRow): ExpenseRow {
  return {
    id: db.id,
    householdId: db.household_id,
    createdBy: db.created_by,
    paidByUserId: db.paid_by_user_id,
    title: db.title,
    description: db.description,
    totalSen: db.total_sen,
    category: db.category,
    expenseDate: db.expense_date,
    dueDate: db.due_date,
    createdAt: db.created_at,
    updatedAt: db.updated_at,
  }
}

/**
 * Updates an expense. When allocations are supplied the existing set is
 * replaced and the deferred reconciliation trigger validates the sum; a
 * mismatch aborts the update (reported as ALLOCATION_MISMATCH).
 */
export async function updateExpense(
  command: UpdateExpenseCommand,
): Promise<{ expense: ExpenseRow } | { error: FinanceServiceError }> {
  try {
    const client = getFinanceSupabase()
    const patch: Record<string, unknown> = {}
    if (command.title !== undefined) patch.title = command.title
    if (command.description !== undefined) patch.description = command.description
    if (command.category !== undefined) patch.category = command.category
    if (command.expenseDate !== undefined) patch.expense_date = command.expenseDate
    if (command.dueDate !== undefined) patch.due_date = command.dueDate
    if (command.totalSen !== undefined) patch.total_sen = command.totalSen

    const { data: expenseId, error } = await client.rpc('update_finance_expense', {
      p_expense_id: command.expenseId,
      p_household_id: command.householdId,
      p_patch: patch,
      p_allocations: command.allocations?.map((allocation) => ({
        userId: allocation.userId,
        allocatedSen: allocation.allocatedSen,
        method: allocation.method,
      })) ?? null,
    })
    if (error) throw error

    const { data, error: fetchError } = await client
      .from('finance_expenses')
      .select('*')
      .eq('id', expenseId)
      .single()
    if (fetchError) throw fetchError
    return { expense: toExpenseRow(data) }
  } catch (error) {
    return { error: classifyFinanceError(error) }
  }
}

export interface UpdateUtilityBillCommand {
  householdId: string
  billId: string
  description?: string
  totalSen?: number
  dueDate?: string | null
  periodStart?: string
  periodEnd?: string
  /** New allocations replace the existing set (reconciliation enforced). */
  allocations?: { userId: string; allocatedSen: number; method: FinanceExpenseAllocationRow['allocation_method'] }[]
}

/**
 * Updates a utility bill. Status is NOT accepted from the client: the
 * persisted status derives from recorded payments (payment-sync rule), so
 * update patches can only change descriptive/amount fields.
 */
export async function updateUtilityBill(
  command: UpdateUtilityBillCommand,
): Promise<{ bill: UtilityBillRow } | { error: FinanceServiceError }> {
  try {
    const client = getFinanceSupabase()
    const patch: Record<string, unknown> = {}
    if (command.description !== undefined) patch.description = command.description
    if (command.totalSen !== undefined) patch.total_sen = command.totalSen
    if (command.dueDate !== undefined) patch.due_date = command.dueDate
    if (command.periodStart !== undefined) patch.period_start = command.periodStart
    if (command.periodEnd !== undefined) patch.period_end = command.periodEnd

    const { data: billId, error } = await client.rpc('update_finance_utility_bill', {
      p_bill_id: command.billId,
      p_household_id: command.householdId,
      p_patch: patch,
      p_allocations: command.allocations?.map((allocation) => ({
        userId: allocation.userId,
        allocatedSen: allocation.allocatedSen,
        method: allocation.method,
      })) ?? null,
    })
    if (error) throw error

    const { data, error: fetchError } = await client
      .from('finance_utility_bills')
      .select('*')
      .eq('id', billId)
      .single()
    if (fetchError) throw fetchError
    const bill: UtilityBillRow = {
      id: data.id,
      householdId: data.household_id,
      createdBy: data.created_by,
      utilityType: data.utility_type,
      description: data.description,
      totalSen: data.total_sen,
      periodStart: data.period_start,
      periodEnd: data.period_end,
      issueDate: data.issue_date,
      dueDate: data.due_date,
      paidByUserId: data.paid_by_user_id,
      status: data.status,
      createdAt: data.created_at,
      updatedAt: data.updated_at,
    }
    return { bill }
  } catch (error) {
    return { error: classifyFinanceError(error) }
  }
}

/** Deletes a utility bill household-scoped; allocations/participants cascade. */
export async function deleteUtilityBill(
  householdId: string,
  billId: string,
): Promise<{ ok: true } | { error: FinanceServiceError }> {
  try {
    const client = getFinanceSupabase()
    const { error } = await client
      .from('finance_utility_bills')
      .delete()
      .eq('id', billId)
      .eq('household_id', householdId)
    if (error) throw error
    return { ok: true }
  } catch (error) {
    return { error: classifyFinanceError(error) }
  }
}
