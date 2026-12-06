import { describe, expect, it } from 'vitest'
import type { Chore, ChoreAssignment } from '../types/chores'
import type { DemoAvailability, DemoMember } from '../types/chores-ui'
import { getOccurrences } from '../utils/chores/recurrence'
import * as ops from '../chores/operations'
import { createSessionLocalChoresRepository } from '../chores/sessionLocalChoresRepository'
import { runRepositoryMutation, type ChoresMemberView, type ChoresMutationResult, type ChoresScope } from '../chores/repository-types'
import { buildWeekData } from '../pages/chores/WeekViewData'

/**
 * Stage 3 tests: the pure operations layer and the session-local repository
 * that implements the ChoresRepository data-access interface.
 *
 * Members use REAL auth-user-id-shaped identifiers (uuid-style strings) to
 * prove the business logic is identity-agnostic and never confuses
 * userId/membershipId.
 */

const ALICE = '11111111-aaaa-4aaa-8aaa-111111111111' // auth user id
const BOB = '22222222-bbbb-4bbb-8bbb-222222222222'
const MEMBERSHIP_ALICE = 'mem-aaaa' // household_members.id — never an assignee
const MEMBERSHIP_BOB = 'mem-bbbb'

const HH_1 = 'hh-11111111'
const HH_2 = 'hh-22222222'

const MEMBERS: DemoMember[] = [
  { id: ALICE, name: 'Alice' },
  { id: BOB, name: 'Bob' },
]

const MEMBER_VIEWS: ChoresMemberView[] = [
  { userId: ALICE, fullName: 'Alice' },
  { userId: BOB, fullName: 'Bob' },
]

function scopeFor(householdId = HH_1, currentUserId = ALICE, currentDate = '2026-12-03'): ChoresScope {
  return { householdId, currentUserId, currentDate }
}

function makeState(currentDate = '2026-12-03'): ops.ChoresState {
  return {
    members: MEMBERS,
    chores: [],
    assignments: [],
    availability: [],
    exchanges: [],
    currentDate,
    currentUserId: ALICE,
  }
}

function chore(id: string, overrides: Partial<Chore> = {}): Chore {
  return {
    id,
    title: 'Wash the dishes',
    workloadPoints: 10,
    startDate: '2026-12-01',
    recurrence: { pattern: 'daily' },
    ...overrides,
  }
}

function assignment(id: string, overrides: Partial<ChoreAssignment> = {}): ChoreAssignment {
  return {
    id,
    choreId: 'chore-x',
    assigneeId: ALICE,
    dueDate: '2026-12-02',
    workloadPoints: 10,
    completedDate: null,
    ...overrides,
  }
}

const draft = (assigneeId: string | null = BOB) => ({
  title: 'Take out the trash',
  description: '',
  assigneeId,
  dueDate: '2026-12-05',
  workloadPoints: 5,
  recurrencePattern: 'weekly' as const,
})

describe('operations — household identities', () => {
  it('assigns and looks up members by AUTH user id, never membership id', () => {
    const state = makeState()
    const outcome = ops.createChore(state, draft(ALICE), {
      choreId: 'chore-1',
      assignmentId: 'asgn-1',
    })
    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    const created = outcome.next.assignments[0]!
    expect(created.assigneeId).toBe(ALICE)
    expect(created.assigneeId).not.toBe(MEMBERSHIP_ALICE)
    expect(ops.memberName(outcome.next, ALICE)).toBe('Alice')
  })

  it('rejects a draft whose assignee is not a household member (membership id rejected)', () => {
    const outcome = ops.createChore(makeState(), draft(MEMBERSHIP_BOB), {
      choreId: 'chore-1',
      assignmentId: 'asgn-1',
    })
    // A membership id is NOT a member userId — must be rejected.
    expect(outcome.ok).toBe(false)
  })

  it('derives "mine" contributions from the observing auth user id', () => {
    const state: ops.ChoresState = {
      ...makeState(),
      currentUserId: ALICE,
      assignments: [
        assignment('a1', { assigneeId: ALICE, completedDate: '2026-12-02' }),
        assignment('a2', { assigneeId: BOB }),
      ],
    }
    const summary = ops.currentUserSummary(state)
    expect(summary.memberId).toBe(ALICE)
    expect(summary.completedPoints).toBe(10)
    expect(summary.outstandingPoints).toBe(0)
  })
})

describe('operations — draft validation and date edits', () => {
  it('rejects invalid chore drafts at the shared operation boundary', () => {
    const badDate = ops.createChore(makeState(), { ...draft(), dueDate: '2026-02-30' }, { choreId: 'c1', assignmentId: 'a1' })
    const badPoints = ops.createChore(makeState(), { ...draft(), workloadPoints: -2 }, { choreId: 'c1', assignmentId: 'a1' })
    const longTitle = ops.createChore(makeState(), { ...draft(), title: 'x'.repeat(81) }, { choreId: 'c1', assignmentId: 'a1' })
    expect(badDate.ok).toBe(false)
    expect(badPoints.ok).toBe(false)
    expect(longTitle.ok).toBe(false)
  })

  it('moves the open assignment when a one-time chore date changes', () => {
    const state: ops.ChoresState = {
      ...makeState(),
      chores: [chore('one-time', { startDate: '2026-12-05', recurrence: { pattern: 'one-time' } })],
      assignments: [assignment('one-open', { choreId: 'one-time', dueDate: '2026-12-05' })],
    }
    const edited = ops.updateChore(state, 'one-time', { ...draft(), dueDate: '2026-12-08', recurrencePattern: 'one-time' })
    expect(edited.ok).toBe(true)
    if (!edited.ok) return
    expect(edited.next.assignments[0]!.dueDate).toBe('2026-12-08')
  })

  it('shows existing recurring assignments when an edited recurrence no longer generates their date', () => {
    const editedChore = chore('recurring', { startDate: '2026-12-05', recurrence: { pattern: 'weekly' } })
    const existing = assignment('existing', { choreId: 'recurring', dueDate: '2026-12-03' })
    const week = buildWeekData([editedChore], [existing], '2026-12-03')
    const thursday = week.days.find((day) => day.date === '2026-12-03')!
    expect(thursday.items.map((item) => item.id)).toEqual(['existing'])
  })
})

describe('operations — availability exclusions with real user ids', () => {
  it('excludes a member covered by an approved period on the due date', () => {
    const availability: DemoAvailability[] = [
      // BOB is away (approved) for the chore's due date.
      { id: 'av1', memberId: BOB, startDate: '2026-12-04', endDate: '2026-12-10', approved: true, reason: 'Exam week' },
      // ALICE has a PENDING period covering the same date — never excluded.
      { id: 'av2', memberId: ALICE, startDate: '2026-12-01', endDate: '2026-12-31', approved: false },
    ]
    const state: ops.ChoresState = {
      ...makeState(),
      chores: [chore('chore-x', { workloadPoints: 10 })],
      assignments: [],
      availability,
    }
    const result = ops.suggestAllocation(state, 'chore-x', '2026-12-05')
    expect(result.outcome).toBe('assigned')
    expect(result.assignedMemberId).toBe(ALICE) // Bob excluded, Alice eligible
    expect(ops.availabilityFor(state, BOB).length).toBe(1)
  })
})

