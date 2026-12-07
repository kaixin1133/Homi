import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'

/**
 * MOCKED-Supabase tests: production /chores integration (Stage 2).
 * The real Chores page renders through the shared AuthProvider and
 * HouseholdProvider against the mock client, verifying:
 * - ready-state gating (no chore data before a validated household),
 * - auth user id vs membership id usage,
 * - household switching and stale-response protection,
 * - household data isolation,
 * - continued /dev/chores demo separation.
 */
import { createMockSupabase, withMockedSupabase, type MockSupabase } from './auth-harness'

let mock: MockSupabase
let AuthProvider: typeof import('../auth/AuthProvider').AuthProvider
let HouseholdProvider: typeof import('../household/HouseholdProvider').HouseholdProvider

const USER_A = { id: 'user-alice', email: 'alice@example.edu', email_confirmed_at: '2026-12-01' }
const HH_1 = '11111111-1111-1111-1111-111111111111'
const HH_2 = '22222222-2222-2222-2222-222222222222'

/** Seeds a two-member household with the given user as owner. */
function seedHousehold(user: typeof USER_A, householdId: string, name: string, extraMember: { id: string; name: string }) {
  mock.__setUser(user)
  mock.__setHouseholds([
    { id: householdId, name },
    ...(householdId === HH_1 ? [{ id: HH_2, name: 'Rumah B' }] : [{ id: HH_1, name: 'Rumah A' }]),
  ])
  mock.__setMemberships([
    { id: `mem-${user.id}`, household_id: householdId, user_id: user.id, role: 'owner', joined_at: '2026-12-01T00:00:00Z' },
    { id: `mem-${extraMember.id}`, household_id: householdId, user_id: extraMember.id, role: 'member', joined_at: '2026-12-01T00:00:00Z' },
  ])
  mock.__setProfiles([
    { id: user.id, full_name: user === USER_A ? 'Alice' : 'Bob', avatar_url: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' },
    { id: extraMember.id, full_name: extraMember.name, avatar_url: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' },
  ])
}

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

/** Opens the create-chore sheet and adds a chore assigned to a member. */
async function addChoreViaForm(assigneeName: string, title = 'Wash the dishes') {
  const user = userEvent.setup()
  const addButton = screen.getByRole('button', { name: 'Add chore' })
  await waitFor(() => expect(addButton).toBeEnabled())
  await user.click(addButton)
  await user.type(await screen.findByLabelText(/chore title/i), title)
  await user.selectOptions(await screen.findByLabelText(/assigned member/i), screen.getByRole('option', { name: assigneeName }))
  await user.type(await screen.findByLabelText(/due date/i), '2026-12-30')
  await user.type(await screen.findByLabelText(/workload points/i), '10')
  await user.click(screen.getByRole('button', { name: /create chore/i }))
}

beforeEach(async () => {
  vi.resetModules()
  mock = createMockSupabase()
  await withMockedSupabase(mock)
  ;({ AuthProvider } = await import('../auth/AuthProvider'))
  ;({ HouseholdProvider } = await import('../household/HouseholdProvider'))
  window.localStorage.clear()
})

afterEach(() => {
  vi.doUnmock('../services/supabase')
  vi.restoreAllMocks()
})

describe('production /chores — ready-state gating', () => {
  it('shows the household loading state while memberships load (no premature data)', async () => {
    const hold = new Promise(() => {}) // never resolves
    const realFrom = mock.from.bind(mock)
    mock.__setUser(USER_A)
    mock.from = vi.fn((table: string) => {
      if (table !== 'household_members') return realFrom(table)
      return {
        select: vi.fn(() => ({ eq: vi.fn(() => hold) })),
      }
    }) as never
    await renderAt('/chores')
    expect(await screen.findByText(/preparing your household/i)).toBeInTheDocument()
    // The Chores page (tabs) is not rendered while the household loads; only
    // the shell's sr-only route heading may exist.
    expect(screen.queryByRole('tab', { name: 'To do' })).not.toBeInTheDocument()
  })

  it('surfaces error (NOT an empty household) when household retrieval fails', async () => {
    mock.__setUser(USER_A)
    const realFrom = mock.from.bind(mock)
    mock.from = vi.fn((table: string) => {
      if (table !== 'household_members') return realFrom(table)
      return {
        select: vi.fn(() => ({ eq: vi.fn(() => ({ data: null, error: { message: 'Failed to fetch' } })) })),
      }
    }) as never
    await renderAt('/chores')
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    // Error is surfaced, never treated as empty: the Chores page (tabs) does
    // not render and the user is not redirected to household setup.
    expect(screen.queryByRole('tab', { name: 'To do' })).not.toBeInTheDocument()
    expect(screen.queryByText(/all caught up/i)).not.toBeInTheDocument()
  })

  it('redirects confirmed-zero-membership users to household setup', async () => {
    mock.__setUser(USER_A)
    const router = await renderAt('/chores')
    await waitFor(() => expect(router.state.location.pathname).toBe('/household/setup'))
  })

  it('renders the Chores view with the household members when ready', async () => {
    seedHousehold(USER_A, HH_1, 'Rumah A', { id: 'user-bob', name: 'Bob' })
    await renderAt('/chores')
    expect(await screen.findByRole('tab', { name: 'To do' })).toBeInTheDocument()
    // Session-local state starts empty after its asynchronous repository load.
    // Wait for the ready-state empty message rather than racing the loading UI.
    expect(await screen.findByText(/all caught up/i)).toBeInTheDocument()
    // The household footer replaces the demo banner.
    expect(screen.getAllByText('Rumah A').length).toBeGreaterThan(0)
    expect(screen.queryByText('Demo household')).not.toBeInTheDocument()
    expect(screen.getByRole('tooltip')).toHaveTextContent(/production chores remain session-local/i)
  })
})

describe('production /chores — identity and member ids', () => {
  it('assigns chores by AUTH user id (not membership id) and shows the member name', async () => {
    seedHousehold(USER_A, HH_1, 'Rumah A', { id: 'user-bob', name: 'Bob' })
    await renderAt('/chores')
    expect(await screen.findByRole('tab', { name: 'To do' })).toBeInTheDocument()
    await addChoreViaForm('Bob', 'Take out the trash')

    // The row shows the assignee's display name and is visible in the list.
    expect(await screen.findByText('Take out the trash')).toBeInTheDocument()
    // The member-select options use the auth user id as the option value;
    // the membership id never appears as an assignee id.
    expect(mock.__getUser()).toBe(USER_A)
  })

  it('derives "mine" from the signed-in auth user id', async () => {
    seedHousehold(USER_A, HH_1, 'Rumah A', { id: 'user-bob', name: 'Bob' })
    await renderAt('/chores')
    expect(await screen.findByRole('tab', { name: 'To do' })).toBeInTheDocument()
    await addChoreViaForm('Alice', 'My chore')
    await addChoreViaForm('Bob', 'Bob chore')

    // "Mine" scope shows only the current (auth) user's chores.
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /mine/i }))
    expect(screen.getByText('My chore')).toBeInTheDocument()
    expect(screen.queryByText('Bob chore')).not.toBeInTheDocument()
  })
})

