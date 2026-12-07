import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { createMockSupabase, withMockedSupabase, type MockSupabase } from './auth-harness'

let mock: MockSupabase
async function renderAt(path: string) {
  const { AuthProvider } = await import('../auth/AuthProvider')
  const { HouseholdProvider } = await import('../household/HouseholdProvider')
  const { routes } = await import('../routes/routes')
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(<AuthProvider><HouseholdProvider><RouterProvider router={router} /></HouseholdProvider></AuthProvider>)
  return router
}
beforeEach(async () => {
  vi.resetModules()
  mock = createMockSupabase()
  await withMockedSupabase(mock)
  mock.__setUser({ id: 'user-alice', email: 'alice@example.test', email_confirmed_at: '2026-12-01' })
  mock.__setProfiles([{ id: 'user-alice', full_name: 'Alice', avatar_url: null,
    created_at: '2026-12-01', updated_at: '2026-12-01' }])
  mock.__setHouseholds([{ id: 'house-a', name: 'House A' }])
  mock.__setMemberships([{ id: 'member-a', household_id: 'house-a', user_id: 'user-alice', role: 'owner', joined_at: '2026-12-01' }])
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.doUnmock('../services/supabase') })

it.each(['/profile', '/household/setup'])(
  '%s disables duplicate logout, displays safe failure feedback and stays authenticated', async path => {
    let resolve!: (value: Awaited<ReturnType<typeof mock.auth.signOut>>) => void
    mock.auth.signOut.mockReturnValueOnce(new Promise(done => { resolve = done }))
    const router = await renderAt(path)
    const user = userEvent.setup()
    const button = await screen.findByRole('button', { name: /log out/i })
    await user.click(button)
    await waitFor(() => expect(mock.auth.signOut).toHaveBeenCalledTimes(1))
    expect(button).toBeDisabled()
    expect(button).toHaveAttribute('aria-busy', 'true')
    await user.click(button)
    expect(mock.auth.signOut).toHaveBeenCalledTimes(1)
    await act(async () => { resolve({ error: { message: 'Failed to fetch: secret provider detail' } }) })
    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot reach the server')
    expect(screen.queryByText(/secret provider detail/)).not.toBeInTheDocument()
    expect(router.state.location.pathname).toBe(path)
    expect(mock.__getUser()?.id).toBe('user-alice')
    expect(screen.getByRole('button', { name: /log out/i })).toBeEnabled()
  },
)

it.each(['/profile', '/household/setup'])(
  '%s allows an explicit retry after failure and navigates only after success', async path => {
    mock.auth.signOut.mockResolvedValueOnce({ error: { message: 'Failed to fetch' } })
    const router = await renderAt(path)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /log out/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot reach the server')
    expect(router.state.location.pathname).toBe(path)
    await user.click(screen.getByRole('button', { name: /log out/i }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
    expect(mock.auth.signOut).toHaveBeenCalledTimes(2)
    expect(mock.__getUser()).toBeNull()
  },
)

it('does not navigate or show an old logout error over a newer profile identity', async () => {
  let resolve!: (value: Awaited<ReturnType<typeof mock.auth.signOut>>) => void
  mock.auth.signOut.mockReturnValueOnce(new Promise(done => { resolve = done }))
  const router = await renderAt('/profile')
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: /log out/i }))
  await waitFor(() => expect(mock.auth.signOut).toHaveBeenCalledTimes(1))
  await act(async () => {
    mock.__setUser({ id: 'user-bob', email: 'bob@example.test', email_confirmed_at: '2026-12-01' })
    mock.__emit('SIGNED_IN')
  })
  expect(await screen.findByText('bob@example.test')).toBeInTheDocument()
  await act(async () => { resolve({ error: { message: 'Failed to fetch' } }) })
  expect(router.state.location.pathname).toBe('/profile')
  expect(screen.getByText('bob@example.test')).toBeInTheDocument()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it('C2 never redisplays a stored logout failure after mounted identity A to B to A', async () => {
  const { AuthContext } = await import('../auth/AuthContext')
  const { useSignOutAction } = await import('../auth/useSignOutAction')
  const signOut = vi.fn().mockRejectedValue({ code: 'NETWORK_ERROR', message: 'Failed to fetch' })
  const value = (id: string) => ({
    currentUser: { id, email: null, emailConfirmed: true }, profile: null, authLoading: false,
    configMissing: false, signingOut: false, error: null, signOut,
    signIn: vi.fn(), signUp: vi.fn(), refreshProfile: vi.fn(),
  })
  function LogoutProbe() {
    const { handleSignOut, logoutError } = useSignOutAction()
    return <><button onClick={() => void handleSignOut()}>Audit logout</button>
      {logoutError && <p role="alert">{logoutError}</p>}</>
  }
  const router = createMemoryRouter([{ path: '/profile', element: <LogoutProbe /> }], { initialEntries: ['/profile'] })
  const tree = (id: string) => <AuthContext.Provider value={value(id)}><RouterProvider router={router} /></AuthContext.Provider>
  const view = render(tree('user-a'))
  await userEvent.setup().click(screen.getByRole('button', { name: 'Audit logout' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Sign-out was not confirmed')
  view.rerender(tree('user-b'))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  view.rerender(tree('user-a'))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(signOut).toHaveBeenCalledTimes(1)
})