describe('operations — recurrence and occurrence identity', () => {
  it('excludes archived chores from Week view even when historical assignments remain', () => {
    const archived = chore('old', { archivedAt: '2026-12-02' })
    const week = buildWeekData([archived], [assignment('old-assignment', { choreId: 'old', dueDate: '2026-12-03', completedDate: '2026-12-03' })], '2026-12-03')
    expect(week.days.flatMap((day) => day.items)).toHaveLength(0)
  })

  it('derives occurrences and keeps (choreId, dueDate) as the occurrence key', () => {
    const daily = chore('chore-daily', { startDate: '2026-12-01', recurrence: { pattern: 'daily' } })
    const outcome = getOccurrences(daily, '2026-12-02', '2026-12-04')
    expect(outcome.valid).toBe(true)
    if (!outcome.valid) return
    expect(outcome.occurrences).toEqual(['2026-12-02', '2026-12-03', '2026-12-04'])
    // No duplicates: occurrence identity is the date itself.
    expect(new Set(outcome.occurrences).size).toBe(outcome.occurrences.length)
  })

  it('applyAllocation updates the open assignment in place for a chore+due date (no duplicates)', () => {
    // Existing open assignment for chore-x on 2026-12-05 assigned to Alice.
    const state: ops.ChoresState = {
      ...makeState(),
      chores: [chore('chore-x', { workloadPoints: 10 })],
      assignments: [assignment('old', { choreId: 'chore-x', assigneeId: ALICE, dueDate: '2026-12-05' })],
    }
    const result = {
      choreId: 'chore-x',
      assignedMemberId: BOB,
      outcome: 'assigned' as const,
      explanation: null,
      reason: null,
    }
    const outcome = ops.applyAllocationToState(state, result, '2026-12-05', 'new-asgn')
    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    const forOccurrence = outcome.next.assignments.filter(
      (a) => a.choreId === 'chore-x' && a.dueDate === '2026-12-05' && a.completedDate === null,
    )
    expect(forOccurrence.length).toBe(1) // updated, not duplicated
    expect(forOccurrence[0]!.assigneeId).toBe(BOB)
    // One permanent record per occurrence: the existing record keeps its id.
    expect(forOccurrence[0]!.id).toBe('old')
  })

  it('applyAllocation never touches completed history for the same occurrence', () => {
    const state: ops.ChoresState = {
      ...makeState(),
      chores: [chore('chore-x', { workloadPoints: 10 })],
      assignments: [
        assignment('done', { choreId: 'chore-x', assigneeId: ALICE, dueDate: '2026-12-05', completedDate: '2026-12-05' }),
      ],
    }
    const result = {
      choreId: 'chore-x',
      assignedMemberId: BOB,
      outcome: 'assigned' as const,
      explanation: null,
      reason: null,
    }
    const outcome = ops.applyAllocationToState(state, result, '2026-12-05', 'new-asgn')
    expect(outcome.ok).toBe(false)
    // Completed occurrence identity is immutable and cannot be reassigned.
  })
})

describe('operations — completion and contribution-point validation', () => {
  it('requires the assigned member and keeps the original completion beneficiary', () => {
    const state = { ...makeState(), enforceCompletionOwnership: true, chores: [chore('chore-x')], assignments: [assignment('a1')] }
    expect(ops.completeChoreInState({ ...state, currentUserId: BOB }, 'a1').ok).toBe(false)
    const done = ops.completeChoreInState(state, 'a1')
    expect(done.ok).toBe(true)
    if (!done.ok) return
    expect(done.next.assignments[0]?.creditedMemberId).toBe(ALICE)
    const moved = { ...done.next, assignments: done.next.assignments.map((a) => ({ ...a, assigneeId: BOB })) }
    expect(ops.currentUserSummary(moved).completedPoints).toBe(10)
  })

  it('rejects assignment dates outside recurrence and approved unavailable members', () => {
    const weekly = { ...makeState(), chores: [chore('weekly', { startDate: '2026-12-01', recurrence: { pattern: 'weekly' } })] }
    expect(ops.applyAssignmentToState(weekly, 'weekly', ALICE, '2026-12-02', 'x').ok).toBe(false)
    const unavailable = { ...weekly, availability: [{ id: 'away', memberId: ALICE, startDate: '2026-12-08', endDate: '2026-12-08', approved: true, status: 'approved' as const }] }
    expect(ops.applyAssignmentToState(unavailable, 'weekly', ALICE, '2026-12-08', 'x').ok).toBe(false)
  })

  it('rejects invalid dates, non-members, and completed occurrences at assignment boundary', () => {
    const base = { ...makeState(), chores: [chore('daily', { recurrence: { pattern: 'daily' } })] }
    expect(ops.applyAssignmentToState(base, 'daily', ALICE, '2026-02-30', 'bad-date').ok).toBe(false)
    expect(ops.applyAssignmentToState(base, 'daily', MEMBERSHIP_ALICE, '2026-12-03', 'bad-member').ok).toBe(false)
    const completed = { ...base, assignments: [assignment('done', { choreId: 'daily', dueDate: '2026-12-03', completedDate: '2026-12-03' })] }
    expect(ops.applyAssignmentToState(completed, 'daily', ALICE, '2026-12-03', 'duplicate').ok).toBe(false)
  })

  it('blocks archive at the operation boundary for non-admin scope', () => {
    const state = { ...makeState(), canManageChores: false, chores: [chore('chore-x')] }
    expect(ops.archiveChore(state, 'chore-x').ok).toBe(false)
  })

  it('awards points exactly once and rejects duplicate completion', () => {
    const state: ops.ChoresState = {
      ...makeState(),
      chores: [chore('chore-x')],
      assignments: [assignment('a1', { choreId: 'chore-x', dueDate: '2026-12-02', workloadPoints: 30 })],
    }
    const first = ops.completeChoreInState(state, 'a1')
    expect(first.ok).toBe(true)
    if (!first.ok) return
    expect(first.awardedPoints).toBe(30)
    const second = ops.completeChoreInState(first.next, 'a1')
    expect(second.ok).toBe(false)
    if (second.ok) return
    expect(second.message).toMatch(/already completed/i)
  })

  it('rejects completion of an unknown assignment', () => {
    const outcome = ops.completeChoreInState(makeState(), 'missing')
    expect(outcome.ok).toBe(false)
  })

  it('rejected validation leaves the state untouched (atomic outcomes)', () => {
    const state = makeState()
    const outcome = ops.createChore(state, draft('not-a-member'), {
      choreId: 'chore-1',
      assignmentId: 'asgn-1',
    })
    expect(outcome.ok).toBe(false)
    expect(state.assignments.length).toBe(0) // original not mutated
  })
})

