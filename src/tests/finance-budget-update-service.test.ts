/**
 * Budget update service regression tests (budget-editing bug fix).
 *
 * Proves that updateBudget performs an IN-PLACE update preserving the
 * budget ID — never an insert that would duplicate the budget — and that
 * every update is household-scoped. Uses a focused PostgREST chain mock so
 * the actual service query shape (update → eq id → eq household_id →
 * select → single) is exercised.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest'

const financeClientMock = vi.hoisted(() => ({ clients: [] as Record<string, never>[] }))
vi.mock('../features/finance/services/financeClient', () => ({
  getFinanceSupabase: () => financeClientMock.clients.at(-1),
}))

import { updateBudget } from '../features/finance/services/billBudgetService'

interface Row {
  id: string
  household_id: string
  category: string
  planned_sen: number
  period_start: string
  period_end: string
  note: string | null
  updated_at?: string
}

/** Builds a Supabase-style fluent chain over an in-memory budget table. */
function makeClient(rows: Row[], recorded: { updatedWith?: unknown; scopedBy?: Record<string, string> }) {
  const chain = {
    update(patch: Record<string, unknown>) {
      recorded.updatedWith = patch
      return {
        eq(col: string, value: string) {
          if (col === 'id') {
            return {
              eq(col2: string, value2: string) {
                recorded.scopedBy = { [col]: value, [col2]: value2 }
                return {
                  select: () => ({
                    single: async () => {
                      const row = rows.find((r) => r.id === value && r.household_id === value2)
                      if (!row) return { data: null, error: { message: 'Row not found', code: 'PGRST116' } }
                      Object.assign(row, patch as Partial<Row>)
                      return { data: { ...row }, error: null }
                    },
                  }),
                }
              },
            }
          }
          throw new Error(`unexpected eq column ${col}`)
        },
      }
    },
  }
  return { from: vi.fn(() => chain) }
}

const BASE_BUDGET: Row = {
  id: 'budget-fixed-id',
  household_id: 'house-1',
  category: 'groceries',
  planned_sen: 30000,
  period_start: '2026-12-01',
  period_end: '2026-12-31',
  note: null,
}

function command(overrides: Partial<Parameters<typeof updateBudget>[0]> = {}) {
  return {
    householdId: 'house-1',
    budgetId: 'budget-fixed-id',
    category: 'groceries' as const,
    plannedSen: 40000,
    periodStart: '2026-12-01',
    periodEnd: '2026-12-31',
    note: 'raised for the holidays',
    ...overrides,
  }
}

beforeEach(() => {
  financeClientMock.clients.length = 0
})

describe('updateBudget service (budget edit regression)', () => {
  it('updates the EXISTING row and preserves the budget ID', async () => {
    const rows = [{ ...BASE_BUDGET }]
    const recorded: { updatedWith?: unknown; scopedBy?: Record<string, string> } = {}
    financeClientMock.clients.push(makeClient(rows, recorded) as never)

    const result = await updateBudget(command({ plannedSen: 40000, note: 'raised for the holidays' }))

    expect('error' in result).toBe(false)
    if ('error' in result) return
    // The returned budget carries the SAME id — proof it was updated in place.
    expect(result.budget.id).toBe('budget-fixed-id')
    expect(result.budget.plannedSen).toBe(40000)
    expect(result.budget.note).toBe('raised for the holidays')
    // The in-memory table still has exactly ONE row — no duplicate was created.
    expect(rows).toHaveLength(1)
  })

  it('updates amount, category and period fields together', async () => {
    const rows = [{ ...BASE_BUDGET }]
    const recorded: { updatedWith?: unknown; scopedBy?: Record<string, string> } = {}
    financeClientMock.clients.push(makeClient(rows, recorded) as never)

    const result = await updateBudget(
      command({ category: 'utility:electricity', plannedSen: 15000, periodStart: '2026-11-01', periodEnd: '2026-11-30' }),
    )
    expect('error' in result).toBe(false)
    if ('error' in result) return
    expect(result.budget.category).toBe('utility:electricity')
    expect(result.budget.plannedSen).toBe(15000)
    expect(result.budget.periodStart).toBe('2026-11-01')
    expect(result.budget.periodEnd).toBe('2026-11-30')
    expect(result.budget.id).toBe('budget-fixed-id')
  })

  it('scopes the update to the household — another household cannot be touched', async () => {
    const rows = [{ ...BASE_BUDGET, household_id: 'house-OTHER' }]
    const recorded: { updatedWith?: unknown; scopedBy?: Record<string, string> } = {}
    financeClientMock.clients.push(makeClient(rows, recorded) as never)

    const result = await updateBudget(command({ householdId: 'house-1' }))
    // The where-clause matched on id + household_id; the row in house-OTHER
    // does not satisfy it → no data returned → classified error, no mutation.
    expect('error' in result).toBe(true)
    expect(rows[0]!.planned_sen).toBe(30000) // unchanged
    expect(recorded.scopedBy).toEqual({ id: 'budget-fixed-id', household_id: 'house-1' })
  })

  it('a failing update surfaces a classified service error (useful UI error)', async () => {
    financeClientMock.clients.push({
      from: () => {
        throw new Error('connection reset')
      },
    } as never)
    const result = await updateBudget(command())
    expect('error' in result).toBe(true)
    if ('error' in result) expect(result.error.message).toBeTruthy()
  })
})
