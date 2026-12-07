import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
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
vi.mock('../features/finance/services/expenseService', () => ({ listExpenses: listExpensesMock }))
vi.mock('../features/finance/services/paymentService', () => ({ listPayments: listPaymentsMock }))
vi.mock('../features/finance/services/billBudgetService', () => ({ listUtilityBills: listUtilityBillsMock }))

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
  const { FinancePage } = await import('../features/finance/FinancePage')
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
    await renderFinancePage()
    // Empty household: the ready path renders the empty state (the summary
    // cards appear once records exist — covered by the later render tests).
    expect(await screen.findByText('Nothing here yet', {}, { timeout: 3000 })).toBeInTheDocument()
    expect(listExpensesMock).toHaveBeenCalledWith('house-1')
    expect(listPaymentsMock).toHaveBeenCalledWith('house-1')
    expect(listUtilityBillsMock).toHaveBeenCalledWith('house-1')
  })

  it('shows the empty state when the household has no finance records', async () => {
    setReady()
    listExpensesMock.mockResolvedValue({ expenses: [] })
    listPaymentsMock.mockResolvedValue({ payments: [] })
    listUtilityBillsMock.mockResolvedValue({ bills: [] })
    await renderFinancePage()
    expect(await screen.findByText('Nothing here yet')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Add expense' }).length).toBeGreaterThan(0)
  })

  it('renders service errors and never falls back to demo data', async () => {
    setReady()
    listExpensesMock.mockResolvedValue({ error: { code: 'NETWORK_ERROR', message: 'Could not reach the server.' } })
    listPaymentsMock.mockResolvedValue({ payments: [] })
    listUtilityBillsMock.mockResolvedValue({ bills: [] })
    await renderFinancePage()
    expect(await screen.findByText('Finance data could not load')).toBeInTheDocument()
    expect(screen.queryByText('Demo')).not.toBeInTheDocument()
  })

  it('reloads data on a ready household switch using the same mounted page', async () => {
    setReady()
    listExpensesMock.mockResolvedValue({ expenses: [] })
    listPaymentsMock.mockResolvedValue({ payments: [] })
    listUtilityBillsMock.mockResolvedValue({ bills: [] })
    const { FinancePage } = await import('../features/finance/FinancePage')
    const view = render(<MemoryRouter><FinancePage /></MemoryRouter>)
    expect(await screen.findByText('Nothing here yet')).toBeInTheDocument()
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
  })

  it('clears state on account switch (unauthenticated after being ready)', async () => {
    setReady()
    listExpensesMock.mockResolvedValue({ expenses: [] })
    listPaymentsMock.mockResolvedValue({ payments: [] })
    listUtilityBillsMock.mockResolvedValue({ bills: [] })
    const view = await renderFinancePage()
    await screen.findByText('Nothing here yet')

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
  })

  it('preserves FinanceServiceFailure codes and maps unknown errors safely', () => {
    expect(classifyFinanceError(new FinanceServiceFailure('CONFIG_MISSING', 'no config')).code).toBe('CONFIG_MISSING')
    const unknown = classifyFinanceError(new Error('something unexpected'))
    expect(unknown.code).toBe('UNKNOWN')
    expect(unknown.message).not.toContain('something unexpected')
  })
})
