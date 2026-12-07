import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'

/**
 * MOCKED-Supabase tests: production-route guard checks render through the
 * auth provider against a mock client (no session). /dev previews never
 * touch the auth client at all.
 */
import { createMockSupabase, withMockedSupabase, type MockSupabase } from './auth-harness'

let mock: MockSupabase
let AuthProvider: typeof import('../auth/AuthProvider').AuthProvider
let HouseholdProvider: typeof import('../household/HouseholdProvider').HouseholdProvider

beforeEach(async () => {
  vi.resetModules()
  mock = createMockSupabase()
  await withMockedSupabase(mock)
  ;({ AuthProvider } = await import('../auth/AuthProvider'))
  ;({ HouseholdProvider } = await import('../household/HouseholdProvider'))
})

afterEach(() => {
  vi.doUnmock('../services/supabase')
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('development preview isolation', () => {
  it.each(['/dev', '/dev/finance', '/dev/chores', '/dev/household'])('opens %s without a session', async (path) => {
    const fetchSpy = vi.fn(() => { throw new Error('Preview attempted a network request') })
    vi.stubGlobal('fetch', fetchSpy)
    const xhrSpy = vi.spyOn(XMLHttpRequest.prototype, 'open')
    const { routes } = await import('../routes/routes')
    const router = createMemoryRouter(routes, { initialEntries: [path] })
    render(
      <AuthProvider>
        <HouseholdProvider>
          <RouterProvider router={router} />
        </HouseholdProvider>
      </AuthProvider>,
    )
    // The /dev/* chunks grew with F5/F6 previews; under full-suite parallel load the
    // lazy transform can exceed the 5s default, so allow a longer window.
    expect(await screen.findByRole('navigation', { name: 'Development previews' }, { timeout: 15000 })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe(path)
    expect(screen.queryByRole('heading', { name: /welcome back/i })).not.toBeInTheDocument()
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(xhrSpy).not.toHaveBeenCalled()
  })

  it('keeps production route guards intact', async () => {
    const { routes } = await import('../routes/routes')
    const router = createMemoryRouter(routes, { initialEntries: ['/chores'] })
    render(
      <AuthProvider>
        <HouseholdProvider>
          <RouterProvider router={router} />
        </HouseholdProvider>
      </AuthProvider>,
    )
    expect(await screen.findByRole('heading', { name: /welcome back/i })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/login')
  })

  it('does not register preview routes when DEV is false', async () => {
    vi.stubEnv('DEV', false)
    vi.resetModules()
    const { routes: productionRoutes } = await import('../routes/routes')
    expect(productionRoutes.some((route) => route.path?.startsWith('/dev'))).toBe(false)
  })
})
