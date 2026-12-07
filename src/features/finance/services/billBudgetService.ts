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
  /** Member userIds sharing the bill (drives move-out shares and splits). */
  participants: { userId: string; occupancyDays?: number; percentage?: number; weight?: number; amountSen?: number; variableWeight?: number }[]
  allocations: { userId: string; allocatedSen: number; method: 'equal' | 'custom' | 'percentage' | 'weighted' | 'occupancy' | 'hybrid' }[]
  /** False when the baseline-schema fallback could not read saved input metadata. */
  allocationInputAvailable?: boolean
  /** True only when persisted shares cover every participant and reconcile to the bill total. */
  allocationSharesComplete?: boolean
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
  participants: { userId: string; occupancyDays?: number; percentage?: number; weight?: number; amountSen?: number; variableWeight?: number }[]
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
  let stage = 'bill records'
  try {
    const client = requireClient()
    const { data, error } = await client
      .from('finance_utility_bills')
      .select('*')
      .eq('household_id', householdId)
      .order('issue_date', { ascending: false })
    if (error) throw error
    // Bill participants (who shares each bill) — required by move-out shares
    // and settlement displays. A second household-scoped query; both queries
    // are RLS-gated so no foreign rows can appear.
    stage = 'bill participants'
    const participantResult = await client
      .from('finance_utility_bill_participants')
      .select('bill_id, user_id, occupancy_days')
      .eq('household_id', householdId)
    type ParticipantQueryRow = {
      bill_id: string
      user_id: string
      occupancy_days: number | null
      allocation_input?: Record<string, unknown> | null
    }
    if (participantResult.error) throw participantResult.error
    const participantRows = participantResult.data as ParticipantQueryRow[] | null
    const participantsByBill = new Map<string, { userId: string; occupancyDays?: number }[]>()
    for (const row of participantRows ?? []) {
      const list = participantsByBill.get(row.bill_id) ?? []
      list.push({
        userId: row.user_id,
        ...(row.occupancy_days == null ? {} : { occupancyDays: row.occupancy_days }),
      })
      participantsByBill.set(row.bill_id, list)
    }
    stage = 'bill allocations'
    const { data: allocationRows, error: allocationError } = await client
      .from('finance_utility_bill_allocations')
      .select('bill_id, user_id, allocated_sen, allocation_method')
      .eq('household_id', householdId)
    if (allocationError) throw allocationError
    const allocationsByBill = new Map<string, UtilityBillRow['allocations']>()
    for (const row of allocationRows ?? []) {
      const list = allocationsByBill.get(row.bill_id) ?? []
      list.push({ userId: row.user_id, allocatedSen: row.allocated_sen, method: row.allocation_method })
      allocationsByBill.set(row.bill_id, list)
    }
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
        participants: participantsByBill.get(db.id) ?? [],
        allocations: allocationsByBill.get(db.id) ?? [],
        allocationInputAvailable: true,
        allocationSharesComplete: (() => {
          const participants = participantsByBill.get(db.id) ?? []
          const allocations = allocationsByBill.get(db.id) ?? []
          const participantIds = new Set(participants.map((participant) => participant.userId))
          const allocationIds = new Set(allocations.map((allocation) => allocation.userId))
          const allocatedTotal = allocations.reduce((sum, allocation) => sum + allocation.allocatedSen, 0)
          return participantIds.size > 0
            && participants.length === participantIds.size
            && allocations.length === participantIds.size
            && allocationIds.size === participantIds.size
            && allocations.every((allocation) => participantIds.has(allocation.userId))
            && allocations.every((allocation) => Number.isSafeInteger(allocation.allocatedSen) && allocation.allocatedSen >= 0)
            && Number.isSafeInteger(allocatedTotal)
            && allocatedTotal === db.total_sen
        })(),
      }),
    )
    return { bills }
  } catch (error) {
    const classified = classifyFinanceError(error)
    return { error: { ...classified, message: `${stage}: ${classified.message}` } }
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
    const { data: billId, error } = await client.rpc('create_finance_bill', {
      p_data: {
        household_id: command.householdId, created_by: command.createdBy, utility_type: command.utilityType,
        description: command.description, total_sen: command.totalSen, period_start: command.periodStart,
        period_end: command.periodEnd, issue_date: command.issueDate, due_date: command.dueDate,
        paid_by_user_id: command.paidByUserId,
      },
      p_participants: command.participants,
      p_allocations: command.allocations.map((a) => ({ user_id: a.userId, allocated_sen: a.allocatedSen, allocation_method: a.method })),
    })
    if (error) throw error
    const { data, error: readError } = await client.from('finance_utility_bills').select('*').eq('id', billId).eq('household_id', command.householdId).single()
    if (readError) throw readError
    return { bill: {
      id: data.id, householdId: data.household_id, createdBy: data.created_by, utilityType: data.utility_type,
      description: data.description, totalSen: data.total_sen, periodStart: data.period_start, periodEnd: data.period_end,
      issueDate: data.issue_date, dueDate: data.due_date, paidByUserId: data.paid_by_user_id, status: data.status,
      createdAt: data.created_at, updatedAt: data.updated_at, participants: command.participants, allocations: command.allocations,
      allocationInputAvailable: true,
    } }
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

/**
 * Updates an existing budget in place — the budget ID and created_at are
 * preserved. Household-scoped (RLS + explicit eq) so the update can never
 * touch another household's row. Editing a category is allowed; duplicate
 * protection against overlapping budgets in the same category is enforced
 * by the caller via validateUpdateBudgetInput.
 */
export async function updateBudget(
  command: {
    householdId: string
    budgetId: string
    category: BudgetCategory
    plannedSen: number
    periodStart: string
    periodEnd: string
    note: string | null
  },
): Promise<{ budget: BudgetRow } | { error: FinanceServiceError }> {
  try {
    const client = requireClient()
    const { data, error } = await client
      .from('finance_budgets')
      .update({
        category: command.category,
        planned_sen: command.plannedSen,
        period_start: command.periodStart,
        period_end: command.periodEnd,
        note: command.note,
        updated_at: new Date().toISOString(),
      })
      .eq('id', command.budgetId)
      .eq('household_id', command.householdId)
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
