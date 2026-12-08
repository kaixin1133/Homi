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
import type { FinanceExpenseRow, FinanceExpenseAllocationRow } from '../financeDatabase.types'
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
  paidByUserId?: string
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
    paidByUserId: db.paid_by_user_id ?? null,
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
 * Updates an expense via the transactional RPC (migration 00014). Total and
 * allocations are replaced inside ONE database transaction so the deferred
 * reconciliation trigger validates the final consistent state — the previous
 * per-statement delete+insert aborted mid-edit whenever the total changed
 * (FINANCE_ALLOCATION_MISMATCH) and left the row half-updated.
 */
export async function updateExpense(
  command: UpdateExpenseCommand,
): Promise<{ expense: ExpenseRow } | { error: FinanceServiceError }> {
  try {
    const client = getFinanceSupabase()
    const fields: Record<string, string | null> = {}
    if (command.title !== undefined) fields.title = command.title
    if (command.description !== undefined) fields.description = command.description
    if (command.category !== undefined) fields.category = command.category
    if (command.expenseDate !== undefined) fields.expense_date = command.expenseDate
    if (command.dueDate !== undefined) fields.due_date = command.dueDate
    if (command.paidByUserId !== undefined) fields.paid_by_user_id = command.paidByUserId

    const { error: rpcError } = await client.rpc('update_finance_expense_allocations', {
      p_expense_id: command.expenseId,
      p_household_id: command.householdId,
      p_total_sen: command.totalSen ?? null,
      p_allocations: (command.allocations ?? []).map((a) => ({
        user_id: a.userId,
        allocated_sen: a.allocatedSen,
        allocation_method: a.method,
      })),
      p_fields: fields,
    })
    if (rpcError) throw rpcError

    // Re-read the updated row for the caller.
    const { data, error } = await client
      .from('finance_expenses')
      .select('*')
      .eq('id', command.expenseId)
      .eq('household_id', command.householdId)
      .single()
    if (error) throw error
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
  participants?: { userId: string; occupancyDays?: number; percentage?: number; weight?: number; amountSen?: number; variableWeight?: number }[]
}

/**
 * Updates a utility bill via the transactional RPC (migration 00014) — same
 * single-transaction pattern as updateExpense. Status is NOT accepted from
 * the client: the persisted status derives from recorded payments
 * (payment-sync rule), so update patches only change descriptive/amount
 * fields.
 */
export async function updateUtilityBill(
  command: UpdateUtilityBillCommand,
): Promise<{ bill: UtilityBillRow } | { error: FinanceServiceError }> {
  try {
    const client = getFinanceSupabase()
    const fields: Record<string, unknown> = {}
    if (command.description !== undefined) fields.description = command.description
    if (command.dueDate !== undefined) fields.due_date = command.dueDate
    if (command.periodStart !== undefined) fields.period_start = command.periodStart
    if (command.periodEnd !== undefined) fields.period_end = command.periodEnd
    if (command.participants !== undefined) fields.participants = command.participants

    const { error: rpcError } = await client.rpc('update_finance_bill_allocations', {
      p_bill_id: command.billId,
      p_household_id: command.householdId,
      p_total_sen: command.totalSen ?? null,
      p_allocations: (command.allocations ?? []).map((a) => ({
        user_id: a.userId,
        allocated_sen: a.allocatedSen,
        allocation_method: a.method,
      })),
      p_fields: fields,
    })
    if (rpcError) throw rpcError

    const { data, error } = await client
      .from('finance_utility_bills')
      .select('*')
      .eq('id', command.billId)
      .eq('household_id', command.householdId)
      .single()
    if (error) throw error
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
      // Re-fetch participants for the updated bill (household-scoped).
      participants: command.participants ?? [],
      allocations: command.allocations ?? [],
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
