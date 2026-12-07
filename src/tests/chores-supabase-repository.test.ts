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

  it('updateChore passes the SNAPSHOT-OBSERVED updated_at (no fresh reread) as the version', async () => {
    const repo = await importRepository()
    await repo.load(scope)
    const result = await repo.updateChore(scope, 'chore-1', draft, [])
    expect(result).toEqual({ ok: true })

    // The version came from the loaded snapshot's chore row, not a fresh read.
    const call = mock.__rpcCalls().at(-1)
    expect(call?.fn).toBe('update_chore')
    expect(call?.args).toMatchObject({
      p_chore_id: 'chore-1',
      p_expected_updated_at: '2026-12-01T00:00:00Z',
      p_title: 'Wash the dishes',
      p_assignee_id: BOB,
    })
    // No ADDITIONAL chores read was issued after the snapshot load (the
    // snapshot's own load query is the only one recorded).
    expect(mock.__queries().filter((q) => q.table === 'chores')).toHaveLength(1)
  })

  it('updateChore prefers the caller-observed version over the snapshot one', async () => {
    const repo = await importRepository()
    await repo.load(scope)
    const result = await repo.updateChore(scope, 'chore-1', draft, [], '2020-01-01T00:00:00Z')
    expect(result).toEqual({ ok: true })
    expect(mock.__rpcCalls().at(-1)?.args.p_expected_updated_at).toBe('2020-01-01T00:00:00Z')
  })

  it('updateChore refuses with STALE_CHORE when no observed version exists', async () => {
    const repo = await importRepository()
    await repo.load(scope)
    // A chore id never seen in the snapshot: no observed version to compare.
    const result = await repo.updateChore(scope, 'chore-unknown', draft, [])
    expect(result).toEqual({
      ok: false,
      message: 'This chore was changed by someone else. Refresh and try again.',
    })
    expect(mock.__rpcCalls().filter((c) => c.fn === 'update_chore')).toHaveLength(0)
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

  it('assignOccurrence REFUSES an occurrence the snapshot never observed (no fresh reread)', async () => {
    const repo = await importRepository()
    await repo.load(scope)
    const result = await repo.assignOccurrence(scope, 'chore-1', ALICE, '2026-12-14', [])
    // Not in the loaded snapshot → not observed → STALE_ASSIGNMENT, and no
    // RPC call: the repository must not reread the row to guess null.
    expect(result).toEqual({
      ok: false,
      message: 'This chore occurrence was changed by someone else. Refresh and try again.',
    })
    expect(mock.__rpcCalls().filter((c) => c.fn === 'assign_chore_occurrence')).toHaveLength(0)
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
    expect(result).toEqual({ ok: true, outcome: 'accepted' })
    expect(mock.__rpcCalls().at(-1)).toEqual({ fn: 'accept_chore_exchange', args: { p_exchange_id: 'ex-1' } })
  })

  it('acceptExchange succeeds on expired (nothing moved, committed)', async () => {
    mock.__setRpcResult('accept_chore_exchange', 'expired')
    const repo = await importRepository()
    await repo.load(scope)
    // The expiry verdict travels with the success so the UI can report it.
    const result = await repo.acceptExchange(scope, 'ex-1')
    expect(result).toEqual({ ok: true, outcome: 'expired' })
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

describe('supabaseChoresRepository — contribution totals (get_chore_contribution_totals)', () => {
  beforeEach(async () => {
    seedChoresTable()
  })

  it('calls the RPC and maps member_id/completed_count/completed_points/outstanding_points', async () => {
    mock.__setRpcResult('get_chore_contribution_totals', [
      { member_id: ALICE, completed_count: 3, completed_points: 30, outstanding_points: 5 },
      { member_id: 'former-member', completed_count: 1, completed_points: 10, outstanding_points: 0 },
    ])
    const repo = await importRepository()
    await repo.load(scope)
    const totals = await repo.contributionTotals!(scope)
    expect(totals).toEqual([
      { memberId: ALICE, completedCount: 3, completedPoints: 30, outstandingPoints: 5 },
      { memberId: 'former-member', completedCount: 1, completedPoints: 10, outstandingPoints: 0 },
    ])
    expect(mock.__rpcCalls().at(-1)).toEqual({
      fn: 'get_chore_contribution_totals',
      args: { p_household_id: HH },
    })
  })

  it('returns rows for an empty household (not an error)', async () => {
    mock.__setRpcResult('get_chore_contribution_totals', [])
    const repo = await importRepository()
    await repo.load(scope)
    expect(await repo.contributionTotals!(scope)).toEqual([])
  })

  it('returns a user-safe error object when the RPC fails', async () => {
    mock.__setRpcResult('get_chore_contribution_totals', null, { message: 'NOT_AUTHORISED' })
    const repo = await importRepository()
    await repo.load(scope)
    expect(await repo.contributionTotals!(scope)).toEqual({
      error: 'You are not allowed to do that in this household.',
    })
  })

  it('is rejected before any RPC when the scope is stale', async () => {
    const repo = await importRepository()
    await repo.load(scope)
    const stale = await repo.contributionTotals!({ ...scope, householdId: '99999999-9999-4999-8999-999999999999' })
    expect(stale).toEqual({ error: 'Your household changed — this view is no longer active.' })
    expect(mock.__rpcCalls().filter((c) => c.fn === 'get_chore_contribution_totals')).toHaveLength(0)
  })
})

describe('supabaseChoresRepository — Lifestyle Mode parameter mapping', () => {
  beforeEach(async () => {
    seedChoresTable()
  })

  const MODE_CASES = [
    ['exam', 'exam'],
    ['assignment', 'assignment'],
    ['semester-break', 'semester-break'],
    ['away', 'away'],
    ['other', 'other'],
  ] as const

  for (const [mode] of MODE_CASES) {
    it(`submitAvailability sends p_mode "${mode}" from the draft`, async () => {
      const repo = await importRepository()
      await repo.load(scope)
      const result = await repo.submitAvailability(scope, ALICE, {
        startDate: '2026-12-05',
        endDate: '2026-12-09',
        reason: mode === 'other' ? 'Illness' : '',
        mode,
      }, 'local-avail-id', [])
      expect(result).toEqual({ ok: true })
      expect(mock.__rpcCalls().at(-1)?.args).toMatchObject({ p_mode: mode })
    })
  }

  it('submitAvailability sends p_mode null for a legacy period (no mode)', async () => {
    const repo = await importRepository()
    await repo.load(scope)
    const result = await repo.submitAvailability(scope, ALICE, {
      startDate: '2026-12-05',
      endDate: '2026-12-09',
      reason: 'Away',
    }, 'local-avail-id', [])
    expect(result).toEqual({ ok: true })
    expect(mock.__rpcCalls().at(-1)?.args).toMatchObject({ p_mode: null })
  })

  it('submitAvailability maps INVALID_LIFESTYLE_MODE from the server', async () => {
    mock.__setRpcResult('submit_availability', null, { message: 'INVALID_LIFESTYLE_MODE' })
    const repo = await importRepository()
    await repo.load(scope)
    const result = await repo.submitAvailability(scope, ALICE, {
      startDate: '2026-12-05',
      endDate: '2026-12-09',
      reason: '',
      mode: 'exam',
    }, 'local-avail-id', [])
    expect(result).toEqual({ ok: false, message: 'That lifestyle mode is not supported.' })
  })
})

describe('supabaseChoresRepository — availability withdrawal and admin revocation', () => {
  beforeEach(async () => {
    seedChoresTable()
  })

  it('withdrawAvailability calls withdraw_availability (the requesting member)', async () => {
    const repo = await importRepository()
    await repo.load(scope)
    const result = await repo.withdrawAvailability(scope, 'av-1', ALICE)
    expect(result).toEqual({ ok: true })
    expect(mock.__rpcCalls().at(-1)).toEqual({ fn: 'withdraw_availability', args: { p_availability_id: 'av-1' } })
  })

  it('withdrawAvailability maps AVAILABILITY_NOT_ACTIVE (already decided)', async () => {
    mock.__setRpcResult('withdraw_availability', null, { message: 'AVAILABILITY_NOT_ACTIVE' })
    const repo = await importRepository()
    await repo.load(scope)
    const result = await repo.withdrawAvailability(scope, 'av-1', ALICE)
    expect(result).toEqual({ ok: false, message: 'This request is no longer active.' })
  })

  it('revokeAvailability calls revoke_availability (owner/admin, approved rows)', async () => {
    const repo = await importRepository()
    await repo.load(scope)
    const result = await repo.revokeAvailability(scope, 'av-1')
    expect(result).toEqual({ ok: true })
    expect(mock.__rpcCalls().at(-1)).toEqual({ fn: 'revoke_availability', args: { p_availability_id: 'av-1' } })
  })

  it('revokeAvailability maps AVAILABILITY_NOT_APPROVED', async () => {
    mock.__setRpcResult('revoke_availability', null, { message: 'AVAILABILITY_NOT_APPROVED' })
    const repo = await importRepository()
    await repo.load(scope)
    const result = await repo.revokeAvailability(scope, 'av-1')
    expect(result).toEqual({ ok: false, message: 'Only approved requests can be revoked.' })
  })
})

describe('supabaseChoresRepository — exchange lifecycle (00024, two-way and hand-over)', () => {
  beforeEach(async () => {
    seedChoresTable()
  })

  it('hand-over: request with no wanted side (p_wanted_assignment_id null)', async () => {
    mock.__setRpcResult('request_chore_exchange', 'ex-1')
    const repo = await importRepository()
    await repo.load(scope)
    const result = await repo.requestExchange(scope, 'asgn-1', BOB, 'local-id')
    expect(result).toEqual({ ok: true })
    expect(mock.__rpcCalls().at(-1)?.args).toEqual({
      p_offered_assignment_id: 'asgn-1',
      p_target_member_id: BOB,
      p_wanted_assignment_id: null,
    })
  })

  it('two-way swap: request carries the target assignment as the wanted side', async () => {
    mock.__setRpcResult('request_chore_exchange', 'ex-2')
    const repo = await importRepository()
    await repo.load(scope)
    const result = await repo.requestExchange(scope, 'asgn-1', BOB, 'local-id', 'asgn-9')
    expect(result).toEqual({ ok: true })
    expect(mock.__rpcCalls().at(-1)?.args).toEqual({
      p_offered_assignment_id: 'asgn-1',
      p_target_member_id: BOB,
      p_wanted_assignment_id: 'asgn-9',
    })
  })

  it('snapshot maps a two-way row: wanted side carried on the captured facts', async () => {
    mock.__setTableRows('chore_exchanges', [
      {
        id: 'ex-swap',
        household_id: HH,
        requester_id: ALICE,
        target_member_id: BOB,
        offered_assignment_id: 'asgn-1',
        wanted_assignment_id: 'asgn-9',
        status: 'pending',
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
    expect(snapshot.exchanges[0]).toMatchObject({
      id: 'ex-swap',
      requesterAssignmentId: 'asgn-1',
      targetAssignmentId: 'asgn-9',
      requestedDueDate: '2026-12-07',
      requestedWorkloadPoints: 5,
      requestedTargetDueDate: '2026-12-08',
      requestedTargetWorkloadPoints: 8,
      status: 'pending',
    })
  })

  it('expiry: accept returns ok when the RPC reports expired (nothing moved)', async () => {
    mock.__setRpcResult('accept_chore_exchange', 'expired')
    const repo = await importRepository()
    await repo.load(scope)
    // The expiry verdict travels with the success so the UI can report it.
    const result = await repo.acceptExchange(scope, 'ex-1')
    expect(result).toEqual({ ok: true, outcome: 'expired' })
  })

  it('snapshot maps the expired status for stale offers', async () => {
    mock.__setTableRows('chore_exchanges', [
      {
        id: 'ex-old',
        household_id: HH,
        requester_id: ALICE,
        target_member_id: BOB,
        offered_assignment_id: 'asgn-1',
        wanted_assignment_id: null,
        status: 'expired',
        offered_due_date: '2026-12-07',
        offered_workload_points: 5,
        wanted_due_date: null,
        wanted_workload_points: null,
        requested_date: '2026-12-01',
        decided_date: '2026-12-03',
        decided_at: '2026-12-03T00:00:00Z',
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-03T00:00:00Z',
      },
    ])
    const repo = await importRepository()
    const snapshot = await repo.load(scope)
    expect(snapshot.exchanges[0]).toMatchObject({ id: 'ex-old', status: 'expired', decidedDate: '2026-12-03' })
  })

  it('cancel and reject map their RPCs and EXCHANGE_NOT_PENDING', async () => {
    mock.__setRpcResult('cancel_chore_exchange', null, { message: 'EXCHANGE_NOT_PENDING' })
    const repo = await importRepository()
    await repo.load(scope)
    const decided = await repo.cancelExchange(scope, 'ex-1')
    expect(decided).toEqual({ ok: false, message: 'This exchange request was already decided.' })

    const result = await repo.rejectExchange(scope, 'ex-1')
    expect(result).toEqual({ ok: true })
    expect(mock.__rpcCalls().at(-1)).toEqual({ fn: 'reject_chore_exchange', args: { p_exchange_id: 'ex-1' } })
  })
})

describe('sessionLocalChoresRepository — contributionTotals parity', () => {
  it('derives all-time totals from state, crediting completed rows to creditedMemberId', async () => {
    const { createSessionLocalChoresRepository } = await import('../chores/sessionLocalChoresRepository')
    const repo = createSessionLocalChoresRepository()
    await repo.load(scope, [
      { userId: ALICE, fullName: 'Alice' },
      { userId: BOB, fullName: 'Bob' },
    ])
    const ids = { choreId: 'chore-t', assignmentId: 'asgn-t' }
    const memberViews = [
      { userId: ALICE, fullName: 'Alice' },
      { userId: BOB, fullName: 'Bob' },
    ]
    const created = await repo.createChore(scope, { ...draft, assigneeId: ALICE }, memberViews, ids)
    expect(created).toEqual({ ok: true })
    const completed = await repo.completeChore(scope, 'asgn-t')
    expect(completed).toEqual({ ok: true, awardedPoints: draft.workloadPoints })
    const totals = await repo.contributionTotals!(scope)
    expect(Array.isArray(totals)).toBe(true)
    if (Array.isArray(totals)) {
      const mine = totals.find((t) => t.memberId === ALICE)
      expect(mine).toMatchObject({ completedCount: 1, completedPoints: 5, outstandingPoints: 0 })
    }
  })
})

describe('repositorySelection — production stays session-local', () => {
  it('selects the session-local repository by default (flag unset)', async () => {
    vi.doMock('../services/supabase', () => ({
      getSupabase: () => (mock as never),
      isSupabaseConfigured: true,
      SUPABASE_CONFIG_ERROR: 'unused',
    }))
    const { createChoresRepositoryForEnvironment } = await import('../chores/repositorySelection')
    const repo = createChoresRepositoryForEnvironment()
    expect(repo.kind).toBe('session-local')
  })
})

describe('regressions for the 37c2bcf corrective commit (Developer 01)', () => {
  beforeEach(async () => {
    seedChoresTable()
  })

  it('load invalidates the mutation scope while in flight: mutations fail during a reload', async () => {
    const repo = await importRepository()
    await repo.load(scope)
    // Begin a second load; while it is in flight the previous scope is
    // invalidated (loadedScope nulled at load start).
    const pending = repo.load(scope)
    const during = await repo.createChore(scope, draft, [])
    expect(during).toEqual({ ok: false, message: 'Your household is not ready yet.' })
    await pending
    // After the reload lands, mutations work again.
    const after = await repo.createChore(scope, draft, [])
    expect(after).toEqual({ ok: true })
  })

  it('a superseded load (a newer load started) throws instead of installing stale state', async () => {
    const repo = await importRepository()
    // Two overlapping loads: the older one must not install its snapshot.
    const older = repo.load(scope)
    const newer = repo.load(scope)
    await expect(older).rejects.toThrow('Chores load superseded')
    await newer
    // The newest snapshot is installed and mutations are accepted.
    expect(repo.matchesScope(scope)).toBe(true)
  })

  it('a FAILED load leaves no usable scope: mutations are rejected, not guessed', async () => {
    mock = createChoresMockSupabase()
    seedChoresTable()
    // Make one of the four read queries fail by injecting an error through
    // the exchanges table select: the mock's from() always resolves with
    // error null, so simulate the failure at the load level instead — a
    // load against an unconfigured client throws CONFIG_MISSING before any
    // scope is installed.
    mock = createChoresMockSupabase({ configured: false })
    const repo = await importRepository()
    await expect(repo.load(scope)).rejects.toMatchObject({ code: 'CONFIG_MISSING' })
    const result = await repo.createChore(scope, draft, [])
    expect(result).toEqual({ ok: false, message: 'Your household is not ready yet.' })
    expect(repo.matchesScope(scope)).toBe(false)
  })

  it('completion points are server-authoritative: the RPC result is returned, not the local estimate', async () => {
    mock.__setRpcResult('complete_chore_assignment', 7)
    const repo = await importRepository()
    await repo.load(scope)
    // The seeded assignment's local workload_points is 5 — the returned
    // points must be the RPC's 7, proving the server value wins.
    const result = await repo.completeChore(scope, 'asgn-1')
    expect(result).toEqual({ ok: true, awardedPoints: 7 })
  })
})

describe('repositorySelection — development gate (37c2bcf)', () => {
  it('the Supabase adapter flag is ignored outside development builds', async () => {
    // import.meta.env.DEV is true under Vitest, so verify the flag alone is
    // not sufficient: simulate a production env by mocking the env object.
    vi.doMock('../services/supabase', () => ({
      getSupabase: () => (mock as never),
      isSupabaseConfigured: true,
      SUPABASE_CONFIG_ERROR: 'unused',
    }))
    vi.stubEnv('DEV', false)
    vi.stubEnv('VITE_CHORES_SUPABASE_ADAPTER', '1')
    vi.resetModules()
    const { createChoresRepositoryForEnvironment } = await import('../chores/repositorySelection')
    expect(createChoresRepositoryForEnvironment().kind).toBe('session-local')
    vi.unstubAllEnvs()
  })
})

describe('assignment verification — first-time vs recurring occurrences', () => {
  beforeEach(async () => {
    seedChoresTable()
  })

  it('FIRST-TIME assignment (no row observed): refused with STALE_ASSIGNMENT, never reread', async () => {
    const repo = await importRepository()
    await repo.load(scope)
    // '2026-12-14' has no seeded row and is not in the snapshot.
    const result = await repo.assignOccurrence(scope, 'chore-1', BOB, '2026-12-14', [])
    expect(result).toEqual({
      ok: false,
      message: 'This chore occurrence was changed by someone else. Refresh and try again.',
    })
    expect(mock.__rpcCalls().filter((c) => c.fn === 'assign_chore_occurrence')).toHaveLength(0)
  })

  it('FIRST-TIME assignment with an EXPLICIT expected null (the caller observed no assignee): accepted', async () => {
    const repo = await importRepository()
    await repo.load(scope)
    // The UI passes the assignee it saw (null) for a date it rendered from
    // the recurrence engine — an honest "I saw it unassigned" token.
    const result = await repo.assignOccurrence(scope, 'chore-1', BOB, '2026-12-14', [], 'local-id', null)
    expect(result).toEqual({ ok: true })
    expect(mock.__rpcCalls().at(-1)?.args).toMatchObject({
      p_due_date: '2026-12-14',
      p_expected_assignee_id: null,
      p_source: 'manual',
    })
  })

  it('RECURRING assignment (existing open row observed): the observed assignee is the guard', async () => {
    const repo = await importRepository()
    await repo.load(scope)
    // '2026-12-07' is the seeded row (assignee ALICE) — reassign to BOB.
    const result = await repo.assignOccurrence(scope, 'chore-1', BOB, '2026-12-07', [])
    expect(result).toEqual({ ok: true })
    expect(mock.__rpcCalls().at(-1)?.args).toMatchObject({
      p_due_date: '2026-12-07',
      p_expected_assignee_id: ALICE,
      p_assignee_id: BOB,
    })
  })

  it('RECURRING assignment with an explicit expected token from the UI', async () => {
    const repo = await importRepository()
    await repo.load(scope)
    const result = await repo.assignOccurrence(scope, 'chore-1', BOB, '2026-12-07', [], 'local-id', ALICE)
    expect(result).toEqual({ ok: true })
    expect(mock.__rpcCalls().at(-1)?.args.p_expected_assignee_id).toBe(ALICE)
  })

  it('the server stale guard maps STALE_ASSIGNMENT to the refresh message', async () => {
    mock.__setRpcResult('assign_chore_occurrence', null, { message: 'STALE_ASSIGNMENT' })
    const repo = await importRepository()
    await repo.load(scope)
    const result = await repo.assignOccurrence(scope, 'chore-1', BOB, '2026-12-07', [])
    expect(result).toEqual({
      ok: false,
      message: 'This chore occurrence was changed by someone else. Refresh and try again.',
    })
  })
})
