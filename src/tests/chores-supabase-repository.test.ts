import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Supabase-backed ChoresRepository tests (gate 4 preparation).
 *
 * ALL tests run against a MOCKED Supabase client — they verify RPC argument
 * mapping, read-surface selection, scope guards and error translation only,
 * and prove nothing about the live backend (the RPCs are not deployed yet;
 * real-account testing is a later, explicitly authorised stage).
 *
 * The mock records every rpc()/from() call so each test asserts the exact
 * function names, arguments and RLS read surfaces the repository must use,
 * per migrations 00020–00024.
 */

// --- Mock client ----------------------------------------------------------------

interface MockRpcCall {
  fn: string
  args: Record<string, unknown>
}

interface MockQuery {
  table: string
  filters: Array<{ column: string; value: unknown }>
}

function createChoresMockSupabase(options: { configured?: boolean } = {}) {
  const rpcCalls: MockRpcCall[] = []
  const queries: MockQuery[] = []
  /** Rpc results/errors keyed by function name; default is success-null. */
  const rpcResults = new Map<string, { data: unknown; error: { message: string } | null }>()
  /** Row sets keyed by table name. */
  const tableRows = new Map<string, Array<Record<string, unknown>>>()

  const mock = {
    configured: options.configured ?? true,
    auth: {
      getSession: vi.fn(async () => ({ data: { session: null }, error: null })),
      getUser: vi.fn(async () => ({ data: { user: null }, error: null })),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
      signOut: vi.fn(async () => ({ error: null })),
    },
    from: vi.fn((table: string) => {
      const query: MockQuery = { table, filters: [] }
      queries.push(query)
      const applyFilters = () => {
        const filtered = (tableRows.get(table) ?? []).filter((row) =>
          query.filters.every((f) => row[f.column] === f.value),
        )
        return { data: filtered, error: null }
      }
      const builder = {
        select: vi.fn(() => {
          const b = {
            eq: vi.fn((c: string, v: unknown) => {
              query.filters.push({ column: c, value: v })
              return b
            }),
            order: vi.fn(() => b),
            maybeSingle: vi.fn(async () => {
              const { data } = applyFilters()
              return { data: data[0] ?? null, error: null }
            }),
            then: (resolve: (value: unknown) => unknown, reject: (reason?: unknown) => unknown) =>
              Promise.resolve(applyFilters()).then(resolve, reject) as never,
          }
          return b
        }),
      }
      return builder
    }),
    rpc: vi.fn(async (fn: string, args: Record<string, unknown> = {}) => {
      rpcCalls.push({ fn, args })
      const preset = rpcResults.get(fn)
      if (preset) {
        if (preset.error) return { data: null, error: preset.error }
        return { data: preset.data, error: null }
      }
      return { data: null, error: null }
    }),
    __setTableRows: (table: string, rows: Array<Record<string, unknown>>) => {
      tableRows.set(table, rows)
    },
    __setRpcResult: (fn: string, data: unknown, error: { message: string } | null = null) => {
      rpcResults.set(fn, { data, error })
    },
    __rpcCalls: () => rpcCalls,
    __queries: () => queries,
  }
  return mock
}

type ChoresMock = ReturnType<typeof createChoresMockSupabase>

let mock: ChoresMock

async function importRepository() {
  vi.doMock('../services/supabase', () => ({
    getSupabase: () => (mock.configured ? (mock as never) : null),
    isSupabaseConfigured: mock.configured,
    SUPABASE_CONFIG_ERROR:
      'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your .env file — see .env.example.',
  }))
  const mod = await import('../chores/supabaseChoresRepository')
  return mod.createSupabaseChoresRepository()
}

beforeEach(() => {
  vi.resetModules()
  mock = createChoresMockSupabase()
})

// --- Shared fixtures --------------------------------------------------------------

const ALICE = '11111111-aaaa-4aaa-8aaa-111111111111'
const BOB = '22222222-bbbb-4bbb-8bbb-222222222222'
const HH = '33333333-cccc-4ccc-8ccc-333333333333'

const scope = { householdId: HH, currentUserId: ALICE, currentDate: '2026-12-07' }

const draft = {
  title: 'Wash the dishes',
  description: 'Rinse first',
  assigneeId: BOB,
  dueDate: '2026-12-10',
  workloadPoints: 5,
  recurrencePattern: 'weekly' as const,
}

