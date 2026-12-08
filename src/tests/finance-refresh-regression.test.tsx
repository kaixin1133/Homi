import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
const mocks = vi.hoisted(() => ({ expenses: vi.fn(), payments: vi.fn(), bills: vi.fn(), budgets: vi.fn() }))
vi.mock('../features/finance/financeContext', () => ({
  identityToken: (u: string, h: string) => `${u}:${h}`,
  useFinanceReadiness: () => ({ isReady: true, reason: 'ready', userId: 'user', activeHouseholdId: 'house', activeHouseholdName: 'House', members: [] }),
}))
vi.mock('../features/finance/services/expenseService', () => ({ listExpenses: mocks.expenses }))
vi.mock('../features/finance/services/paymentService', () => ({ listPayments: mocks.payments }))
vi.mock('../features/finance/services/billBudgetService', () => ({ listUtilityBills: mocks.bills, listBudgets: mocks.budgets }))
vi.mock('../features/finance/ExpenseSection', () => ({ ExpenseSection: ({ onDataChanged }: { onDataChanged: () => void }) => <><button>Add expense</button><button onClick={onDataChanged}>Finish successful mutation</button></> }))
vi.mock('../features/finance/BillSection', () => ({ BillSection: () => null }))
import { FinancePage } from '../features/finance/FinancePage'
beforeEach(() => {
  vi.clearAllMocks()
  mocks.payments.mockResolvedValue({ payments: [] })
  mocks.bills.mockResolvedValue({ bills: [] })
  mocks.budgets.mockResolvedValue({ budgets: [] })
})
describe('Independent audit: Finance production reload contracts', () => {
  it('Retry must actually repeat the failed service request', async () => {
    mocks.expenses.mockResolvedValue({ error: { code: 'NETWORK_ERROR', message: 'Read failed' } })
    render(<MemoryRouter><FinancePage /></MemoryRouter>)
    fireEvent.click(await screen.findByRole('button', { name: 'Retry this Finance load' }))
    await waitFor(() => expect(mocks.expenses).toHaveBeenCalledTimes(2))
  })
  it('successful mutation follow-up must reload persisted records', async () => {
    mocks.expenses.mockResolvedValue({ expenses: [{ id: 'expense', totalSen: 100, allocations: [] }] })
    render(<MemoryRouter><FinancePage /></MemoryRouter>)
    fireEvent.click(await screen.findByRole('button', { name: 'Finish successful mutation' }))
    await waitFor(() => expect(mocks.expenses).toHaveBeenCalledTimes(2))
  })
  it('an empty household must have a create action', async () => {
    mocks.expenses.mockResolvedValue({ expenses: [] })
    render(<MemoryRouter><FinancePage /></MemoryRouter>)
    await screen.findByText('Nothing here yet')
    expect(screen.queryByRole('button', { name: /add.*expense|create.*expense/i })).toBeInTheDocument()
  })
})
