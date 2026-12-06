import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'

/**
 * MOCKED-Supabase tests: the Core-owned household management page and
 * its member administration are exercised against a mock client whose
 * manage_household_member/transfer_ownership implementations mirror
 * migration 00007 (see auth-harness.ts). They verify RPC names and
 * arguments, role-specific UI, confirmation flows, refresh and error
 * semantics — no live membership mutations are ever executed.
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

const ALICE = { id: 'user-alice', email: 'alice@example.edu', email_confirmed_at: '2026-12-01' }
const HH = '11111111-1111-1111-1111-111111111111'

function seedHousehold(role: 'owner' | 'admin' | 'member') {
  mock.__setUser(ALICE)
  mock.__setHouseholds([{ id: HH, name: 'Rumah A' }])
  mock.__setMemberships([
    { id: 'mem-alice', household_id: HH, user_id: 'user-alice', role, joined_at: '2026-12-01T00:00:00Z' },
    { id: 'mem-bob', household_id: HH, user_id: 'user-bob', role: 'member', joined_at: '2026-12-02T00:00:00Z' },
    { id: 'mem-carol', household_id: HH, user_id: 'user-carol', role: 'admin', joined_at: '2026-12-03T00:00:00Z' },
    { id: 'mem-dave', household_id: HH, user_id: 'user-dave', role: 'owner', joined_at: '2026-12-04T00:00:00Z' },
  ])
  mock.__setProfiles([
    { id: 'user-alice', full_name: 'Alice', avatar_url: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' },
    { id: 'user-bob', full_name: 'Bob', avatar_url: null, created_at: '2026-12-02T00:00:00Z', updated_at: '2026-12-02T00:00:00Z' },
    { id: 'user-carol', full_name: 'Carol', avatar_url: null, created_at: '2026-12-03T00:00:00Z', updated_at: '2026-12-03T00:00:00Z' },
    { id: 'user-dave', full_name: 'Dave', avatar_url: null, created_at: '2026-12-04T00:00:00Z', updated_at: '2026-12-04T00:00:00Z' },
  ])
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

describe('Household management page (mocked Supabase)', () => {
  it('requires authentication and a household', async () => {
    const router = await renderAt('/household/manage')
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
  })

  it('shows the active household name, member count and role', async () => {
    seedHousehold('owner')
    await renderAt('/household/manage')
    expect(await screen.findAllByText('Rumah A')).not.toHaveLength(0)
    expect(screen.getByText('4')).toBeInTheDocument() // members
    expect(screen.getAllByText('owner').length).toBeGreaterThan(0) // role display
    expect(screen.getByText(/bob/i)).toBeInTheDocument()
    expect(screen.getByText(/carol/i)).toBeInTheDocument()
  })

  it('hides administration controls from ordinary members (self-leave only)', async () => {
    seedHousehold('member')
    await renderAt('/household/manage')
    await screen.findAllByText('Rumah A')
    expect(screen.queryByRole('button', { name: /make admin/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /remove/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /transfer ownership/i })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /leave household/i })).toBeInTheDocument()
  })

  it('offers role changes and removal to admins but not ownership transfer', async () => {
    seedHousehold('admin')
    await renderAt('/household/manage')
    await screen.findAllByText('Rumah A')
    expect(screen.queryByRole('button', { name: /transfer ownership/i })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /make admin/i })).toBeInTheDocument() // for Bob (member)
    expect(screen.getByRole('button', { name: /make member/i })).toBeInTheDocument() // for Carol (admin)
    expect(screen.getAllByRole('button', { name: /^remove$/i }).length).toBeGreaterThan(0)
  })

  it('offers ownership transfer to the owner for other members', async () => {
    seedHousehold('owner')
    await renderAt('/household/manage')
    await screen.findAllByText('Rumah A')
    expect(screen.getAllByRole('button', { name: /transfer ownership/i }).length).toBe(3) // Bob, Carol, Dave
  })

  it('blocks mid-flight cancellation of a submitted mutation (duplicate prevention)', async () => {
    seedHousehold('owner')
    let resolveRpc: (() => void) | undefined
    mock.rpc.mockImplementationOnce((fn: string) => {
      if (fn === 'manage_household_member') return new Promise((r) => { resolveRpc = () => r({ data: null, error: null }) })
      return Promise.resolve({ data: null, error: null })
    })
    const user = userEvent.setup()
    await renderAt('/household/manage')
    await screen.findAllByText('Rumah A')
    // Confirm removing Bob.
    await user.click(screen.getAllByRole('button', { name: /^remove$/i })[0])
    await user.click(await screen.findByRole('button', { name: /^remove member$/i }))
    // While in flight, the dialog cancel is inert.
    await user.click(screen.getByRole('button', { name: /cancel/i }))
    await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument())
    resolveRpc?.()
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('requires confirmation before a role change and cancels without mutation', async () => {
    seedHousehold('owner')
    const user = userEvent.setup()
    await renderAt('/household/manage')
    await screen.findAllByText('Rumah A')
    await user.click(screen.getByRole('button', { name: /make admin/i }))
    // Dialog states the affected member and the operation.
    expect(screen.getByRole('dialog')).toHaveTextContent(/bob/i)
    await user.click(screen.getByRole('button', { name: /cancel/i }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(mock.rpc).not.toHaveBeenCalled()
  })

  it('changes a role through manage_household_member with exact arguments and refreshes', async () => {
    seedHousehold('owner')
    const user = userEvent.setup()
    await renderAt('/household/manage')
    await screen.findAllByText('Rumah A')
    await user.click(screen.getByRole('button', { name: /make admin/i }))
    await user.click(await screen.findByRole('button', { name: /^change role$/i }))
    await waitFor(() =>
      expect(mock.rpc).toHaveBeenCalledWith('manage_household_member', {
        p_membership_id: 'mem-bob',
        p_role: 'admin',
        p_remove: false,
      }),
    )
    // The refreshed member list reflects the new role.
    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /make member/i }).length).toBe(2) // Bob + Carol
    })
  })

  it('shows the classified RPC error when the mutation is rejected', async () => {
    seedHousehold('owner')
    mock.rpc.mockResolvedValueOnce({ data: null, error: { message: 'LAST_OWNER' } })
    const user = userEvent.setup()
    await renderAt('/household/manage')
    await screen.findAllByText('Rumah A')
    // Attempt to remove the owner (Dave) — the last-owner row.
    const removeButtons = screen.getAllByRole('button', { name: /^remove$/i })
    // Dave is the owner; his row has no Remove button. Instead force the
    // error through a role change on an admin (Carol -> member) mocked to fail.
    await user.click(screen.getByRole('button', { name: /make member/i }))
    await user.click(await screen.findByRole('button', { name: /^change role$/i }))
    expect(await screen.findByText(/owner role cannot be changed/i)).toBeInTheDocument()
    // The dialog remains open with the error — no silent success.
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(removeButtons.length).toBeGreaterThan(0)
  })

  it('distinguishes a successful mutation followed by a failed refresh', async () => {
    seedHousehold('owner')
    // RPC succeeds; the subsequent membership re-fetch fails, sending the
    // provider to its error state. The route guard then replaces the page
    // — the observable contract is: the mutation ran EXACTLY once (no
    // automatic retry of the uncertain destructive result) and the honest
    // provider error state (never a silently "successful" UI) is shown.
    let failRefresh = false
    const realFrom = mock.from.bind(mock)
    mock.from = vi.fn((table: string) => {
      if (table !== 'household_members' || !failRefresh) return realFrom(table)
      return {
        select: vi.fn(() => ({
          eq: vi.fn(() => ({ data: null, error: { message: 'Failed to fetch' } })),
        })),
      }
    }) as never
    const rpcCalls = mock.rpc.bind(mock)
    mock.rpc = vi.fn(async (fn: string, args: Record<string, unknown>) => {
      // After the role change RPC returns, the NEXT membership fetch fails.
      if (fn === 'manage_household_member') {
        const result = await rpcCalls(fn, args)
        failRefresh = true
        return result
      }
      return rpcCalls(fn, args)
    }) as never
    const user = userEvent.setup()
    await renderAt('/household/manage')
    await screen.findAllByText('Rumah A')
    await user.click(screen.getByRole('button', { name: /make admin/i }))
    const dialog = await screen.findByRole('dialog')
    const confirmButton = Array.from(dialog.querySelectorAll('button')).find(
      (b) => b.textContent === 'Change role',
    )!
    await user.click(confirmButton)
    await waitFor(() =>
      expect(mock.rpc).toHaveBeenCalledWith('manage_household_member', expect.anything()),
    )
    // The mutation is NOT retried, and the provider's honest error state
    // replaces the management UI (no stale "everything is fine" list).
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument())
    expect(mock.rpc).toHaveBeenCalledTimes(1) // mutation not retried
  })

  it('removes a member through manage_household_member and refreshes the list', async () => {
    seedHousehold('owner')
    const user = userEvent.setup()
    await renderAt('/household/manage')
    await screen.findAllByText('Rumah A')
    await user.click(screen.getAllByRole('button', { name: /^remove$/i })[0]) // Bob's row
    await user.click(await screen.findByRole('button', { name: /^remove member$/i }))
    await waitFor(() =>
      expect(mock.rpc).toHaveBeenCalledWith('manage_household_member', {
        p_membership_id: 'mem-bob',
        p_role: null,
        p_remove: true,
      }),
    )
    await waitFor(() => expect(screen.queryByText(/^bob$/i)).not.toBeInTheDocument())
  })

  it('lets a member leave via manage_household_member self-leave', async () => {
    seedHousehold('member')
    const user = userEvent.setup()
    const router = await renderAt('/household/manage')
    await screen.findAllByText('Rumah A')
    await user.click(screen.getByRole('button', { name: /leave household/i }))
    // The dialog confirm shares the row button's label; scope to the dialog.
    const dialog = await screen.findByRole('dialog')
    const confirmButton = Array.from(dialog.querySelectorAll('button')).find(
      (b) => b.textContent === 'Leave household',
    )!
    await user.click(confirmButton)
    await waitFor(() =>
      expect(mock.rpc).toHaveBeenCalledWith('manage_household_member', {
        p_membership_id: 'mem-alice',
        p_role: null,
        p_remove: true,
      }),
    )
    // Alice no longer has any membership: the guard redirects to setup.
    await waitFor(() => expect(router.state.location.pathname).toBe('/household/setup'))
  })

  it('transfers ownership through transfer_ownership with the household and user ids', async () => {
    seedHousehold('owner')
    const user = userEvent.setup()
    await renderAt('/household/manage')
    await screen.findAllByText('Rumah A')
    const transferButtons = screen.getAllByRole('button', { name: /transfer ownership/i })
    await user.click(transferButtons[0]!) // Bob's row
    // The dialog confirm shares the row button's label; disambiguate by
    // scoping the query to the open dialog.
    const dialog = await screen.findByRole('dialog')
    const confirmButton = Array.from(dialog.querySelectorAll('button')).find(
      (b) => b.textContent === 'Transfer ownership',
    )!
    await user.click(confirmButton)
    await waitFor(() =>
      expect(mock.rpc).toHaveBeenCalledWith('transfer_ownership', {
        p_household_id: HH,
        p_new_owner_user_id: 'user-bob',
      }),
    )
    // After the refresh, Alice is an admin and can no longer transfer.
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /transfer ownership/i })).not.toBeInTheDocument()
    })
  })

  it('shows the invitation management link only to admins/owners', async () => {
    seedHousehold('member')
    await renderAt('/household/manage')
    await screen.findAllByText('Rumah A')
    expect(screen.queryByRole('link', { name: /manage invitations/i })).not.toBeInTheDocument()
  })

  it('links admins to invitation management and everyone to setup', async () => {
    seedHousehold('admin')
    await renderAt('/household/manage')
    await screen.findAllByText('Rumah A')
    expect(screen.getByRole('link', { name: /manage invitations/i })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /create or join another household/i })).toBeInTheDocument()
  })
})