function seedChoresTable() {
  mock.__setTableRows('chores', [
    {
      id: 'chore-1',
      household_id: HH,
      title: 'Wash the dishes',
      description: null,
      workload_points: 5,
      start_date: '2026-12-01',
      recurrence_pattern: 'weekly',
      archived_at: null,
      archived_by: null,
      created_by: ALICE,
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
    },
  ])
  mock.__setTableRows('chore_assignments', [
    {
      id: 'asgn-1',
      household_id: HH,
      chore_id: 'chore-1',
      due_date: '2026-12-07',
      assignee_id: ALICE,
      workload_points: 5,
      source: 'manual',
      completed_date: null,
      completed_at: null,
      credited_member_id: null,
      retired_date: null,
      created_by: ALICE,
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
    },
  ])
}

// --- Tests -------------------------------------------------------------------------

describe('supabaseChoresRepository — configuration and scope guards', () => {
  it('load fails with the configuration message when Supabase is not configured', async () => {
    mock = createChoresMockSupabase({ configured: false })
    const repo = await importRepository()
    await expect(repo.load(scope)).rejects.toMatchObject({ code: 'CONFIG_MISSING' })
  })

  it('mutations are rejected before any RPC call when no scope is loaded', async () => {
    const repo = await importRepository()
    const result = await repo.createChore(scope, draft, [])
    expect(result).toEqual({ ok: false, message: 'Your household is not ready yet.' })
    expect(mock.__rpcCalls()).toHaveLength(0)
  })

  it('mutations are rejected when the household changed (stale scope guard)', async () => {
    const repo = await importRepository()
    await repo.load(scope)
    const staleScope = { ...scope, householdId: '99999999-9999-4999-8999-999999999999' }
    const result = await repo.createChore(staleScope, draft, [])
    expect(result).toEqual({ ok: false, message: 'Your household changed — this view is no longer active.' })
    expect(mock.__rpcCalls()).toHaveLength(0)
  })

  it('matchesScope is false until load, true after load of the same scope', async () => {
    const repo = await importRepository()
    expect(repo.matchesScope(scope)).toBe(false)
    await repo.load(scope)
    expect(repo.matchesScope(scope)).toBe(true)
    expect(repo.matchesScope({ ...scope, currentUserId: BOB })).toBe(false)
  })
})

describe('supabaseChoresRepository — load reads only the RLS-gated surfaces', () => {
  it('selects chores, chore_assignments, chore_availability_visible and chore_exchanges by household', async () => {
    seedChoresTable()
    mock.__setTableRows('chore_assignments', [
      {
        id: 'asgn-1',
        household_id: HH,
        chore_id: 'chore-1',
        due_date: '2026-12-07',
        assignee_id: ALICE,
        workload_points: 5,
        source: 'manual',
        completed_date: null,
        completed_at: null,
        credited_member_id: null,
        retired_date: '2026-12-06',
        created_by: ALICE,
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-01T00:00:00Z',
      },
    ])
    mock.__setTableRows('chore_availability_visible', [
      {
        id: 'av-1',
        household_id: HH,
        member_id: ALICE,
        start_date: '2026-12-05',
        end_date: '2026-12-09',
        mode: 'exam',
        reason: 'Exam week',
        status: 'withdrawn',
        decided_by: null,
        decided_at: null,
        created_at: '2026-12-05T00:00:00Z',
        updated_at: '2026-12-05T00:00:00Z',
      },
    ])
    mock.__setTableRows('chore_exchanges', [
      {
        id: 'ex-1',
        household_id: HH,
        requester_id: ALICE,
        target_member_id: BOB,
        offered_assignment_id: 'asgn-1',
        wanted_assignment_id: 'asgn-2',
        status: 'expired',
        offered_due_date: '2026-12-07',
        offered_workload_points: 5,
        wanted_due_date: '2026-12-08',
        wanted_workload_points: 8,
        requested_date: '2026-12-06',
        decided_date: null,
        decided_at: null,
        created_at: '2026-12-06T00:00:00Z',
        updated_at: '2026-12-06T00:00:00Z',
      },
    ])

    const repo = await importRepository()
    const snapshot = await repo.load(scope)

    const tables = mock.__queries().map((q) => q.table).sort()
    expect(tables).toEqual(['chore_assignments', 'chore_availability_visible', 'chore_exchanges', 'chores'])
    expect(mock.__rpcCalls()).toHaveLength(0) // reads never go through RPCs

    expect(snapshot.chores).toHaveLength(1)
    expect(snapshot.chores[0]).toMatchObject({
      id: 'chore-1',
      title: 'Wash the dishes',
      workloadPoints: 5,
      startDate: '2026-12-01',
      recurrence: { pattern: 'weekly' },
      archivedAt: null,
    })
    expect(snapshot.assignments).toHaveLength(1)
    expect(snapshot.assignments[0]).toMatchObject({
      id: 'asgn-1',
      choreId: 'chore-1',
      assigneeId: ALICE,
      dueDate: '2026-12-07',
      workloadPoints: 5,
      completedDate: null,
      retiredDate: '2026-12-06',
      source: 'manual',
    })
    expect(snapshot.availability).toHaveLength(1)
    expect(snapshot.availability[0]).toMatchObject({
      id: 'av-1',
      memberId: ALICE,
      approved: false,
      status: 'withdrawn',
      mode: 'exam',
      reason: 'Exam week',
    })
    expect(snapshot.exchanges).toHaveLength(1)
    expect(snapshot.exchanges[0]).toMatchObject({
      id: 'ex-1',
      requesterId: ALICE,
      requesterAssignmentId: 'asgn-1',
      targetMemberId: BOB,
      status: 'expired',
      requestedDueDate: '2026-12-07',
      requestedWorkloadPoints: 5,
      targetAssignmentId: 'asgn-2',
      requestedTargetDueDate: '2026-12-08',
      requestedTargetWorkloadPoints: 8,
    })
  })

  it('never selects the base chore_availability table (reason privacy)', async () => {
    const repo = await importRepository()
    await repo.load(scope)
    expect(mock.__queries().map((q) => q.table)).not.toContain('chore_availability')
  })
})