describe('Phase 1 — archive and unassigned chores', () => {
  it('archives a chore: open assignments retired, completed history preserved', () => {
    const state: ops.ChoresState = {
      ...makeState(),
      chores: [chore('chore-x', { recurrence: { pattern: 'daily' } })],
      assignments: [
        assignment('open1', { choreId: 'chore-x', assigneeId: ALICE, dueDate: '2026-12-04' }),
        assignment('done1', { choreId: 'chore-x', assigneeId: BOB, dueDate: '2026-12-01', completedDate: '2026-12-01' }),
      ],
    }
    const outcome = ops.archiveChore({ ...state, canManageChores: true }, 'chore-x')
    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    // Archived flag set with the observing date.
    expect(outcome.next.chores[0]!.archivedAt).toBe('2026-12-03')
    // Open assignment kept as a retired record; completed history kept.
    expect(outcome.next.assignments.find((a) => a.id === 'open1')?.retiredDate).toBe('2026-12-03')
    expect(ops.contributions(outcome.next).find((s) => s.memberId === ALICE)?.outstandingPoints).toBe(0)
    expect(outcome.next.assignments.find((a) => a.id === 'done1')?.retiredDate).toBeUndefined()
    expect(outcome.next.assignments.find((a) => a.id === 'done1')?.completedDate).toBe('2026-12-01')
    // Contribution totals unchanged (completed points preserved).
    expect(ops.contributions(outcome.next).find((s) => s.memberId === BOB)?.completedPoints).toBe(10)
  })

  it('repeated archive requests are safe no-ops (state not corrupted)', () => {
    const state: ops.ChoresState = {
      ...makeState(),
      canManageChores: true,
      chores: [chore('chore-x', { archivedAt: '2026-12-02' })],
      assignments: [],
    }
    const again = ops.archiveChore(state, 'chore-x')
    expect(again.ok).toBe(true)
    if (!again.ok) return
    expect(again.next).toBe(state) // identical reference — nothing changed
  })

  it('archived chores are excluded from lists, occurrence generation and allocation', () => {
    const state: ops.ChoresState = {
      ...makeState(),
      chores: [chore('chore-x', { archivedAt: '2026-12-02', recurrence: { pattern: 'daily' } })],
      assignments: [assignment('open1', { choreId: 'chore-x', assigneeId: ALICE, dueDate: '2026-12-01' })],
    }
    // Active list excludes the archived chore's open assignment.
    expect(ops.choreCards(state).length).toBe(0)
    // Open occurrence derivation excludes archived chores.
    expect(ops.openOccurrences(state, '2026-12-01', '2026-12-10').length).toBe(0)
    // Allocation refuses archived chores.
    const suggest = ops.suggestAllocation(state, 'chore-x', '2026-12-05')
    expect(suggest.outcome).toBe('no-eligible-members')
    expect(suggest.reason).toMatch(/archived/i)
    // Completing an archived chore's assignment is refused.
    const complete = ops.completeChoreInState(state, 'open1')
    expect(complete.ok).toBe(false)
  })

  it('creates an unassigned chore with NO assignment row (no fake member ids)', () => {
    const outcome = ops.createChore(makeState(), draft(null), {
      choreId: 'chore-1',
      assignmentId: 'asgn-1',
    })
    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.next.chores.length).toBe(1)
    expect(outcome.next.assignments.length).toBe(0)
  })

  it('assigning an unassigned occurrence creates exactly one row; re-assign replaces', () => {
    const created = ops.createChore(makeState(), draft(null), { choreId: 'chore-1', assignmentId: 'asgn-1' })
    if (!created.ok) throw new Error('expected success')
    const assigned = ops.applyAssignmentToState(created.next, 'chore-1', ALICE, '2026-12-05', 'asgn-2')
    expect(assigned.ok).toBe(true)
    if (!assigned.ok) return
    let rows = assigned.next.assignments.filter((a) => a.choreId === 'chore-1')
    expect(rows).toHaveLength(1)
    expect(rows[0]!.assigneeId).toBe(ALICE)
    // Re-assign the SAME occurrence: replace, not duplicate.
    const reassigned = ops.applyAssignmentToState(assigned.next, 'chore-1', BOB, '2026-12-05', 'asgn-3')
    expect(reassigned.ok).toBe(true)
    if (!reassigned.ok) return
    rows = reassigned.next.assignments.filter((a) => a.choreId === 'chore-1' && a.completedDate === null)
    expect(rows).toHaveLength(1)
    expect(rows[0]!.assigneeId).toBe(BOB)
  })

  it('refuses assigning an occurrence that was already completed (history not duplicated)', () => {
    const state: ops.ChoresState = {
      ...makeState(),
      chores: [chore('chore-x')],
      assignments: [
        assignment('done', { choreId: 'chore-x', assigneeId: ALICE, dueDate: '2026-12-05', completedDate: '2026-12-05' }),
      ],
    }
    const outcome = ops.applyAssignmentToState(state, 'chore-x', BOB, '2026-12-05', 'asgn-2')
    expect(outcome.ok).toBe(false)
    if (outcome.ok) throw new Error('expected rejection')
    expect(outcome.message).toMatch(/already completed/i)
  })
})

