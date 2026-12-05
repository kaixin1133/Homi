import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'

/**
 * MOCKED-Supabase tests: the household setup page is exercised against a
 * mock client (see auth-harness.ts). They verify form wiring, RPC usage and
 * state handling — not live household creation.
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
})

afterEach(() => {
  vi.doUnmock('../services/supabase')
  vi.restoreAllMocks()
})

describe('HouseholdSetupPage (mocked Supabase)', () => {
  it('rejects unauthenticated access', async () => {
    const router = await renderAt('/household/setup')
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
  })

  it('shows create and join options to an authenticated membership-less user', async () => {
    mock.__setUser(USER)
    await renderAt('/household/setup')
    expect(await screen.findByRole('button', { name: /create a household/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /join a household/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /log out/i })).toBeInTheDocument()
  })

  it('shows existing memberships and a continue option for members', async () => {
    mock.__setUser(USER)
    mock.__setHouseholds([{ id: 'hh-1', name: 'Rumah A' }])
    mock.__setMemberships([{ id: 'mem-1', household_id: 'hh-1', user_id: 'user-alice', role: 'owner', joined_at: '2026-12-01T00:00:00Z' }])
    await renderAt('/household/setup')
    expect((await screen.findAllByText('Rumah A')).length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: /continue to homi/i })).toBeInTheDocument()
  })

  it('shows a retry option when membership retrieval fails (never zero)', async () => {
    mock.__setUser(USER)
    // Break ONLY the household_members query; the real client returns
    // { data, error } rather than throwing.
    const realFrom = mock.from.bind(mock)
    mock.from = vi.fn((table: string) => {
      if (table !== 'household_members') return realFrom(table)
      return {
        select: vi.fn(() => ({
          eq: vi.fn(() => ({ data: null, error: { message: 'Failed to fetch' } })),
        })),
      }
    }) as never
    await renderAt('/household/setup')
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument()
    // The create/join options are hidden while the lookup is failing — a
    // failure must never be treated as zero memberships.
    expect(screen.queryByRole('button', { name: /create a household/i })).not.toBeInTheDocument()
    // Profile access remains reachable during household failure.
    expect(screen.getByRole('link', { name: /go to profile/i })).toBeInTheDocument()
  })

  it('validates the household name before calling the RPC', async () => {
    mock.__setUser(USER)
    const user = userEvent.setup()
    await renderAt('/household/setup')
    await user.click(await screen.findByRole('button', { name: /create a household/i }))
    await user.click(screen.getByRole('button', { name: /create household/i }))
    expect(await screen.findByText(/1–120 characters/i)).toBeInTheDocument()
    expect(mock.rpc).not.toHaveBeenCalled()
  })

  it('creates a household via the RPC and navigates home on success', async () => {
    mock.__setUser(USER)
    const user = userEvent.setup()
    const router = await renderAt('/household/setup')
    await user.click(await screen.findByRole('button', { name: /create a household/i }))
    await user.type(screen.getByLabelText(/household name/i), 'Rumah Damai')
    await user.click(screen.getByRole('button', { name: /create household/i }))
    await waitFor(() => expect(mock.rpc).toHaveBeenCalledWith('create_household', { p_household_name: 'Rumah Damai' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/home'))
    // The owner membership was established by the (mocked) database, and
    // memberships were re-fetched after creation.
    expect(mock.from).toHaveBeenCalledWith('household_members')
  })

  it('shows the RPC error and stays on setup when creation fails', async () => {
    mock.__setUser(USER)
    mock.rpc.mockResolvedValueOnce({ data: null, error: { message: 'PROFILE_REQUIRED' } })
    const user = userEvent.setup()
    const router = await renderAt('/household/setup')
    await user.click(await screen.findByRole('button', { name: /create a household/i }))
    await user.type(screen.getByLabelText(/household name/i), 'Rumah')
    await user.click(screen.getByRole('button', { name: /create household/i }))
    expect(await screen.findByText(/profile is not set up/i)).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/household/setup')
  })

  it('prevents duplicate create submission', async () => {
    mock.__setUser(USER)
    let resolveRpc!: (v: unknown) => void
    mock.rpc.mockImplementationOnce(() => new Promise((r) => { resolveRpc = r }) as never)
    const user = userEvent.setup()
    await renderAt('/household/setup')
    await user.click(await screen.findByRole('button', { name: /create a household/i }))
    await user.type(screen.getByLabelText(/household name/i), 'Rumah')
    const submit = screen.getByRole('button', { name: /create household/i })
    await user.click(submit)
    expect(submit).toBeDisabled()
    await user.click(submit).catch(() => undefined)
    await resolveRpc({ data: 'hh-1', error: null })
    await waitFor(() => expect(mock.rpc).toHaveBeenCalledTimes(1))
  })

  it('validates the invitation code format before the RPC', async () => {
    mock.__setUser(USER)
    const user = userEvent.setup()
    await renderAt('/household/setup')
    await user.click(await screen.findByRole('button', { name: /join a household/i }))
    await user.type(screen.getByLabelText(/invitation code/i), 'abc')
    await user.click(screen.getByRole('button', { name: /join household/i }))
    expect(await screen.findByText(/6–12 letters and digits/i)).toBeInTheDocument()
    expect(mock.rpc).not.toHaveBeenCalled()
  })

  it('joins via the RPC and navigates home on success', async () => {
    mock.__setUser(USER)
    mock.__setHouseholds([{ id: 'hh-1', name: 'Rumah A' }])
    mock.__setInvitations([{
      id: 'inv-1', household_id: 'hh-1', invitation_code: 'ABCDE234', created_by: 'user-bob',
      expires_at: new Date(Date.now() + 3600_000).toISOString(), created_at: '2026-12-01T00:00:00Z',
      used_at: null, revoked_at: null,
    }])
    const user = userEvent.setup()
    const router = await renderAt('/household/setup')
    await user.click(await screen.findByRole('button', { name: /join a household/i }))
    await user.type(screen.getByLabelText(/invitation code/i), 'abcde234')
    await user.click(screen.getByRole('button', { name: /join household/i }))
    await waitFor(() => expect(mock.rpc).toHaveBeenCalledWith('accept_household_invitation', { p_invitation_code: 'ABCDE234' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/home'))
  })

  it('shows a friendly error for an expired invitation', async () => {
    mock.__setUser(USER)
    mock.rpc.mockResolvedValueOnce({ data: null, error: { message: 'INVITATION_EXPIRED' } })
    const user = userEvent.setup()
    const router = await renderAt('/household/setup')
    await user.click(await screen.findByRole('button', { name: /join a household/i }))
    await user.type(screen.getByLabelText(/invitation code/i), 'ABCDE234')
    await user.click(screen.getByRole('button', { name: /join household/i }))
    expect(await screen.findByText(/expired/i)).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/household/setup')
  })
})

describe('logout clears household state (mocked Supabase)', () => {
  it('setup page sign-out ends the session and returns to login', async () => {
    mock.__setUser(USER)
    const user = userEvent.setup()
    const router = await renderAt('/household/setup')
    await user.click(await screen.findByRole('button', { name: /log out/i }))
    await waitFor(() => expect(mock.auth.signOut).toHaveBeenCalled())
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
    // Session cleared: the setup content is gone.
    await waitFor(() => expect(screen.queryByRole('button', { name: /create a household/i })).not.toBeInTheDocument())
  })
})