describe('supabaseChoresRepository — RPC argument mapping', () => {
  beforeEach(async () => {
    seedChoresTable()
  })

  it('createChore calls create_chore with the draft and household id', async () => {
    const repo = await importRepository()
    await repo.load(scope)
    const result = await repo.createChore(scope, draft, [])
    expect(result).toEqual({ ok: true })

    const call = mock.__rpcCalls().at(-1)
    expect(call?.fn).toBe('create_chore')
    expect(call?.args).toEqual({
      p_household_id: HH,
      p_title: 'Wash the dishes',
      p_description: 'Rinse first',
      p_workload_points: 5,
      p_start_date: '2026-12-10',
      p_recurrence_pattern: 'weekly',
      p_assignee_id: BOB,
    })
  })

  it('createChore sends null description for an empty one', async () => {
    const repo = await importRepository()
    await repo.load(scope)
    await repo.createChore(scope, { ...draft, description: '' }, [])
    expect(mock.__rpcCalls().at(-1)?.args.p_description).toBeNull()
  })

  it('updateChore re-reads updated_at and passes it as the optimistic version', async () => {
    const repo = await importRepository()
    await repo.load(scope)
    const result = await repo.updateChore(scope, 'chore-1', draft, [])
    expect(result).toEqual({ ok: true })

    const call = mock.__rpcCalls().at(-1)
    expect(call?.fn).toBe('update_chore')
    expect(call?.args).toMatchObject({
      p_chore_id: 'chore-1',
      p_expected_updated_at: '2026-12-01T00:00:00Z',
      p_title: 'Wash the dishes',
      p_assignee_id: BOB,
    })
  })

  it('assignOccurrence passes the last-seen assignee as the stale-write guard', async () => {
    const repo = await importRepository()
    await repo.load(scope)
    const result = await repo.assignOccurrence(scope, 'chore-1', BOB, '2026-12-07', [])
    expect(result).toEqual({ ok: true })

    const call = mock.__rpcCalls().at(-1)
    expect(call?.fn).toBe('assign_chore_occurrence')
    expect(call?.args).toEqual({
      p_chore_id: 'chore-1',
      p_due_date: '2026-12-07',
      p_assignee_id: BOB,
      p_expected_assignee_id: ALICE, // seeded row's assignee
      p_source: 'manual',
    })
  })

  it('assignOccurrence passes null expected assignee for a not-yet-created occurrence', async () => {
    const repo = await importRepository()
    await repo.load(scope)
    await repo.assignOccurrence(scope, 'chore-1', ALICE, '2026-12-14', [])
    expect(mock.__rpcCalls().at(-1)?.args.p_expected_assignee_id).toBeNull()
  })

  it('applyAllocation assigns with source automatic', async () => {
    const repo = await importRepository()
    await repo.load(scope)
    const result = await repo.applyAllocation(scope, { choreId: 'chore-1', assignedMemberId: BOB, outcome: 'assigned', explanation: null, reason: null }, '2026-12-07', [])
    expect(result).toEqual({ ok: true })

    const call = mock.__rpcCalls().at(-1)
    expect(call?.fn).toBe('assign_chore_occurrence')
    expect(call?.args).toMatchObject({ p_assignee_id: BOB, p_source: 'automatic' })
  })

  it('applyAllocation refuses a no-member allocation without any RPC call', async () => {
    const repo = await importRepository()
    await repo.load(scope)
    const result = await repo.applyAllocation(scope, { choreId: 'chore-1', assignedMemberId: null, outcome: 'no-members', explanation: null, reason: 'No members' }, '2026-12-07', [])
    expect(result.ok).toBe(false)
    expect(mock.__rpcCalls()).toHaveLength(0)
  })

  it('completeChore returns the RPC-awarded points', async () => {
    mock.__setRpcResult('complete_chore_assignment', 5)
    const repo = await importRepository()
    await repo.load(scope)
    const result = await repo.completeChore(scope, 'asgn-1')
    expect(result).toEqual({ ok: true, awardedPoints: 5 })

    const call = mock.__rpcCalls().at(-1)
    expect(call?.fn).toBe('complete_chore_assignment')
    expect(call?.args).toEqual({ p_assignment_id: 'asgn-1' })
  })

  it('archiveChore calls archive_chore', async () => {
    const repo = await importRepository()
    await repo.load(scope)
    const result = await repo.archiveChore(scope, 'chore-1', true)
    expect(result).toEqual({ ok: true })
    expect(mock.__rpcCalls().at(-1)).toMatchObject({ fn: 'archive_chore', args: { p_chore_id: 'chore-1' } })
  })

  it('submitAvailability preserves the selected lifestyle mode', async () => {
    const repo = await importRepository()
    await repo.load(scope)
    const result = await repo.submitAvailability(scope, ALICE, {
      startDate: '2026-12-05',
      endDate: '2026-12-09',
      reason: 'Family emergency',
      mode: 'other',
    }, 'unused-local-id')
    expect(result).toEqual({ ok: true })

    const call = mock.__rpcCalls().at(-1)
    expect(call?.fn).toBe('submit_availability')
    expect(call?.args).toEqual({
      p_household_id: HH,
      p_start_date: '2026-12-05',
      p_end_date: '2026-12-09',
      p_mode: 'other',
      p_reason: 'Family emergency',
    })
  })

  it('decideAvailability calls decide_availability with the decision', async () => {
    const repo = await importRepository()
    await repo.load(scope)
    const result = await repo.decideAvailability(scope, 'av-1', true)
    expect(result).toEqual({ ok: true })
    expect(mock.__rpcCalls().at(-1)).toEqual({
      fn: 'decide_availability',
      args: { p_availability_id: 'av-1', p_approve: true },
    })
  })

  it('withdrawAvailability maps to the member-owned withdraw_availability RPC', async () => {
    const repo = await importRepository()
    await repo.load(scope)
    const result = await repo.withdrawAvailability(scope, 'av-1', ALICE)
    expect(result).toEqual({ ok: true })
    expect(mock.__rpcCalls().at(-1)).toEqual({ fn: 'withdraw_availability', args: { p_availability_id: 'av-1' } })
  })

  it('revokeAvailability maps to the admin revoke_availability RPC', async () => {
    const repo = await importRepository()
    await repo.load(scope)
    const result = await repo.revokeAvailability(scope, 'av-1')
    expect(result).toEqual({ ok: true })
    expect(mock.__rpcCalls().at(-1)).toEqual({ fn: 'revoke_availability', args: { p_availability_id: 'av-1' } })
  })
})

