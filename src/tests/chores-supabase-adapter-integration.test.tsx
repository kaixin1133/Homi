import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, waitFor } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'

/**
 * ISOLATED adapter-level integration tests for useHouseholdChoresState with
 * the Supabase repository exercised end-to-end through a MOCKED client.
 *
 * These render the real production adapter inside the shared
 * AuthProvider/HouseholdProvider (household context ready), with the
 * repository-selection module forced to the Supabase repository and the
 * chores tables/RPC served by an in-memory mock. They verify the integration
 * behaviours Developer 01 directed (37c2bcf follow-up):
 * - visible loading → ready phases on the happy path, error + retry on failure
 * - authoritative contribution totals including former members
 * - exchange expiry feedback on accept
 * - saved-but-refresh-failed distinguished from mutation failure
 *
 * PRODUCTION CONFIGURATION IS UNTOUCHED: these tests doMock the environment
 * selector; the real default remains session-local (covered by
 * chores-integration.test.tsx and a repositorySelection test).
 */
import { createMockSupabase, withMockedSupabase, type MockSupabase } from './auth-harness'

/**
 * The Supabase repository factory is imported DYNAMICALLY inside the mock
 * factory so the mocked services/supabase module (installed per-test by
 * withMockedSupabase) is the one choresClient resolves — a static import
 * would bind the real unconfigured module and every load would fail with
 * CONFIG_MISSING.
 */
async function createSupabaseChoresRepository() {
  const mod = await import('../chores/supabaseChoresRepository')
  return mod.createSupabaseChoresRepository()
}

let mock: MockSupabase
let AuthProvider: typeof import('../auth/AuthProvider').AuthProvider
let HouseholdProvider: typeof import('../household/HouseholdProvider').HouseholdProvider

const USER_A = { id: 'user-alice', email: 'alice@example.edu', email_confirmed_at: '2026-12-01' }
const HH_1 = '11111111-1111-1111-1111-111111111111'
const BOB = 'user-bob'

/**
 * In-memory chores store serving the repository's four read surfaces and the
 * RPCs it calls. Mirrors migrations 00020–00024 semantics closely enough for
 * adapter verification (RLS surfaces by household; RPC state transitions).
 */
interface BackendAssignment {
  [key: string]: unknown
  id: string
  household_id: string
  chore_id: string
  due_date: string
  assignee_id: string | null
  workload_points: number
  source: string
  completed_date: string | null
  completed_at: string | null
  credited_member_id: string | null
  retired_date: string | null
  created_by: string
  created_at: string
  updated_at: string
}

