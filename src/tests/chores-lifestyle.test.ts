import { describe, expect, it } from 'vitest'
import { allocateChore, DEFAULT_ALLOCATION_CONFIG } from '../utils/chores/allocation'
import {
  LIFESTYLE_MODES,
  getAvailabilityEffect,
  isExcludedOn,
  isLifestyleMode,
  isReducedOn,
} from '../utils/chores/lifestyle'
import * as ops from '../chores/operations'
import type { ChoreAvailability, ChoreMemberInput, LifestyleMode } from '../types/chores'

// Test fixtures — clearly identifiable test data, not production data.
const ALLOC_DATE = '2026-12-03'
const DUE = '2026-12-10'

function member(id: string, overrides: Partial<ChoreMemberInput> = {}): ChoreMemberInput {
  return { memberId: id, completedPoints: 0, outstandingPoints: 0, availability: [], lastAssignedByChore: {}, ...overrides }
}

function period(mode: LifestyleMode | undefined, overrides: Partial<ChoreAvailability> = {}): ChoreAvailability {
  return {
    id: `p-${mode ?? 'legacy'}`,
    startDate: '2026-12-08',
    endDate: '2026-12-15',
    approved: true,
    status: 'approved',
    ...(mode === undefined ? {} : { mode }),
    ...overrides,
  }
}

describe('lifestyle mode definitions', () => {
  it('offers the four Module 10 modes plus Other ("Normal" = no request)', () => {
    expect(LIFESTYLE_MODES.map((m) => m.mode)).toEqual(['exam', 'assignment', 'semester-break', 'away', 'other'])
  })

  it('requires a reason only for Other', () => {
    expect(LIFESTYLE_MODES.filter((m) => m.requiresReason).map((m) => m.mode)).toEqual(['other'])
  })

  it('maps Exam/Assignment to reduced and Semester break/Away to excluded', () => {
    expect(getAvailabilityEffect({ mode: 'exam' })).toBe('reduced')
    expect(getAvailabilityEffect({ mode: 'assignment' })).toBe('reduced')
    expect(getAvailabilityEffect({ mode: 'semester-break' })).toBe('excluded')
    expect(getAvailabilityEffect({ mode: 'away' })).toBe('excluded')
    expect(getAvailabilityEffect({ mode: 'other' })).toBe('excluded')
  })

  it('treats legacy periods without a mode as excluded', () => {
    expect(getAvailabilityEffect({})).toBe('excluded')
  })

  it('validates mode values', () => {
    expect(isLifestyleMode('exam')).toBe(true)
    expect(isLifestyleMode('normal')).toBe(false)
    expect(isLifestyleMode(undefined)).toBe(false)
  })

  it('ignores pending, revoked and out-of-range periods', () => {
    expect(isReducedOn([period('exam', { approved: false, status: 'pending' })], DUE)).toBe(false)
    expect(isExcludedOn([period('away', { approved: false, status: 'revoked' })], DUE)).toBe(false)
    expect(isReducedOn([period('exam')], '2026-12-20')).toBe(false)
    expect(isExcludedOn([period('away')], '2026-12-15')).toBe(true) // inclusive end
  })
})