describe('supabaseChoresRepository — exchange RPC integration (00024)', () => {
  beforeEach(async () => {
    seedChoresTable()
  })

  it('requestExchange calls request_chore_exchange with a hand-over (no wanted side)', async () => {
    mock.__setRpcResult('request_chore_exchange', 'ex-2')
    const repo = await importRepository()
    await repo.load(scope)
    const result = await repo.requestExchange(scope, 'asgn-1', BOB, 'unused-local-id')
    expect(result).toEqual({ ok: true })

    const call = mock.__rpcCalls().at(-1)
    expect(call?.fn).toBe('request_chore_exchange')
    expect(call?.args).toEqual({
      p_offered_assignment_id: 'asgn-1',
      p_target_member_id: BOB,
      p_wanted_assignment_id: null,
    })
  })

  it('requestExchange passes the target assignment for a two-way swap', async () => {
    mock.__setRpcResult('request_chore_exchange', 'ex-swap')
    const repo = await importRepository()
    await repo.load(scope)
    const result = await repo.requestExchange(scope, 'asgn-1', BOB, 'unused-local-id', 'asgn-2')
    expect(result).toEqual({ ok: true })
    expect(mock.__rpcCalls().at(-1)).toEqual({
      fn: 'request_chore_exchange',
      args: {
        p_offered_assignment_id: 'asgn-1',
        p_target_member_id: BOB,
        p_wanted_assignment_id: 'asgn-2',
      },
    })
  })

  it('acceptExchange calls accept_chore_exchange and succeeds on accepted', async () => {
    mock.__setRpcResult('accept_chore_exchange', 'accepted')
    const repo = await importRepository()
    await repo.load(scope)
    const result = await repo.acceptExchange(scope, 'ex-1')
    expect(result).toEqual({ ok: true })
    expect(mock.__rpcCalls().at(-1)).toEqual({ fn: 'accept_chore_exchange', args: { p_exchange_id: 'ex-1' } })
  })

  it('acceptExchange succeeds on expired (nothing moved, committed)', async () => {
    mock.__setRpcResult('accept_chore_exchange', 'expired')
    const repo = await importRepository()
    await repo.load(scope)
    const result = await repo.acceptExchange(scope, 'ex-1')
    expect(result).toEqual({ ok: true })
  })

  it('rejectExchange calls reject_chore_exchange', async () => {
    const repo = await importRepository()
    await repo.load(scope)
    const result = await repo.rejectExchange(scope, 'ex-1')
    expect(result).toEqual({ ok: true })
    expect(mock.__rpcCalls().at(-1)).toEqual({ fn: 'reject_chore_exchange', args: { p_exchange_id: 'ex-1' } })
  })

  it('cancelExchange calls cancel_chore_exchange', async () => {
    const repo = await importRepository()
    await repo.load(scope)
    const result = await repo.cancelExchange(scope, 'ex-1')
    expect(result).toEqual({ ok: true })
    expect(mock.__rpcCalls().at(-1)).toEqual({ fn: 'cancel_chore_exchange', args: { p_exchange_id: 'ex-1' } })
  })

  it('maps EXCHANGE_CONFLICT to the duplicate-offer message', async () => {
    mock.__setRpcResult('request_chore_exchange', null, {
      message: 'EXCHANGE_CONFLICT',
    })
    const repo = await importRepository()
    await repo.load(scope)
    const result = await repo.requestExchange(scope, 'asgn-1', BOB, 'unused-local-id')
    expect(result).toEqual({
      ok: false,
      message: 'There is already an open exchange request for this chore.',
    })
  })

  it('maps NOT_ASSIGNEE to the ownership message', async () => {
    mock.__setRpcResult('request_chore_exchange', null, { message: 'NOT_ASSIGNEE' })
    const repo = await importRepository()
    await repo.load(scope)
    const result = await repo.requestExchange(scope, 'asgn-1', BOB, 'unused-local-id')
    expect(result).toEqual({ ok: false, message: 'Only the member assigned this chore can offer it.' })
  })

  it('maps EXCHANGE_NOT_PENDING to the already-decided message', async () => {
    mock.__setRpcResult('reject_chore_exchange', null, { message: 'EXCHANGE_NOT_PENDING' })
    const repo = await importRepository()
    await repo.load(scope)
    const result = await repo.rejectExchange(scope, 'ex-1')
    expect(result).toEqual({ ok: false, message: 'This exchange request was already decided.' })
  })
})