function createChoresBackend() {
  const chores: Array<Record<string, unknown> & { id: string; household_id: string }> = []
  const assignments: BackendAssignment[] = []
  const availability: Array<Record<string, unknown> & { id: string; household_id: string }> = []
  const exchanges: Array<Record<string, unknown> & { id: string; household_id: string }> = []
  const rpcErrors = new Map<string, { message: string } | null>()
  return {
    __seedChore(householdId: string, id: string, updated_at: string) {
      chores.push({
        id, household_id: householdId, title: 'Wash the dishes', description: null,
        workload_points: 5, start_date: '2026-12-01', recurrence_pattern: 'weekly',
        archived_at: null, archived_by: null, created_by: USER_A.id,
        created_at: '2026-12-01T00:00:00Z', updated_at,
      })
    },
    __seedAssignment(householdId: string, id: string, choreId: string, assigneeId: string | null) {
      assignments.push({
        id, household_id: householdId, chore_id: choreId, due_date: '2026-12-07',
        assignee_id: assigneeId, workload_points: 5, source: 'manual',
        completed_date: null, completed_at: null, credited_member_id: null,
        retired_date: null, created_by: USER_A.id,
        created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z',
      } satisfies BackendAssignment)
    },
    __seedExchange(householdId: string, id: string, status: string, requester: string, target: string) {
      exchanges.push({
        id, household_id: householdId, requester_id: requester, target_member_id: target,
        offered_assignment_id: 'asgn-1', wanted_assignment_id: null, status,
        offered_due_date: '2026-12-07', offered_workload_points: 5,
        wanted_due_date: null, wanted_workload_points: null,
        requested_date: '2026-12-06', decided_date: null, decided_at: null,
        created_at: '2026-12-06T00:00:00Z', updated_at: '2026-12-06T00:00:00Z',
      })
    },
    /** Marks a seeded assignment completed with permanent attribution. */
    __markCompleted(assignmentId: string, creditedMemberId: string) {
      const row = assignments.find((a) => a.id === assignmentId)
      if (row === undefined) throw new Error(`no such assignment: ${assignmentId}`)
      row.completed_date = '2026-12-05'
      row.completed_at = '2026-12-05T00:00:00Z'
      row.credited_member_id = creditedMemberId
    },
    __setRpcError(fn: string, error: { message: string } | null) {
      rpcErrors.set(fn, error)
    },
    __install(client: MockSupabase) {
      const realFrom = client.from.bind(client)
      client.from = vi.fn((table: string) => {
        if (table === 'chores' || table === 'chore_assignments' || table === 'chore_availability_visible' || table === 'chore_exchanges') {
          const rows: Array<Record<string, unknown>> =
            table === 'chores' ? chores :
            table === 'chore_assignments' ? assignments :
            table === 'chore_exchanges' ? exchanges : availability
          const filters: Array<{ column: string; value: unknown }> = []
          const b = {
            select: vi.fn(() => b),
            eq: vi.fn((c: string, v: unknown) => { filters.push({ column: c, value: v }); return b }),
            order: vi.fn(() => b),
            maybeSingle: vi.fn(async () => ({
              data: rows.filter((r) => filters.every((f) => r[f.column] === f.value))[0] ?? null,
              error: null,
            })),
            then: (resolve: (value: unknown) => unknown) =>
              Promise.resolve({
                data: rows.filter((r) => filters.every((f) => r[f.column] === f.value)),
                error: null,
              }).then(resolve) as never,
          }
          return b
        }
        return realFrom(table)
      }) as never
      client.rpc = vi.fn(async (fn: string, args: Record<string, unknown> = {}) => {
        const err = rpcErrors.get(fn)
        if (err !== undefined && err !== null) return { data: null, error: err }
        if (fn === 'complete_chore_assignment') {
          const row = assignments.find((a) => a.id === args.p_assignment_id)
          if (row === undefined) return { data: null, error: { message: 'ASSIGNMENT_NOT_FOUND' } }
          if (row.completed_date !== null) return { data: null, error: { message: 'ALREADY_COMPLETED' } }
          row.completed_date = '2026-12-07'
          return { data: row.workload_points, error: null }
        }
        if (fn === 'get_chore_contribution_totals') {
          const totals = new Map<string, { member_id: string; completed_count: number; completed_points: number; outstanding_points: number }>()
          const bump = (id: string, completed: boolean, pts: number) => {
            const row = totals.get(id) ?? { member_id: id, completed_count: 0, completed_points: 0, outstanding_points: 0 }
            if (completed) { row.completed_count += 1; row.completed_points += pts } else { row.outstanding_points += pts }
            totals.set(id, row)
          }
          for (const a of assignments) {
            if (a.completed_date !== null) {
              bump(a.credited_member_id ?? a.assignee_id ?? 'unknown', true, a.workload_points)
            } else if (a.retired_date === null && a.assignee_id !== null) {
              bump(a.assignee_id, false, a.workload_points)
            }
          }
          return { data: [...totals.values()], error: null }
        }
        if (fn === 'accept_chore_exchange') {
          const ex = exchanges.find((e) => e.id === args.p_exchange_id) as { status: string } | undefined
          if (ex === undefined) return { data: null, error: { message: 'EXCHANGE_NOT_FOUND' } }
          if (ex.status !== 'pending') return { data: null, error: { message: 'EXCHANGE_NOT_PENDING' } }
          ex.status = 'accepted'
          return { data: 'accepted', error: null }
        }
        if (fn === 'create_chore') {
          const id = `chore-${chores.length + 1}`
          chores.push({
            id, household_id: String(args.p_household_id), title: String(args.p_title),
            description: (args.p_description as string | null), workload_points: Number(args.p_workload_points),
            start_date: String(args.p_start_date), recurrence_pattern: String(args.p_recurrence_pattern),
            archived_at: null, archived_by: null, created_by: USER_A.id,
            created_at: '2026-12-07T00:00:00Z', updated_at: '2026-12-07T00:00:00Z',
          })
          if (args.p_assignee_id !== null && args.p_assignee_id !== undefined) {
            assignments.push({
              id: `asgn-${assignments.length + 1}`, household_id: String(args.p_household_id),
              chore_id: id, due_date: String(args.p_start_date), assignee_id: String(args.p_assignee_id),
              workload_points: Number(args.p_workload_points), source: 'manual',
              completed_date: null, completed_at: null, credited_member_id: null,
              retired_date: null, created_by: USER_A.id,
              created_at: '2026-12-07T00:00:00Z', updated_at: '2026-12-07T00:00:00Z',
            } satisfies BackendAssignment)
          }
          return { data: id, error: null }
        }
        return { data: null, error: null }
      }) as never
    },
  }
}