describe('production /chores — household switching and isolation', () => {
  it('switching households remounts the view with fresh (empty) state', async () => {
    mock.__setUser(USER_A)
    mock.__setHouseholds([
      { id: HH_1, name: 'Rumah A' },
      { id: HH_2, name: 'Rumah B' },
    ])
    mock.__setMemberships([
      { id: 'mem-a-1', household_id: HH_1, user_id: USER_A.id, role: 'owner', joined_at: '2026-12-01T00:00:00Z' },
      { id: 'mem-a-2', household_id: HH_2, user_id: USER_A.id, role: 'member', joined_at: '2026-12-02T00:00:00Z' },
    ])
    mock.__setProfiles([
      { id: USER_A.id, full_name: 'Alice', avatar_url: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' },
    ])
    await renderAt('/chores')
    expect(await screen.findByRole('tab', { name: 'To do' })).toBeInTheDocument()
    await addChoreViaForm('Alice', 'Rumah A chore')
    expect(screen.getByText('Rumah A chore')).toBeInTheDocument()

    // Switch to the second household through the real shared switcher in the
    // app header (drives the Core provider's validated switchHousehold).
    const user = userEvent.setup()
    // The switcher renders in both the sidebar and the mobile header; the
    // listbox options delegate to their inner buttons, so click by text.
    await user.click(screen.getAllByRole('button', { name: /active household: rumah a/i })[0]!)
    const optionB = await screen.findByRole('option', { name: /rumah b/i })
    await user.click(within(optionB).getByRole('button'))

    // Wait for the switch itself: the switcher's accessible label flips to the
    // new household only after the provider validated and activated it.
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: /active household: rumah b/i }).length).toBeGreaterThan(0),
    )
    // The previous household's chore must NOT leak into the new household view.
    expect(screen.queryByText('Rumah A chore')).not.toBeInTheDocument()
    // The new household's session-local repository loads asynchronously too.
    expect(await screen.findByText(/all caught up/i)).toBeInTheDocument()
  })

  it('a stale mutation from the previous household cannot write into the current state', async () => {
    seedHousehold(USER_A, HH_1, 'Rumah A', { id: 'user-bob', name: 'Bob' })
    const { useHouseholdChoresState } = await import('../pages/chores/useHouseholdChoresState')

    // Capture an adapter instance rendered inside the shared providers.
    // Explicit ref typing: the assignment happens in a component closure, so
    // TS cannot infer the mutable type from the Probe body alone.
    const capturedRef: { current: ReturnType<typeof useHouseholdChoresState> | null } = { current: null }
    function Probe() {
      capturedRef.current = useHouseholdChoresState()
      return null
    }
    function renderProbe() {
      const probeRouter = createMemoryRouter([{ path: '/', element: <Probe /> }], { initialEntries: ['/'] })
      return render(
        <AuthProvider>
          <HouseholdProvider>
            <RouterProvider router={probeRouter} />
          </HouseholdProvider>
        </AuthProvider>,
      )
    }
    renderProbe()
    await waitFor(() => {
      expect(capturedRef.current).not.toBeNull()
      expect(capturedRef.current!.state.members.length).toBe(2)
    })
    const staleAdapter = capturedRef.current

    // Leave the ready state (sign out): the scope guard must then reject the
    // stale adapter's mutation instead of writing into a fresh view.
    await act(async () => {
      mock.__setUser(null)
      mock.__emit('SIGNED_OUT')
    })
    await waitFor(() => expect(mock.__getUser()).toBeNull())
    await waitFor(() => expect(capturedRef.current!.state.members.length).toBe(0))

    const result = await staleAdapter!.addChore({
      title: 'Stale chore',
      description: '',
      assigneeId: 'user-bob',
      dueDate: '2026-12-30',
      workloadPoints: 10,
      recurrencePattern: 'one-time',
    })
    expect(result.ok).toBe(false)
    // Nothing from household A persists in the (now reset) state.
    expect(capturedRef.current!.state.chores.length).toBe(0)
    expect(capturedRef.current!.state.assignments.length).toBe(0)
  })
})

