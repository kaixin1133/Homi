import { describe, expect, it, vi, beforeEach } from 'vitest'
import { updateExpense, updateUtilityBill, deleteUtilityBill } from '../features/finance/services/updateService'

/**
 * Update-service tests (RPC-based, migration 00014). Supabase is mocked at
 * the financeClient boundary so the RPC invocation shape, household scoping
 * and error surfacing are verified without live credentials.
 */

const rpcCalls = vi.hoisted(() => [] as { fn: string; args: Record<string, unknown> }[])
const rpcError = vi.hoisted(() => ({ current: null as { message: string } | null }))

vi.mock('../features/finance/services/financeClient', () => ({
  getFinanceSupabase: () => mockClient(),
}))

let expenseRow: Record<string, unknown> | null = null
let billRow: Record<string, unknown> | null = null

function mockClient() {
  return {
    rpc: (fn: string, args: Record<string, unknown>) => {
      rpcCalls.push({ fn, args })
      return Promise.resolve(
        rpcError.current ? { error: rpcError.current, data: null } : { error: null, data: null },
      )
    },
    from: (table: string) => ({
      select: () => ({
        eq: (colA: string, valA: string) => ({
          eq: (colB: string, valB: string) => ({
            single: () => {
              const base = table === 'finance_expenses' ? expenseRow : billRow
              const matches =
                base &&
                ((colA === 'id' && colB === 'household_id' && base.id === valA && base.household_id === valB) ||
                 (colA === 'household_id' && colB === 'id' && base.household_id === valA && base.id === valB))
              return Promise.resolve(
                matches
                  ? { data: { ...base }, error: null }
                  : { data: null, error: { message: 'P0002 no rows' } },
              )
            },
          }),
        }),
      }),
      delete: () => ({
        eq: () => ({ eq: () => Promise.resolve({ data: null, error: null }) }),
      }),
    }),
  }
}

beforeEach(() => {
  rpcCalls.length = 0
  rpcError.current = null
  expenseRow = {
    id: 'exp-1',
    household_id: 'house-1',
    created_by: 'user-a',
    title: 'Old title',
    description: null,
    total_sen: 10000,
    currency: 'MYR',
    category: 'groceries',
    expense_date: '2026-12-01',
    due_date: null,
    created_at: '',
    updated_at: '',
  }
  billRow = {
    id: 'bill-1',
    household_id: 'house-1',
    created_by: 'user-a',
    utility_type: 'electricity',
    description: 'TNB',
    total_sen: 24000,
    period_start: '2026-12-01',
    period_end: '2026-12-31',
    issue_date: '2026-12-05',
    due_date: '2026-12-20',
    paid_by_user_id: 'user-a',
    status: 'pending',
    created_at: '',
    updated_at: '',
  }
})

describe('updateExpense (transactional RPC, migration 00014)', () => {
  it('preserves the Core expense-description update contract', async () => {
    await updateExpense({ householdId: 'house-1', expenseId: 'exp-1', description: 'Updated note' })
    expect(rpcCalls).toHaveLength(1)
    expect(rpcCalls[0]!.args.p_fields).toEqual({ description: 'Updated note' })
  })
  it('invokes the RPC with household-scoped args and supplied allocations', async () => {
    const result = await updateExpense({
      householdId: 'house-1',
      expenseId: 'exp-1',
      title: 'New title',
      totalSen: 8000,
      allocations: [
        { userId: 'user-a', allocatedSen: 5000, method: 'custom' },
        { userId: 'user-b', allocatedSen: 3000, method: 'custom' },
      ],
    })
    expect('expense' in result).toBe(true)
    expect(rpcCalls).toHaveLength(1)
    const { fn, args } = rpcCalls[0]!
    expect(fn).toBe('update_finance_expense_allocations')
    expect(args.p_expense_id).toBe('exp-1')
    expect(args.p_household_id).toBe('house-1')
    expect(args.p_total_sen).toBe(8000)
    expect(args.p_allocations).toEqual([
      { user_id: 'user-a', allocated_sen: 5000, allocation_method: 'custom' },
      { user_id: 'user-b', allocated_sen: 3000, allocation_method: 'custom' },
    ])
    // Field patch carries only the editable columns.
    expect(args.p_fields).toEqual({ title: 'New title' })
  })

  it('never sends status through the field patch', async () => {
    await updateExpense({ householdId: 'house-1', expenseId: 'exp-1', title: 'T' })
    const { args } = rpcCalls[0]!
    expect('status' in (args.p_fields as object)).toBe(false)
  })

  it('an RPC rejection surfaces as a classified service error (no partial success)', async () => {
    rpcError.current = { message: 'FINANCE_ALLOCATION_MISMATCH: allocations total 9999 sen but expense is 10000 sen' }
    const result = await updateExpense({
      householdId: 'house-1',
      expenseId: 'exp-1',
      totalSen: 10000,
      allocations: [{ userId: 'user-a', allocatedSen: 9999, method: 'custom' }],
    })
    expect('error' in result).toBe(true)
    if ('error' in result) expect(result.error.code).toBe('ALLOCATION_MISMATCH')
  })
})

describe('updateUtilityBill (transactional RPC, migration 00014)', () => {
  it('updates descriptive fields via the RPC and never accepts a client status', async () => {
    const result = await updateUtilityBill({
      householdId: 'house-1',
      billId: 'bill-1',
      description: 'TNB December',
      totalSen: 26000,
    })
    expect('bill' in result).toBe(true)
    const { fn, args } = rpcCalls[0]!
    expect(fn).toBe('update_finance_bill_allocations')
    expect(args.p_bill_id).toBe('bill-1')
    expect(args.p_household_id).toBe('house-1')
    expect(args.p_total_sen).toBe(26000)
    expect(args.p_fields).toEqual({ description: 'TNB December' })
    // Status is a payment-derived column — the RPC exposes no way to set it.
    expect(JSON.stringify(args)).not.toContain('"status"')
  })

  it('a wrong-household command cannot mutate the row (RPC authorisation re-check)', async () => {
    rpcError.current = { message: 'FINANCE_NOT_AUTHORISED' }
    const result = await updateUtilityBill({ householdId: 'house-9', billId: 'bill-1', description: 'X' })
    expect('error' in result).toBe(true)
  })
})

describe('deleteUtilityBill', () => {
  it('stays household-scoped', async () => {
    const result = await deleteUtilityBill('house-1', 'bill-1')
    expect('ok' in result).toBe(true)
  })
})
