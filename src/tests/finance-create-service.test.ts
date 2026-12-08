import { beforeEach, describe, expect, it, vi } from 'vitest'

const rpcMock = vi.hoisted(() => vi.fn())
const fromMock = vi.hoisted(() => vi.fn())

vi.mock('../features/finance/services/financeClient', () => ({
  getFinanceSupabase: () => ({ rpc: rpcMock, from: fromMock }),
}))

import { createExpense } from '../features/finance/services/expenseService'
import { createUtilityBill } from '../features/finance/services/billBudgetService'

const expenseRow = {
  id: 'expense-1',
  household_id: 'house-1',
  created_by: 'user-a',
  paid_by_user_id: 'user-a',
  title: 'Groceries',
  description: null,
  total_sen: 10000,
  currency: 'MYR',
  category: 'groceries',
  expense_date: '2026-12-07',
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
  total_sen: 20000,
  period_start: '2026-12-01',
  period_end: '2026-12-31',
  issue_date: '2026-12-07',
  due_date: null,
  paid_by_user_id: 'user-a',
  status: 'pending',
  created_at: '',
  updated_at: '',
}

function queryFor(table: string) {
  const builder: Record<string, unknown> = {}
  builder.select = () => builder
  builder.eq = () => builder
  builder.single = async () => ({
    data: table === 'finance_expenses' ? expenseRow : billRow,
    error: null,
  })
  return builder
}

beforeEach(() => {
  rpcMock.mockReset()
  fromMock.mockReset()
  rpcMock.mockResolvedValue({ data: 'new-row-id', error: null })
  fromMock.mockImplementation((table: string) => queryFor(table))
})

describe('transactional Finance create services', () => {
  it('creates an expense and its allocations in one RPC', async () => {
    const result = await createExpense({
      householdId: 'house-1',
      createdBy: 'user-a',
      paidByUserId: 'user-a',
      title: 'Groceries',
      description: null,
      totalSen: 10000,
      category: 'groceries',
      expenseDate: '2026-12-07',
      dueDate: null,
      allocations: [
        { userId: 'user-a', allocatedSen: 6000, method: 'custom' },
        { userId: 'user-b', allocatedSen: 4000, method: 'custom' },
      ],
    })

    expect('expense' in result && result.expense.id).toBe('expense-1')
    expect(rpcMock).toHaveBeenCalledWith('create_finance_expense', {
      p_data: {
        household_id: 'house-1',
        created_by: 'user-a',
        paid_by_user_id: 'user-a',
        title: 'Groceries',
        description: null,
        total_sen: 10000,
        category: 'groceries',
        expense_date: '2026-12-07',
        due_date: null,
      },
      p_allocations: [
        { user_id: 'user-a', allocated_sen: 6000, allocation_method: 'custom' },
        { user_id: 'user-b', allocated_sen: 4000, allocation_method: 'custom' },
      ],
    })
  })

  it('creates a utility bill, participants and allocations in one RPC', async () => {
    const result = await createUtilityBill({
      householdId: 'house-1',
      createdBy: 'user-a',
      utilityType: 'electricity',
      description: 'TNB',
      totalSen: 20000,
      periodStart: '2026-12-01',
      periodEnd: '2026-12-31',
      issueDate: '2026-12-07',
      dueDate: null,
      paidByUserId: 'user-a',
      participants: [
        { userId: 'user-a', occupancyDays: 31 },
        { userId: 'user-b', occupancyDays: 31 },
      ],
      allocations: [
        { userId: 'user-a', allocatedSen: 10000, method: 'equal' },
        { userId: 'user-b', allocatedSen: 10000, method: 'equal' },
      ],
    })

    expect('bill' in result && result.bill.id).toBe('bill-1')
    expect(rpcMock).toHaveBeenCalledWith('create_finance_bill', {
      p_data: {
        household_id: 'house-1',
        created_by: 'user-a',
        utility_type: 'electricity',
        description: 'TNB',
        total_sen: 20000,
        period_start: '2026-12-01',
        period_end: '2026-12-31',
        issue_date: '2026-12-07',
        due_date: null,
        paid_by_user_id: 'user-a',
      },
      p_participants: [
        { userId: 'user-a', occupancyDays: 31 },
        { userId: 'user-b', occupancyDays: 31 },
      ],
      p_allocations: [
        { user_id: 'user-a', allocated_sen: 10000, allocation_method: 'equal' },
        { user_id: 'user-b', allocated_sen: 10000, allocation_method: 'equal' },
      ],
    })
  })

  it('does not issue a follow-up read when the atomic RPC rejects the command', async () => {
    rpcMock.mockResolvedValueOnce({ data: null, error: { message: 'FINANCE_NOT_AUTHORISED: denied' } })
    const result = await createExpense({
      householdId: 'house-1',
      createdBy: 'user-a',
      paidByUserId: 'user-a',
      title: 'Groceries',
      description: null,
      totalSen: 10000,
      category: 'groceries',
      expenseDate: '2026-12-07',
      dueDate: null,
      allocations: [{ userId: 'user-a', allocatedSen: 10000, method: 'equal' }],
    })
    expect('error' in result && result.error.code).toBe('NOT_AUTHORISED')
    expect(fromMock).not.toHaveBeenCalled()
  })
})