describe('allocateChore — lifestyle modes', () => {
  it('keeps a member on an approved Exam mode eligible but adds the reduced-load penalty', () => {
    // Alex is lighter (0) but in Exam mode (+30); Bayu has 20 → Bayu goes first.
    const result = allocateChore({
      choreId: 'chore-dishes',
      workloadPoints: 10,
      dueDate: DUE,
      allocationDate: ALLOC_DATE,
      members: [member('alex', { availability: [period('exam')] }), member('bayu', { completedPoints: 20 })],
    })
    expect(result.assignedMemberId).toBe('bayu')
    expect(result.explanation!.eligibleMemberCount).toBe(2)
    expect(result.explanation!.runnerUpLoadScore).toBe(DEFAULT_ALLOCATION_CONFIG.reducedLoadPenaltyPoints)
  })

  it('still assigns the Exam-mode member when they remain the fairest choice', () => {
    const result = allocateChore({
      choreId: 'chore-dishes',
      workloadPoints: 10,
      dueDate: DUE,
      allocationDate: ALLOC_DATE,
      members: [member('alex', { availability: [period('assignment')] }), member('bayu', { completedPoints: 100 })],
    })
    expect(result.assignedMemberId).toBe('alex')
    expect(result.explanation!.lifestylePenalty).toBe(30)
    expect(result.explanation!.loadScore).toBe(30)
    expect(result.explanation!.message).toMatch(/lighter-load mode added 30 points/i)
  })

  it('excludes a member on an approved Semester break or Away mode', () => {
    for (const mode of ['semester-break', 'away'] as const) {
      const result = allocateChore({
        choreId: 'chore-dishes',
        workloadPoints: 10,
        dueDate: DUE,
        allocationDate: ALLOC_DATE,
        members: [member('alex', { availability: [period(mode)] }), member('bayu', { completedPoints: 100 })],
      })
      expect(result.assignedMemberId).toBe('bayu')
      expect(result.explanation!.eligibleMemberCount).toBe(1)
    }
  })

  it('does not apply the penalty when the due date is outside the period', () => {
    const result = allocateChore({
      choreId: 'chore-dishes',
      workloadPoints: 10,
      dueDate: '2026-12-20',
      allocationDate: ALLOC_DATE,
      members: [member('alex', { availability: [period('exam')] }), member('bayu', { completedPoints: 20 })],
    })
    expect(result.assignedMemberId).toBe('alex')
    expect(result.explanation!.lifestylePenalty).toBe(0)
  })

  it('honours a configured penalty and rejects an invalid one', () => {
    const input = {
      choreId: 'chore-dishes',
      workloadPoints: 10,
      dueDate: DUE,
      allocationDate: ALLOC_DATE,
      members: [member('alex', { availability: [period('exam')] }), member('bayu', { completedPoints: 20 })],
    }
    expect(allocateChore({ ...input, config: { reducedLoadPenaltyPoints: 5 } }).assignedMemberId).toBe('alex')
    const invalid = allocateChore({ ...input, config: { reducedLoadPenaltyPoints: 2.5 } })
    expect(invalid.assignedMemberId).toBeNull()
    expect(invalid.reason).toContain('reducedLoadPenaltyPoints')
  })

  it('rejects an unknown mode on input', () => {
    const result = allocateChore({
      choreId: 'chore-dishes',
      workloadPoints: 10,
      dueDate: DUE,
      allocationDate: ALLOC_DATE,
      members: [member('alex', { availability: [period('holiday' as LifestyleMode)] })],
    })
    expect(result.assignedMemberId).toBeNull()
    expect(result.reason).toMatch(/unknown lifestyle mode/i)
  })
})

describe('operations — lifestyle mode requests', () => {
  const base: ops.ChoresState = {
    members: [{ id: 'u1', name: 'Alex' }, { id: 'u2', name: 'Bayu' }],
    chores: [{ id: 'c1', title: 'Dishes', workloadPoints: 10, startDate: '2026-12-01', recurrence: { pattern: 'daily' }, archivedAt: null }],
    assignments: [],
    availability: [],
    exchanges: [],
    currentUserId: 'u1',
    currentDate: ALLOC_DATE,
  }

  it('stores the requested mode as a pending request', () => {
    const outcome = ops.submitAvailability(base, 'u1', { startDate: '2026-12-08', endDate: '2026-12-15', reason: '', mode: 'exam' }, 'av-1')
    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.next.availability[0]).toMatchObject({ mode: 'exam', approved: false, status: 'pending' })
  })

  it('requires a reason for Other but keeps the note optional for named modes', () => {
    const draft = { startDate: '2026-12-08', endDate: '2026-12-15', reason: '  ' }
    expect(ops.getAvailabilityDraftError({ ...draft, mode: 'other' })).toMatch(/add a reason/i)
    expect(ops.getAvailabilityDraftError({ ...draft, mode: 'other', reason: 'Sick' })).toBeNull()
    expect(ops.getAvailabilityDraftError({ ...draft, mode: 'exam' })).toBeNull()
  })

  it('rejects an invalid mode', () => {
    const draft = { startDate: '2026-12-08', endDate: '2026-12-15', reason: '', mode: 'normal' as LifestyleMode }
    expect(ops.getAvailabilityDraftError(draft)).toMatch(/valid mode/i)
  })

  it('allows manual assignment during an approved Exam mode but blocks it during Away', () => {
    const withMode = (mode: LifestyleMode): ops.ChoresState => ({
      ...base,
      availability: [{ ...period(mode), memberId: 'u1' }],
    })
    expect(ops.applyAssignmentToState(withMode('exam'), 'c1', 'u1', DUE, 'as-1').ok).toBe(true)
    const blocked = ops.applyAssignmentToState(withMode('away'), 'c1', 'u1', DUE, 'as-1')
    expect(blocked.ok).toBe(false)
  })
})

