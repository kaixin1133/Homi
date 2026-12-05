import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, act, cleanup } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'

/**
 * MOCKED-Supabase tests: the HouseholdProvider is exercised against a mock
 * client (see auth-harness.ts). They verify the state model, selection,
 * switching, refresh and isolation semantics — not live database behaviour.
 */
import { createMockSupabase, withMockedSupabase, type MockSupabase } from './auth-harness'

let mock: MockSupabase
let AuthProvider: typeof import('../auth/AuthProvider').AuthProvider
let HouseholdProvider: typeof import('../household/HouseholdProvider').HouseholdProvider
let useActiveHousehold: typeof import('../household/useActiveHousehold').useActiveHousehold

const USER_A = { id: 'user-alice', email: 'alice@example.edu', email_confirmed_at: '2026-12-01' }
const USER_B = { id: 'user-bob', email: 'bob@example.edu', email_confirmed_at: '2026-12-01' }

/** Probe component exposing the household context state. */
function Probe() {
  const h = useActiveHousehold()
  return (
    <div
      data-testid="hp"
      data-status={h.status}
      data-hid={h.activeHouseholdId ?? 'none'}
      data-hname={h.activeHousehold?.name ?? 'none'}
      data-role={h.role ?? 'none'}
      data-members={h.members?.map((m) => `${m.membershipId}:${m.userId}:${m.fullName}`).join(',') || 'none'}
      data-memcount={String(h.memberships.length)}
      data-cmem={h.currentMembership?.membershipId ?? 'none'}
      data-loading={String(h.loading)}
      data-error={h.error?.code ?? 'none'}
    />
  )
}

async function renderProviders(user: { id: string; email: string; email_confirmed_at: string } | null = USER_A) {
  mock.__setUser(user)
  const router = createMemoryRouter([{
    path: '/',
    element: <AuthProvider><HouseholdProvider><Probe /></HouseholdProvider></AuthProvider>,
  }])
  render(<RouterProvider router={router} />)
  return screen.findByTestId('hp')
}

