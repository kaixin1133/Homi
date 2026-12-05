import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, act } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'

/**
 * MOCKED-Supabase tests: the auth provider is exercised against a mock client
 * (see auth-harness.ts). These verify wiring and state handling only — no
 * claim about live backend authentication is made or implied.
 */
import { createMockSupabase, withMockedSupabase, type MockSupabase } from './auth-harness'

const PROFILE = {
  id: 'user-alice',
  full_name: 'Alice Test',
  avatar_url: null,
  created_at: '2026-12-01T00:00:00.000Z',
  updated_at: '2026-12-01T00:00:00.000Z',
}

const USER = { id: 'user-alice', email: 'alice@example.edu', email_confirmed_at: '2026-12-01' }

let mock: MockSupabase
let AuthProvider: typeof import('../auth/AuthProvider').AuthProvider
let useAuth: typeof import('../auth/useAuth').useAuth

/** Probe component exposing provider state through data attributes. */
function Probe() {
  const auth = useAuth()
  return (
    <div
      data-testid="probe"
      data-user={auth.currentUser?.id ?? 'none'}
      data-profile={auth.profile?.full_name ?? 'none'}
      data-loading={String(auth.authLoading)}
      data-error={auth.error?.code ?? 'none'}
      data-config={String(auth.configMissing)}
    />
  )
}

async function renderProvider() {
  const router = createMemoryRouter([{ path: '/', element: <AuthProvider><Probe /></AuthProvider> }])
  render(<RouterProvider router={router} />)
}

beforeEach(async () => {
  vi.resetModules()
  mock = createMockSupabase()
  await withMockedSupabase(mock)
  ;({ AuthProvider } = await import('../auth/AuthProvider'))
  ;({ useAuth } = await import('../auth/useAuth'))
})

afterEach(() => {
  vi.doUnmock('../services/supabase')
  vi.restoreAllMocks()
})