// Developer 01 review register items T2 and T3 (regression coverage only).
describe('Lifestyle Mode regressions (review T2, T3)', () => {
  const allocate = (alexPeriods: ChoreAvailability[], bayuCompleted = 100) =>
    allocateChore({
      choreId: 'chore-dishes',
      workloadPoints: 10,
      dueDate: DUE,
      allocationDate: ALLOC_DATE,
      members: [member('alex', { availability: alexPeriods }), member('bayu', { completedPoints: bayuCompleted })],
    })

  it('T2: excludes a member on an approved Other mode from allocation', () => {
    // Alex has the lowest score (0 vs 100) but is excluded by Other.
    const result = allocate([period('other', { reason: 'Family matter' })])
    expect(result.assignedMemberId).toBe('bayu')
    expect(result.explanation!.eligibleMemberCount).toBe(1)
  })

  it('T2: blocks manual assignment during an approved Other mode', () => {
    const state: ops.ChoresState = {
      members: [{ id: 'u1', name: 'Alex' }],
      chores: [{ id: 'c1', title: 'Dishes', workloadPoints: 10, startDate: '2026-12-01', recurrence: { pattern: 'daily' }, archivedAt: null }],
      assignments: [],
      availability: [{ ...period('other', { reason: 'Family matter' }), memberId: 'u1' }],
      exchanges: [],
      currentUserId: 'u1',
      currentDate: ALLOC_DATE,
    }
    expect(ops.applyAssignmentToState(state, 'c1', 'u1', DUE, 'as-1').ok).toBe(false)
  })

  it('T3: exclusion wins when an excluded and a reduced period overlap on the due date', () => {
    const periods = [period('exam'), period('away', { startDate: '2026-12-09', endDate: '2026-12-11' })]
    expect(isExcludedOn(periods, DUE)).toBe(true)
    const result = allocate(periods)
    expect(result.assignedMemberId).toBe('bayu')
    expect(result.explanation!.eligibleMemberCount).toBe(1)
  })

  it('T3: only the reduced period applies on dates the excluded period does not cover', () => {
    // Away covers 9–11 Dec only; on 14 Dec only Exam (8–15 Dec) applies.
    const periods = [period('exam'), period('away', { startDate: '2026-12-09', endDate: '2026-12-11' })]
    const result = allocateChore({
      choreId: 'chore-dishes',
      workloadPoints: 10,
      dueDate: '2026-12-14',
      allocationDate: ALLOC_DATE,
      members: [member('alex', { availability: periods }), member('bayu', { completedPoints: 100 })],
    })
    expect(result.assignedMemberId).toBe('alex')
    expect(result.explanation!.lifestylePenalty).toBe(DEFAULT_ALLOCATION_CONFIG.reducedLoadPenaltyPoints)
  })

  it('T3: overlapping reduced periods add the +30 penalty once, not per period', () => {
    const result = allocate([period('exam'), period('assignment')])
    expect(result.assignedMemberId).toBe('alex')
    expect(result.explanation!.lifestylePenalty).toBe(30)
    expect(result.explanation!.loadScore).toBe(30)
  })
})