function seedMulti() {
  mock.__setHouseholds([{ id: '11111111-1111-1111-1111-111111111111', name: 'House A' }, { id: '22222222-2222-2222-2222-222222222222', name: 'House B' }])
  mock.__setMemberships([
    { id: 'mem-a', household_id: '11111111-1111-1111-1111-111111111111', user_id: 'user-alice', role: 'owner', joined_at: '2026-12-01T00:00:00Z' },
    { id: 'mem-b', household_id: '22222222-2222-2222-2222-222222222222', user_id: 'user-alice', role: 'member', joined_at: '2026-12-02T00:00:00Z' },
  ])
  mock.__setProfiles([
    { id: 'user-alice', full_name: 'Alice', avatar_url: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' },
  ])
}

beforeEach(async () => {
  vi.resetModules()
  mock = createMockSupabase()
  await withMockedSupabase(mock)
  ;({ AuthProvider } = await import('../auth/AuthProvider'))
  ;({ HouseholdProvider } = await import('../household/HouseholdProvider'))
  ;({ useActiveHousehold } = await import('../household/useActiveHousehold'))
  window.localStorage.clear()
})

afterEach(() => {
  vi.doUnmock('../services/supabase')
  vi.restoreAllMocks()
  window.localStorage.clear()
})

describe('HouseholdProvider state model (mocked Supabase)', () => {
  it('is auth-loading while authentication bootstraps', async () => {
    let resolveGetSession!: () => void
    mock.auth.getSession.mockImplementationOnce(
      () => new Promise((r) => { resolveGetSession = () => r({ data: { session: null }, error: null }) }),
    )
    const probe = await renderProviders()
    expect(probe.dataset.status).toBe('auth-loading')
    expect(probe.dataset.loading).toBe('true')
    await resolveGetSession()
  })

  it('is unauthenticated with no household data after sign-out', async () => {
    mock.__setUser(null)
    const probe = await renderProviders(null)
    await waitFor(() => expect(probe.dataset.status).toBe('unauthenticated'))
    expect(probe.dataset.hid).toBe('none')
    expect(probe.dataset.members).toBe('none')
  })

  it('exposes a genuine empty state for zero memberships', async () => {
    const probe = await renderProviders()
    await waitFor(() => expect(probe.dataset.status).toBe('empty'))
    expect(probe.dataset.memcount).toBe('0')
    expect(probe.dataset.hid).toBe('none')
    expect(probe.dataset.loading).toBe('false')
  })

  it('activates a single membership with derived role and members', async () => {
    mock.__setHouseholds([{ id: '33333333-3333-3333-3333-333333333333', name: 'Rumah A' }])
    mock.__setMemberships([{ id: 'mem-1', household_id: '33333333-3333-3333-3333-333333333333', user_id: 'user-alice', role: 'owner', joined_at: '2026-12-01T00:00:00Z' }])
    mock.__setProfiles([
      { id: 'user-alice', full_name: 'Alice', avatar_url: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' },
      { id: 'user-carol', full_name: 'Carol', avatar_url: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' },
    ])
    mock.__setMemberships([
      { id: 'mem-1', household_id: '33333333-3333-3333-3333-333333333333', user_id: 'user-alice', role: 'owner', joined_at: '2026-12-01T00:00:00Z' },
      { id: 'mem-2', household_id: '33333333-3333-3333-3333-333333333333', user_id: 'user-carol', role: 'member', joined_at: '2026-12-01T00:00:00Z' },
    ])
    const probe = await renderProviders()
    await waitFor(() => expect(probe.dataset.status).toBe('ready'))
    expect(probe.dataset.hid).toBe('33333333-3333-3333-3333-333333333333')
    expect(probe.dataset.hname).toBe('Rumah A')
    expect(probe.dataset.role).toBe('owner')
    expect(probe.dataset.cmem).toBe('mem-1')
    // Members mapped with membershipId:userId:fullName distinction.
    expect(probe.dataset.members).toBe('mem-1:user-alice:Alice,mem-2:user-carol:Carol')
  })

  it('uses the smallest household id as the deterministic fallback for multiple memberships', async () => {
    seedMulti()
    const probe = await renderProviders()
    await waitFor(() => expect(probe.dataset.status).toBe('ready'))
    expect(probe.dataset.hid).toBe('11111111-1111-1111-1111-111111111111')
    expect(probe.dataset.memcount).toBe('2')
  })

  it('membership retrieval failure is error, never empty', async () => {
    const realFrom = mock.from.bind(mock)
    mock.from = vi.fn((table: string) => {
      if (table !== 'household_members') return realFrom(table)
      return {
        select: vi.fn(() => ({
          eq: vi.fn(() => ({ data: null, error: { message: 'Failed to fetch' } })),
        })),
      }
    }) as never
    const probe = await renderProviders()
    await waitFor(() => expect(probe.dataset.status).toBe('error'))
    expect(probe.dataset.error).toBe('NETWORK_ERROR')
    expect(probe.dataset.memcount).toBe('0')
    expect(probe.dataset.hid).toBe('none')
  })

  it('member retrieval failure yields error, not ready', async () => {
    mock.__setHouseholds([{ id: '33333333-3333-3333-3333-333333333333', name: 'Rumah A' }])
    mock.__setMemberships([{ id: 'mem-1', household_id: '33333333-3333-3333-3333-333333333333', user_id: 'user-alice', role: 'owner', joined_at: '2026-12-01T00:00:00Z' }])
    const realFrom = mock.from.bind(mock)
    let membersQueried = false
    mock.from = vi.fn((table: string) => {
      if (table === 'household_members') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn((col: string, value: string) => {
              if (col === 'user_id') return { data: mock.__getUser() ? [{ id: 'mem-1', household_id: '33333333-3333-3333-3333-333333333333', user_id: value, role: 'owner', joined_at: 'x', households: { id: '33333333-3333-3333-3333-333333333333', name: 'Rumah A' } }] : [], error: null }
              membersQueried = true
              return { data: null, error: { message: 'Failed to fetch' } }
            }),
          })),
        }
      }
      return realFrom(table)
    }) as never
    const probe = await renderProviders()
    await waitFor(() => expect(probe.dataset.status).toBe('error'))
    expect(membersQueried).toBe(true)
  })

  it('members with missing public-profile rows get a placeholder, not misattributed names', async () => {
    mock.__setHouseholds([{ id: '33333333-3333-3333-3333-333333333333', name: 'Rumah A' }])
    mock.__setMemberships([
      { id: 'mem-1', household_id: '33333333-3333-3333-3333-333333333333', user_id: 'user-alice', role: 'owner', joined_at: '2026-12-01T00:00:00Z' },
      { id: 'mem-2', household_id: '33333333-3333-3333-3333-333333333333', user_id: 'user-ghost', role: 'member', joined_at: '2026-12-01T00:00:00Z' },
    ])
    // NO profile rows at all.
    const probe = await renderProviders()
    await waitFor(() => expect(probe.dataset.status).toBe('ready'))
    expect(probe.dataset.members).toContain('mem-2:user-ghost:homi. member')
    expect(probe.dataset.members).not.toContain('Alice')
  })
})