describe('Phase 2 — description and recurring edit policy', () => {
  it('persists a description on create and keeps it optional', () => {
    const withDesc = ops.createChore(makeState(), { ...draft(), description: 'Rinse before loading.' }, { choreId: 'chore-1', assignmentId: 'asgn-1' })
    expect(withDesc.ok).toBe(true)
    if (!withDesc.ok) return
    expect(withDesc.next.chores[0]!.description).toBe('Rinse before loading.')
    // Empty description stays undefined (optional, no junk data).
    const noDesc = ops.createChore(makeState(), draft(), { choreId: 'chore-2', assignmentId: 'asgn-2' })
    expect(noDesc.ok).toBe(true)
    if (!noDesc.ok) return
    expect(noDesc.next.chores[0]!.description).toBeUndefined()
  })

  it('preserves the description through edits and allows changing it', () => {
    const created = ops.createChore(makeState(), { ...draft(), description: 'Original notes.' }, { choreId: 'chore-1', assignmentId: 'asgn-1' })
    if (!created.ok) throw new Error('expected success')
    const edited = ops.updateChore(created.next, 'chore-1', { ...draft(), description: 'Updated notes.' })
    expect(edited.ok).toBe(true)
    if (!edited.ok) return
    expect(edited.next.chores[0]!.description).toBe('Updated notes.')
    // Clearing it removes it again (undefined, not an empty string).
    const cleared = ops.updateChore(edited.next, 'chore-1', { ...draft(), description: '' })
    if (!cleared.ok) throw new Error('expected success')
    expect(cleared.next.chores[0]!.description).toBeUndefined()
  })

  it('editing a recurring chore does not re-date or duplicate open occurrences', () => {
    // A weekly chore with two OPEN occurrences on different dates.
    const state: ops.ChoresState = {
      ...makeState(),
      chores: [chore('chore-w', { startDate: '2026-11-22', recurrence: { pattern: 'weekly' } })],
      assignments: [
        assignment('w1', { choreId: 'chore-w', assigneeId: ALICE, dueDate: '2026-11-29' }),
        assignment('w2', { choreId: 'chore-w', assigneeId: BOB, dueDate: '2026-12-06' }),
      ],
    }
    // Edit: change title/points/assignee, keep weekly. Due date in the draft
    // is the definition's start date (occurrence anchor), NOT a per-row date.
    const edited = ops.updateChore(state, 'chore-w', {
      title: 'Scrub the bathroom',
      description: '',
      assigneeId: BOB,
      dueDate: '2026-11-22',
      workloadPoints: 35,
      recurrencePattern: 'weekly',
    })
    expect(edited.ok).toBe(true)
    if (!edited.ok) return
    // BOTH open rows survive, each KEEPING its own due date (the old bug
    // re-dated every open row to the draft due date, corrupting occurrences).
    const w1 = edited.next.assignments.find((a) => a.id === 'w1')!
    const w2 = edited.next.assignments.find((a) => a.id === 'w2')!
    expect(w1.dueDate).toBe('2026-11-29')
    expect(w2.dueDate).toBe('2026-12-06')
    // Points and assignee follow the new definition; no duplicate rows.
    expect(w1.workloadPoints).toBe(35)
    expect(w1.assigneeId).toBe(BOB)
    expect(edited.next.assignments.filter((a) => a.choreId === 'chore-w').length).toBe(2)
  })

  it('editing never touches completed assignments (history immutable)', () => {
    const state: ops.ChoresState = {
      ...makeState(),
      chores: [chore('chore-x')],
      assignments: [
        assignment('done', { choreId: 'chore-x', assigneeId: ALICE, dueDate: '2026-11-28', completedDate: '2026-11-28' }),
        assignment('open', { choreId: 'chore-x', assigneeId: ALICE, dueDate: '2026-12-05' }),
      ],
    }
    const edited = ops.updateChore(state, 'chore-x', { ...draft(), workloadPoints: 99 })
    expect(edited.ok).toBe(true)
    if (!edited.ok) return
    const done = edited.next.assignments.find((a) => a.id === 'done')!
    expect(done.workloadPoints).toBe(10) // unchanged — points already awarded
    expect(done.completedDate).toBe('2026-11-28')
    const open = edited.next.assignments.find((a) => a.id === 'open')!
    expect(open.workloadPoints).toBe(99) // follows the new definition
  })

  it('editing an archived chore is blocked', () => {
    const state: ops.ChoresState = {
      ...makeState(),
      chores: [chore('chore-x', { archivedAt: '2026-12-02' })],
    }
    const outcome = ops.updateChore(state, 'chore-x', draft())
    expect(outcome.ok).toBe(false)
    if (outcome.ok) throw new Error('expected rejection')
    expect(outcome.message).toMatch(/archived/i)
  })

  it('editing an unassigned chore does not silently assign it', () => {
    const created = ops.createChore(makeState(), draft(null), { choreId: 'chore-1', assignmentId: 'asgn-1' })
    if (!created.ok) throw new Error('expected success')
    // Edit keeping the assignee empty: still no assignment row.
    const edited = ops.updateChore(created.next, 'chore-1', draft(null))
    expect(edited.ok).toBe(true)
    if (!edited.ok) return
    expect(edited.next.assignments.filter((a) => a.choreId === 'chore-1')).toHaveLength(0)
  })

  it('changing the assignee on edit re-assigns open rows only, never completed history', () => {
    const state: ops.ChoresState = {
      ...makeState(),
      chores: [chore('chore-x')],
      assignments: [
        assignment('done', { choreId: 'chore-x', assigneeId: ALICE, dueDate: '2026-11-28', completedDate: '2026-11-28' }),
        assignment('open', { choreId: 'chore-x', assigneeId: ALICE, dueDate: '2026-12-05' }),
      ],
    }
    const edited = ops.updateChore(state, 'chore-x', draft(BOB))
    expect(edited.ok).toBe(true)
    if (!edited.ok) return
    // Completed row keeps its original assignee (Alice earned those points).
    expect(edited.next.assignments.find((a) => a.id === 'done')!.assigneeId).toBe(ALICE)
    // Open row follows the new assignee.
    expect(edited.next.assignments.find((a) => a.id === 'open')!.assigneeId).toBe(BOB)
  })
})