// Developer 01 integration review: every path that gives a member a chore
// treats excluded and reduced-load modes the same way.
describe('Lifestyle modes across assignment paths (C2 merge, exchanges)', () => {
  const draft = (assigneeId: string) => ({
    title: 'Dishes', description: '', assigneeId, dueDate: DUE, workloadPoints: 10, recurrencePattern: 'one-time' as const,
  })
  const stateWith = (mode: LifestyleMode | undefined, memberId = 'u2'): ops.ChoresState => ({
    members: [{ id: 'u1', name: 'Alex' }, { id: 'u2', name: 'Bayu' }],
    chores: [{ id: 'c1', title: 'Dishes', workloadPoints: 10, startDate: DUE, recurrence: { pattern: 'one-time' }, archivedAt: null }],
    assignments: [
      { id: 'a1', choreId: 'c1', assigneeId: 'u1', dueDate: DUE, workloadPoints: 10, completedDate: null, source: 'manual' },
    ],
    availability: [{ ...period(mode), memberId }],
    exchanges: [],
    currentUserId: 'u1',
    currentDate: ALLOC_DATE,
  })
  const ids = { choreId: 'c-new', assignmentId: 'a-new' }

  it.each<[LifestyleMode | undefined, boolean]>([
    ['exam', true], ['assignment', true], ['away', false], ['semester-break', false], ['other', false], [undefined, false],
  ])('create and edit with mode %s → allowed=%s', (mode, allowed) => {
    expect(ops.createChore(stateWith(mode), draft('u2'), ids).ok).toBe(allowed)
    expect(ops.updateChore(stateWith(mode), 'c1', draft('u2')).ok).toBe(allowed)
  })

  it.each<[LifestyleMode, boolean]>([['exam', true], ['away', false]])(
    'exchange offer to a member in %s mode → allowed=%s', (mode, allowed) => {
      expect(ops.requestExchange(stateWith(mode), 'a1', 'u2', 'x1').ok).toBe(allowed)
    },
  )

  it('a swap is blocked when the requester is excluded on the wanted chore date', () => {
    const state = stateWith('away', 'u1')
    const withWanted: ops.ChoresState = {
      ...state,
      assignments: [
        { id: 'a1', choreId: 'c1', assigneeId: 'u1', dueDate: '2026-12-20', workloadPoints: 10, completedDate: null, source: 'manual' },
        { id: 'a2', choreId: 'c1', assigneeId: 'u2', dueDate: DUE, workloadPoints: 10, completedDate: null, source: 'manual' },
      ],
    }
    expect(ops.requestExchange(withWanted, 'a1', 'u2', 'x1', 'a2').ok).toBe(false)
  })

  it('accepting is refused (nothing moves) if the target became excluded after the offer', () => {
    const offered = ops.requestExchange(stateWith(undefined, 'nobody'), 'a1', 'u2', 'x1')
    expect(offered.ok).toBe(true)
    if (!offered.ok) return
    const later: ops.ChoresState = {
      ...offered.next,
      currentUserId: 'u2',
      availability: [{ ...period('away'), memberId: 'u2' }],
    }
    const accepted = ops.acceptExchange(later, 'x1')
    expect(accepted.ok).toBe(false)
    expect(later.assignments[0].assigneeId).toBe('u1')
    expect(later.exchanges[0].status).toBe('pending')
  })
})

// Developer 01 PR #14 review item 1: retired occurrences never take part in
// an exchange, even when their chore is active again.
describe('Exchanges reject retired assignments (PR #14 review)', () => {
  const state = (retiredA1: boolean, retiredA2 = false): ops.ChoresState => ({
    members: [{ id: 'u1', name: 'Alex' }, { id: 'u2', name: 'Bayu' }],
    // Chore is active (archivedAt null), e.g. restored after an archive.
    chores: [{ id: 'c1', title: 'Dishes', workloadPoints: 10, startDate: DUE, recurrence: { pattern: 'daily' }, archivedAt: null }],
    assignments: [
      { id: 'a1', choreId: 'c1', assigneeId: 'u1', dueDate: DUE, workloadPoints: 10, completedDate: null, source: 'manual', retiredDate: retiredA1 ? ALLOC_DATE : null },
      { id: 'a2', choreId: 'c1', assigneeId: 'u2', dueDate: '2026-12-11', workloadPoints: 10, completedDate: null, source: 'manual', retiredDate: retiredA2 ? ALLOC_DATE : null },
    ],
    availability: [],
    exchanges: [],
    currentUserId: 'u1',
    currentDate: ALLOC_DATE,
  })

  it('cannot offer a retired assignment', () => {
    expect(ops.requestExchange(state(true), 'a1', 'u2', 'x1').ok).toBe(false)
  })

  it('cannot ask for a retired assignment in a swap, and it is not a swap candidate', () => {
    expect(ops.requestExchange(state(false, true), 'a1', 'u2', 'x1', 'a2').ok).toBe(false)
    expect(ops.swapCandidates(state(false, true), 'u2')).toEqual([])
  })

  it('a pending offer expires if the assignment is retired before acceptance', () => {
    const offered = ops.requestExchange(state(false), 'a1', 'u2', 'x1')
    expect(offered.ok).toBe(true)
    if (!offered.ok) return
    const retired: ops.ChoresState = {
      ...offered.next,
      currentUserId: 'u2',
      assignments: offered.next.assignments.map((a) => (a.id === 'a1' ? { ...a, retiredDate: ALLOC_DATE } : a)),
    }
    const outcome = ops.acceptExchange(retired, 'x1')
    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.next.exchanges[0].status).toBe('expired')
    expect(outcome.next.assignments.find((a) => a.id === 'a1')!.assigneeId).toBe('u1')
  })
})
