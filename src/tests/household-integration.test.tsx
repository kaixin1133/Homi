import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, act, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'

/**
 * MOCKED-Supabase INTEGRATION tests: full flows across the auth provider,
 * household provider, household services and the refactored pages. They
 * verify wiring and state transitions — not live database behaviour.
 */
import { createMockSupabase, withMockedSupabase, type MockSupabase } from './auth-harness'

let mock: MockSupabase
let AuthProvider: typeof import('../auth/AuthProvider').AuthProvider
let HouseholdProvider: typeof import('../household/HouseholdProvider').HouseholdProvider

async function renderAt(path: string) {
  const { routes } = await import('../routes/routes')
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(
    <AuthProvider>
      <HouseholdProvider>
        <RouterProvider router={router} />
      </HouseholdProvider>
    </AuthProvider>,
  )
  return router
}

const USER = { id: 'user-alice', email: 'alice@example.edu', email_confirmed_at: '2026-12-01' }

beforeEach(async () => {
  vi.resetModules()
  mock = createMockSupabase()
  await withMockedSupabase(mock)
  ;({ AuthProvider } = await import('../auth/AuthProvider'))
  ;({ HouseholdProvider } = await import('../household/HouseholdProvider'))
  window.localStorage.clear()
})

afterEach(() => {
  vi.doUnmock('../services/supabase')
  vi.restoreAllMocks()
  cleanup()
  window.localStorage.clear()
})

