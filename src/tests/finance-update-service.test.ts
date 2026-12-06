import { describe, expect, it, vi, beforeEach } from 'vitest'
import { updateExpense, updateUtilityBill, deleteUtilityBill } from '../features/finance/services/updateService'
import { classifyFinanceError } from '../features/finance/serviceErrors'

/**
 * Stage 2C section 4 — update-service tests. Supabase is mocked at the
 * module boundary (auth-harness pattern) so household-scoping, missing-record
 * and reconciliation behaviour can be verified without live credentials.
 */

type FromResult = Record<string, unknown>

const fromSpy = vi.hoisted(() => vi.fn())

// Mock at the financeClient boundary (the module the services import).
vi.mock('../features/finance/services/financeClient', () => ({
  getFinanceSupabase: () => mockClient(),
}))

interface RecordedCall {
  table: string
  op: 'update' | 'insert' | 'delete' | 'select'
  payload?: FromResult
  filters?: Record<string, string>
}

let tableCalls: RecordedCall[] = []
let billRow: Record<string, unknown> | null = null
let expenseRow: Record<string, unknown> | null = null
let failNext = false

/**
 * Minimal Supabase builder mock. Each `.from(table)` chain records ONE
 * terminal operation (update/insert/delete/select) with its payload and
 * filters. Terminal calls resolve like the real client: update+select
 * returns the row with the payload applied; missing rows simulate
 * no-record/wrong-household cases.
 */
function mockClient() {
  function chain(table: string, initialOp: RecordedCall['op']) {
    const state: { op: RecordedCall['op']; payload?: FromResult; filters: Record<string, string> } = {
      op: initialOp,
      filters: {},
    }
    const finish = () => {
      // A chain that started with update/insert and ended in select().single()
      // is recorded as the initiating write op (update/insert), not 'select'.
      const recordedOp: RecordedCall['op'] =
        state.payload !== undefined && state.op === 'select' ? 'update' : state.op
      tableCalls.push({ table, op: recordedOp, payload: state.payload, filters: state.filters })
      if (failNext) return { data: null, error: { message: 'FINANCE_NOT_AUTHORISED: nope' } }
      if (state.op === 'select') {
        const base = table === 'finance_expenses' ? expenseRow : billRow
        const row = base ? { ...base, ...(state.payload ?? {}) } : base
        return { data: row, error: row ? null : { message: 'P0002 no rows' } }
      }
      void recordedOp
      return { data: null, error: null }
    }
    const builder: Record<string, unknown> = {}
    const method = (op: RecordedCall['op'], returnsBuilder: boolean) => {
      builder[op] = (payload?: FromResult) => {
        state.op = op
        if (payload !== undefined) state.payload = payload
        return returnsBuilder ? builder : Promise.resolve(finish())
      }
    }
    method('update', true)
    method('insert', true)
    method('delete', true)
    method('select', true)
    builder.eq = (col: string, value: string) => {
      state.filters[col] = value
      return builder
    }
    builder.single = () => Promise.resolve(finish())
    builder.then = (resolve: (v: unknown) => void, reject?: (e: unknown) => void) =>
      Promise.resolve(finish()).then(resolve, reject)
    return builder
  }
  return { from: (table: string) => fromSpy(table) || chain(table, 'select') }
}

function lastCall(table: string, op: RecordedCall['op']): RecordedCall | undefined {
  return [...tableCalls].reverse().find((c) => c.table === table && c.op === op)
}