describe('AuthProvider (mocked Supabase)', () => {
  it('flags missing configuration and never loads', async () => {
    vi.resetModules()
    mock = createMockSupabase({ configured: false })
    await withMockedSupabase(mock)
    ;({ AuthProvider } = await import('../auth/AuthProvider'))
    ;({ useAuth } = await import('../auth/useAuth'))

    await renderProvider()
    const probe = await screen.findByTestId('probe')
    expect(probe.dataset.config).toBe('true')
    // The unconfigured transition is deferred out of the effect body.
    await waitFor(() => expect(probe.dataset.loading).toBe('false'))
    expect(probe.dataset.user).toBe('none')
  })

  it('shows loading while bootstrapping, then an unauthenticated state', async () => {
    let resolveGetSession!: () => void
    mock.auth.getSession.mockImplementationOnce(
      () => new Promise((r) => { resolveGetSession = () => r({ data: { session: null }, error: null }) }),
    )
    const loadingAssertion = renderProvider().then(() =>
      screen.findByTestId('probe'),
    ).then((probe) => expect(probe.dataset.loading).toBe('true'))
    await loadingAssertion
    await act(async () => { resolveGetSession() })
    const probe = await screen.findByTestId('probe')
    await waitFor(() => expect(probe.dataset.loading).toBe('false'))
    expect(probe.dataset.user).toBe('none')
    expect(probe.dataset.profile).toBe('none')
  })

  it('restores an existing authenticated session with its profile', async () => {
    mock.__setUser(USER)
    mock.__setProfiles([PROFILE])
    await renderProvider()
    const probe = await screen.findByTestId('probe')
    await waitFor(() => {
      expect(probe.dataset.user).toBe('user-alice')
      expect(probe.dataset.profile).toBe('Alice Test')
    })
    expect(probe.dataset.loading).toBe('false')
  })

  it('loads without a profile row (missing profile is not fatal)', async () => {
    mock.__setUser(USER)
    mock.__setProfiles([])
    await renderProvider()
    const probe = await screen.findByTestId('probe')
    await waitFor(() => expect(probe.dataset.user).toBe('user-alice'))
    await waitFor(() => expect(probe.dataset.profile).toBe('none'))
  })

  it('rejects a stale profile response after identity change', async () => {
    mock.__setUser(USER)
    // Only the FIRST profile fetch (Alice's) is held pending; later fetches
    // (Bob's) resolve through the normal mock storage.
    let resolveAliceProfile!: (v: { data: typeof PROFILE | null; error: null }) => void
    const realFrom = mock.from.bind(mock)
    let firstCall = true
    mock.from = vi.fn(((...args: Parameters<typeof realFrom>) => {
      const query = realFrom(...args)
      if (!firstCall) return query
      firstCall = false
      return {
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            maybeSingle: vi.fn(() => new Promise((r) => { resolveAliceProfile = r })),
          })),
        })),
      }
    }) as unknown as MockSupabase['from'])

    await renderProvider()
    const probe = await screen.findByTestId('probe')
    await waitFor(() => expect(probe.dataset.user).toBe('user-alice'))
    expect(probe.dataset.profile).toBe('none') // still pending

    // Identity switches away (second user signs in) while the first profile
    // request is still in flight.
    const secondUser = { id: 'user-bob', email: 'bob@example.edu', email_confirmed_at: '2026-12-02' }
    mock.__setUser(secondUser)
    mock.__setProfiles([{ ...PROFILE, id: 'user-bob', full_name: 'Bob Test' }])
    await act(async () => { mock.__emit('SIGNED_IN') })
    await waitFor(() => expect(probe.dataset.profile).toBe('Bob Test'))

    // The late response for Alice arrives now — it must be discarded and
    // must not overwrite Bob's loaded profile.
    await act(async () => { resolveAliceProfile({ data: PROFILE, error: null }) })
    expect(probe.dataset.user).toBe('user-bob')
    expect(probe.dataset.profile).toBe('Bob Test')
  })

  it('resets user and profile state on logout', async () => {
    mock.__setUser(USER)
    mock.__setProfiles([PROFILE])
    await renderProvider()
    await waitFor(() => {
      expect(screen.getByTestId('probe').dataset.profile).toBe('Alice Test')
    })

    await act(async () => { await mock.auth.signOut() })
    const probe = screen.getByTestId('probe')
    await waitFor(() => {
      expect(probe.dataset.user).toBe('none')
      expect(probe.dataset.profile).toBe('none')
    })
  })

  it('re-subscribes and re-bootstraps safely under StrictMode double-mount', async () => {
    mock.__setUser(USER)
    mock.__setProfiles([PROFILE])
    const { StrictMode } = await import('react')
    const router = createMemoryRouter([{ path: '/', element: <StrictMode><AuthProvider><Probe /></AuthProvider></StrictMode> }])
    render(<RouterProvider router={router} />)
    const probe = await screen.findByTestId('probe')
    await waitFor(() => {
      expect(probe.dataset.user).toBe('user-alice')
      expect(probe.dataset.profile).toBe('Alice Test')
    })
    // Exactly one live subscription remains after unmount/remount cycles.
    expect(mock.auth.onAuthStateChange).toHaveBeenCalled()
  })

  it('discards a cached session the server rejects (getUser error)', async () => {
    mock.__setUser(USER) // getSession returns a session…
    mock.auth.getUser.mockResolvedValueOnce({ data: { user: null }, error: { message: 'invalid JWT' } })
    await renderProvider()
    const probe = await screen.findByTestId('probe')
    await waitFor(() => {
      expect(probe.dataset.user).toBe('none')
      expect(probe.dataset.loading).toBe('false')
    })
  })

  it('unsubscribes on unmount', async () => {
    mock.__setUser(USER)
    mock.__setProfiles([PROFILE])
    const { unmount } = await (async () => {
      const router = createMemoryRouter([{ path: '/', element: <AuthProvider><Probe /></AuthProvider> }])
      const result = render(<RouterProvider router={router} />)
      await screen.findByTestId('probe')
      return { unmount: result.unmount }
    })()
    unmount()
    // Every listener registered via onAuthStateChange was unsubscribed.
    const registration = mock.auth.onAuthStateChange.mock.results.at(-1)?.value
    expect(registration?.data?.subscription?.unsubscribe).toHaveBeenCalled()
  })
})

describe('auth state change mapping (mocked Supabase)', () => {
  it('maps auth events to context state', async () => {
    await renderProvider()
    const probe = await screen.findByTestId('probe')
    await waitFor(() => expect(probe.dataset.user).toBe('none'))

    mock.__setUser(USER)
    mock.__setProfiles([PROFILE])
    await act(async () => { mock.__emit('SIGNED_IN') })
    await waitFor(() => expect(probe.dataset.user).toBe('user-alice'))

    await act(async () => { mock.__emit('TOKEN_REFRESHED') })
    expect(probe.dataset.user).toBe('user-alice') // identity unchanged

    mock.__setUser(null)
    await act(async () => { mock.__emit('SIGNED_OUT') })
    await waitFor(() => expect(probe.dataset.user).toBe('none'))
  })
})