describe('Household setup integration through the shared provider (mocked Supabase)', () => {
  it('create: RPC succeeds, memberships refresh, new household activates, navigates home', async () => {
    mock.__setUser(USER)
    const router = await renderAt('/household/setup')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /create a household/i }))
    await user.type(screen.getByLabelText(/household name/i), 'Rumah Damai')
    await user.click(screen.getByRole('button', { name: /create household/i }))
    await waitFor(() => expect(mock.rpc).toHaveBeenCalledWith('create_household', { p_household_name: 'Rumah Damai' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/home'))
    expect(await screen.findByText(/welcome to homi./i)).toBeInTheDocument()
  })

  it('join: RPC succeeds, memberships refresh, joined household activates', async () => {
    mock.__setUser(USER)
    // A household with an invitation exists.
    mock.__setHouseholds([{ id: 'hh-1', name: 'Rumah A' }])
    mock.__setInvitations([{
      id: 'inv-1', household_id: 'hh-1', invitation_code: 'ABCDE234', created_by: 'user-bob',
      expires_at: new Date(Date.now() + 3600_000).toISOString(), created_at: '2026-12-01T00:00:00Z',
      used_at: null, revoked_at: null,
    }])
    const router = await renderAt('/household/setup')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /join a household/i }))
    await user.type(screen.getByLabelText(/invitation code/i), 'abcde234')
    await user.click(screen.getByRole('button', { name: /join household/i }))
    await waitFor(() => expect(mock.rpc).toHaveBeenCalledWith('accept_household_invitation', { p_invitation_code: 'ABCDE234' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/home'))
    expect(await screen.findByText(/welcome to homi./i)).toBeInTheDocument()
  })

  it('create succeeds but refresh fails: distinct recovery message, no retry of the mutation', async () => {
    mock.__setUser(USER)
    let membershipQueries = 0
    const realFrom = mock.from.bind(mock)
    mock.from = vi.fn((table: string) => {
      if (table !== 'household_members') return realFrom(table)
      return {
        select: vi.fn(() => ({
          eq: vi.fn(() => {
            membershipQueries += 1
            // First query (initial load) succeeds with zero; after the RPC the
            // refresh query fails.
            if (membershipQueries >= 2) return { data: null, error: { message: 'Failed to fetch' } }
            return { data: [], error: null }
          }),
        })),
      }
    }) as never
    const router = await renderAt('/household/setup')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /create a household/i }))
    await user.type(screen.getByLabelText(/household name/i), 'Rumah Damai')
    await user.click(screen.getByRole('button', { name: /create household/i }))
    await waitFor(() => expect(mock.rpc).toHaveBeenCalledWith('create_household', { p_household_name: 'Rumah Damai' }))
    // Mutation succeeded; refresh failed — distinct message, no auto-retry.
    expect(await screen.findByText(/was created, but we could not confirm/i)).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/household/setup')
    const rpcCalls = mock.rpc.mock.calls.filter((c) => c[0] === 'create_household').length
    expect(rpcCalls).toBe(1)
    // A failed refresh must not continue into switchHousehold (another query).
    expect(membershipQueries).toBe(2)
  })

  it('invitation data clears immediately when the active household changes', async () => {
    const HH1 = '11111111-1111-1111-1111-111111111111'
    const HH2 = '22222222-2222-2222-2222-222222222222'
    mock.__setUser(USER)
    mock.__setHouseholds([{ id: HH1, name: 'Rumah A' }, { id: HH2, name: 'Rumah B' }])
    mock.__setMemberships([
      { id: 'mem-1', household_id: HH1, user_id: 'user-alice', role: 'owner', joined_at: '2026-12-01T00:00:00Z' },
      { id: 'mem-2', household_id: HH2, user_id: 'user-alice', role: 'admin', joined_at: '2026-12-02T00:00:00Z' },
    ])
    mock.__setInvitations([
      { id: 'inv-1', household_id: HH1, invitation_code: 'AAAA1111', created_by: 'user-alice', expires_at: new Date(Date.now() + 3600_000).toISOString(), created_at: '2026-12-01T00:00:00Z', used_at: null, revoked_at: null },
      { id: 'inv-2', household_id: HH2, invitation_code: 'BBBB2222', created_by: 'user-alice', expires_at: new Date(Date.now() + 3600_000).toISOString(), created_at: '2026-12-01T00:00:00Z', used_at: null, revoked_at: null },
    ])
    const router = await renderAt('/household/invitations')
    // Default selection: smallest id = HH1's invitations.
    expect(await screen.findByText('AAAA1111')).toBeInTheDocument()

    // Switch household via the page's selector (shared context switch).
    const user = userEvent.setup()
    await user.selectOptions(screen.getByLabelText(/^Household$/), HH2)
    // HH1's invitation is gone; HH2's appears (never mixed).
    await waitFor(() => expect(screen.queryByText('AAAA1111')).not.toBeInTheDocument())
    expect(await screen.findByText('BBBB2222')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/household/invitations')
  })

  it('a late invitation response for a previous household is rejected', async () => {
    const HH1 = '11111111-1111-1111-1111-111111111111'
    const HH2 = '22222222-2222-2222-2222-222222222222'
    mock.__setUser(USER)
    mock.__setHouseholds([{ id: HH1, name: 'Rumah A' }, { id: HH2, name: 'Rumah B' }])
    mock.__setMemberships([
      { id: 'mem-1', household_id: HH1, user_id: 'user-alice', role: 'owner', joined_at: '2026-12-01T00:00:00Z' },
      { id: 'mem-2', household_id: HH2, user_id: 'user-alice', role: 'admin', joined_at: '2026-12-02T00:00:00Z' },
    ])
    mock.__setInvitations([
      { id: 'inv-1', household_id: HH1, invitation_code: 'AAAA1111', created_by: 'user-alice', expires_at: new Date(Date.now() + 3600_000).toISOString(), created_at: '2026-12-01T00:00:00Z', used_at: null, revoked_at: null },
      { id: 'inv-2', household_id: HH2, invitation_code: 'BBBB2222', created_by: 'user-alice', expires_at: new Date(Date.now() + 3600_000).toISOString(), created_at: '2026-12-01T00:00:00Z', used_at: null, revoked_at: null },
    ])
    // Hold the FIRST invitations fetch pending.
    let resolveFirst!: (v: { data: unknown[]; error: null }) => void
    const realFrom = mock.from.bind(mock)
    let firstInvitationCall = true
    mock.from = vi.fn((table: string) => {
      if (table !== 'household_invitations') return realFrom(table)
      return {
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            order: vi.fn(() => {
              if (firstInvitationCall) {
                firstInvitationCall = false
                return new Promise((r) => { resolveFirst = r as never })
              }
              const chain = (realFrom(table) as { select: () => { eq: (c: string, v: string) => { order: (c: string, o: unknown) => unknown } } }).select().eq('household_id', '22222222-2222-2222-2222-222222222222')
              return chain.order('created_at', { ascending: false }) as never
            }),
          })),
        })),
      }
    }) as never

    const router = await renderAt('/household/invitations')
    await waitFor(() => expect(router.state.location.pathname).toBe('/household/invitations'))
    await waitFor(() => expect(firstInvitationCall).toBe(false))

    // Switch to HH2 while HH1's invitation fetch is pending.
    const user = userEvent.setup()
    await user.selectOptions(screen.getByLabelText(/^Household$/), HH2)
    await screen.findByText('BBBB2222')

    // The late HH1 response arrives — must not populate the view.
    await act(async () => { resolveFirst({ data: [{ id: 'inv-1', household_id: '11111111-1111-1111-1111-111111111111', invitation_code: 'LATE-CODE', created_by: 'x', expires_at: '2027-01-01T00:00:00Z', created_at: '2026-12-01T00:00:00Z', used_at: null, revoked_at: null }], error: null }) })
    expect(screen.queryByText('LATE-CODE')).not.toBeInTheDocument()
    expect(screen.getByText('BBBB2222')).toBeInTheDocument()
  })
})

describe('Shared contracts sanity (no Supabase involved)', () => {
  it('exports the documented household context interface', async () => {
    const household = await import('../household')
    expect(typeof household.HouseholdProvider).toBe('function')
    expect(typeof household.useActiveHousehold).toBe('function')
    expect(typeof household.fetchMyMemberships).toBe('function')
    expect(typeof household.fetchHousehold).toBe('function')
    expect(typeof household.createHousehold).toBe('function')
    expect(typeof household.joinHouseholdByInvitation).toBe('function')
    expect(typeof household.fetchInvitations).toBe('function')
    expect(typeof household.createInvitation).toBe('function')
    expect(typeof household.revokeInvitation).toBe('function')
    expect(typeof household.fetchHouseholdMembers).toBe('function')
  })

  it('useActiveHousehold throws outside the provider (programming error)', async () => {
    const { useActiveHousehold } = await import('../household/useActiveHousehold')
    // Accessing without a provider must throw, not return undefined.
    expect(() => render(<ProbeWithoutProvider />)).toThrow(/must be used within/i)
    function ProbeWithoutProvider() {
      useActiveHousehold()
      return null
    }
  })
})
