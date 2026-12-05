import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'

/**
 * MOCKED-Supabase routing tests (Prompt 03): the route table renders inside
 * the AuthProvider against a mock auth client with no session (matching the
 * previous always-redirect guard behaviour for unauthenticated visitors).
 * Authenticated routing is covered in protected-routes.test.tsx.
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

describe('Routing', () => {
  it('renders the landing page at /', async () => {
    await renderAt('/')
    expect(screen.getByText('Make room for better living.')).toBeInTheDocument()
  })

  it('renders the login page at /login', async () => {
    await renderAt('/login')
    expect(await screen.findByRole('heading', { name: /welcome back/i })).toBeInTheDocument()
  })

  it('renders the register page at /register', async () => {
    await renderAt('/register')
    expect(await screen.getByRole('heading', { name: /create your account/i })).toBeInTheDocument()
  })

  it('redirects the unauthenticated household setup route to /login', async () => {
    const router = await renderAt('/household/setup')
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
    expect(await screen.findByRole('heading', { name: /welcome back/i })).toBeInTheDocument()
  })

  it('renders the auth callback page at /auth/callback', async () => {
    await renderAt('/auth/callback')
    // With no session and no error params the callback reports no-session.
    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })

  it('redirects protected routes to /login while unauthenticated', async () => {
    const router = await renderAt('/finance')
    expect(await screen.findByRole('heading', { name: /welcome back/i })).toBeInTheDocument()
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
    expect(screen.queryByText('Not implemented yet')).not.toBeInTheDocument()
  })

  it('shows the not-found state for unknown routes', async () => {
    await renderAt('/does-not-exist')
    expect(await screen.findByRole('heading', { name: /page not found/i })).toBeInTheDocument()
  })
})