describe('HouseholdProvider selection and preferences (mocked Supabase)', () => {
  it('honours a valid stored preference over the fallback', async () => {
    seedMulti()
    window.localStorage.setItem('homi:preferred-household:user-alice', '22222222-2222-2222-2222-222222222222')
    const probe = await renderProviders()
    await waitFor(() => expect(probe.dataset.status).toBe('ready'))
    expect(probe.dataset.hid).toBe('22222222-2222-2222-2222-222222222222')
  })

  it('ignores an invalid stored preference', async () => {
    seedMulti()
    window.localStorage.setItem('homi:preferred-household:user-alice', 'not-a-uuid')
    const probe = await renderProviders()
    await waitFor(() => expect(probe.dataset.status).toBe('ready'))
    expect(probe.dataset.hid).toBe('11111111-1111-1111-1111-111111111111')
  })

  it('ignores a stored preference the user has no membership for (another user\'s hint)', async () => {
    seedMulti()
    window.localStorage.setItem('homi:preferred-household:user-alice', '00000000-0000-0000-0000-000000000009')
    const probe = await renderProviders()
    await waitFor(() => expect(probe.dataset.status).toBe('ready'))
    expect(probe.dataset.hid).toBe('11111111-1111-1111-1111-111111111111')
  })

  it('treats unavailable localStorage as a soft failure (fallback applies)', async () => {
    seedMulti()
    vi.spyOn(window.localStorage, 'getItem').mockImplementation(() => { throw new Error('unavailable') })
    const probe = await renderProviders()
    await waitFor(() => expect(probe.dataset.status).toBe('ready'))
    expect(probe.dataset.hid).toBe('11111111-1111-1111-1111-111111111111')
    vi.restoreAllMocks()
  })
})

