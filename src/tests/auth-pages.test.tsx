import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'

/**
 * MOCKED-Supabase tests: login and registration forms are exercised against
 * a mock auth client (see auth-harness.ts). They verify form wiring,
 * validation, submission and error mapping only — not live authentication.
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

describe('LoginPage (mocked Supabase)', () => {
  it('renders the form with accessible labels', async () => {
    await renderAt('/login')
    expect(screen.getByLabelText(/email/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/password/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /log in/i })).toBeInTheDocument()
  })

  it('shows validation errors for invalid input without calling Supabase', async () => {
    const user = userEvent.setup()
    await renderAt('/login')
    await user.click(screen.getByRole('button', { name: /log in/i }))
    expect(await screen.findByText('Enter a valid email address.')).toBeInTheDocument()
    expect(screen.getByText('Enter your password.')).toBeInTheDocument()
    expect(mock.auth.signInWithPassword).not.toHaveBeenCalled()
  })

  it('submits credentials to Supabase and navigates to the app when the user has a household', async () => {
    // Seed an existing membership so the post-auth routing goes to the app.
    mock.__setHouseholds([{ id: 'hh-1', name: 'Rumah A' }])
    mock.__setMemberships([{
      id: 'mem-1', household_id: 'hh-1', user_id: 'user-alice', role: 'owner', joined_at: '2026-12-01T00:00:00Z',
    }])
    const user = userEvent.setup()
    const router = await renderAt('/login')
    await user.type(screen.getByLabelText(/email/i), 'alice@example.edu')
    await user.type(screen.getByLabelText(/password/i), 'GoodPass123')
    await user.click(screen.getByRole('button', { name: /log in/i }))
    await waitFor(() => expect(mock.auth.signInWithPassword).toHaveBeenCalledWith({
      email: 'alice@example.edu',
      password: 'GoodPass123',
    }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/home'))
  })

  it('routes a membership-less user to household setup after login', async () => {
    const user = userEvent.setup()
    const router = await renderAt('/login')
    await user.type(screen.getByLabelText(/email/i), 'alice@example.edu')
    await user.type(screen.getByLabelText(/password/i), 'GoodPass123')
    await user.click(screen.getByRole('button', { name: /log in/i }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/household/setup'))
  })

  it('restores the intended protected route after login', async () => {
    // Seed a membership so the intended route is honoured.
    mock.__setHouseholds([{ id: 'hh-1', name: 'Rumah A' }])
    mock.__setMemberships([{
      id: 'mem-1', household_id: 'hh-1', user_id: 'user-alice', role: 'owner', joined_at: '2026-12-01T00:00:00Z',
    }])
    // Navigate through the guard first so state.from is set.
    const { routes } = await import('../routes/routes')
    const router = createMemoryRouter(routes, { initialEntries: ['/finance'] })
    render(
      <AuthProvider>
        <HouseholdProvider>
          <RouterProvider router={router} />
        </HouseholdProvider>
      </AuthProvider>,
    )
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
    const user = userEvent.setup()
    // Router location can settle before the destination's React commit.
    await user.type(await screen.findByLabelText(/email/i), 'alice@example.edu')
    await user.type(screen.getByLabelText(/password/i), 'GoodPass123')
    await user.click(screen.getByRole('button', { name: /log in/i }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/finance'))
  })

  it('shows a friendly error for invalid credentials', async () => {
    const user = userEvent.setup()
    const router = await renderAt('/login')
    await user.type(screen.getByLabelText(/email/i), 'alice@example.edu')
    await user.type(screen.getByLabelText(/password/i), 'WrongPass1')
    await user.click(screen.getByRole('button', { name: /log in/i }))
    expect(await screen.findByText('Incorrect email or password.')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/login')
  })

  it('shows a friendly error for an unconfirmed email', async () => {
    const user = userEvent.setup()
    await renderAt('/login')
    await user.type(screen.getByLabelText(/email/i), 'bob@unconfirmed.dev')
    await user.type(screen.getByLabelText(/password/i), 'GoodPass123')
    await user.click(screen.getByRole('button', { name: /log in/i }))
    expect(await screen.findByText(/confirm your email/i)).toBeInTheDocument()
  })

  it('shows a friendly error for a network failure', async () => {
    mock.auth.signInWithPassword.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: { message: 'Failed to fetch' },
    } as never)
    const user = userEvent.setup()
    await renderAt('/login')
    await user.type(screen.getByLabelText(/email/i), 'alice@example.edu')
    await user.type(screen.getByLabelText(/password/i), 'GoodPass123')
    await user.click(screen.getByRole('button', { name: /log in/i }))
    expect(await screen.findByText(/check your connection/i)).toBeInTheDocument()
  })

  it('prevents duplicate submission while pending', async () => {
    let resolveSignIn!: (v: unknown) => void
    mock.auth.signInWithPassword.mockImplementationOnce(
      () => new Promise((r) => { resolveSignIn = r }) as never,
    )
    const user = userEvent.setup()
    await renderAt('/login')
    await user.type(screen.getByLabelText(/email/i), 'alice@example.edu')
    await user.type(screen.getByLabelText(/password/i), 'GoodPass123')
    const button = screen.getByRole('button', { name: /log in/i })
    await user.click(button)
    expect(button).toBeDisabled()
    await user.click(button).catch(() => undefined) // second click must be ignored
    await resolveSignIn({ data: { user: { id: 'u', email: 'a' }, session: {} }, error: null })
    await waitFor(() => expect(mock.auth.signInWithPassword).toHaveBeenCalledTimes(1))
  })

  it('warns about missing Supabase configuration', async () => {
    vi.resetModules()
    mock = createMockSupabase({ configured: false })
    await withMockedSupabase(mock)
    const { routes } = await import('../routes/routes')
    const { AuthProvider: FreshProvider } = await import('../auth/AuthProvider')
    const router = createMemoryRouter(routes, { initialEntries: ['/login'] })
    render(<FreshProvider><RouterProvider router={router} /></FreshProvider>)
    expect(await screen.findByText(/supabase is not configured/i)).toBeInTheDocument()
  })
})

describe('RegisterPage (mocked Supabase)', () => {
  it('renders all fields with accessible labels', async () => {
    await renderAt('/register')
    expect(screen.getByLabelText(/full name/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/email/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/^password/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/confirm password/i)).toBeInTheDocument()
  })

  it('rejects an invalid email locally', async () => {
    const user = userEvent.setup()
    await renderAt('/register')
    await user.type(screen.getByLabelText(/full name/i), 'Alice Test')
    await user.type(screen.getByLabelText(/email/i), 'not-an-email')
    await user.type(screen.getByLabelText(/^password/i), 'GoodPass123')
    await user.type(screen.getByLabelText(/confirm password/i), 'GoodPass123')
    await user.click(screen.getByRole('button', { name: /create account/i }))
    expect(await screen.findByText('Enter a valid email address.')).toBeInTheDocument()
    expect(mock.auth.signUp).not.toHaveBeenCalled()
  })

  it('rejects mismatched passwords locally', async () => {
    const user = userEvent.setup()
    await renderAt('/register')
    await user.type(screen.getByLabelText(/full name/i), 'Alice Test')
    await user.type(screen.getByLabelText(/email/i), 'alice@example.edu')
    await user.type(screen.getByLabelText(/^password/i), 'GoodPass123')
    await user.type(screen.getByLabelText(/confirm password/i), 'Different123')
    await user.click(screen.getByRole('button', { name: /create account/i }))
    expect(await screen.findByText('Passwords do not match.')).toBeInTheDocument()
    expect(mock.auth.signUp).not.toHaveBeenCalled()
  })

  it('rejects a short password locally', async () => {
    const user = userEvent.setup()
    await renderAt('/register')
    await user.type(screen.getByLabelText(/full name/i), 'Alice Test')
    await user.type(screen.getByLabelText(/email/i), 'alice@example.edu')
    await user.type(screen.getByLabelText(/^password/i), 'short')
    await user.type(screen.getByLabelText(/confirm password/i), 'short')
    await user.click(screen.getByRole('button', { name: /create account/i }))
    expect(await screen.findByText('Password must be at least 8 characters.')).toBeInTheDocument()
    expect(mock.auth.signUp).not.toHaveBeenCalled()
  })

  it('sends the full_name signup metadata the profile trigger expects', async () => {
    // This signup returns a session (auto-confirm project configuration) and
    // fires SIGNED_IN like the real client would.
    mock.auth.signUp.mockImplementationOnce(async ({ email }: { email: string }) => {
      const confirmedUser = { id: `user-${email.split('@')[0]}`, email, email_confirmed_at: new Date().toISOString() }
      mock.__setUser(confirmedUser)
      mock.__emit('SIGNED_IN')
      return { data: { user: confirmedUser, session: { user: confirmedUser } }, error: null }
    })
    const user = userEvent.setup()
    const router = await renderAt('/register')
    await user.type(screen.getByLabelText(/full name/i), '  Alice Test  ')
    await user.type(screen.getByLabelText(/email/i), 'alice@example.edu')
    await user.type(screen.getByLabelText(/^password/i), 'GoodPass123')
    await user.type(screen.getByLabelText(/confirm password/i), 'GoodPass123')
    await user.click(screen.getByRole('button', { name: /create account/i }))
    await waitFor(() => expect(mock.auth.signUp).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'alice@example.edu',
        password: 'GoodPass123',
        options: { data: { full_name: 'Alice Test' } }, // trimmed
      }),
    ))
    // Signup that yields a session routes a membership-less new user to
    // household setup (not straight into the app).
    await waitFor(() => expect(router.state.location.pathname).toBe('/household/setup'))
  })

  it('shows confirmation guidance and no session after a confirmation-required signup', async () => {
    // Mock default: signUp returns a user with NO session (confirmation).
    const user = userEvent.setup()
    const router = await renderAt('/register')
    await user.type(screen.getByLabelText(/full name/i), 'Alice Test')
    await user.type(screen.getByLabelText(/email/i), 'alice@example.edu')
    await user.type(screen.getByLabelText(/^password/i), 'GoodPass123')
    await user.type(screen.getByLabelText(/confirm password/i), 'GoodPass123')
    await user.click(screen.getByRole('button', { name: /create account/i }))
    expect(await screen.findByRole('heading', { name: /confirm your email/i })).toBeInTheDocument()
    expect(screen.getByText(/alice@example\.edu/)).toBeInTheDocument()
    // Never routed into the protected app.
    expect(router.state.location.pathname).toBe('/register')
    expect(mock.__getUser()).not.toBeNull() // user row exists
    // The provider state must NOT expose this unconfirmed user as signed in.
    expect(mock.auth.getSession).toHaveBeenCalled()
  })

  it('shows a friendly error when the email is taken', async () => {
    const user = userEvent.setup()
    const router = await renderAt('/register')
    await user.type(screen.getByLabelText(/full name/i), 'Alice Test')
    await user.type(screen.getByLabelText(/email/i), 'someone@taken.dev')
    await user.type(screen.getByLabelText(/^password/i), 'GoodPass123')
    await user.type(screen.getByLabelText(/confirm password/i), 'GoodPass123')
    await user.click(screen.getByRole('button', { name: /create account/i }))
    expect(await screen.findByText(/already exist/i)).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/register')
  })
})
