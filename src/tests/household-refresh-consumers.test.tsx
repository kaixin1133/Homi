import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { createContext, useContext } from 'react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { HouseholdSetupPage } from '../pages/HouseholdSetupPage'
import type { HouseholdRefreshResult } from '../household/household.types'

const Generation = createContext(0)

const mocks = vi.hoisted(() => ({
  refresh: vi.fn<() => Promise<HouseholdRefreshResult>>(),
  switchHousehold: vi.fn(), createHousehold: vi.fn(),
}))
vi.mock('../auth', () => ({ useAuth: () => ({ authLoading: false, signOut: vi.fn() }) }))
// The shared logout action imports the same hook directly; keep this fixture
// provider-free without changing any refresh-contract assertions.
vi.mock('../auth/useAuth', () => ({
  useAuth: () => ({ currentUser: null, signingOut: false, signOut: vi.fn() }),
}))
vi.mock('../household/useActiveHousehold', () => ({
  useActiveHousehold: () => ({
    memberships: [], status: 'empty', refreshMemberships: mocks.refresh,
    scopeGeneration: useContext(Generation), captureScope: () => () => true,
    switchHousehold: mocks.switchHousehold,
  }),
}))
vi.mock('../household', () => ({
  createHousehold: mocks.createHousehold,
  joinHouseholdByInvitation: vi.fn(), isHouseholdServiceError: () => false,
}))

beforeEach(() => {
  vi.resetAllMocks()
  mocks.createHousehold.mockResolvedValue('new-household')
  mocks.switchHousehold.mockResolvedValue(true)
})
afterEach(cleanup)

async function create() {
  const router = createMemoryRouter([
    { path: '/household/setup', element: <HouseholdSetupPage /> },
    { path: '/home', element: <div>Home destination</div> },
  ], { initialEntries: ['/household/setup'] })
  render(<RouterProvider router={router} />)
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: /create a household/i }))
  await user.type(screen.getByLabelText(/household name/i), 'Test household')
  await user.click(screen.getByRole('button', { name: /create household/i }))
  await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1))
  return router
}

it('does not switch or navigate when a successful mutation refresh is superseded', async () => {
  mocks.refresh.mockResolvedValue({ ok: false, reason: 'superseded' })
  const router = await create()
  expect(mocks.createHousehold).toHaveBeenCalledTimes(1)
  expect(mocks.switchHousehold).not.toHaveBeenCalled()
  expect(router.state.location.pathname).toBe('/household/setup')
  expect(screen.queryByText(/was created, but we could not confirm/i)).not.toBeInTheDocument()
})

it('distinguishes a saved mutation from refresh failure without attempting a switch', async () => {
  mocks.refresh.mockResolvedValue({ ok: false, reason: 'failed', error: {
    code: 'NETWORK_ERROR', message: 'Cannot reach the server.',
  } })
  const router = await create()
  expect(await screen.findByText(/was created, but we could not confirm/i)).toBeInTheDocument()
  expect(mocks.createHousehold).toHaveBeenCalledTimes(1)
  expect(mocks.switchHousehold).not.toHaveBeenCalled()
  expect(router.state.location.pathname).toBe('/household/setup')
})

it('switches and navigates only after a successful refresh', async () => {
  mocks.refresh.mockResolvedValue({ ok: true })
  const router = await create()
  await waitFor(() => expect(router.state.location.pathname).toBe('/home'))
  expect(mocks.switchHousehold).toHaveBeenCalledExactlyOnceWith('new-household')
})

it('onboarding can select its result after its own refresh commits a new data generation', async () => {
  let resolve!: (result: HouseholdRefreshResult) => void
  mocks.refresh.mockReturnValueOnce(new Promise(done => { resolve = done }))
  const router = createMemoryRouter([
    { path: '/household/setup', element: <HouseholdSetupPage /> },
    { path: '/home', element: <div>Home destination</div> },
  ], { initialEntries: ['/household/setup'] })
  const view = render(<Generation.Provider value={0}><RouterProvider router={router} /></Generation.Provider>)
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: /create a household/i }))
  await user.type(screen.getByLabelText(/household name/i), 'Test household')
  await user.click(screen.getByRole('button', { name: /^create household$/i }))
  await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1))
  // Commit a new data scope before releasing the caller's refresh promise.
  view.rerender(<Generation.Provider value={1}><RouterProvider router={router} /></Generation.Provider>)
  await act(async () => { resolve({ ok: true }) })
  await waitFor(() => expect(router.state.location.pathname).toBe('/home'))
  expect(mocks.switchHousehold).toHaveBeenCalledExactlyOnceWith('new-household')
})
