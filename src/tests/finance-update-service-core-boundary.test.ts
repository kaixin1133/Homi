import { beforeEach, describe, expect, it, vi } from 'vitest'
import { updateExpense, updateUtilityBill, deleteUtilityBill } from '../features/finance/services/updateService'
import { classifyFinanceError } from '../features/finance/serviceErrors'

const rpcMock = vi.hoisted(() => vi.fn())
const fromMock = vi.hoisted(() => vi.fn())

vi.mock('../features/finance/services/financeClient', () => ({
  getFinanceSupabase: () => ({ rpc: rpcMock, from: fromMock }),
}))

const expenseRow = {
  id: 'exp-1',
  household_id: 'house-1',
  created_by: 'user-a',
  paid_by_user_id: 'user-b',
  title: 'Updated title',
  description: null,
  total_sen: 10000,
  currency: 'MYR',
  category: 'groceries',
  expense_date: '2026-12-01',
  due_date: null,
  created_at: '',
  updated_at: '',
}
const billRow = {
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

function queryFor(table: string) {
  const result = { data: table === 'finance_expenses' ? expenseRow : billRow, error: null }
  const builder: Record<string, unknown> = {}
  builder.select = () => builder
  builder.eq = () => builder
  builder.single = async () => result
  builder.delete = () => builder
  builder.then = (resolve: (value: unknown) => void, reject?: (reason: unknown) => void) =>
    Promise.resolve({ error: null }).then(resolve, reject)
  return builder
}

beforeEach(() => {
  rpcMock.mockReset()
  fromMock.mockReset()
  rpcMock.mockResolvedValue({ data: 'row-1', error: null })
  fromMock.mockImplementation((table: string) => queryFor(table))
})

describe('transactional Finance update services', () => {
  it('updates an expense and replaces allocations in one RPC', async () => {
    const result = await updateExpense({
      householdId: 'house-1',
      expenseId: 'exp-1',
      title: 'Updated title',
      totalSen: 10000,
      allocations: [
        { userId: 'user-a', allocatedSen: 6000, method: 'custom' },
        { userId: 'user-b', allocatedSen: 4000, method: 'custom' },
      ],
    })

    expect('expense' in result && result.expense.id).toBe('exp-1')
    expect('expense' in result && result.expense.paidByUserId).toBe('user-b')
    expect(rpcMock).toHaveBeenCalledWith('update_finance_expense_allocations', {
      p_expense_id: 'exp-1',
      p_household_id: 'house-1',
      p_total_sen: 10000,
      p_fields: { title: 'Updated title' },
      p_allocations: [
        { user_id: 'user-a', allocated_sen: 6000, allocation_method: 'custom' },
        { user_id: 'user-b', allocated_sen: 4000, allocation_method: 'custom' },
      ],
    })
  })

  it('updates a utility bill and allocations in one RPC', async () => {
    const result = await updateUtilityBill({
      householdId: 'house-1',
      billId: 'bill-1',
      description: 'TNB December',
      totalSen: 24000,
      allocations: [
        { userId: 'user-a', allocatedSen: 13000, method: 'equal' },
        { userId: 'user-b', allocatedSen: 11000, method: 'equal' },
      ],
    })

    expect('bill' in result && result.bill.id).toBe('bill-1')
    expect(rpcMock).toHaveBeenCalledWith('update_finance_bill_allocations', {
      p_bill_id: 'bill-1',
      p_household_id: 'house-1',
      p_total_sen: 24000,
      p_fields: { description: 'TNB December' },
      p_allocations: [
        { user_id: 'user-a', allocated_sen: 13000, allocation_method: 'equal' },
        { user_id: 'user-b', allocated_sen: 11000, allocation_method: 'equal' },
      ],
    })
  })

  it('rejects and surfaces an RPC reconciliation failure', async () => {
    rpcMock.mockResolvedValueOnce({ data: null, error: { message: 'FINANCE_ALLOCATION_MISMATCH: mismatch' } })
    const result = await updateExpense({
      householdId: 'house-1',
      expenseId: 'exp-1',
      totalSen: 10000,
      allocations: [{ userId: 'user-a', allocatedSen: 9999, method: 'custom' }],
    })
    expect('error' in result && result.error.code).toBe('ALLOCATION_MISMATCH')
  })

  it('deletes a utility bill with both identity filters', async () => {
    const result = await deleteUtilityBill('house-1', 'bill-1')
    expect('ok' in result).toBe(true)
    expect(fromMock).toHaveBeenCalledWith('finance_utility_bills')
  })

  it('classifies Supabase errors as stable service errors', () => {
    expect(classifyFinanceError({ message: 'P0002 no rows' }).code).toBe('OBLIGATION_NOT_FOUND')
    expect(classifyFinanceError({ message: 'FINANCE_NOT_AUTHORISED: nope' }).code).toBe('NOT_AUTHORISED')
  })
})
