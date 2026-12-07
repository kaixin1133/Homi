import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'

/**
 * MOCKED-Supabase tests: the email-confirmation callback page is exercised
 * against a mock auth client (see auth-harness.ts). They verify state
 * handling and messaging only — real confirmation-link behaviour is verified
 * in the separately approved live browser test.
 */
import { createMockSupabase, withMockedSupabase, type MockSupabase } from './auth-harness'

let mock: MockSupabase
let AuthProvider: typeof import('../auth/AuthProvider').AuthProvider
let HouseholdProvider: typeof import('../household/HouseholdProvider').HouseholdProvider

async function renderCallback(initialUrl: string) {
  const { routes } = await import('../routes/routes')
  const router = createMemoryRouter(routes, { initialEntries: [initialUrl] })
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

describe('AuthCallbackPage (mocked Supabase)', () => {
  it('preserves the callback fragment until asynchronous session bootstrap settles', async () => {
    window.history.replaceState(null, '', '/auth/callback#callback-marker=test-only')
    let resolveSession!: () => void
    mock.auth.getSession.mockImplementationOnce(() => new Promise((resolve) => {
      resolveSession = () => resolve({ data: { session: null }, error: null })
    }))
    try {
      await renderCallback('/auth/callback?provider=google')
      expect(window.location.hash).toBe('#callback-marker=test-only')
      resolveSession()
      await waitFor(() => expect(window.location.hash).toBe(''))
    } finally {
      window.history.replaceState(null, '', '/')
    }
  })

  it('preserves safe Google error feedback supplied in the URL fragment', async () => {
    window.history.replaceState(null, '', '/auth/callback#error=access_denied')
    try {
      await renderCallback('/auth/callback?provider=google')
      expect(await screen.findByRole('alert')).toHaveTextContent('Google sign-in was cancelled')
      await waitFor(() => expect(window.location.hash).toBe(''))
    } finally {
      window.history.replaceState(null, '', '/')
    }
  })

  it('shows Google sign-in success only after the provider establishes a session', async () => {
    mock.__setUser({ id: 'google-user', email: 'google@example.test', email_confirmed_at: '2026-12-07' })
    await renderCallback('/auth/callback?provider=google')
    expect(await screen.findByRole('heading', { name: 'Signed in with Google' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /continue to homi/i })).toBeInTheDocument()
  })

  it('shows safe Google cancellation feedback rather than provider details', async () => {
    await renderCallback('/auth/callback?provider=google&error=access_denied&error_description=private-detail')
    expect(await screen.findByRole('alert')).toHaveTextContent('Google sign-in was cancelled or could not be completed')
    expect(screen.queryByText(/private-detail/)).not.toBeInTheDocument()
  })

  it('shows processing state while the session is being established', async () => {
    let resolveGetSession!: () => void
    mock.auth.getSession.mockImplementationOnce(
      () => new Promise((r) => { resolveGetSession = () => r({ data: { session: null }, error: null }) }),
    )
    await renderCallback('/auth/callback')
    expect(screen.getByRole('status')).toHaveTextContent(/confirming your email/i)
    await resolveGetSession()
  })

  it('reports success when a session is established and offers continuation', async () => {
    const user = { id: 'user-alice', email: 'alice@example.edu', email_confirmed_at: '2026-12-01' }
    mock.__setUser(user)
    const router = await renderCallback('/auth/callback')
    expect(await screen.findByRole('heading', { name: /email confirmed/i })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/auth/callback') // no auto-redirect loop
  })

  it('navigates into the app on explicit continuation', async () => {
    const user = { id: 'user-alice', email: 'alice@example.edu', email_confirmed_at: '2026-12-01' }
    mock.__setUser(user)
    // Seed a membership so /home is reachable (household-aware guard).
    mock.__setHouseholds([{ id: 'hh-1', name: 'Rumah A' }])
    mock.__setMemberships([{ id: 'mem-1', household_id: 'hh-1', user_id: 'user-alice', role: 'owner', joined_at: '2026-12-01T00:00:00Z' }])
    const router = await renderCallback('/auth/callback')
    const { user: userEvent } = await import('@testing-library/user-event').then((m) => ({ user: m.default.setup() }))
    await userEvent.click(await screen.findByRole('button', { name: /continue to homi/i }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/home'))
  })

  it('shows an expired-link error for otp_expired', async () => {
    const router = await renderCallback('/auth/callback?error=access_denied&error_code=otp_expired&error_description=Email+link+is+expired')
    expect(await screen.findByRole('alert')).toHaveTextContent(/expired/i)
    expect(router.state.location.pathname).toBe('/auth/callback')
  })

  it('shows an invalid-link error for other provider errors', async () => {
    await renderCallback('/auth/callback?error=access_denied&error_description=Email+link+is+invalid')
    expect(await screen.findByRole('alert')).toHaveTextContent(/invalid or has already been used/i)
  })

  it('shows a no-session error when no session resulted from the link', async () => {
    // No error params, no user -> tokens consumed but no session.
    await renderCallback('/auth/callback')
    expect(await screen.findByRole('alert')).toHaveTextContent(/no active session/i)
  })

  it('offers login/register exits from the error state without a redirect loop', async () => {
    const router = await renderCallback('/auth/callback?error=access_denied&error_code=otp_expired')
    expect(await screen.findByRole('link', { name: /go to login/i })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /register again/i })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/auth/callback')
  })

  it('never renders token material from the URL', async () => {
    const user = { id: 'user-alice', email: 'alice@example.edu', email_confirmed_at: '2026-12-01' }
    mock.__setUser(user)
    await renderCallback('/auth/callback#access_token=SECRET_TOKEN_VALUE&refresh_token=SECRET_REFRESH')
    await screen.findByRole('heading', { name: /email confirmed/i })
    expect(document.body.textContent).not.toContain('SECRET_TOKEN_VALUE')
    expect(document.body.textContent).not.toContain('SECRET_REFRESH')
  })
})
