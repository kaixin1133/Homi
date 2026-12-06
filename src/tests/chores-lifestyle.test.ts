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
