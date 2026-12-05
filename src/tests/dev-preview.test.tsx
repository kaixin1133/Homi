import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { routes } from '../routes/routes'

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('development preview isolation', () => {
  it.each(['/dev', '/dev/finance', '/dev/chores', '/dev/household'])('opens %s without a session', async (path) => {
    const fetchSpy = vi.fn(() => { throw new Error('Preview attempted a network request') })
    vi.stubGlobal('fetch', fetchSpy)
    const xhrSpy = vi.spyOn(XMLHttpRequest.prototype, 'open')
    const router = createMemoryRouter(routes, { initialEntries: [path] })
    render(<RouterProvider router={router} />)
    // The /dev/* chunks grew with F5/F6 previews; under full-suite parallel load the
  // lazy transform can exceed the 5s default, so allow a longer window.
    expect(await screen.findByRole('navigation', { name: 'Development previews' }, { timeout: 15000 })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe(path)
    expect(screen.queryByRole('heading', { name: /welcome back/i })).not.toBeInTheDocument()
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(xhrSpy).not.toHaveBeenCalled()
  })

  it('keeps production route guards intact', async () => {
    const router = createMemoryRouter(routes, { initialEntries: ['/chores'] })
    render(<RouterProvider router={router} />)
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
