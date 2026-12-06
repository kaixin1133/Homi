import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'

/**
 * MOCKED-Supabase tests: the improved ProfilePage is exercised against
 * a mock client (see auth-harness.ts). They verify real account and
 * household display, permission-dependent controls, and the logout
 * isolation flow — not live data.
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

function seed(role: 'owner' | 'admin' | 'member') {
  mock.__setUser(ALICE)
  mock.__setHouseholds([{ id: HH, name: 'Rumah A' }])
  mock.__setMemberships([
    { id: 'mem-1', household_id: HH, user_id: 'user-alice', role, joined_at: '2026-12-01T00:00:00Z' },
  ])
  mock.__setProfiles([
    { id: 'user-alice', full_name: 'Alice', avatar_url: null, created_at: '2026-11-30T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' },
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

describe('ProfilePage (mocked Supabase)', () => {
  it('requires authentication', async () => {
    const router = await renderAt('/profile')
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
  })

  it('shows the real account information', async () => {
    seed('member')
    await renderAt('/profile')
    expect(await screen.findByText('Alice')).toBeInTheDocument()
    expect(screen.getByText('alice@example.edu')).toBeInTheDocument()
    expect(screen.getByText('Yes')).toBeInTheDocument() // email verified
    expect(screen.getByText('30 Nov 2026')).toBeInTheDocument() // member since (MYT display)
  })

  it('shows the active household and role', async () => {
    seed('owner')
    await renderAt('/profile')
    expect(await screen.findAllByText('Rumah A')).not.toHaveLength(0)
    expect(screen.getByText('owner')).toBeInTheDocument()
  })

  it('links to household management and create/join setup', async () => {
    seed('member')
    await renderAt('/profile')
    await screen.findAllByText('Rumah A')
    expect(screen.getByRole('link', { name: /manage household/i })).toHaveAttribute('href', '/household/manage')
    expect(screen.getByRole('link', { name: /create or join household/i })).toHaveAttribute('href', '/household/setup')
  })

  it('shows invitation management only to admins/owners', async () => {
    seed('member')
    await renderAt('/profile')
    await screen.findAllByText('Rumah A')
    expect(screen.queryByRole('link', { name: /manage invitations/i })).not.toBeInTheDocument()

    mock.__setMemberships([
      { id: 'mem-1', household_id: HH, user_id: 'user-alice', role: 'admin', joined_at: '2026-12-01T00:00:00Z' },
    ])
    await renderAt('/profile')
    expect(await screen.findByRole('link', { name: /manage invitations/i })).toHaveAttribute('href', '/household/invitations')
  })

  it('explains the empty household state with a setup path', async () => {
    mock.__setUser(ALICE)
    await renderAt('/profile')
    expect(await screen.findByText(/do not belong to a household yet/i)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /create or join household/i })).toBeInTheDocument()
  })

  it('signs out and returns to the public area with no data leakage', async () => {
    seed('owner')
    const user = userEvent.setup()
    const router = await renderAt('/profile')
    await screen.findAllByText('Rumah A')
    await user.click(screen.getByRole('button', { name: /log out/i }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
    // No profile or household data survives the logout.
    await waitFor(() => {
      expect(screen.queryByText('Rumah A')).not.toBeInTheDocument()
      expect(screen.queryByText('alice@example.edu')).not.toBeInTheDocument()
    })
  })
})