describe('supabaseChoresRepository — error translation', () => {
  beforeEach(async () => {
    seedChoresTable()
  })

  it('maps every documented 00020–00024 RPC error code to a user-safe message', async () => {
    const cases: Array<[string, string]> = [
      ['ALREADY_COMPLETED', 'This chore is already completed — points were already awarded.'],
      ['ASSIGNEE_NOT_A_MEMBER', 'That member is no longer in this household.'],
      ['ASSIGNEE_UNAVAILABLE', 'That member is unavailable on this date.'],
      ['ASSIGNMENT_NOT_FOUND', 'That chore occurrence no longer exists. Refresh and try again.'],
      ['AUTHENTICATION_REQUIRED', 'Please sign in again — your session may have expired.'],
      ['AVAILABILITY_NOT_FOUND', 'That request no longer exists. Refresh and try again.'],
      ['AVAILABILITY_NOT_PENDING', 'This request was already decided.'],
      ['CHORE_ARCHIVED', 'This chore is archived and can no longer be changed.'],
      ['CHORE_NOT_FOUND', 'That chore no longer exists. Refresh and try again.'],
      ['EXCHANGE_NOT_FOUND', 'That exchange request no longer exists. Refresh and try again.'],
      ['EXCHANGE_NOT_PENDING', 'This exchange request was already decided.'],
      ['INVALID_EXCHANGE', 'That exchange request is not valid.'],
      ['NOT_AN_OCCURRENCE', 'That date is not an occurrence of this chore.'],
      ['NOT_AUTHORISED', 'You are not allowed to do that in this household.'],
      ['NOT_AUTHORISED_REALLOCATION', 'Only the assigned member, an owner or an admin can reassign this chore.'],
      ['OCCURRENCE_RETIRED', 'This chore occurrence was retired with the archived chore.'],
      ['SELF_EXCHANGE', 'You cannot exchange a chore with yourself.'],
      ['STALE_ASSIGNMENT', 'This chore occurrence was changed by someone else. Refresh and try again.'],
      ['STALE_CHORE', 'This chore was changed by someone else. Refresh and try again.'],
      ['TARGET_NOT_A_MEMBER', 'That member is no longer in this household.'],
      ['WANTED_NOT_TARGETS', 'The chore you asked for in return is no longer assigned to that member.'],
    ]
    for (const [code, message] of cases) {
      mock = createChoresMockSupabase()
      seedChoresTable()
      mock.__setRpcResult('complete_chore_assignment', null, { message: code })
      const repo = await importRepository()
      await repo.load(scope)
      const result = await repo.completeChore(scope, 'asgn-1')
      expect(result, code).toEqual({ ok: false, message })
    }
  })

  it('STALE_ASSIGNMENT is not misclassified as STALE_CHORE (longest-first matching)', async () => {
    mock.__setRpcResult('complete_chore_assignment', null, { message: 'STALE_ASSIGNMENT' })
    const repo = await importRepository()
    await repo.load(scope)
    const result = await repo.completeChore(scope, 'asgn-1')
    expect(result).toEqual({
      ok: false,
      message: 'This chore occurrence was changed by someone else. Refresh and try again.',
    })
  })

  it('falls back to the operation message for an unrecognised error', async () => {
    mock.__setRpcResult('complete_chore_assignment', null, { message: 'totally unknown failure' })
    const repo = await importRepository()
    await repo.load(scope)
    const result = await repo.completeChore(scope, 'asgn-1')
    expect(result).toEqual({ ok: false, message: 'Could not save chore completion. Please try again.' })
  })

  it('classifies fetch failures as NETWORK_ERROR', async () => {
    mock.__setRpcResult('complete_chore_assignment', null, { message: 'Failed to fetch' })
    const repo = await importRepository()
    await repo.load(scope)
    const result = await repo.completeChore(scope, 'asgn-1')
    expect(result).toEqual({ ok: false, message: 'Cannot reach the server. Check your connection and try again.' })
  })
})

describe('choresClient — configuration gate', () => {
  it('throws the classified CONFIG_MISSING error when unconfigured', async () => {
    mock = createChoresMockSupabase({ configured: false })
    vi.doMock('../services/supabase', () => ({
      getSupabase: () => null,
      isSupabaseConfigured: false,
      SUPABASE_CONFIG_ERROR:
        'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your .env file — see .env.example.',
    }))
    const { getChoresSupabase } = await import('../chores/choresClient')
    expect(() => getChoresSupabase()).toThrow(
      'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your .env file — see .env.example.',
    )
  })
})

describe('chores.errors — classifier unit checks', () => {
  it('isChoresServiceError accepts a ChoresError and rejects others', async () => {
    const { choresError, isChoresServiceError } = await import('../chores/chores.errors')
    const err = choresError('CHORE_ARCHIVED')
    expect(isChoresServiceError(err)).toBe(true)
    expect(isChoresServiceError(new Error('CHORE_ARCHIVED'))).toBe(false)
    expect(isChoresServiceError(null)).toBe(false)
  })
})