describe('Phase 4 — availability workflow', () => {
  const avDraft = { startDate: '2026-12-10', endDate: '2026-12-17', reason: 'Exam week' }

  it('a member submits their own request — stored pending, never excluding', () => {
    const outcome = ops.submitAvailability(makeState(), ALICE, avDraft, 'av-1')
    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    const period = outcome.next.availability[0]!
    expect(period.memberId).toBe(ALICE)
    expect(period.approved).toBe(false)
    expect(period.status).toBe('pending')
    // Pending periods never exclude from allocation.
    const state: ops.ChoresState = {
      ...outcome.next,
      chores: [chore('chore-x')],
    }
    const suggest = ops.suggestAllocation(state, 'chore-x', '2026-12-12')
    // Both members eligible; pending Alice still competes.
    expect(suggest.outcome).toBe('assigned')
  })

  it('validates inclusive date ranges and rejects invalid ones', () => {
    const inverted = ops.submitAvailability(makeState(), ALICE, { ...avDraft, endDate: '2026-12-09' }, 'av-1')
    expect(inverted.ok).toBe(false)
    if (inverted.ok) throw new Error('expected rejection')
    expect(inverted.message).toMatch(/end date cannot be before/i)
    const malformed = ops.submitAvailability(makeState(), ALICE, { ...avDraft, startDate: 'not-a-date' }, 'av-2')
    expect(malformed.ok).toBe(false)
  })

  it('approval flips the engine exclusion; rejection keeps the member eligible', () => {
    const submitted = ops.submitAvailability(makeState(), ALICE, avDraft, 'av-1')
    if (!submitted.ok) throw new Error('expected success')
    const approved = ops.decideAvailability(submitted.next, 'av-1', true)
    expect(approved.ok).toBe(true)
    if (!approved.ok) return
    expect(approved.next.availability[0]!.approved).toBe(true)
    expect(approved.next.availability[0]!.status).toBe('approved')
    // Now Alice is excluded on a covered due date.
    const withChore: ops.ChoresState = { ...approved.next, chores: [chore('chore-x')] }
    const suggest = ops.suggestAllocation(withChore, 'chore-x', '2026-12-12')
    expect(suggest.assignedMemberId).toBe(BOB)

    // Rejected: member stays eligible.
    const rejected = ops.decideAvailability(submitted.next, 'av-1', false)
    if (!rejected.ok) throw new Error('expected success')
    expect(rejected.next.availability[0]!.approved).toBe(false)
    expect(rejected.next.availability[0]!.status).toBe('rejected')
  })

  it('a decided request cannot be re-decided', () => {
    const submitted = ops.submitAvailability(makeState(), ALICE, avDraft, 'av-1')
    if (!submitted.ok) throw new Error('expected success')
    const decided = ops.decideAvailability(submitted.next, 'av-1', true)
    if (!decided.ok) throw new Error('expected success')
    const again = ops.decideAvailability(decided.next, 'av-1', false)
    expect(again.ok).toBe(false)
    if (again.ok) throw new Error('expected rejection')
    expect(again.message).toMatch(/already decided/i)
  })

  it('only the owning member can withdraw; withdrawn no longer excludes', () => {
    const submitted = ops.submitAvailability(makeState(), ALICE, avDraft, 'av-1')
    if (!submitted.ok) throw new Error('expected success')
    // Bob cannot withdraw Alice's request.
    const foreign = ops.withdrawAvailability(submitted.next, 'av-1', BOB)
    expect(foreign.ok).toBe(false)
    // Alice withdraws her own approved request.
    const approved = ops.decideAvailability(submitted.next, 'av-1', true)
    if (!approved.ok) throw new Error('expected success')
    const withdrawn = ops.withdrawAvailability(approved.next, 'av-1', ALICE)
    expect(withdrawn.ok).toBe(true)
    if (!withdrawn.ok) return
    expect(withdrawn.next.availability[0]!.approved).toBe(false)
    expect(withdrawn.next.availability[0]!.status).toBe('withdrawn')
    // Withdrawn: Alice is eligible again on the previously covered date.
    const withChore: ops.ChoresState = { ...withdrawn.next, chores: [chore('chore-x')] }
    const suggest = ops.suggestAllocation(withChore, 'chore-x', '2026-12-12')
    expect(suggest.outcome).toBe('assigned')
    // Idempotent re-withdraw.
    expect(ops.withdrawAvailability(withdrawn.next, 'av-1', ALICE).ok).toBe(true)
  })

  it('only an owner/admin can revoke, and only an approved request', () => {
    const submitted = ops.submitAvailability(makeState(), ALICE, avDraft, 'av-1')
    if (!submitted.ok) throw new Error('expected success')
    // Pending cannot be revoked (even by an admin).
    expect(ops.revokeAvailability({ ...submitted.next, canManageChores: true }, 'av-1').ok).toBe(false)
    const approved = ops.decideAvailability(submitted.next, 'av-1', true)
    if (!approved.ok) throw new Error('expected success')
    // Plain member (authority omitted = fail-closed) cannot revoke.
    const byMember = ops.revokeAvailability(approved.next, 'av-1')
    expect(byMember.ok).toBe(false)
    if (byMember.ok) return
    expect(byMember.message).toMatch(/owner or admin/i)
    const byAdmin = ops.revokeAvailability({ ...approved.next, canManageChores: true }, 'av-1')
    expect(byAdmin.ok).toBe(true)
    if (!byAdmin.ok) return
    expect(byAdmin.next.availability[0]).toMatchObject({ status: 'revoked', approved: false })
    // A revoked request can no longer be withdrawn.
    expect(ops.withdrawAvailability(byAdmin.next, 'av-1', ALICE).ok).toBe(false)
  })

  it('availabilityRequests scopes the display list (own + admin pending)', () => {
    const state: ops.ChoresState = {
      ...makeState(),
      availability: [
        { id: 'av1', memberId: ALICE, startDate: '2026-12-10', endDate: '2026-12-12', approved: true, status: 'approved' },
        { id: 'av2', memberId: BOB, startDate: '2026-12-10', endDate: '2026-12-12', approved: false, status: 'pending' },
        { id: 'av3', memberId: BOB, startDate: '2026-12-20', endDate: '2026-12-22', approved: false, status: 'rejected' },
      ],
    }
    // Alice (admin) sees her own + Bob's pending request.
    const asAdmin = ops.availabilityRequests(state, ALICE, true)
    expect(asAdmin.map((a) => a.id)).toEqual(['av1', 'av2'])
    // Bob (plain member) sees only his own requests.
    const asMember = ops.availabilityRequests(state, BOB, false)
    expect(asMember.map((a) => a.id)).toEqual(['av2', 'av3'])
  })
})

describe('session-local repository — interface behavior and isolation', () => {
  it('reports an injected repository exception as a failed mutation result', async () => {
    const failingWrite = async (): Promise<ChoresMutationResult> => {
      throw new Error('simulated repository outage')
    }

    await expect(
      runRepositoryMutation(failingWrite, 'Could not create chore. Please try again.'),
    ).resolves.toEqual({ ok: false, message: 'Could not create chore. Please try again.' })
  })

  it('initializes member views on an availability-first mutation', async () => {
    const repo = createSessionLocalChoresRepository()
    const scope = scopeFor()
    await repo.load(scope)
    const result = await repo.submitAvailability(scope, ALICE, { startDate: '2026-12-10', endDate: '2026-12-11', reason: '' }, 'first-availability', MEMBER_VIEWS)
    expect(result.ok).toBe(true)
    expect((await repo.load(scope)).availability[0]?.memberId).toBe(ALICE)
  })

  it('loads empty for a new scope and applies mutations within the scope', async () => {
    const repo = createSessionLocalChoresRepository()
    const scope = scopeFor()
    const snapshot = await repo.load(scope)
    expect(snapshot.chores.length).toBe(0)
    const created = await repo.createChore(scope, draft(), MEMBER_VIEWS)
    expect(created.ok).toBe(true)
    const reloaded = await repo.load(scope)
    expect(reloaded.chores.length).toBe(1)
    expect(reloaded.assignments[0]!.assigneeId).toBe(BOB)
  })

  it('keeps optimistic and repository IDs aligned when creating a chore', async () => {
    const repo = createSessionLocalChoresRepository()
    const scope = scopeFor()
    await repo.load(scope)
    const ids = { choreId: 'optimistic-chore', assignmentId: 'optimistic-assignment' }
    const created = await repo.createChore(scope, draft(), MEMBER_VIEWS, ids)
    expect(created.ok).toBe(true)
    const snapshot = await repo.load(scope)
    expect(snapshot.chores[0]!.id).toBe(ids.choreId)
    expect(snapshot.assignments[0]!.id).toBe(ids.assignmentId)
  })

  it('rejects mutations for a different household scope (isolation)', async () => {
    const repo = createSessionLocalChoresRepository()
    const scope1 = scopeFor(HH_1, ALICE)
    await repo.load(scope1)
    await repo.createChore(scope1, draft(), MEMBER_VIEWS)
    // A second scope must not see household 1's data...
    const otherSnapshot = await repo.load(scopeFor(HH_2, ALICE))
    expect(otherSnapshot.chores.length).toBe(0)
    // ...and must not be able to mutate it either.
    const own = await repo.createChore(scopeFor(HH_2, ALICE), draft(), MEMBER_VIEWS)
    expect(own.ok).toBe(true) // household 2's own scope is valid...
    // ...but a mutation presented with household 1's scope from the household 2 view:
    const stale = await repo.createChore(scope1, draft(), MEMBER_VIEWS)
    expect(stale.ok).toBe(false) // scope 1 is no longer the loaded scope
    if (stale.ok) throw new Error('expected rejection')
    expect(stale.message).toMatch(/household changed/i)
  })

  it('rejects duplicate completion (duplicate mutation protection)', async () => {
    const repo = createSessionLocalChoresRepository()
    const scope = scopeFor()
    await repo.load(scope)
    await repo.createChore(scope, draft(ALICE), MEMBER_VIEWS)
    const snapshot = await repo.load(scope)
    const assignmentId = snapshot.assignments[0]!.id
    const first = await repo.completeChore(scope, assignmentId)
    expect(first.ok).toBe(true)
    const second = await repo.completeChore(scope, assignmentId)
    expect(second.ok).toBe(false)
  })

  it('matchesScope distinguishes household AND user', async () => {
    const repo = createSessionLocalChoresRepository()
    const scope = scopeFor(HH_1, ALICE)
    await repo.load(scope)
    expect(repo.matchesScope(scopeFor(HH_1, ALICE))).toBe(true)
    expect(repo.matchesScope(scopeFor(HH_2, ALICE))).toBe(false)
    expect(repo.matchesScope(scopeFor(HH_1, BOB))).toBe(false)
  })

  it('rejects mutations before any load (no scope yet)', async () => {
    const repo = createSessionLocalChoresRepository()
    const result = await repo.createChore(scopeFor(), draft(), MEMBER_VIEWS)
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error('expected rejection')
    expect(result.message).toMatch(/not ready/i)
  })

  it('denies repository archive when caller supplies no owner/admin authority', async () => {
    const repo = createSessionLocalChoresRepository()
    const scope = scopeFor()
    await repo.load(scope)
    await repo.createChore(scope, draft(null), MEMBER_VIEWS)
    const choreId = (await repo.load(scope)).chores[0]!.id
    const result = await repo.archiveChore(scope, choreId)
    expect(result).toEqual({ ok: false, message: 'Only a household owner or admin can archive chores.' })
  })
})