/** Renders the real production adapter inside the shared providers. */
async function renderAdapter() {
  const { useHouseholdChoresState } = await import('../pages/chores/useHouseholdChoresState')
  const capturedRef: { current: ReturnType<typeof useHouseholdChoresState> | null } = { current: null }
  function Probe() {
    capturedRef.current = useHouseholdChoresState()
    return null
  }
  const router = createMemoryRouter([{ path: '/', element: <Probe /> }], { initialEntries: ['/'] })
  render(
    <AuthProvider>
      <HouseholdProvider>
        <RouterProvider router={router} />
      </HouseholdProvider>
    </AuthProvider>,
  )
  await waitFor(() => {
    expect(capturedRef.current).not.toBeNull()
  })
  return capturedRef
}

function seedHousehold() {
  mock.__setUser(USER_A)
  mock.__setHouseholds([{ id: HH_1, name: 'Rumah A' }])
  mock.__setMemberships([
    { id: `mem-${USER_A.id}`, household_id: HH_1, user_id: USER_A.id, role: 'owner', joined_at: '2026-12-01T00:00:00Z' },
    { id: `mem-${BOB}`, household_id: HH_1, user_id: BOB, role: 'member', joined_at: '2026-12-01T00:00:00Z' },
  ])
  mock.__setProfiles([
    { id: USER_A.id, full_name: 'Alice', avatar_url: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' },
    { id: BOB, full_name: 'Bob', avatar_url: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' },
  ])
}

beforeEach(async () => {
  vi.resetModules()
  mock = createMockSupabase()
  await withMockedSupabase(mock)
  // Force the adapter onto the Supabase repository for THIS suite only —
  // production selection stays session-local and is covered elsewhere.
  // Registered before the adapter import (inside renderAdapter) so the
  // fresh module graph resolves the mocked selector.
  vi.doMock('../chores/repositorySelection', async () => {
    // The repository is created against the MOCKED services/supabase module
    // (registered above), not the real one a static import would bind.
    const repo = await createSupabaseChoresRepository()
    return { createChoresRepositoryForEnvironment: () => repo }
  })
  ;({ AuthProvider } = await import('../auth/AuthProvider'))
  ;({ HouseholdProvider } = await import('../household/HouseholdProvider'))
  window.localStorage.clear()
})

afterEach(() => {
  vi.doUnmock('../chores/repositorySelection')
  vi.doUnmock('../services/supabase')
  vi.restoreAllMocks()
})

describe('useHouseholdChoresState + Supabase repository (isolated mock integration)', () => {
  it('loadPhase moves loading → ready and the snapshot renders', async () => {
    const backend = createChoresBackend()
    backend.__seedChore(HH_1, 'chore-1', '2026-12-01T00:00:00Z')
    backend.__seedAssignment(HH_1, 'asgn-1', 'chore-1', USER_A.id)
    backend.__install(mock)
    seedHousehold()

    const ref = await renderAdapter()
    await waitFor(() => expect(ref.current!.loadPhase).toBe('ready'))
    expect(ref.current!.state.chores.length).toBe(1)
    expect(ref.current!.state.assignments.length).toBe(1)
  })

  it('a failed load surfaces the error phase and retryLoad recovers', async () => {
    const backend = createChoresBackend()
    const realFrom = mock.from.bind(mock)
    let failing = true
    mock.from = vi.fn((table: string) => {
      if (failing && table === 'chores') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => Promise.resolve({ data: null, error: { message: 'Failed to fetch' } })),
          })),
        } as never
      }
      return realFrom(table)
    }) as never
    seedHousehold()

    const ref = await renderAdapter()
    await waitFor(() => expect(ref.current!.loadPhase).toBe('error'))

    // Recover: stop failing, install the backend, retry.
    failing = false
    backend.__install(mock)
    backend.__seedChore(HH_1, 'chore-1', '2026-12-01T00:00:00Z')
    backend.__seedAssignment(HH_1, 'asgn-1', 'chore-1', USER_A.id)
    await act(async () => { ref.current!.retryLoad?.() })
    await waitFor(() => expect(ref.current!.loadPhase).toBe('ready'))
    expect(ref.current!.state.chores.length).toBe(1)
  })

  it('authoritative totals load beside the snapshot (former members included)', async () => {
    const backend = createChoresBackend()
    backend.__seedChore(HH_1, 'chore-1', '2026-12-01T00:00:00Z')
    backend.__seedAssignment(HH_1, 'asgn-1', 'chore-1', USER_A.id)
    // Seed an ALREADY-COMPLETED assignment credited to a FORMER member —
    // history that predates their removal; the adapter's completion guard
    // correctly refuses Alice completing it, so the row is seeded directly.
    backend.__seedAssignment(HH_1, 'asgn-former', 'chore-1', 'former-user')
    backend.__markCompleted('asgn-former', 'former-user')
    backend.__install(mock)
    seedHousehold()

    const ref = await renderAdapter()
    await waitFor(() => {
      expect(ref.current!.loadPhase).toBe('ready')
      const totals = ref.current!.authoritativeTotals
      expect(totals).toBeDefined()
      const former = totals!.find((t) => t.memberId === 'former-user')
      expect(former).toMatchObject({ completedCount: 1, completedPoints: 5, outstandingPoints: 0 })
      const mine = totals!.find((t) => t.memberId === USER_A.id)
      expect(mine).toMatchObject({ outstandingPoints: 5 })
    })
  })

  it('completeChore reports the server-authoritative points', async () => {
    const backend = createChoresBackend()
    backend.__seedChore(HH_1, 'chore-1', '2026-12-01T00:00:00Z')
    backend.__seedAssignment(HH_1, 'asgn-1', 'chore-1', USER_A.id)
    backend.__install(mock)
    seedHousehold()

    const ref = await renderAdapter()
    await waitFor(() => expect(ref.current!.loadPhase).toBe('ready'))
    const result = await act(async () => ref.current!.completeChore('asgn-1'))
    expect(result).toEqual({ ok: true, awardedPoints: 5 })
  })

  it('a second completion is refused exactly-once (ALREADY_COMPLETED mapped)', async () => {
    const backend = createChoresBackend()
    backend.__seedChore(HH_1, 'chore-1', '2026-12-01T00:00:00Z')
    backend.__seedAssignment(HH_1, 'asgn-1', 'chore-1', USER_A.id)
    backend.__install(mock)
    seedHousehold()

    const ref = await renderAdapter()
    await waitFor(() => expect(ref.current!.loadPhase).toBe('ready'))
    const first = await act(async () => ref.current!.completeChore('asgn-1'))
    expect(first.ok).toBe(true)
    const second = await act(async () => ref.current!.completeChore('asgn-1'))
    expect(second).toEqual({
      ok: false,
      message: 'This chore is already completed — points were already awarded.',
    })
  })

  it('acceptExchange reports the distinct expiry message when the RPC says expired', async () => {
    const backend = createChoresBackend()
    backend.__seedChore(HH_1, 'chore-1', '2026-12-01T00:00:00Z')
    // The OFFERED assignment belongs to the requester (Bob); Alice is the
    // TARGET who accepts.
    backend.__seedAssignment(HH_1, 'asgn-1', 'chore-1', BOB)
    backend.__seedExchange(HH_1, 'ex-1', 'pending', BOB, USER_A.id)
    backend.__install(mock)
    // Force the expiry verdict on accept.
    const realRpc = mock.rpc.bind(mock)
    mock.rpc = vi.fn(async (fn: string, args: Record<string, unknown> = {}) => {
      if (fn === 'accept_chore_exchange') return { data: 'expired', error: null }
      return realRpc(fn, args)
    }) as never
    seedHousehold()

    const ref = await renderAdapter()
    await waitFor(() => expect(ref.current!.loadPhase).toBe('ready'))
    // The local optimistic guard requires a pending exchange in state.
    const result = await act(async () => ref.current!.acceptExchange('ex-1'))
    expect(result).toEqual({
      ok: false,
      message: 'This exchange offer expired — a chore changed before it was accepted, so nothing moved.',
    })
  })

  it('a successful create whose refresh fails reports saved-but-stale, not failure', async () => {
    const backend = createChoresBackend()
    backend.__install(mock)
    seedHousehold()

    const ref = await renderAdapter()
    await waitFor(() => expect(ref.current!.loadPhase).toBe('ready'))

    // Make the POST-mutation reconcile load fail (the mutation RPC itself
    // succeeds). The flag flips after the create RPC fires — the reconciling
    // load that follows is the one that must fail.
    const realRpc = mock.rpc.bind(mock)
    let reconcileFails = false
    mock.rpc = vi.fn(async (fn: string, args: Record<string, unknown> = {}) => {
      if (fn === 'create_chore') {
        const out = await realRpc(fn, args)
        reconcileFails = true
        return out
      }
      return realRpc(fn, args)
    }) as never
    const realFrom = mock.from.bind(mock)
    mock.from = vi.fn((table: string) => {
      if (reconcileFails && table === 'chores') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => Promise.resolve({ data: null, error: { message: 'Failed to fetch' } })),
          })),
        } as never
      }
      return realFrom(table)
    }) as never

    const result = await act(async () => ref.current!.addChore({
      title: 'Dishes', description: '', assigneeId: BOB,
      dueDate: '2026-12-10', workloadPoints: 5, recurrencePattern: 'one-time',
    }))
    expect(result).toEqual({
      ok: false,
      message: 'Your change was saved, but this view could not refresh to show it. Reload the page to see the current state.',
    })
  })
})
