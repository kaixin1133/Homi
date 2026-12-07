/**
 * Finance persistence service — expenses (Phase B/D).
 * Typed Supabase access for finance_expenses + finance_expense_allocations
 * (migrations 00010). Household ownership is validated for every operation;
 * allocation reconciliation is enforced by the DB trigger and surfaced
 * through classifyFinanceError. Pure business logic (allocations.ts) stays
 * untouched — this layer persists what it produces.
 */
import { getFinanceSupabase } from './financeClient'
import { classifyFinanceError, type FinanceServiceError } from '../serviceErrors'
import type { ExpenseCategory } from '../domain.types'
import type { FinanceExpenseRow, FinanceExpenseAllocationRow } from '../financeDatabase.types'

export interface ExpenseRow {
  id: string
  householdId: string
  createdBy: string
  paidByUserId: string
  title: string
  description: string | null
  totalSen: number
  category: ExpenseCategory
  expenseDate: string
  dueDate: string | null
  createdAt: string
  updatedAt: string
}

export interface ExpenseAllocationRow {
  id: string
  expenseId: string
  userId: string
  allocatedSen: number
  allocationMethod: 'equal' | 'custom' | 'percentage' | 'weighted' | 'occupancy' | 'hybrid'
}

export interface CreateExpenseCommand {
  householdId: string
  createdBy: string
  paidByUserId: string
  title: string
  description: string | null
  totalSen: number
  category: ExpenseCategory
  expenseDate: string
  dueDate: string | null
  /** Exact allocation shares per userId — must sum to totalSen. */
  allocations: { userId: string; allocatedSen: number; method: ExpenseAllocationRow['allocationMethod'] }[]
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

function requireClient() {
  return getFinanceSupabase()
}

/** Lists expenses (with allocations) for one household, newest first. */
export async function listExpenses(
  householdId: string,
): Promise<{ expenses: (ExpenseRow & { allocations: ExpenseAllocationRow[] })[] } | { error: FinanceServiceError }> {
  try {
    const client = requireClient()
    const { data, error } = await client
      .from('finance_expenses')
      .select('*')
      .eq('household_id', householdId)
      .order('expense_date', { ascending: false })
    if (error) throw error
    const { data: allocationData, error: allocationError } = await client
      .from('finance_expense_allocations')
      .select('*')
      .eq('household_id', householdId)
    if (allocationError) throw allocationError
    const allocationsByExpense = new Map<string, FinanceExpenseAllocationRow[]>()
    for (const allocation of (allocationData ?? []) as FinanceExpenseAllocationRow[]) {
      const list = allocationsByExpense.get(allocation.expense_id) ?? []
      list.push(allocation)
      allocationsByExpense.set(allocation.expense_id, list)
    }
    const expenses = (data ?? []).map((row) => ({
      ...toExpenseRow(row),
      allocations: (allocationsByExpense.get(row.id) ?? []).map((a) => ({
        id: a.id,
        expenseId: a.expense_id,
        userId: a.user_id,
        allocatedSen: a.allocated_sen,
        allocationMethod: a.allocation_method,
      })),
    }))
    return { expenses }
  } catch (error) {
    return { error: classifyFinanceError(error) }
  }
}

/**
 * Creates an expense and its allocations atomically. The deferred DB trigger
 * (00010) rejects non-reconciling allocations, rolling the whole insert back.
 */
export async function createExpense(
  command: CreateExpenseCommand,
): Promise<{ expense: ExpenseRow } | { error: FinanceServiceError }> {
  try {
    const client = requireClient()
    const { allocations, ...expenseFields } = command
    const { data: expenseId, error: createError } = await client.rpc('create_finance_expense', {
      p_household_id: expenseFields.householdId,
      p_paid_by_user_id: expenseFields.paidByUserId,
      p_title: expenseFields.title,
      p_description: expenseFields.description,
      p_total_sen: expenseFields.totalSen,
      p_category: expenseFields.category,
      p_expense_date: expenseFields.expenseDate,
      p_due_date: expenseFields.dueDate,
      p_allocations: allocations.map((a) => ({
        userId: a.userId,
        allocatedSen: a.allocatedSen,
        method: a.method,
      })),
    })
    if (createError) throw createError

    const { data: inserted, error: fetchError } = await client
      .from('finance_expenses')
      .select('*')
      .eq('id', expenseId)
      .single()
    if (fetchError) throw fetchError
    return { expense: toExpenseRow(inserted) }
  } catch (error) {
    return { error: classifyFinanceError(error) }
  }
}

/** Deletes an expense; allocations cascade via foreign key. */
export async function deleteExpense(
  householdId: string,
  expenseId: string,
): Promise<{ ok: true } | { error: FinanceServiceError }> {
  try {
    const client = requireClient()
    // Household-scoped delete: the where clause includes household_id so a
    // foreign household id can never delete another household's expense.
    const { error } = await client
      .from('finance_expenses')
      .delete()
      .eq('id', expenseId)
      .eq('household_id', householdId)
    if (error) throw error
    return { ok: true }
  } catch (error) {
    return { error: classifyFinanceError(error) }
  }
}
