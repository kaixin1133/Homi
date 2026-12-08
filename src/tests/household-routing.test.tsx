import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'

/**
 * MOCKED-Supabase tests: membership-aware routing through the shared
 * HouseholdProvider and HouseholdRequiredRoute. Unauthenticated redirects,
 * empty states, failure states, and household-dependent access.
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
const HH = '11111111-1111-1111-1111-111111111111'

function seedMembership(role: 'owner' | 'admin' | 'member' = 'owner') {
  mock.__setUser(USER)
  mock.__setHouseholds([{ id: HH, name: 'Rumah A' }])
  mock.__setMemberships([{ id: 'mem-1', household_id: HH, user_id: 'user-alice', role, joined_at: '2026-12-01T00:00:00Z' }])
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
})

afterEach(() => {
  vi.doUnmock('../services/supabase')
  vi.restoreAllMocks()
})

describe('Membership-aware routing (mocked Supabase)', () => {
  it('redirects household-dependent routes to /login when unauthenticated', async () => {
    const router = await renderAt('/home')
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
  })

  it('shows a loading state while memberships load (no premature redirect)', async () => {
    // Deferred membership response. The eq() call STARTS the request; the
    // test must wait for that start before resolving, because the route
    // guard shows the same loading text during auth-loading (before the
    // membership query exists). Waiting for the query start — not for a
    // timer — removes the race.
    let resolveMemberships: ((v: { data: unknown[]; error: null }) => void) | undefined
    let membershipQueryStarted!: (v: void) => void
    const queryStarted = new Promise<void>((r) => { membershipQueryStarted = r })
    const realFrom = mock.from.bind(mock)
    mock.__setUser(USER)
    mock.from = vi.fn((table: string) => {
      if (table !== 'household_members') return realFrom(table)
      return {
        select: vi.fn(() => ({
          eq: vi.fn(() => new Promise((r) => {
            resolveMemberships = r as never
            membershipQueryStarted()
          })),
        })),
      }
    }) as never
    const router = await renderAt('/home')
    expect(await screen.findByText(/preparing your household/i)).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/home') // no premature redirect while loading
    // The membership request has STARTED before the deferred response is
    // resolved; otherwise the loading text above may belong to the earlier
    // auth-loading phase and there would be nothing to resolve yet.
    await queryStarted
    resolveMemberships?.({ data: [], error: null })
    // With the deferred response delivered (confirmed zero memberships),
    // routing proceeds to setup — proving the loading state was genuine
    // and the redirect only happens on a CONFIRMED empty result.
    await waitFor(() => expect(router.state.location.pathname).toBe('/household/setup'))
  })

  it('redirects confirmed-zero-membership users to setup', async () => {
    mock.__setUser(USER)
    const router = await renderAt('/home')
    await waitFor(() => expect(router.state.location.pathname).toBe('/household/setup'))
  })

  it.each(['/home', '/finance', '/chores', '/household', '/household/manage', '/household/invitations'])('explains household prerequisite for %s', async (path) => {
    mock.__setUser(USER)
    const router = await renderAt(path)
    await waitFor(() => expect(router.state.location.pathname).toBe('/household/setup'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Set up a household first')
    expect(screen.getByRole('alert')).toHaveTextContent('Create or join a household')
  })

  it('shows the prerequisite after clicking a protected tab from setup and keeps profile accessible', async () => {
    mock.__setUser(USER)
    const router = await renderAt('/household/setup')
    await screen.findByRole('button', { name: /create a household/i })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    const user = userEvent.setup()
    for (const label of ['Home', 'Finance', 'Chores', 'Household']) {
      await user.click(screen.getAllByRole('link', { name: label, exact: true }).at(-1)!)
      await waitFor(() => expect(router.state.location.pathname).toBe('/household/setup'))
      expect(await screen.findByRole('alert')).toHaveTextContent('Set up a household first')
    }
    await user.click(screen.getAllByRole('link', { name: 'Profile', exact: true }).at(-1)!)
    await waitFor(() => expect(router.state.location.pathname).toBe('/profile'))
    expect(screen.queryByText('Set up a household first')).not.toBeInTheDocument()
  })

  it('shows an error with retry (NOT setup) when membership retrieval fails', async () => {
    mock.__setUser(USER)
    const realFrom = mock.from.bind(mock)
    mock.from = vi.fn((table: string) => {
      if (table !== 'household_members') return realFrom(table)
      return {
        select: vi.fn(() => ({
          eq: vi.fn(() => ({ data: null, error: { message: 'Failed to fetch' } })),
        })),
      }
    }) as never
    const router = await renderAt('/home')
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not load your household/i)
    expect(router.state.location.pathname).toBe('/home') // no premature setup redirect
    // Profile access remains available during the failure.
    expect(screen.getByRole('link', { name: /go to profile/i })).toBeInTheDocument()
  })

  it('recovers to the app after a retry succeeds', async () => {
    mock.__setUser(USER)
    let fail = true
    const realFrom = mock.from.bind(mock)
    mock.from = vi.fn((table: string) => {
      if (table !== 'household_members') return realFrom(table)
      return {
        select: vi.fn(() => ({
          eq: vi.fn(() => fail
            ? { data: null, error: { message: 'Failed to fetch' } }
            : realFrom(table).select().eq('user_id', 'user-alice')),
        })),
      }
    }) as never
    const router = await renderAt('/home')
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    // Repair the backend and retry.
    seedMembership()
    fail = false
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /retry/i }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/home'))
    expect(await screen.findByText(/welcome to homi./i)).toBeInTheDocument()
  })

  it('grants household-dependent access with a validated active household', async () => {
    seedMembership()
    const router = await renderAt('/finance')
    await waitFor(() => expect(router.state.location.pathname).toBe('/finance'))
    expect(await screen.findByRole('heading', { name: 'Finance', level: 1 })).toBeInTheDocument()
  })

  it('keeps /profile reachable without a household (auth-only route)', async () => {
    mock.__setUser(USER) // zero memberships
    const router = await renderAt('/profile')
    await waitFor(() => expect(router.state.location.pathname).toBe('/profile'))
    expect(await screen.findByRole('button', { name: /log out/i })).toBeInTheDocument()
  })

  it('keeps /household/setup reachable without a household', async () => {
    mock.__setUser(USER)
    const router = await renderAt('/household/setup')
    await waitFor(() => expect(router.state.location.pathname).toBe('/household/setup'))
    expect(await screen.findByRole('heading', { name: /set up your household/i })).toBeInTheDocument()
  })

  it('keeps /household/invitations authentication-protected', async () => {
    mock.__setUser(null)
    const router = await renderAt('/household/invitations')
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
  })

  it('opens development previews without auth or household prerequisites', async () => {
    mock.__setUser(null)
    const router = await renderAt('/dev')
    expect(await screen.findByRole('navigation', { name: 'Development previews' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/dev')
  })
})

describe('Household switcher UI (mocked Supabase)', () => {
  it('shows the active household name and switches through the provider', async () => {
    const HH2 = '22222222-2222-2222-2222-222222222222'
    mock.__setUser(USER)
    mock.__setHouseholds([{ id: HH, name: 'Rumah A' }, { id: HH2, name: 'Rumah B' }])
    mock.__setMemberships([
      { id: 'mem-1', household_id: HH, user_id: 'user-alice', role: 'owner', joined_at: '2026-12-01T00:00:00Z' },
      { id: 'mem-2', household_id: HH2, user_id: 'user-alice', role: 'member', joined_at: '2026-12-02T00:00:00Z' },
    ])
    mock.__setProfiles([
      { id: 'user-alice', full_name: 'Alice', avatar_url: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' },
    ])
    // Wait for real module content: pathname alone is vacuous (initial entry).
    await renderAt('/home')
    await screen.findByText(/welcome back, alice/i)
    // The switcher shows the active household's actual name.
    // Both mobile-header and desktop-sidebar switchers render in jsdom.
    const switcher = screen.getAllByRole('button', { name: /active household: rumah a/i })[0]!
    const user = userEvent.setup()
    await user.click(switcher)
    // Choose the second household from the listbox (the button inside the option).
    await user.click(screen.getByRole('option', { name: /rumah b/i }).querySelector('button')!)
    // The switcher now reflects the new active household.
    await waitFor(() => expect(screen.getAllByRole('button', { name: /active household: rumah b/i }).length).toBeGreaterThan(0))
  })

  it('offers create/join from the switcher menu', async () => {
    seedMembership()
    const router = await renderAt('/home')
    await screen.findByText(/welcome back, alice/i)
    const user = userEvent.setup()
    await user.click(screen.getAllByRole('button', { name: /active household: rumah a/i })[0]!)
    const link = screen.getByRole('link', { name: /create or join another household/i })
    await user.click(link)
    await waitFor(() => expect(router.state.location.pathname).toBe('/household/setup'))
  })
})