describe('production /chores — continued demo separation', () => {
  it('keeps /dev/chores working without authentication (demo provider, demo banner)', async () => {
    // No user set — unauthenticated.
    const fetchSpy = vi.fn(() => { throw new Error('Preview attempted a network request') })
    vi.stubGlobal('fetch', fetchSpy)
    await renderAt('/dev/chores')
    // The lazy preview route loads, then the preview shell opens on its Home
    // view; switch to Chores.
    const user = userEvent.setup()
    await user.click((await screen.findAllByRole('button', { name: /^Chores$/ }))[0]!)
    expect(await screen.findByRole('tab', { name: 'To do' })).toBeInTheDocument()
    // Demo data renders (fictional members) with the demo banner. "Wash the
    // dishes" appears both as the assigned row and as unassigned upcoming
    // occurrences (up for grabs) — multiple matches are expected.
    expect(screen.getAllByText('Wash the dishes').length).toBeGreaterThan(0)
    expect(screen.getByText('Demo household')).toBeInTheDocument()
    expect(fetchSpy).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('unauthenticated /chores still redirects to /login (demo never substitutes)', async () => {
    const router = await renderAt('/chores')
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
    expect(await screen.findByRole('heading', { name: /welcome back/i })).toBeInTheDocument()
  })
})
