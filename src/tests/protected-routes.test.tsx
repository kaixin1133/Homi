import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'

/**
 * MOCKED-Supabase tests: ProtectedRoute is exercised against a mock auth
 * client (see auth-harness.ts). They verify guard wiring and state handling
 * only — live route protection is verified with a real session in the manual
 * browser test plan.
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

describe('ProtectedRoute (mocked Supabase)', () => {
  it('shows a loading state while the session bootstraps', async () => {
    let resolveGetSession!: () => void
    mock.auth.getSession.mockImplementationOnce(
      () => new Promise((r) => { resolveGetSession = () => r({ data: { session: null }, error: null }) }),
    )
    await renderAt('/finance')
    expect(await screen.findByText(/signing you in/i)).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /welcome back/i })).not.toBeInTheDocument()
    await resolveGetSession()
  })

  it('redirects unauthenticated users to /login with the intended path', async () => {
    const router = await renderAt('/chores')
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
    // The login form is shown (not the protected module).
    expect(await screen.findByRole('heading', { name: /welcome back/i })).toBeInTheDocument()
  })

  it('grants authenticated users access to protected routes', async () => {
    mock.__setUser({ id: 'user-alice', email: 'alice@example.edu', email_confirmed_at: '2026-12-01' })
    mock.__setProfiles([{
      id: 'user-alice', full_name: 'Alice', avatar_url: null,
      created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z',
    }])
    // /home is household-dependent: seed a validated membership.
    mock.__setHouseholds([{ id: 'hh-1', name: 'Rumah A' }])
    mock.__setMemberships([{ id: 'mem-1', household_id: 'hh-1', user_id: 'user-alice', role: 'owner', joined_at: '2026-12-01T00:00:00Z' }])
    const router = await renderAt('/home')
    await waitFor(() => expect(router.state.location.pathname).toBe('/home'))
    expect(await screen.findByText(/Home Dashboard is coming soon/)).toBeInTheDocument()
  })

  it('requires authentication for household setup (no unauthenticated data access)', async () => {
    const router = await renderAt('/household/setup')
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
  })

  it('allows an authenticated user to reach household setup', async () => {
    mock.__setUser({ id: 'user-alice', email: 'alice@example.edu', email_confirmed_at: '2026-12-01' })
    const router = await renderAt('/household/setup')
    await waitFor(() => expect(router.state.location.pathname).toBe('/household/setup'))
    expect(await screen.findByRole('heading', { name: /set up your household/i })).toBeInTheDocument()
  })

  it('restores the intended route after login (safe destinations only)', async () => {
    // Seed a membership so the intended protected route is honoured.
    mock.__setHouseholds([{ id: 'hh-1', name: 'Rumah A' }])
    mock.__setMemberships([{
      id: 'mem-1', household_id: 'hh-1', user_id: 'user-alice', role: 'owner', joined_at: '2026-12-01T00:00:00Z',
    }])
    const router = await renderAt('/profile')
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText(/email/i), 'alice@example.edu')
    await user.type(screen.getByLabelText(/password/i), 'GoodPass123')
    await user.click(screen.getByRole('button', { name: /log in/i }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/profile'))
  })

  it('rejects unsafe intended destinations and falls back to /home', async () => {
    // Seed a membership so the fallback destination is the app, not setup.
    mock.__setHouseholds([{ id: 'hh-1', name: 'Rumah A' }])
    mock.__setMemberships([{
      id: 'mem-1', household_id: 'hh-1', user_id: 'user-alice', role: 'owner', joined_at: '2026-12-01T00:00:00Z',
    }])
    // Forge a state.from with an external URL on the login page itself —
    // the only place it could be read. It must never be navigated to.
    const { routes } = await import('../routes/routes')
    const router = createMemoryRouter(routes, {
      initialEntries: [{ pathname: '/login', state: { from: 'https://evil.example.net' } }],
    })
    render(
      <AuthProvider>
        <HouseholdProvider>
          <RouterProvider router={router} />
        </HouseholdProvider>
      </AuthProvider>,
    )
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText(/email/i), 'alice@example.edu')
    await user.type(screen.getByLabelText(/password/i), 'GoodPass123')
    await user.click(screen.getByRole('button', { name: /log in/i }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/home'))
    expect(router.state.location.pathname).not.toContain('evil.example.net')
  })

  it('protects routes again after logout', async () => {
    const user = { id: 'user-alice', email: 'alice@example.edu', email_confirmed_at: '2026-12-01' }
    mock.__setUser(user)
    const router = await renderAt('/profile')
    await waitFor(() => expect(router.state.location.pathname).toBe('/profile'))
    expect(await screen.findByRole('button', { name: /log out/i })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /log out/i }))
    await waitFor(() => expect(mock.auth.signOut).toHaveBeenCalled())
    // Either the page navigated to /login itself or the guard redirects.
    await waitFor(() => expect([' /login', '/login'].includes(router.state.location.pathname) || router.state.location.pathname === '/login').toBe(true))
    await waitFor(() => expect(screen.queryByRole('button', { name: /log out/i })).not.toBeInTheDocument())
  })

  it('shows a configuration error instead of a redirect loop when unconfigured', async () => {
    vi.resetModules()
    mock = createMockSupabase({ configured: false })
    await withMockedSupabase(mock)
    const { AuthProvider: FreshProvider } = await import('../auth/AuthProvider')
    const { routes } = await import('../routes/routes')
    const router = createMemoryRouter(routes, { initialEntries: ['/home'] })
    render(<FreshProvider><RouterProvider router={router} /></FreshProvider>)
    expect(await screen.findByRole('alert')).toHaveTextContent(/supabase is not configured/i)
    expect(router.state.location.pathname).toBe('/home') // no redirect loop
  })
})

describe('development preview isolation with auth present (mocked Supabase)', () => {
  it('opens /dev previews without any session and no auth dependency', async () => {
    const fetchSpy = vi.fn(() => { throw new Error('Preview attempted a network request') })
    vi.stubGlobal('fetch', fetchSpy)
    await renderAt('/dev')
    expect(await screen.findByRole('navigation', { name: 'Development previews' })).toBeInTheDocument()
    expect(fetchSpy).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
})

describe('safeRedirectTarget unit behaviour', () => {
  it.each([
    ['/home', true],
    ['/finance', true],
    ['/finance/123', true],
    ['/profile', true],
    ['/', false],
    ['/login', false],
    ['/register', false],
    ['/dev', false],
    ['https://evil.example.net', false],
    ['//evil.example.net', false],
    ['javascript:alert(1)', false],
    [null, false],
    [undefined, false],
  ])('accepts %s as %s', async (target, expected) => {
    const { isSafeInternalDestination } = await import('../routes/safeRedirect')
    expect(isSafeInternalDestination(target)).toBe(expected)
  })
})