describe('HouseholdProvider switching and isolation (mocked Supabase)', () => {
  it('switches to an authorised household and updates members/role', async () => {
    seedMulti()
    const probe = await renderProviders()
    await waitFor(() => expect(probe.dataset.status).toBe('ready'))
    expect(probe.dataset.hid).toBe('11111111-1111-1111-1111-111111111111')

    cleanup()
    const { useActiveHousehold: useH } = await import('../household/useActiveHousehold')
    function SwitchButton() {
      const { switchHousehold } = useH()
      return <button type="button" onClick={() => void switchHousehold('22222222-2222-2222-2222-222222222222')}>switch</button>
    }
    // Re-render the tree with a switch control.
    const router = createMemoryRouter([{
      path: '/',
      element: (
        <AuthProvider>
          <HouseholdProvider>
            <Probe />
            <SwitchButton />
          </HouseholdProvider>
        </AuthProvider>
      ),
    }])
    const { unmount } = render(<RouterProvider router={router} />)
    await waitFor(() => expect(screen.getByTestId('hp').dataset.status).toBe('ready'))
    await act(async () => { screen.getByRole('button', { name: 'switch' }).click() })
    await waitFor(() => expect(screen.getByTestId('hp').dataset.hid).toBe('22222222-2222-2222-2222-222222222222'))
    expect(screen.getByTestId('hp').dataset.role).toBe('member')
    unmount()
  })

  it('rejects an unauthorised household id and changes nothing', async () => {
    seedMulti()
    const probe = await renderProviders()
    await waitFor(() => expect(probe.dataset.status).toBe('ready'))

    cleanup()
    const { useActiveHousehold: useH } = await import('../household/useActiveHousehold')
    function SwitchButton() {
      const { switchHousehold } = useH()
      return <button type="button" onClick={() => void switchHousehold('99999999-9999-9999-9999-999999999999')}>switch-bad</button>
    }
    const router = createMemoryRouter([{
      path: '/',
      element: (
        <AuthProvider>
          <HouseholdProvider>
            <Probe />
            <SwitchButton />
          </HouseholdProvider>
        </AuthProvider>
      ),
    }])
    const { unmount } = render(<RouterProvider router={router} />)
    await waitFor(() => expect(screen.getByTestId('hp').dataset.status).toBe('ready'))
    await act(async () => { screen.getByRole('button', { name: 'switch-bad' }).click() })
    // Unauthorised id rejected: active household unchanged.
    await waitFor(() => expect(screen.getByTestId('hp').dataset.hid).toBe('11111111-1111-1111-1111-111111111111'))
    unmount()
  })

  it('clears household state on sign-out (no stale member data)', async () => {
    seedMulti()
    const probe = await renderProviders()
    await waitFor(() => expect(probe.dataset.status).toBe('ready'))
    expect(probe.dataset.hid).toBe('11111111-1111-1111-1111-111111111111')

    await act(async () => { await mock.auth.signOut() })
    await waitFor(() => expect(probe.dataset.status).toBe('unauthenticated'))
    expect(probe.dataset.members).toBe('none')
    expect(probe.dataset.hid).toBe('none')
    // The stored preference for the previous user was cleared.
    expect(window.localStorage.getItem('homi:preferred-household:user-alice')).toBeNull()
  })

  it('discards a late membership response after logout (generation guard)', async () => {
    seedMulti()
    // Hold the FIRST membership query pending.
    let resolveMemberships!: (v: { data: unknown[]; error: null }) => void
    const realFrom = mock.from.bind(mock)
    let firstMembershipCall = true
    mock.from = vi.fn((table: string) => {
      if (table === 'household_members') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn((col: string, value: string) => {
              if (col === 'user_id' && firstMembershipCall) {
                firstMembershipCall = false
                return new Promise((r) => { resolveMemberships = r as never }) as never
              }
              return realFrom(table).select().eq(col, value)
            }),
          })),
        }
      }
      return realFrom(table)
    }) as never

    const probe = await renderProviders()
    await waitFor(() => expect(['auth-loading', 'loading']).toContain(probe.dataset.status))

    // User signs out while the membership query is in flight.
    await act(async () => { mock.__setUser(null); mock.__emit('SIGNED_OUT') })
    await waitFor(() => expect(probe.dataset.status).toBe('unauthenticated'))

    // The late response for the previous identity arrives — must be ignored.
    await act(async () => { resolveMemberships({ data: [], error: null }) })
    expect(probe.dataset.status).toBe('unauthenticated')
    expect(probe.dataset.members).toBe('none')
  })

  it('switches identity without leaking the previous user\'s household state', async () => {
    seedMulti()
    const probe = await renderProviders()
    await waitFor(() => expect(probe.dataset.status).toBe('ready'))
    expect(probe.dataset.hid).toBe('11111111-1111-1111-1111-111111111111')

    // Account B (no memberships) signs in.
    mock.__setUser(USER_B)
    mock.__setMemberships([])
    await act(async () => { mock.__emit('SIGNED_IN') })
    await waitFor(() => expect(probe.dataset.status).toBe('empty'))
    expect(probe.dataset.members).toBe('none')
    expect(probe.dataset.hname).toBe('none')
  })

  it('is StrictMode-safe (double mount produces one consistent ready state)', async () => {
    seedMulti()
    const { StrictMode } = await import('react')
    mock.__setUser(USER_A)
    const router = createMemoryRouter([{
      path: '/',
      element: (
        <StrictMode>
          <AuthProvider>
            <HouseholdProvider>
              <Probe />
            </HouseholdProvider>
          </AuthProvider>
        </StrictMode>
      ),
    }])
    render(<RouterProvider router={router} />)
    const probe = await screen.findByTestId('hp')
    await waitFor(() => expect(probe.dataset.status).toBe('ready'))
    expect(probe.dataset.hid).toBe('11111111-1111-1111-1111-111111111111')
  })
})

