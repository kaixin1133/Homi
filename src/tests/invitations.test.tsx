import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'

/**
 * MOCKED-Supabase tests: the Core-owned invitations page is exercised
 * against a mock client (see auth-harness.ts). They verify role gating,
 * RPC usage, refresh behaviour and copy interaction — not live data.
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

function seedOwner() {
  mock.__setUser(USER)
  mock.__setHouseholds([{ id: 'hh-1', name: 'Rumah A' }])
  mock.__setMemberships([{ id: 'mem-1', household_id: 'hh-1', user_id: 'user-alice', role: 'owner', joined_at: '2026-12-01T00:00:00Z' }])
}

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

describe('InvitationsPage (mocked Supabase)', () => {
  it('requires authentication', async () => {
    const router = await renderAt('/household/invitations')
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
  })

  it('tells ordinary members there is nothing to manage', async () => {
    mock.__setUser(USER)
    mock.__setHouseholds([{ id: 'hh-1', name: 'Rumah A' }])
    mock.__setMemberships([{ id: 'mem-1', household_id: 'hh-1', user_id: 'user-alice', role: 'member', joined_at: '2026-12-01T00:00:00Z' }])
    await renderAt('/household/invitations')
    expect(await screen.findByText(/admin or owner/i)).toBeInTheDocument()
    expect(mock.rpc).not.toHaveBeenCalled()
  })

  it('shows existing invitations for an admin', async () => {
    seedOwner()
    mock.__setInvitations([{
      id: 'inv-1', household_id: 'hh-1', invitation_code: 'ABCDE234', created_by: 'user-alice',
      expires_at: new Date(Date.now() + 3600_000).toISOString(), created_at: '2026-12-01T00:00:00Z',
      used_at: null, revoked_at: null,
    }])
    await renderAt('/household/invitations')
    expect(await screen.findByText('ABCDE234')).toBeInTheDocument()
    expect(screen.getByText('Active')).toBeInTheDocument()
  })

  it('generates an invitation via the RPC, shows the code and refreshes the list', async () => {
    seedOwner()
    const user = userEvent.setup()
    await renderAt('/household/invitations')
    await user.click(await screen.findByRole('button', { name: /generate invitation code/i }))
    await waitFor(() => expect(mock.rpc).toHaveBeenCalledWith('create_household_invitation', { p_household_id: 'hh-1' }))
    // The generated code appears in the created-code card.
    expect(await screen.findByLabelText(/generated invitation code/i)).toBeInTheDocument()
    // And in the refreshed invitation list.
    expect(await screen.findByText('Active')).toBeInTheDocument()
  })

  it('shows the RPC error when generation is denied', async () => {
    seedOwner()
    mock.rpc.mockResolvedValueOnce({ data: null, error: { message: 'NOT_AUTHORISED' } })
    const user = userEvent.setup()
    await renderAt('/household/invitations')
    await user.click(await screen.findByRole('button', { name: /generate invitation code/i }))
    expect(await screen.findByText(/not allowed/i)).toBeInTheDocument()
  })

  it('copies the code to the clipboard and reports success', async () => {
    seedOwner()
    mock.__setInvitations([{
      id: 'inv-1', household_id: 'hh-1', invitation_code: 'ABCDE234', created_by: 'user-alice',
      expires_at: new Date(Date.now() + 3600_000).toISOString(), created_at: '2026-12-01T00:00:00Z',
      used_at: null, revoked_at: null,
    }])
    const writeText = vi.fn(async () => undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    await renderAt('/household/invitations')
    // fireEvent bypasses user-event's own clipboard interception.
    fireEvent.click(await screen.findByRole('button', { name: /copy code ABCDE234/i }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('ABCDE234'))
    expect(await screen.findByText(/copied to clipboard/i)).toBeInTheDocument()
  })

  it('handles clipboard failure without crashing', async () => {
    seedOwner()
    mock.__setInvitations([{
      id: 'inv-1', household_id: 'hh-1', invitation_code: 'ABCDE234', created_by: 'user-alice',
      expires_at: new Date(Date.now() + 3600_000).toISOString(), created_at: '2026-12-01T00:00:00Z',
      used_at: null, revoked_at: null,
    }])
    const writeText = vi.fn(async () => { throw new Error('denied') })
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    await renderAt('/household/invitations')
    fireEvent.click(await screen.findByRole('button', { name: /copy code ABCDE234/i }))
    // No crash: the page still shows the code.
    expect(await screen.findByText('ABCDE234')).toBeInTheDocument()
    expect(screen.queryByText(/copied to clipboard/i)).not.toBeInTheDocument()
  })

  it('asks for confirmation before revocation', async () => {
    seedOwner()
    mock.__setInvitations([{
      id: 'inv-1', household_id: 'hh-1', invitation_code: 'ABCDE234', created_by: 'user-alice',
      expires_at: new Date(Date.now() + 3600_000).toISOString(), created_at: '2026-12-01T00:00:00Z',
      used_at: null, revoked_at: null,
    }])
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const user = userEvent.setup()
    await renderAt('/household/invitations')
    await user.click(await screen.findByRole('button', { name: /revoke/i }))
    expect(confirmSpy).toHaveBeenCalled()
    expect(mock.rpc).not.toHaveBeenCalledWith('revoke_household_invitation', expect.anything())
  })

  it('revokes through the RPC after confirmation and refreshes', async () => {
    seedOwner()
    mock.__setInvitations([{
      id: 'inv-1', household_id: 'hh-1', invitation_code: 'ABCDE234', created_by: 'user-alice',
      expires_at: new Date(Date.now() + 3600_000).toISOString(), created_at: '2026-12-01T00:00:00Z',
      used_at: null, revoked_at: null,
    }])
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const user = userEvent.setup()
    await renderAt('/household/invitations')
    await user.click(await screen.findByRole('button', { name: /revoke/i }))
    await waitFor(() => expect(mock.rpc).toHaveBeenCalledWith('revoke_household_invitation', { p_invitation_id: 'inv-1' }))
    // The refreshed list shows the revoked state.
    expect(await screen.findByText('Revoked')).toBeInTheDocument()
    // The revoke button disappears for revoked invitations.
    await waitFor(() => expect(screen.queryByRole('button', { name: /revoke/i })).not.toBeInTheDocument())
  })

  it('shows a failed revocation accurately after refresh', async () => {
    seedOwner()
    mock.__setInvitations([{
      id: 'inv-1', household_id: 'hh-1', invitation_code: 'ABCDE234', created_by: 'user-alice',
      expires_at: new Date(Date.now() + 3600_000).toISOString(), created_at: '2026-12-01T00:00:00Z',
      used_at: null, revoked_at: null,
    }])
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    mock.rpc.mockResolvedValueOnce({ data: null, error: { message: 'NOT_AUTHORISED' } })
    const user = userEvent.setup()
    await renderAt('/household/invitations')
    await user.click(await screen.findByRole('button', { name: /revoke/i }))
    // Refresh shows the true (still Active) state — no false "Revoked".
    expect(await screen.findByText('Active')).toBeInTheDocument()
  })

  it('C3 preserves revocation failure through successful list refresh and clears it on successful retry', async () => {
    seedOwner()
    mock.__setInvitations([{
      id: 'inv-1', household_id: 'hh-1', invitation_code: 'ABCDE234', created_by: 'user-alice',
      expires_at: '2099-01-01T00:00:00Z', created_at: '2026-12-01T00:00:00Z', used_at: null, revoked_at: null,
    }])
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const user = userEvent.setup()
    await renderAt('/household/invitations')
    const first = await screen.findByRole('button', { name: /^revoke$/i })
    mock.rpc.mockResolvedValueOnce({ data: null, error: { message: 'NOT_AUTHORISED' } })
    const readsBefore = mock.from.mock.calls.filter(([table]) => table === 'household_invitations').length
    await user.click(first)
    await waitFor(() => expect(mock.from.mock.calls.filter(([table]) => table === 'household_invitations')).toHaveLength(readsBefore + 1))
    await waitFor(() => expect(screen.getByRole('button', { name: /^revoke$/i })).toBeEnabled())
    expect(screen.getByText('Active')).toBeInTheDocument()
    expect(screen.queryByText('Revoked')).not.toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent(/not allowed/i)
    await user.click(screen.getByRole('button', { name: /^revoke$/i }))
    expect(await screen.findByText('Revoked')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(mock.rpc.mock.calls.filter(([fn]) => fn === 'revoke_household_invitation')).toHaveLength(2)
  })

  it('offers only households where the caller is admin/owner', async () => {
    mock.__setUser(USER)
    mock.__setHouseholds([{ id: 'hh-1', name: 'Mine' }, { id: 'hh-2', name: 'MemberOnly' }])
    mock.__setMemberships([
      { id: 'mem-1', household_id: 'hh-1', user_id: 'user-alice', role: 'admin', joined_at: '2026-12-01T00:00:00Z' },
      { id: 'mem-2', household_id: 'hh-2', user_id: 'user-alice', role: 'member', joined_at: '2026-12-01T00:00:00Z' },
    ])
    await renderAt('/household/invitations')
    const select = await screen.findByLabelText(/^Household$/)
    const options = Array.from(select.querySelectorAll('option')).map((o) => o.textContent)
    expect(options).toContain('Mine (admin)')
    expect(options).not.toContain('MemberOnly (member)')
  })
})

describe('user switching discards stale household responses (mocked Supabase)', () => {
  it('invitation data is not visible to a different user after switching', async () => {
    seedOwner()
    mock.__setInvitations([{
      id: 'inv-1', household_id: 'hh-1', invitation_code: 'ABCDE234', created_by: 'user-alice',
      expires_at: new Date(Date.now() + 3600_000).toISOString(), created_at: '2026-12-01T00:00:00Z',
      used_at: null, revoked_at: null,
    }])
    await renderAt('/household/invitations')
    expect(await screen.findByText('ABCDE234')).toBeInTheDocument()

    // A different user signs in with no admin rights: the code must vanish.
    await act(async () => {
      mock.__setUser({ id: 'user-bob', email: 'bob@example.edu', email_confirmed_at: '2026-12-01' })
      mock.__setMemberships([])
      mock.__emit('SIGNED_IN')
    })
    expect(mock.__getUser()?.id).toBe('user-bob')
    // The old code must not remain visible while the new identity is active.
    expect(screen.queryByText('ABCDE234')).not.toBeInTheDocument()
    await screen.findByRole('heading', { name: /set up your household/i })
    expect(screen.queryByText('ABCDE234')).not.toBeInTheDocument()
  })
})