describe('demo adapter compatibility', () => {
  it('operations module serves the demo hook contract (same derivations)', async () => {
    // The demo hook delegates to ops.*; verify the demo-shaped state flows
    // through the same operations (fictional member ids work identically).
    const demoState: ops.ChoresState = {
      members: [{ id: 'member-1', name: 'Amirah' }, { id: 'member-2', name: 'Ben' }],
      chores: [chore('chore-dishes', { workloadPoints: 10 })],
      assignments: [
        assignment('d1', { choreId: 'chore-dishes', assigneeId: 'member-1', dueDate: '2026-12-02', completedDate: '2026-12-02' }),
        assignment('d2', { choreId: 'chore-dishes', assigneeId: 'member-2', dueDate: '2026-12-03' }),
      ],
      availability: [],
      exchanges: [],
      currentDate: '2026-12-03',
      currentUserId: 'member-2',
    }
    // Derivations work with fictional ids exactly as with auth user ids.
    expect(ops.choreCards(demoState).length).toBe(2)
    expect(ops.currentUserSummary(demoState).outstandingPoints).toBe(10)
    expect(ops.history(demoState).length).toBe(1)
    const suggest = ops.suggestAllocation(demoState, 'chore-dishes', '2026-12-04')
    expect(suggest.outcome).toBe('assigned')
  })
})