describe('HouseholdProvider refresh semantics (mocked Supabase)', () => {
  it('refreshMemberships handles membership removal by reselecting', async () => {
    seedMulti()
    const probe = await renderProviders()
    await waitFor(() => expect(probe.dataset.hid).toBe('11111111-1111-1111-1111-111111111111'))

    // Carol removes alice from 11111111-1111-1111-1111-111111111111: only 22222222-2222-2222-2222-222222222222 remains.
    mock.__setMemberships([{ id: 'mem-b', household_id: '22222222-2222-2222-2222-222222222222', user_id: 'user-alice', role: 'member', joined_at: '2026-12-02T00:00:00Z' }])

    cleanup()
    const { useActiveHousehold: useH } = await import('../household/useActiveHousehold')
    function RefreshButton() {
      const { refreshMemberships } = useH()
      return <button type="button" onClick={() => void refreshMemberships()}>refresh</button>
    }
    const router = createMemoryRouter([{
      path: '/',
      element: (
        <AuthProvider>
          <HouseholdProvider>
            <Probe />
            <RefreshButton />
          </HouseholdProvider>
        </AuthProvider>
      ),
    }])
    const { unmount } = render(<RouterProvider router={router} />)
    await waitFor(() => expect(screen.getByTestId('hp').dataset.status).toBe('ready'))
    await act(async () => { screen.getByRole('button', { name: 'refresh' }).click() })
    // 11111111-1111-1111-1111-111111111111 lost: reselect among remaining memberships.
    await waitFor(() => expect(screen.getByTestId('hp').dataset.hid).toBe('22222222-2222-2222-2222-222222222222'))
    unmount()
  })

  it('refreshMemberships reflects a role change in the fresh records', async () => {
    mock.__setHouseholds([{ id: '33333333-3333-3333-3333-333333333333', name: 'Rumah A' }])
    mock.__setMemberships([{ id: 'mem-1', household_id: '33333333-3333-3333-3333-333333333333', user_id: 'user-alice', role: 'member', joined_at: '2026-12-01T00:00:00Z' }])
    const probe = await renderProviders()
    await waitFor(() => expect(probe.dataset.role).toBe('member'))

    // Promoted to admin.
    mock.__setMemberships([{ id: 'mem-1', household_id: '33333333-3333-3333-3333-333333333333', user_id: 'user-alice', role: 'admin', joined_at: '2026-12-01T00:00:00Z' }])

    cleanup()
    const { useActiveHousehold: useH } = await import('../household/useActiveHousehold')
    function RefreshButton() {
      const { refreshMemberships } = useH()
      return <button type="button" onClick={() => void refreshMemberships()}>refresh</button>
    }
    const router = createMemoryRouter([{
      path: '/',
      element: (
        <AuthProvider>
          <HouseholdProvider>
            <Probe />
            <RefreshButton />
          </HouseholdProvider>
        </AuthProvider>
      ),
    }])
    const { unmount } = render(<RouterProvider router={router} />)
    await waitFor(() => expect(screen.getByTestId('hp').dataset.status).toBe('ready'))
    await act(async () => { screen.getByRole('button', { name: 'refresh' }).click() })
    await waitFor(() => expect(screen.getByTestId('hp').dataset.role).toBe('admin'))
    unmount()
  })
})


describe('Access-loss revalidation (Prompt 05 release review regression)', () => {
  it('membership revoked between the membership read and the member-list read yields invalidated, never a contradictory ready state', async () => {
    const HH = '44444444-4444-4444-4444-444444444444'
    mock.__setUser(USER_A)
    mock.__setHouseholds([{ id: HH, name: 'Rumah D' }])
    // Database state: alice's membership was revoked; carol remains.
    mock.__setMemberships([{ id: 'mem-x', household_id: HH, user_id: 'user-carol', role: 'owner', joined_at: '2026-12-01T00:00:00Z' }])
    // Simulate the race: the MEMBERSHIP query returns a stale snapshot that
    // still includes alice, while the MEMBER-LIST query (fresh, RLS) returns
    // the household's members WITHOUT alice.
    const realFrom = mock.from.bind(mock)
    mock.from = vi.fn((table: string) => {
      if (table !== 'household_members') return realFrom(table)
      return {
        select: vi.fn(() => ({
          eq: vi.fn((col: string) => {
            if (col === 'user_id') {
              // STALE snapshot: alice's revoked membership still present.
              return { data: [{ id: 'mem-alice', household_id: HH, user_id: 'user-alice', role: 'owner', joined_at: '2026-12-01T00:00:00Z', households: { id: HH, name: 'Rumah D' } }], error: null }
            }
            // FRESH member list (household_id query): carol only — alice
            // is gone (RLS denies her rows after revocation).
            return { data: [{ id: 'mem-x', household_id: HH, user_id: 'user-carol', role: 'owner', joined_at: '2026-12-01T00:00:00Z' }], error: null }
          }),
        })),
      }
    }) as never
    const probe = await renderProviders()
    await waitFor(() => expect(probe.dataset.status).toBe('invalidated'))
    // Never a contradictory ready state with empty members / null role.
    expect(probe.dataset.status).not.toBe('ready')
    expect(probe.dataset.hid).toBe('none')
    expect(probe.dataset.members).toBe('none')
    expect(probe.dataset.error).toBe('NOT_AUTHORISED')
  })
})
