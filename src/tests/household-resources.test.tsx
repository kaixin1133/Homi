import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ load: vi.fn(), mutate: vi.fn(), scope: { household: 'house-a', generation: 1 } }))
vi.mock('../auth', () => ({ useAuth: () => ({ currentUser: { id: 'user-a' } }) }))
vi.mock('../household', () => ({ useActiveHousehold: () => ({
  status: 'ready', activeHouseholdId: mocks.scope.household, activeHousehold: { id: mocks.scope.household, name: mocks.scope.household === 'house-a' ? 'Actual household A' : 'Actual household B' },
  scopeGeneration: mocks.scope.generation, role: 'owner', members: [{ membershipId: 'membership-a', userId: 'user-a', fullName: 'Actual member', role: 'owner' }],
  captureScope: capture,
}) }))
function capture(id?: string) {
  const generation = mocks.scope.generation
  return () => id === mocks.scope.household && generation === mocks.scope.generation
}
vi.mock('../features/household/resources.service', async importOriginal => {
  const original = await importOriginal<typeof import('../features/household/resources.service')>()
  return { ...original, loadResources: mocks.load, mutateResource: mocks.mutate }
})
import { HouseholdPage } from '../features/household/HouseholdPage'
import { ResourceError, RESOURCE_COLLECTIONS } from '../features/household/resources.service'

const snapshot = () => Object.fromEntries(RESOURCE_COLLECTIONS.map(key => [key, []]))
const page = () => <MemoryRouter initialEntries={['/household']}><Routes><Route path="/household/*" element={<HouseholdPage />} /></Routes></MemoryRouter>
beforeEach(() => {
  vi.resetAllMocks()
  mocks.scope.household = 'house-a'
  mocks.scope.generation = 1
  mocks.load.mockResolvedValue(snapshot())
  mocks.mutate.mockResolvedValue('new-id')
})

it('renders actual household members and management links instead of the placeholder', async () => {
  render(page())
  expect(await screen.findByText('Actual household A')).toBeInTheDocument()
  expect(screen.getByText(/Actual member/)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Manage members' })).toHaveAttribute('href', '/household/manage')
  expect(screen.getByRole('link', { name: 'Manage invitations' })).toHaveAttribute('href', '/household/invitations')
  await waitFor(() => expect(mocks.load).toHaveBeenCalledWith('house-a'))
  expect(screen.queryByText('Not implemented yet')).not.toBeInTheDocument()
})

it('keeps real household membership visible when the Resources schema is missing', async () => {
  mocks.load.mockRejectedValue(new ResourceError('SETUP_REQUIRED', 'Resources database setup required.'))
  render(page())
  expect(await screen.findByRole('alert')).toHaveTextContent('Resources database setup required.')
  expect(screen.getByText(/Actual member/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Retry loading' })).toBeEnabled()
})

it('shows an empty real collection rather than fictional seeded items', async () => {
  render(page())
  await waitFor(() => expect(screen.queryByText('Loading household resources.')).not.toBeInTheDocument())
  fireEvent.click(screen.getByRole('link', { name: 'Shared Items' }))
  expect(screen.getByText(/No items match|No shared items|Nothing here/i)).toBeInTheDocument()
  expect(screen.queryByText('Rice cooker')).not.toBeInTheDocument()
})

it('discards a delayed response after changing household generation', async () => {
  let resolve!: (value: unknown) => void
  mocks.load.mockReturnValueOnce(new Promise(done => { resolve = done }))
  const view = render(page())
  await waitFor(() => expect(mocks.load).toHaveBeenCalledTimes(1))
  mocks.scope.household = 'house-b'
  mocks.scope.generation += 1
  view.rerender(page())
  await waitFor(() => expect(mocks.load).toHaveBeenCalledWith('house-b'))
  await act(async () => resolve({ ...snapshot(), items: [{ id: 'old', household_id: 'house-a', name: 'Old private item', item_kind: 'asset' }] }))
  fireEvent.click(screen.getByRole('link', { name: 'Shared Items' }))
  expect(screen.queryByText('Old private item')).not.toBeInTheDocument()
  expect(screen.getByText('Actual household B')).toBeInTheDocument()
})

it('distinguishes a saved mutation from a subsequent failed refresh', async () => {
  mocks.load.mockResolvedValueOnce(snapshot()).mockRejectedValueOnce(new Error('offline'))
  render(page())
  await waitFor(() => expect(screen.queryByText('Loading household resources.')).not.toBeInTheDocument())
  fireEvent.click(screen.getByRole('link', { name: 'Shopping Lists' }))
  fireEvent.click(screen.getByRole('button', { name: /New list/ }))
  fireEvent.change(screen.getByLabelText('List name'), { target: { value: 'Real groceries' } })
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^Create list$/ }))
  expect(await screen.findByText(/The change was saved, but refreshing failed/)).toBeInTheDocument()
  expect(mocks.mutate).toHaveBeenCalledExactlyOnceWith('house-a', 'list.create', { name: 'Real groceries' })
})

it('keeps Developer 04 list form open with server failure feedback and no optimistic success', async () => {
  mocks.mutate.mockRejectedValue(new ResourceError('DENIED', 'You cannot create this list.'))
  render(page())
  await waitFor(() => expect(screen.queryByText('Loading household resources.')).not.toBeInTheDocument())
  fireEvent.click(screen.getByRole('link', { name: 'Shopping Lists' }))
  fireEvent.click(screen.getByRole('button', { name: /New list/ }))
  fireEvent.change(screen.getByLabelText('List name'), { target: { value: 'Keep this draft' } })
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^Create list$/ }))
  await waitFor(() => expect(within(screen.getByRole('dialog')).getByRole('alert')).toHaveTextContent('You cannot create this list.'))
  expect(screen.getByLabelText('List name')).toHaveValue('Keep this draft')
  expect(screen.queryByText('Saved to your household.')).not.toBeInTheDocument()
  expect(mocks.mutate).toHaveBeenCalledTimes(1)
})