describe('Phase 5 — chore exchange', () => {
  function exchangeState(): ops.ChoresState {
    // Alice observes; Ben holds an open assignment (weekly, active chore).
    return {
      ...makeState(),
      currentUserId: BOB,
      chores: [chore('chore-x', { startDate: '2026-12-01', recurrence: { pattern: 'weekly' } })],
      assignments: [assignment('a-open', { choreId: 'chore-x', assigneeId: BOB, dueDate: '2026-12-05' })],
    }
  }

  it('the assignee requests an exchange; the assignment does NOT change', () => {
    const outcome = ops.requestExchange(exchangeState(), 'a-open', ALICE, 'exch-1')
    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    const exchange = outcome.next.exchanges[0]!
    expect(exchange.status).toBe('pending')
    expect(exchange.requesterId).toBe(BOB)
    expect(exchange.targetMemberId).toBe(ALICE)
    // Assignment unchanged on request.
    expect(outcome.next.assignments[0]!.assigneeId).toBe(BOB)
  })

  it('rejects a request from anyone but the assignee', () => {
    const notAssignee: ops.ChoresState = { ...exchangeState(), currentUserId: ALICE }
    const outcome = ops.requestExchange(notAssignee, 'a-open', BOB, 'exch-1')
    expect(outcome.ok).toBe(false)
    if (outcome.ok) throw new Error('expected rejection')
    expect(outcome.message).toMatch(/only the member assigned/i)
  })

  it('expires (moves nothing) when the offered assignment changed before acceptance', () => {
    const requested = ops.requestExchange(exchangeState(), 'a-open', ALICE, 'exch-stale')
    expect(requested.ok).toBe(true)
    if (!requested.ok) return
    const stale = { ...requested.next, assignments: requested.next.assignments.map((a) => ({ ...a, dueDate: '2026-12-12' })) }
    const accepted = ops.acceptExchange({ ...stale, currentUserId: ALICE }, 'exch-stale')
    expect(accepted.ok).toBe(true)
    if (!accepted.ok) return
    expect(accepted.next.exchanges[0]!.status).toBe('expired')
    expect(accepted.next.assignments[0]!.assigneeId).toBe(BOB)
  })

  it('passing is always allowed, even when the chore changed', () => {
    const requested = ops.requestExchange(exchangeState(), 'a-open', ALICE, 'exch-stale')
    if (!requested.ok) throw new Error('expected success')
    const stale = { ...requested.next, assignments: requested.next.assignments.map((a) => ({ ...a, dueDate: '2026-12-12' })) }
    const passed = ops.rejectExchange({ ...stale, currentUserId: ALICE }, 'exch-stale')
    expect(passed.ok).toBe(true)
    if (!passed.ok) return
    expect(passed.next.exchanges[0]!.status).toBe('rejected')
  })

  it('rejects self-exchange, completed and archived chores, and duplicates', () => {
    const base = exchangeState()
    const self = ops.requestExchange(base, 'a-open', BOB, 'exch-1')
    expect(self.ok).toBe(false)

    const completed: ops.ChoresState = {
      ...base,
      assignments: [assignment('a-done', { choreId: 'chore-x', assigneeId: BOB, completedDate: '2026-12-02' })],
    }
    const done = ops.requestExchange(completed, 'a-done', ALICE, 'exch-1')
    expect(done.ok).toBe(false)

    const archived: ops.ChoresState = { ...base, chores: [chore('chore-x', { archivedAt: '2026-12-02' })] }
    const arch = ops.requestExchange(archived, 'a-open', ALICE, 'exch-1')
    expect(arch.ok).toBe(false)

    const first = ops.requestExchange(base, 'a-open', ALICE, 'exch-1')
    if (!first.ok) throw new Error('expected success')
    const duplicate = ops.requestExchange(first.next, 'a-open', ALICE, 'exch-2')
    expect(duplicate.ok).toBe(false)
    if (duplicate.ok) throw new Error('expected rejection')
    expect(duplicate.message).toMatch(/already an open exchange/i)
  })

  it('acceptance reassigns to the target, preserving id, due date and points', () => {
    const requested = ops.requestExchange(exchangeState(), 'a-open', ALICE, 'exch-1')
    if (!requested.ok) throw new Error('expected success')
    // The TARGET (Alice) accepts.
    const asTarget: ops.ChoresState = { ...requested.next, currentUserId: ALICE }
    const accepted = ops.acceptExchange(asTarget, 'exch-1')
    expect(accepted.ok).toBe(true)
    if (!accepted.ok) return
    const row = accepted.next.assignments[0]!
    expect(row.assigneeId).toBe(ALICE)
    expect(row.id).toBe('a-open') // same row — history preserved
    expect(row.dueDate).toBe('2026-12-05')
    expect(row.workloadPoints).toBe(10)
    expect(accepted.next.exchanges[0]!.status).toBe('accepted')
    expect(accepted.next.exchanges[0]!.decidedDate).toBe('2026-12-03')
  })

  it('rejection leaves the assignment unchanged and records the decision', () => {
    const requested = ops.requestExchange(exchangeState(), 'a-open', ALICE, 'exch-1')
    if (!requested.ok) throw new Error('expected success')
    const asTarget: ops.ChoresState = { ...requested.next, currentUserId: ALICE }
    const rejected = ops.rejectExchange(asTarget, 'exch-1')
    expect(rejected.ok).toBe(true)
    if (!rejected.ok) return
    expect(rejected.next.assignments[0]!.assigneeId).toBe(BOB)
    expect(rejected.next.exchanges[0]!.status).toBe('rejected')
  })

  it('only the target can decide; decided requests cannot be re-decided', () => {
    const requested = ops.requestExchange(exchangeState(), 'a-open', ALICE, 'exch-1')
    if (!requested.ok) throw new Error('expected success')
    // Bob (requester) tries to accept his own offer.
    const byRequester = ops.acceptExchange(requested.next, 'exch-1')
    expect(byRequester.ok).toBe(false)
    if (byRequester.ok) throw new Error('expected rejection')
    expect(byRequester.message).toMatch(/only the member this chore was offered/i)

    const asTarget: ops.ChoresState = { ...requested.next, currentUserId: ALICE }
    const decided = ops.acceptExchange(asTarget, 'exch-1')
    if (!decided.ok) throw new Error('expected success')
    const again = ops.rejectExchange({ ...decided.next, currentUserId: ALICE }, 'exch-1')
    expect(again.ok).toBe(false)
  })

  it('accepting after the assignment was completed records it as expired', () => {
    const requested = ops.requestExchange(exchangeState(), 'a-open', ALICE, 'exch-1')
    if (!requested.ok) throw new Error('expected success')
    // The chore gets completed while the offer is pending.
    const completed = ops.completeChoreInState(requested.next, 'a-open')
    if (!completed.ok) throw new Error('expected success')
    const asTarget: ops.ChoresState = { ...completed.next, currentUserId: ALICE }
    const accepted = ops.acceptExchange(asTarget, 'exch-1')
    expect(accepted.ok).toBe(true)
    if (!accepted.ok) return
    // No reassignment happened; the request is recorded as expired.
    expect(accepted.next.assignments[0]!.assigneeId).toBe(BOB)
    expect(accepted.next.assignments[0]!.completedDate).not.toBeNull()
    expect(accepted.next.exchanges[0]!.status).toBe('expired')
  })

  it('the requester can cancel a pending offer; the target cannot', () => {
    const requested = ops.requestExchange(exchangeState(), 'a-open', ALICE, 'exch-1')
    if (!requested.ok) throw new Error('expected success')
    const byTarget = ops.cancelExchange({ ...requested.next, currentUserId: ALICE }, 'exch-1')
    expect(byTarget.ok).toBe(false)
    const byRequester = ops.cancelExchange(requested.next, 'exch-1')
    expect(byRequester.ok).toBe(true)
    if (!byRequester.ok) return
    expect(byRequester.next.exchanges[0]!.status).toBe('cancelled')
    expect(byRequester.next.assignments[0]!.assigneeId).toBe(BOB)
  })

  describe('two-way swaps', () => {
    function swapState(): ops.ChoresState {
      // Bob holds a-open (10 pts); Alice holds a-alice (25 pts).
      const base = exchangeState()
      return {
        ...base,
        assignments: [
          ...base.assignments,
          assignment('a-alice', { choreId: 'chore-x', assigneeId: ALICE, dueDate: '2026-12-12', workloadPoints: 25 }),
        ],
      }
    }

    it('captures the requested chore and swaps both owners on acceptance', () => {
      const requested = ops.requestExchange(swapState(), 'a-open', ALICE, 'exch-1', 'a-alice')
      if (!requested.ok) throw new Error(requested.message)
      expect(requested.next.exchanges[0]).toMatchObject({ targetAssignmentId: 'a-alice', requestedTargetWorkloadPoints: 25 })
      const accepted = ops.acceptExchange({ ...requested.next, currentUserId: ALICE }, 'exch-1')
      if (!accepted.ok) throw new Error(accepted.message)
      const owner = (id: string) => accepted.next.assignments.find((a) => a.id === id)!.assigneeId
      expect(owner('a-open')).toBe(ALICE)
      expect(owner('a-alice')).toBe(BOB)
      expect(accepted.next.exchanges[0]!.status).toBe('accepted')
    })

    it('rejects asking for a chore that is not the target\'s, completed, or already in a pending swap', () => {
      const base = swapState()
      expect(ops.requestExchange(base, 'a-open', ALICE, 'e1', 'a-open').ok).toBe(false) // Bob's own chore
      const done = { ...base, assignments: base.assignments.map((a) => (a.id === 'a-alice' ? { ...a, completedDate: '2026-12-02' } : a)) }
      expect(ops.requestExchange(done, 'a-open', ALICE, 'e1', 'a-alice').ok).toBe(false)
      const busy: ops.ChoresState = {
        ...base,
        exchanges: [{ id: 'e0', requesterId: ALICE, requesterAssignmentId: 'a-alice', targetMemberId: MEMBERSHIP_ALICE, status: 'pending', requestedDate: '2026-12-02', decidedDate: null }],
      }
      const outcome = ops.requestExchange(busy, 'a-open', ALICE, 'e1', 'a-alice')
      expect(outcome.ok).toBe(false)
      if (outcome.ok) return
      expect(outcome.message).toMatch(/already part of another open swap/i)
    })

    it('expires when the requested chore changed before acceptance', () => {
      const requested = ops.requestExchange(swapState(), 'a-open', ALICE, 'exch-1', 'a-alice')
      if (!requested.ok) throw new Error(requested.message)
      const changed = { ...requested.next, assignments: requested.next.assignments.map((a) => (a.id === 'a-alice' ? { ...a, workloadPoints: 5 } : a)) }
      const accepted = ops.acceptExchange({ ...changed, currentUserId: ALICE }, 'exch-1')
      if (!accepted.ok) throw new Error(accepted.message)
      expect(accepted.next.exchanges[0]!.status).toBe('expired')
      expect(accepted.next.assignments.find((a) => a.id === 'a-open')!.assigneeId).toBe(BOB)
      expect(accepted.next.assignments.find((a) => a.id === 'a-alice')!.assigneeId).toBe(ALICE)
    })

    it('swapCandidates lists the target\'s open chores not already in a pending swap', () => {
      const requested = ops.requestExchange(swapState(), 'a-open', ALICE, 'exch-1', 'a-alice')
      if (!requested.ok) throw new Error(requested.message)
      expect(ops.swapCandidates(swapState(), ALICE).map((a) => a.id)).toEqual(['a-alice'])
      expect(ops.swapCandidates(requested.next, ALICE)).toEqual([])
    })
  })

  it('visibleExchanges shows incoming + own outgoing requests', () => {
    const state: ops.ChoresState = {
      ...exchangeState(),
      exchanges: [
        { id: 'e1', requesterId: ALICE, requesterAssignmentId: 'a-open', targetMemberId: BOB, status: 'pending', requestedDate: '2026-12-02', decidedDate: null },
        { id: 'e2', requesterId: BOB, requesterAssignmentId: 'a-open', targetMemberId: ALICE, status: 'accepted', requestedDate: '2026-12-01', decidedDate: '2026-12-02' },
        { id: 'e3', requesterId: ALICE, requesterAssignmentId: 'a-open', targetMemberId: MEMBERSHIP_ALICE, status: 'pending', requestedDate: '2026-12-02', decidedDate: null },
      ],
    }
    const bobView = ops.visibleExchanges(state) // Bob observes
    expect(bobView.map((e) => e.id)).toEqual(['e1', 'e2'])
    const aliceView = ops.visibleExchanges({ ...state, currentUserId: ALICE })
    expect(aliceView.map((e) => e.id)).toEqual(['e1', 'e2', 'e3'])
  })
})

