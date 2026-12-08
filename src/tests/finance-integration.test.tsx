import { describe, expect, it, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { FinancePage } from '../features/finance/FinancePage'
import { classifyFinanceError, FinanceServiceFailure } from '../features/finance/serviceErrors'
import { identityToken, toFinanceMember, participantIdsFromMembers } from '../features/finance/financeContext'
import type { SharedHouseholdMember } from '../types/database'

// ---- Core context mocks (shared providers are not re-implemented; the
// ---- Finance adapter is tested against their CONTRACTED shapes).

const authState = vi.hoisted(() => ({
  currentUser: null as { id: string; email: string | null; emailConfirmed: boolean } | null,
  authLoading: false,
  configMissing: false,
}))

const householdState = vi.hoisted(() => ({
  status: 'loading' as
    | 'auth-loading' | 'unauthenticated' | 'loading' | 'error' | 'empty'
    | 'household-loading' | 'ready' | 'invalidated',
  activeHouseholdId: null as string | null,
  activeHousehold: null as { id: string; name: string } | null,
  currentMembership: null as { membershipId: string; householdId: string; userId: string; role: string; joinedAt: string; household: { id: string; name: string } } | null,
  members: null as { membershipId: string; userId: string; householdId: string; fullName: string; avatarUrl: string | null; role: string; joinedAt: string }[] | null,
  role: null as string | null,
  error: null as { code: string; message: string } | null,
}))

vi.mock('../auth', () => ({
  useAuth: () => authState,
}))
vi.mock('../household', () => ({
  useActiveHousehold: () => householdState,
}))

// Supabase client mock for service-layer calls
const listExpensesMock = vi.hoisted(() => vi.fn())
const listPaymentsMock = vi.hoisted(() => vi.fn())
const listUtilityBillsMock = vi.hoisted(() => vi.fn())
const listBudgetsMock = vi.hoisted(() => vi.fn())
const recordPaymentMock = vi.hoisted(() => vi.fn())
vi.mock('../features/finance/services/expenseService', () => ({ listExpenses: listExpensesMock }))
vi.mock('../features/finance/services/paymentService', () => ({ listPayments: listPaymentsMock, recordPayment: recordPaymentMock }))
vi.mock('../features/finance/services/billBudgetService', () => ({ listUtilityBills: listUtilityBillsMock, listBudgets: listBudgetsMock }))

const member: SharedHouseholdMember = {
  membershipId: 'mem-1',
  userId: 'user-amy',
  householdId: 'house-1',
  fullName: 'Amy',
  avatarUrl: null,
  role: 'owner',
  joinedAt: '2026-01-01',
}

function setReady() {
  authState.currentUser = { id: 'user-amy', email: 'amy@example.edu', emailConfirmed: true }
  authState.authLoading = false
  authState.configMissing = false
  householdState.status = 'ready'
  householdState.activeHouseholdId = 'house-1'
  householdState.activeHousehold = { id: 'house-1', name: 'Test household' }
  householdState.currentMembership = { membershipId: 'mem-1', householdId: 'house-1', userId: 'user-amy', role: 'owner', joinedAt: '2026-01-01', household: { id: 'house-1', name: 'Test household' } }
  householdState.members = [member]
  householdState.role = 'owner'
  householdState.error = null
}

beforeEach(() => {
  vi.clearAllMocks()
  authState.currentUser = null
  authState.authLoading = false
  authState.configMissing = false
  householdState.status = 'loading'
  householdState.activeHouseholdId = null
  householdState.activeHousehold = null
  householdState.currentMembership = null
  householdState.members = null
  householdState.role = null
  householdState.error = null
})

async function renderFinancePage() {
  return render(<MemoryRouter><FinancePage /></MemoryRouter>)
}

describe('FinancePage readiness gating (Phase A)', () => {
  it('shows the configuration-missing state and never loads data', async () => {
    authState.configMissing = true
    await renderFinancePage()
    expect(screen.getByText('Configuration needed')).toBeInTheDocument()
    expect(listExpensesMock).not.toHaveBeenCalled()
  })

  it('shows the unauthenticated state and never loads data', async () => {
    householdState.status = 'unauthenticated'
    await renderFinancePage()
    expect(screen.getByText('Sign in required')).toBeInTheDocument()
    expect(listExpensesMock).not.toHaveBeenCalled()
  })

  it('shows the empty-household state', async () => {
    authState.currentUser = { id: 'user-amy', email: null, emailConfirmed: true }
    householdState.status = 'empty'
    await renderFinancePage()
    expect(screen.getByText('No household yet')).toBeInTheDocument()
    expect(listExpensesMock).not.toHaveBeenCalled()
  })

  it('shows the household error state with the shared error message', async () => {
    authState.currentUser = { id: 'user-amy', email: null, emailConfirmed: true }
    householdState.status = 'error'
    householdState.error = { code: 'HOUSEHOLD_LOAD_FAILED', message: 'Membership lookup failed.' }
    await renderFinancePage()
    expect(screen.getByText('Household data could not load')).toBeInTheDocument()
    expect(screen.getByText(/Membership lookup failed/)).toBeInTheDocument()
  })

  it('loads data only when status=ready and maps household members', async () => {
    setReady()
    listExpensesMock.mockResolvedValue({ expenses: [] })
    listPaymentsMock.mockResolvedValue({ payments: [] })
    listUtilityBillsMock.mockResolvedValue({ bills: [] })
    listBudgetsMock.mockResolvedValue({ budgets: [] })
    await renderFinancePage()
    // Empty household: the ready path renders the empty state (the summary
    // cards appear once records exist — covered by the later render tests).
    expect((await screen.findAllByText('Nothing here yet', {}, { timeout: 3000 })).length).toBeGreaterThan(0)
    expect(listExpensesMock).toHaveBeenCalledWith('house-1')
    expect(listPaymentsMock).toHaveBeenCalledWith('house-1')
    expect(listUtilityBillsMock).toHaveBeenCalledWith('house-1')
  })

  it('renders Finance sections when the baseline-compatible bill result loads', async () => {
    setReady()
    listExpensesMock.mockResolvedValue({ expenses: [] })
    listPaymentsMock.mockResolvedValue({ payments: [] })
    listBudgetsMock.mockResolvedValue({ budgets: [] })
    listUtilityBillsMock.mockResolvedValue({ bills: [{
      id: 'bill-baseline', householdId: 'house-1', createdBy: 'user-amy', utilityType: 'electricity',
      description: 'Baseline power bill', totalSen: 12000, periodStart: '2026-12-01', periodEnd: '2026-12-31',
      issueDate: '2026-12-31', dueDate: null, paidByUserId: 'user-amy', status: 'pending', createdAt: '', updatedAt: '',
      participants: [{ userId: 'user-amy', occupancyDays: 10 }], allocations: [], allocationInputAvailable: false, allocationSharesComplete: false,
    }] })
    await renderFinancePage()
    fireEvent.click(screen.getByRole('tab', { name: 'Utility bills' }))
    expect(await screen.findByText('Baseline power bill')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'Payments' }))
    expect(await screen.findByText('Payment progress')).toBeInTheDocument()
    // The per-bill allocation-input banner was removed: incomplete allocation
    // inputs no longer produce a persistent warning across sections.
    expect(screen.queryByText(/no saved per-member amounts are available/i)).not.toBeInTheDocument()
  })

  it('shows the empty state when the household has no finance records', async () => {
    setReady()
    listExpensesMock.mockResolvedValue({ expenses: [] })
    listPaymentsMock.mockResolvedValue({ payments: [] })
    listUtilityBillsMock.mockResolvedValue({ bills: [] })
    listBudgetsMock.mockResolvedValue({ budgets: [] })
    await renderFinancePage()
    expect((await screen.findAllByText('Nothing here yet')).length).toBeGreaterThan(0)
    expect(screen.getAllByRole('button', { name: 'Add expense' }).length).toBeGreaterThan(0)
  })

  it('renders a scoped service error and keeps unrelated sections available', async () => {
    setReady()
    listExpensesMock.mockResolvedValue({ error: { code: 'NETWORK_ERROR', message: 'Could not reach the server.' } })
    listPaymentsMock.mockResolvedValue({ payments: [] })
    listUtilityBillsMock.mockResolvedValue({ bills: [{
      id: 'bill-loaded', householdId: 'house-1', createdBy: 'user-amy', utilityType: 'water',
      description: 'Loaded water bill', totalSen: 5000, periodStart: '2026-12-01', periodEnd: '2026-12-31',
      issueDate: '2026-12-31', dueDate: null, paidByUserId: 'user-amy', status: 'pending', createdAt: '', updatedAt: '',
      participants: [{ userId: 'user-amy' }], allocations: [{ userId: 'user-amy', allocatedSen: 5000, method: 'equal' }],
      allocationSharesComplete: true,
    }] })
    listBudgetsMock.mockResolvedValue({ budgets: [] })
    await renderFinancePage()
    expect(await screen.findByText('Expenses could not load')).toBeInTheDocument()
    expect(screen.queryByText('Demo')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'Utility bills' }))
    expect(await screen.findByText('Loaded water bill')).toBeInTheDocument()
  })

  it('retries failed resource requests when the user activates retry', async () => {
    setReady()
    listExpensesMock.mockResolvedValueOnce({ error: { code: 'NETWORK_ERROR', message: 'Offline.' } })
      .mockResolvedValue({ expenses: [] })
    listPaymentsMock.mockResolvedValue({ payments: [] })
    listUtilityBillsMock.mockResolvedValue({ bills: [] })
    listBudgetsMock.mockResolvedValue({ budgets: [] })
    await renderFinancePage()
    expect(await screen.findByText('Expenses could not load')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Retry this Finance load' }))
    expect((await screen.findAllByText('Nothing here yet')).length).toBeGreaterThan(0)
    expect(listExpensesMock).toHaveBeenCalledTimes(2)
  })

  it('persists a production payment through the RPC service before returning to overview', async () => {
    setReady()
    listExpensesMock.mockResolvedValue({ expenses: [{
      id: 'expense-pay', householdId: 'house-1', createdBy: 'user-amy', paidByUserId: 'user-amy',
      title: 'Shared groceries', description: null, totalSen: 10000, category: 'groceries', expenseDate: '2026-12-01',
      dueDate: null, createdAt: '', updatedAt: '', allocations: [{ id: 'a1', expenseId: 'expense-pay', userId: 'user-amy', allocatedSen: 10000, allocationMethod: 'equal' }],
    }] })
    listPaymentsMock.mockResolvedValue({ payments: [] })
    listUtilityBillsMock.mockResolvedValue({ bills: [] })
    listBudgetsMock.mockResolvedValue({ budgets: [] })
    recordPaymentMock.mockResolvedValue({ paymentId: 'payment-1' })
    await renderFinancePage()
    fireEvent.click(screen.getByRole('tab', { name: 'Payments' }))
    await screen.findByText('Who owes whom')
    fireEvent.click(screen.getAllByRole('button', { name: 'Record payment' })[0]!)
    fireEvent.change(await screen.findByLabelText('Amount (RM)'), { target: { value: '25.00' } })
    fireEvent.click(screen.getByRole('button', { name: 'Record payment' }))
    await screen.findByText('Who owes whom')
    expect(recordPaymentMock).toHaveBeenCalledTimes(1)
    expect(recordPaymentMock.mock.calls[0]![0]).toMatchObject({
      householdId: 'house-1', obligationType: 'expense', obligationId: 'expense-pay',
      payerUserId: 'user-amy', amountSen: 2500,
    })
    expect(recordPaymentMock.mock.calls[0]![0].idempotencyKey).toMatch(/^[0-9a-f-]{36}$/i)
  })

  it('keeps the payment form and entered data after a mocked RPC failure', async () => {
    setReady()
    listExpensesMock.mockResolvedValue({ expenses: [{
      id: 'expense-fail', householdId: 'house-1', createdBy: 'user-amy', paidByUserId: 'user-amy',
      title: 'Shared groceries', description: null, totalSen: 10000, category: 'groceries', expenseDate: '2026-12-01',
      dueDate: null, createdAt: '', updatedAt: '', allocations: [{ id: 'a1', expenseId: 'expense-fail', userId: 'user-amy', allocatedSen: 10000, allocationMethod: 'equal' }],
    }] })
    listPaymentsMock.mockResolvedValue({ payments: [] })
    listUtilityBillsMock.mockResolvedValue({ bills: [] })
    listBudgetsMock.mockResolvedValue({ budgets: [] })
    recordPaymentMock.mockResolvedValue({ error: { code: 'RPC_UNAVAILABLE', message: 'Payment saving needs a database update. Your payment was not confirmed saved. Contact the Homi administrator before retrying.' } })
    await renderFinancePage()
    fireEvent.click(screen.getByRole('tab', { name: 'Payments' }))
    await screen.findByText('Who owes whom')
    fireEvent.click(screen.getAllByRole('button', { name: 'Record payment' })[0]!)
    const amount = await screen.findByLabelText('Amount (RM)')
    fireEvent.change(amount, { target: { value: '25.00' } })
    fireEvent.click(screen.getByRole('button', { name: 'Record payment' }))
    expect(await screen.findByText(/Payment saving needs a database update/)).toBeInTheDocument()
    expect(screen.getByLabelText('Amount (RM)')).toHaveValue('25.00')
    expect(screen.getByRole('button', { name: 'Record payment' })).toBeInTheDocument()
    expect(recordPaymentMock).toHaveBeenCalledTimes(1)
  })

  it('shows edit and delete controls only on the signed-in payer’s payment', async () => {
    setReady()
    listExpensesMock.mockResolvedValue({ expenses: [] })
    listUtilityBillsMock.mockResolvedValue({ bills: [] })
    listBudgetsMock.mockResolvedValue({ budgets: [] })
    const payment = {
      id: 'own-payment', householdId: 'house-1', obligationType: 'expense', obligationId: 'expense-1',
      payerUserId: 'user-amy', recipientUserId: null, amountSen: 1000, paymentDate: '2026-12-07',
      method: null, note: null, createdAt: '',
    }
    listPaymentsMock.mockResolvedValue({ payments: [
      payment, { ...payment, id: 'other-payment', payerUserId: 'user-bob', amountSen: 2000 },
    ] })
    await renderFinancePage()
    fireEvent.click(screen.getByRole('tab', { name: 'Payments' }))
    fireEvent.click(await screen.findByRole('button', { name: 'View payment of RM 20.00' }))
    expect(screen.getByRole('heading', { name: 'Payment details' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    fireEvent.click(screen.getByRole('button', { name: 'View payment of RM 10.00' }))
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument()
  })

  it('reloads data on a ready household switch using the same mounted page', async () => {
    setReady()
    listExpensesMock.mockResolvedValue({ expenses: [] })
    listPaymentsMock.mockResolvedValue({ payments: [] })
    listUtilityBillsMock.mockResolvedValue({ bills: [] })
    listBudgetsMock.mockResolvedValue({ budgets: [] })
    const view = render(<MemoryRouter><FinancePage /></MemoryRouter>)
    for (const emptyState of await screen.findAllByText('Nothing here yet')) {
      expect(emptyState).toBeInTheDocument()
    }
    expect(listExpensesMock).toHaveBeenLastCalledWith('house-1')

    householdState.activeHouseholdId = 'house-2'
    householdState.activeHousehold = { id: 'house-2', name: 'Second household' }
    householdState.currentMembership = {
      ...householdState.currentMembership!,
      householdId: 'house-2',
      membershipId: 'mem-2',
    }
    view.rerender(<MemoryRouter><FinancePage /></MemoryRouter>)

    // The same mounted page must issue a fresh query for the new household.
    await waitFor(() => expect(listExpensesMock).toHaveBeenLastCalledWith('house-2'))
    expect(listPaymentsMock).toHaveBeenLastCalledWith('house-2')
    expect(listUtilityBillsMock).toHaveBeenLastCalledWith('house-2')
    expect(listBudgetsMock).toHaveBeenLastCalledWith('house-2')
  })

  it('clears state on account switch (unauthenticated after being ready)', async () => {
    setReady()
    listExpensesMock.mockResolvedValue({ expenses: [] })
    listPaymentsMock.mockResolvedValue({ payments: [] })
    listUtilityBillsMock.mockResolvedValue({ bills: [] })
    listBudgetsMock.mockResolvedValue({ budgets: [] })
    const view = await renderFinancePage()
    await screen.findAllByText('Nothing here yet')

    authState.currentUser = null
    householdState.status = 'unauthenticated'
    const { FinancePage } = await import('../features/finance/FinancePage')
    view.rerender(<MemoryRouter><FinancePage /></MemoryRouter>)
    expect(screen.getByText('Sign in required')).toBeInTheDocument()
    expect(screen.queryByText('Household spending')).not.toBeInTheDocument()
  })
})

describe('identity mapping (Phase A)', () => {
  it('maps shared members into Finance participants with both identifiers', async () => {
    const financeMember = toFinanceMember(member)
    expect(financeMember).toEqual({ userId: 'user-amy', membershipId: 'mem-1', displayName: 'Amy' })
    expect(participantIdsFromMembers([financeMember])).toEqual(['user-amy'])
  })

  it('builds distinct identity tokens per user/household for stale guards', async () => {
    expect(identityToken('u1', 'h1')).toBe('u1:h1')
    expect(identityToken('u1', 'h2')).not.toBe(identityToken('u1', 'h1'))
    expect(identityToken(null, null)).toBe('anon:none')
  })
})

describe('service error classification (Phase B)', () => {
  it('maps the Finance RPC error prefixes to stable codes', async () => {
    expect(classifyFinanceError(new Error('FINANCE_EXCEEDS_REMAINING: payment 500 sen exceeds remaining 0 sen')).code).toBe('EXCEEDS_REMAINING')
    expect(classifyFinanceError(new Error('FINANCE_NOT_AUTHORISED: caller is not a member')).code).toBe('NOT_AUTHORISED')
    expect(classifyFinanceError(new Error('FINANCE_ALLOCATION_MISMATCH: allocations total 5 sen')).code).toBe('ALLOCATION_MISMATCH')
    expect(classifyFinanceError(new Error('FINANCE_OBLIGATION_NOT_FOUND: no such obligation')).code).toBe('OBLIGATION_NOT_FOUND')
    expect(classifyFinanceError(new Error('duplicate key value violates unique constraint')).code).toBe('DUPLICATE_PAYMENT')
    expect(classifyFinanceError({ code: 'PGRST205', message: 'missing relation finance_expenses' }).message).toContain('Finance tables are not available')
    expect(classifyFinanceError({ code: 'PGRST204', message: 'missing column' }).message).toContain('schema is out of date')
    expect(classifyFinanceError({ code: 'PGRST202', message: 'no matching function' }).code).toBe('RPC_UNAVAILABLE')
    expect(classifyFinanceError({ code: '42501', message: 'permission denied' }).code).toBe('PERMISSION_DENIED')
    expect(classifyFinanceError({ message: 'Failed to fetch' }).code).toBe('NETWORK_ERROR')
  })

  it('preserves FinanceServiceFailure codes and maps unknown errors safely', () => {
    expect(classifyFinanceError(new FinanceServiceFailure('CONFIG_MISSING', 'no config')).code).toBe('CONFIG_MISSING')
    const unknown = classifyFinanceError(new Error('something unexpected'))
    expect(unknown.code).toBe('UNKNOWN')
    expect(unknown.message).not.toContain('something unexpected')
  })
})
