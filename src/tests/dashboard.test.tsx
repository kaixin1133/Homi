import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'

/**
 * MOCKED-Supabase tests: the Core-owned Home Dashboard is exercised
 * against a mock client (see auth-harness.ts). They verify real
 * provider data display, honest pending-integration states and quick
 * action navigation — not live data.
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

/** Owner + two ordinary members with profiles. */
function seedHousehold() {
  mock.__setUser(USER)
  mock.__setHouseholds([{ id: HH, name: 'Rumah A' }])
  mock.__setMemberships([
    { id: 'mem-1', household_id: HH, user_id: 'user-alice', role: 'owner', joined_at: '2026-12-01T00:00:00Z' },
    { id: 'mem-2', household_id: HH, user_id: 'user-bob', role: 'member', joined_at: '2026-12-02T00:00:00Z' },
    { id: 'mem-3', household_id: HH, user_id: 'user-carol', role: 'admin', joined_at: '2026-12-03T00:00:00Z' },
  ])
  mock.__setProfiles([
    { id: 'user-alice', full_name: 'Alice', avatar_url: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' },
    { id: 'user-bob', full_name: 'Bob', avatar_url: null, created_at: '2026-12-02T00:00:00Z', updated_at: '2026-12-02T00:00:00Z' },
    { id: 'user-carol', full_name: 'Carol', avatar_url: null, created_at: '2026-12-03T00:00:00Z', updated_at: '2026-12-03T00:00:00Z' },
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

describe('Home Dashboard (mocked Supabase)', () => {
  it('redirects unauthenticated users to /login', async () => {
    const router = await renderAt('/home')
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
  })

  it('greets the user with real profile and household data', async () => {
    seedHousehold()
    await renderAt('/home')
    expect(await screen.findByText(/welcome back, alice/i)).toBeInTheDocument()
    expect(screen.getByText(/you're in rumah a\./i)).toBeInTheDocument()
  })

  it('uses a neutral fallback greeting when the display name is missing', async () => {
    seedHousehold()
    mock.__setProfiles([]) // no profile row for the user
    await renderAt('/home')
    expect(await screen.findByText(/welcome to homi\./i)).toBeInTheDocument()
    // The household name still renders — no fabricated user name.
    expect(screen.getAllByText(/rumah a/i).length).toBeGreaterThan(0)
  })

  it('shows the actual member count and the current user role', async () => {
    seedHousehold()
    await renderAt('/home')
    expect(await screen.findByText(/^3$/i)).toBeInTheDocument()
    expect(screen.getByText('members')).toBeInTheDocument()
    expect(screen.getByText('owner')).toBeInTheDocument()
  })

  it('shows a safe member preview derived from the provider member list', async () => {
    seedHousehold()
    await renderAt('/home')
    expect(await screen.findByText('Bob')).toBeInTheDocument()
    expect(screen.getByText('Carol')).toBeInTheDocument()
    expect(screen.getByText(/alice \(you\)/i)).toBeInTheDocument()
  })

  it('shows the honest pending-integration state for feature summaries (no fabricated statistics)', async () => {
    seedHousehold()
    await renderAt('/home')
    expect(await screen.findAllByText(/has not been integrated yet/i)).toHaveLength(3)
    // No invented feature numbers anywhere on the dashboard.
    expect(screen.queryByText(/outstanding/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/pending chores/i)).not.toBeInTheDocument()
  })

  it('navigates via quick actions to Core destinations', async () => {
    seedHousehold()
    const user = userEvent.setup()
    const router = await renderAt('/home')
    await screen.findByText(/welcome back, alice/i)
    await user.click(screen.getAllByRole('link', { name: /manage household/i })[0]!)
    expect(router.state.location.pathname).toBe('/household/manage')
  })

  it('navigates to the invitations quick action only for admins/owners', async () => {
    seedHousehold()
    const user = userEvent.setup()
    const router = await renderAt('/home')
    await screen.findByText(/welcome back, alice/i)
    await user.click(screen.getByRole('link', { name: /^invitations/i }))
    expect(router.state.location.pathname).toBe('/household/invitations')
  })

  it('hides the invitations quick action from ordinary members', async () => {
    seedHousehold()
    mock.__setUser({ id: 'user-bob', email: 'bob@example.edu', email_confirmed_at: '2026-12-01' })
    await renderAt('/home')
    await screen.findByText(/welcome back, bob/i)
    expect(screen.queryByRole('link', { name: /^invitations/i })).not.toBeInTheDocument()
  })

  it('links to household setup from the quick actions', async () => {
    seedHousehold()
    const user = userEvent.setup()
    const router = await renderAt('/home')
    await screen.findByText(/welcome back, alice/i)
    await user.click(screen.getByRole('link', { name: /create or join household/i }))
    expect(router.state.location.pathname).toBe('/household/setup')
  })

  it('navigates to the feature-module routes (placeholders) from the summary cards', async () => {
    seedHousehold()
    const user = userEvent.setup()
    const router = await renderAt('/home')
    await screen.findByText(/welcome back, alice/i)
    await user.click(screen.getByRole('link', { name: /open finance/i }))
    expect(router.state.location.pathname).toBe('/finance')
  })

  it('shows a loading state while the household context loads', async () => {
    mock.__setUser(USER)
    // Deferred membership response; the test waits for the query to START
    // before resolving because the guard shows the same loading text
    // during auth-loading (before the membership query exists).
    let resolveMemberships: ((v: { data: unknown[]; error: null }) => void) | undefined
    let membershipQueryStarted!: (v: void) => void
    const queryStarted = new Promise<void>((r) => { membershipQueryStarted = r })
    const realFrom = mock.from.bind(mock)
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
    await renderAt('/home')
    expect(await screen.findByText(/preparing your household/i)).toBeInTheDocument()
    await queryStarted
    resolveMemberships?.({ data: [], error: null })
  })

  it('hides the household overview when the context fails (no stale data)', async () => {
    seedHousehold()
    mock.__setUser(null)
    mock.__setMemberships([])
    mock.__emit('SIGNED_OUT')
    await renderAt('/home')
    // Unauthenticated: the guard redirects to /login; no household data
    // from the previous session is ever rendered.
    await waitFor(() => {
      expect(screen.queryByText(/welcome back, alice/i)).not.toBeInTheDocument()
      expect(screen.queryByText('Bob')).not.toBeInTheDocument()
    })
  })
})