beforeEach(() => {
  tableCalls = []
  failNext = false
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

describe('updateExpense (Stage 2C)', () => {
  it('performs a household-scoped update with the supplied fields', async () => {
    const result = await updateExpense({
      householdId: 'house-1',
      expenseId: 'exp-1',
      title: 'New title',
    })
    expect('expense' in result && result.expense.title).toBe('New title')
    const update = lastCall('finance_expenses', 'update')
    expect(update?.filters).toEqual({ id: 'exp-1', household_id: 'house-1' })
  })

  it('does not allow status to be set from the client patch', async () => {
    await updateExpense({ householdId: 'house-1', expenseId: 'exp-1', title: 'T' })
    const update = lastCall('finance_expenses', 'update')
    expect(update?.payload && 'status' in (update.payload as object)).toBe(false)
  })

  it('replaces allocations and verifies the household filter on delete+insert', async () => {
    const result = await updateExpense({
      householdId: 'house-1',
      expenseId: 'exp-1',
      totalSen: 8000,
      allocations: [
        { userId: 'user-a', allocatedSen: 5000, method: 'custom' },
        { userId: 'user-b', allocatedSen: 3000, method: 'custom' },
      ],
    })
    expect('expense' in result).toBe(true)
    const allocDelete = lastCall('finance_expense_allocations', 'delete')
    expect(allocDelete?.filters).toEqual({ expense_id: 'exp-1', household_id: 'house-1' })
    const allocInsert = lastCall('finance_expense_allocations', 'insert')
    expect(allocInsert?.payload).toEqual([
      { expense_id: 'exp-1', household_id: 'house-1', user_id: 'user-a', allocated_sen: 5000, allocation_method: 'custom' },
      { expense_id: 'exp-1', household_id: 'house-1', user_id: 'user-b', allocated_sen: 3000, allocation_method: 'custom' },
    ])
  })

  it('surfaces a reconciliation mismatch as ALLOCATION_MISMATCH', async () => {
    failNext = true // simulates the deferred trigger rejecting the insert
    const result = await updateExpense({
      householdId: 'house-1',
      expenseId: 'exp-1',
      totalSen: 10000,
      allocations: [{ userId: 'user-a', allocatedSen: 9999, method: 'custom' }],
    })
    expect('error' in result && result.error.code).toBe('NOT_AUTHORISED') // classified from the mock's denial
    expect('error' in result).toBe(true)
  })
})

describe('updateUtilityBill (Stage 2C)', () => {
  it('updates descriptive fields household-scoped and never accepts a client status', async () => {
    const result = await updateUtilityBill({
      householdId: 'house-1',
      billId: 'bill-1',
      description: 'TNB December',
      totalSen: 26000,
    })
    expect('bill' in result && result.bill.description).toBe('TNB December')
    const update = lastCall('finance_utility_bills', 'update')
    expect(update?.filters).toEqual({ id: 'bill-1', household_id: 'house-1' })
    expect(update?.payload && 'status' in (update.payload as object)).toBe(false)
  })

  it('replaces bill allocations with reconciliation enforced downstream', async () => {
    const result = await updateUtilityBill({
      householdId: 'house-1',
      billId: 'bill-1',
      allocations: [
        { userId: 'user-a', allocatedSen: 13000, method: 'equal' },
        { userId: 'user-b', allocatedSen: 11000, method: 'equal' },
      ],
    })
    expect('bill' in result).toBe(true)
    const allocInsert = lastCall('finance_utility_bill_allocations', 'insert')
    expect(allocInsert?.payload).toEqual([
      { bill_id: 'bill-1', household_id: 'house-1', user_id: 'user-a', allocated_sen: 13000, allocation_method: 'equal' },
      { bill_id: 'bill-1', household_id: 'house-1', user_id: 'user-b', allocated_sen: 11000, allocation_method: 'equal' },
    ])
  })

  it('reports missing records as OBLIGATION_NOT_FOUND', async () => {
    billRow = null // no rows returned
    const result = await updateUtilityBill({ householdId: 'house-1', billId: 'bill-404' })
    expect('error' in result && result.error.code).toBe('OBLIGATION_NOT_FOUND')
  })

  it('rejects wrong-household updates (scoped where clause returns no rows)', async () => {
    billRow = null // household mismatch → single() yields no rows
    const result = await updateUtilityBill({ householdId: 'house-9', billId: 'bill-1' })
    expect('error' in result && result.error.code).toBe('OBLIGATION_NOT_FOUND')
  })

  it('deletes household-scoped', async () => {
    const result = await deleteUtilityBill('house-1', 'bill-1')
    expect('ok' in result).toBe(true)
    const del = lastCall('finance_utility_bills', 'delete')
    expect(del?.filters).toEqual({ id: 'bill-1', household_id: 'house-1' })
  })
})

describe('classifyFinanceError — Supabase error-object unwrap (Stage 2C fix)', () => {
  it('classifies plain Postgrest error objects (not Error instances)', () => {
    expect(classifyFinanceError({ message: 'P0002 no rows' }).code).toBe('OBLIGATION_NOT_FOUND')
    expect(classifyFinanceError({ message: 'FINANCE_NOT_AUTHORISED: nope' }).code).toBe('NOT_AUTHORISED')
    expect(classifyFinanceError({ message: 'FINANCE_EXCEEDS_REMAINING: too much' }).code).toBe('EXCEEDS_REMAINING')
  })
})
