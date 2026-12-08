import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'

/**
 * MOCKED-Supabase tests: Core navigation integration (Prompt 06). They
 * verify that Core functionality is reachable through visible UI
 * controls — household setup, invitation management and household
 * management no longer require manually entered URLs — and that the
 * five primary tabs remain intact.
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

function seed(role: 'owner' | 'admin' | 'member' = 'owner') {
  mock.__setUser(ALICE)
  mock.__setHouseholds([{ id: HH, name: 'Rumah A' }])
  mock.__setMemberships([
    { id: 'mem-1', household_id: HH, user_id: 'user-alice', role, joined_at: '2026-12-01T00:00:00Z' },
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
})

afterEach(() => {
  vi.doUnmock('../services/supabase')
  vi.restoreAllMocks()
})

describe('Core navigation integration (mocked Supabase)', () => {
  it('renders all five primary navigation tabs', async () => {
    seed()
    await renderAt('/home')
    await screen.findByText(/welcome back, alice/i)
    const nav = screen.getAllByRole('navigation', { name: /primary navigation/i })
    for (const label of ['Home', 'Finance', 'Chores', 'Household', 'Profile']) {
      expect(nav.some((n) => n.textContent?.includes(label))).toBe(true)
    }
  })

  it('exposes household setup through the household switcher', async () => {
    seed()
    const user = userEvent.setup()
    await renderAt('/home')
    await screen.findByText(/welcome back, alice/i)
    // Both mobile-header and desktop-sidebar switchers render in jsdom.
    await user.click(screen.getAllByRole('button', { name: /switch household/i })[0]!)
    await user.click(screen.getByRole('link', { name: /create or join another household/i }))
    await waitFor(() => expect(screen.getByText(/set up your household/i)).toBeInTheDocument())
  })

  it('exposes invitation management to owners through the dashboard', async () => {
    seed('owner')
    const user = userEvent.setup()
    const router = await renderAt('/home')
    await screen.findByText(/welcome back, alice/i)
    await user.click(screen.getByRole('link', { name: /^invitations/i }))
    expect(router.state.location.pathname).toBe('/household/invitations')
  })

  it('protects /household/invitations for unauthenticated users', async () => {
    const router = await renderAt('/household/invitations')
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
  })

  it('routes /household/manage under the household-required guard', async () => {
    // Zero confirmed memberships: the guard redirects to setup, not a loop.
    mock.__setUser(ALICE)
    const router = await renderAt('/household/manage')
    await waitFor(() => expect(router.state.location.pathname).toBe('/household/setup'))
  })

  it('exposes household management through the dashboard overview card', async () => {
    seed()
    const user = userEvent.setup()
    const router = await renderAt('/home')
    await screen.findByText(/welcome back, alice/i)
    // The overview card link and the quick action both route to management.
    await user.click(screen.getAllByRole('link', { name: /manage household/i })[0]!)
    expect(router.state.location.pathname).toBe('/household/manage')
  })

  it('navigates from the dashboard to the profile tab', async () => {
    seed()
    const user = userEvent.setup()
    const router = await renderAt('/home')
    await screen.findByText(/welcome back, alice/i)
    // Bottom-nav and desktop-nav both render; plus the quick action.
    const links = screen.getAllByRole('link', { name: /^profile$/i })
    await user.click(links[links.length - 1]!)
    expect(router.state.location.pathname).toBe('/profile')
  })

  it('renders the Finance gate, Chores page and Household Resources', async () => {
    seed()
    const router = await renderAt('/finance')
    expect(await screen.findByRole('heading', { name: 'Finance is awaiting release validation' })).toBeInTheDocument()
    const user = userEvent.setup()
    await user.click(screen.getAllByRole('link', { name: 'Chores' })[0]!)
    expect(router.state.location.pathname).toBe('/chores')
    expect(await screen.findByText(/all caught up/i)).toBeInTheDocument()
    await user.click(screen.getAllByRole('link', { name: 'Household' })[0]!)
    expect(router.state.location.pathname).toBe('/household')
    expect(await screen.findByRole('heading', { name: 'Household Resources' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /manage members/i })).toBeInTheDocument()
  })

  it('navigates between tabs without redirect loops', async () => {
    seed()
    const user = userEvent.setup()
    const router = await renderAt('/home')
    await screen.findByText(/welcome back, alice/i)
    for (const label of ['Finance', 'Chores', 'Household', 'Profile', 'Home']) {
      // jsdom BottomNav + desktop SidebarNav both render; use bottom-nav
      // links by matching the exact accessible name via NavLink text.
      const links = screen.getAllByRole('link', { name: new RegExp(`^${label}$`, 'i') })
      await user.click(links[links.length - 1]) // bottom-nav instance
    }
    expect(router.state.location.pathname).toBe('/home')
  })
})