describe('Developer 01 review — reallocation, permanent occurrences, stale writes', () => {
  // Alice observes. Bob holds an open assignment on chore-x for 2026-12-05.
  function reviewState(overrides: Partial<ops.ChoresState> = {}): ops.ChoresState {
    return {
      ...makeState(),
      chores: [chore('chore-x', { workloadPoints: 10 })],
      assignments: [assignment('bob-open', { choreId: 'chore-x', assigneeId: BOB, dueDate: '2026-12-05' })],
      ...overrides,
    }
  }

  it("a plain member cannot reassign another member's open assignment", () => {
    const outcome = ops.applyAssignmentToState(reviewState(), 'chore-x', ALICE, '2026-12-05', 'x')
    expect(outcome.ok).toBe(false)
    if (outcome.ok) return
    expect(outcome.message).toMatch(/owner or admin can reassign another member/i)
  })

  it("an owner/admin can reassign it, and the same record is updated", () => {
    const outcome = ops.applyAssignmentToState({ ...reviewState(), canManageChores: true }, 'chore-x', ALICE, '2026-12-05', 'x')
    if (!outcome.ok) throw new Error(outcome.message)
    expect(outcome.next.assignments).toHaveLength(1)
    expect(outcome.next.assignments[0]).toMatchObject({ id: 'bob-open', assigneeId: ALICE })
  })

  it('any member may assign an unassigned occurrence or their own assignment', () => {
    const unassigned = ops.applyAssignmentToState(reviewState({ assignments: [] }), 'chore-x', BOB, '2026-12-05', 'new')
    expect(unassigned.ok).toBe(true)
    const own = ops.applyAssignmentToState({ ...reviewState(), currentUserId: BOB }, 'chore-x', ALICE, '2026-12-05', 'x')
    expect(own.ok).toBe(true)
  })

  it('editing a chore cannot move another member\'s open assignments without authority', () => {
    const draft = { title: 'Chore', description: '', assigneeId: ALICE, dueDate: '2026-12-01', workloadPoints: 10, recurrencePattern: 'daily' as const }
    expect(ops.updateChore(reviewState(), 'chore-x', draft).ok).toBe(false)
    expect(ops.updateChore({ ...reviewState(), canManageChores: true }, 'chore-x', draft).ok).toBe(true)
    // Keeping the same assignee while editing other fields is allowed.
    expect(ops.updateChore(reviewState(), 'chore-x', { ...draft, assigneeId: BOB, title: 'Renamed' }).ok).toBe(true)
  })

  it('a stale request (assignee changed since it was seen) is refused', () => {
    const admin = { ...reviewState(), canManageChores: true }
    // Caller saw the occurrence unassigned, but Bob now holds it.
    const stale = ops.applyAssignmentToState(admin, 'chore-x', ALICE, '2026-12-05', 'x', null)
    expect(stale.ok).toBe(false)
    if (stale.ok) return
    expect(stale.message).toMatch(/changed by someone else/i)
    const result = { choreId: 'chore-x', assignedMemberId: ALICE, outcome: 'assigned' as const, explanation: null, reason: null }
    expect(ops.applyAllocationToState(admin, result, '2026-12-05', 'x', ALICE).ok).toBe(false)
    // Matching expectation is accepted.
    expect(ops.applyAllocationToState(admin, result, '2026-12-05', 'x', BOB).ok).toBe(true)
  })

  it('completed and retired occurrences are never recreated or reassigned', () => {
    const admin = { ...reviewState(), canManageChores: true }
    const done = { ...admin, assignments: [assignment('done', { choreId: 'chore-x', assigneeId: BOB, dueDate: '2026-12-05', completedDate: '2026-12-05' })] }
    expect(ops.applyAssignmentToState(done, 'chore-x', ALICE, '2026-12-05', 'x').ok).toBe(false)
    const retired = { ...admin, assignments: [assignment('ret', { choreId: 'chore-x', assigneeId: BOB, dueDate: '2026-12-05', retiredDate: '2026-12-04' })] }
    expect(ops.applyAssignmentToState(retired, 'chore-x', ALICE, '2026-12-05', 'x').ok).toBe(false)
  })
})
