/**
 * Finance persistence service — utility bills and budgets (Phase B/D).
 * Household-scoped typed access for finance_utility_bills (+participants and
 * allocations, migration 00011) and finance_budgets (migration 00013).
 */
import { getFinanceSupabase } from './financeClient'
import { classifyFinanceError, type FinanceServiceError } from '../serviceErrors'
import type { UtilityType, BudgetCategory } from '../domain.types'

export interface UtilityBillRow {
  id: string
  householdId: string
  createdBy: string
  utilityType: UtilityType
  description: string
  totalSen: number
  periodStart: string
  periodEnd: string
  issueDate: string
  dueDate: string | null
  paidByUserId: string
  status: 'pending' | 'partially_settled' | 'settled'
  createdAt: string
  updatedAt: string
}

export interface CreateUtilityBillCommand {
  householdId: string
  createdBy: string
  utilityType: UtilityType
  description: string
  totalSen: number
  periodStart: string
  periodEnd: string
  issueDate: string
  dueDate: string | null
  paidByUserId: string
  participants: { userId: string; occupancyDays?: number }[]
  allocations: { userId: string; allocatedSen: number; method: 'equal' | 'custom' | 'percentage' | 'weighted' | 'occupancy' | 'hybrid' }[]
}

export interface BudgetRow {
  id: string
  householdId: string
  category: BudgetCategory
  plannedSen: number
  periodStart: string
  periodEnd: string
  note: string | null
}

function requireClient() {
  return getFinanceSupabase()
}

/** Lists utility bills for one household, newest first. */
export async function listUtilityBills(
  householdId: string,
): Promise<{ bills: UtilityBillRow[] } | { error: FinanceServiceError }> {
  try {
    const client = requireClient()
    const { data, error } = await client
      .from('finance_utility_bills')
      .select('*')
      .eq('household_id', householdId)
      .order('issue_date', { ascending: false })
    if (error) throw error
    const bills = (data ?? []).map(
      (db: {
        id: string
        household_id: string
        created_by: string
        utility_type: UtilityType
        description: string
        total_sen: number
        period_start: string
        period_end: string
        issue_date: string
        due_date: string | null
        paid_by_user_id: string
        status: UtilityBillRow['status']
        created_at: string
        updated_at: string
      }): UtilityBillRow => ({
        id: db.id,
        householdId: db.household_id,
        createdBy: db.created_by,
        utilityType: db.utility_type,
        description: db.description,
        totalSen: db.total_sen,
        periodStart: db.period_start,
        periodEnd: db.period_end,
        issueDate: db.issue_date,
        dueDate: db.due_date,
        paidByUserId: db.paid_by_user_id,
        status: db.status,
        createdAt: db.created_at,
        updatedAt: db.updated_at,
      }),
    )
    return { bills }
  } catch (error) {
    return { error: classifyFinanceError(error) }
  }
}

/**
 * Creates a utility bill with participants and allocations. The deferred
 * reconciliation trigger (00011) validates exact allocation totals; on
 * failure the bill is rolled back so no unreconciled obligation persists.
 */
export async function createUtilityBill(
  command: CreateUtilityBillCommand,
): Promise<{ bill: UtilityBillRow } | { error: FinanceServiceError }> {
  try {
    const client = requireClient()
    const { allocations, participants, ...billFields } = command
    const { data: billId, error: createError } = await client.rpc('create_finance_utility_bill', {
      p_household_id: billFields.householdId,
      p_utility_type: billFields.utilityType,
      p_description: billFields.description,
      p_total_sen: billFields.totalSen,
      p_period_start: billFields.periodStart,
      p_period_end: billFields.periodEnd,
      p_issue_date: billFields.issueDate,
      p_due_date: billFields.dueDate,
      p_paid_by_user_id: billFields.paidByUserId,
      p_participants: participants.map((participant) => ({
        userId: participant.userId,
        occupancyDays: participant.occupancyDays ?? null,
      })),
      p_allocations: allocations.map((allocation) => ({
        userId: allocation.userId,
        allocatedSen: allocation.allocatedSen,
        method: allocation.method,
      })),
    })
    if (createError) throw createError

    const { data: inserted, error: fetchError } = await client
      .from('finance_utility_bills')
      .select('*')
      .eq('id', billId)
      .single()
    if (fetchError) throw fetchError

    const bill: UtilityBillRow = {
      id: inserted.id,
      householdId: inserted.household_id,
      createdBy: inserted.created_by,
      utilityType: inserted.utility_type,
      description: inserted.description,
      totalSen: inserted.total_sen,
      periodStart: inserted.period_start,
      periodEnd: inserted.period_end,
      issueDate: inserted.issue_date,
      dueDate: inserted.due_date,
      paidByUserId: inserted.paid_by_user_id,
      status: inserted.status,
      createdAt: inserted.created_at,
      updatedAt: inserted.updated_at,
    }
    return { bill }
  } catch (error) {
    return { error: classifyFinanceError(error) }
  }
}

/** Lists budgets for one household. */
export async function listBudgets(
  householdId: string,
): Promise<{ budgets: BudgetRow[] } | { error: FinanceServiceError }> {
  try {
    const client = requireClient()
    const { data, error } = await client
      .from('finance_budgets')
      .select('*')
      .eq('household_id', householdId)
      .order('period_start', { ascending: false })
    if (error) throw error
    const budgets = (data ?? []).map(
      (db: {
        id: string
        household_id: string
        category: BudgetCategory
        planned_sen: number
        period_start: string
        period_end: string
        note: string | null
      }): BudgetRow => ({
        id: db.id,
        householdId: db.household_id,
        category: db.category,
        plannedSen: db.planned_sen,
        periodStart: db.period_start,
        periodEnd: db.period_end,
        note: db.note,
      }),
    )
    return { budgets }
  } catch (error) {
    return { error: classifyFinanceError(error) }
  }
}

/** Creates a budget (household-scoped). */
export async function createBudget(
  command: Omit<BudgetRow, 'id'>,
): Promise<{ budget: BudgetRow } | { error: FinanceServiceError }> {
  try {
    const client = requireClient()
    const { data, error } = await client
      .from('finance_budgets')
      .insert({
        household_id: command.householdId,
        category: command.category,
        planned_sen: command.plannedSen,
        period_start: command.periodStart,
        period_end: command.periodEnd,
        note: command.note,
      })
      .select()
      .single()
    if (error) throw error
    return {
      budget: {
        id: data.id,
        householdId: data.household_id,
        category: data.category,
        plannedSen: data.planned_sen,
        periodStart: data.period_start,
        periodEnd: data.period_end,
        note: data.note,
      },
    }
  } catch (error) {
    return { error: classifyFinanceError(error) }
  }
}

/** Deletes a budget household-scoped. */
export async function deleteBudget(
  householdId: string,
  budgetId: string,
): Promise<{ ok: true } | { error: FinanceServiceError }> {
  try {
    const client = requireClient()
    const { error } = await client
      .from('finance_budgets')
      .delete()
      .eq('id', budgetId)
      .eq('household_id', householdId)
    if (error) throw error
    return { ok: true }
  } catch (error) {
    return { error: classifyFinanceError(error) }
  }
}
