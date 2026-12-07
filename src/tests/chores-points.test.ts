import { describe, expect, it } from 'vitest'
import { buildContributionSummaries, getAssignmentPoints, getPointValueError, sumCompletedPoints, sumOutstandingPoints } from '../utils/chores/contribution'
import type { ChoreAssignment } from '../types/chores'

// Test fixture assignments — clearly identifiable test data, not production data.
function assignment(overrides: Partial<ChoreAssignment> = {}): ChoreAssignment {
  return {
    id: `assignment-${Math.random().toString(36).slice(2, 8)}`,
    choreId: 'chore-dishes',
    assigneeId: 'member-alex',
    dueDate: '2026-12-05',
    workloadPoints: 10,
    completedDate: null,
    ...overrides,
  }
}

// Fixed "today" for every test.
const TODAY = '2026-12-03'

describe('getAssignmentPoints', () => {
  it('awards the full configured workload points on completion', () => {
    const result = getAssignmentPoints(assignment({ completedDate: '2026-12-01', workloadPoints: 15 }), TODAY)
    expect(result).toEqual({ valid: true, points: 15, awarded: true })
  })

  it('awards no points for pending assignments', () => {
    const result = getAssignmentPoints(assignment({ dueDate: '2026-12-10' }), TODAY)
    expect(result).toEqual({ valid: true, points: 0, awarded: false })
  })

  it('awards no points for overdue assignments', () => {
    const result = getAssignmentPoints(assignment({ dueDate: '2026-11-30' }), TODAY)
    expect(result).toEqual({ valid: true, points: 0, awarded: false })
  })

  it('awards full points for a completion recorded after the due date', () => {
    // Late completion still records the configured points; lateness affects
    // status only, not the documented points rule.
    const result = getAssignmentPoints(assignment({ dueDate: '2026-11-30', completedDate: '2026-12-02' }), TODAY)
    expect(result).toEqual({ valid: true, points: 10, awarded: true })
  })

  it('rejects non-integer or negative workload points', () => {
    expect(getAssignmentPoints(assignment({ completedDate: '2026-12-01', workloadPoints: 2.5 }), TODAY).valid).toBe(false)
    expect(getAssignmentPoints(assignment({ completedDate: '2026-12-01', workloadPoints: -3 }), TODAY).valid).toBe(false)
  })

  it('rejects NaN and Infinity workload points', () => {
    for (const workloadPoints of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const result = getAssignmentPoints(assignment({ completedDate: '2026-12-01', workloadPoints }), TODAY)
      expect(result.valid).toBe(false)
      if (!result.valid) expect(result.message).toContain('finite')
    }
  })

  it('reports a clear message naming the invalid value', () => {
    const result = getAssignmentPoints(assignment({ completedDate: '2026-12-01', workloadPoints: -3 }), TODAY)
    expect(result.valid).toBe(false)
    if (!result.valid) {
      expect(result.message).toContain('workloadPoints')
      expect(result.message).toContain('-3')
    }
  })

  it('rejects invalid dates', () => {
    expect(getAssignmentPoints(assignment({ dueDate: '2026-02-30' }), TODAY).valid).toBe(false)
    expect(getAssignmentPoints(assignment({ completedDate: '2026-13-01' }), TODAY).valid).toBe(false)
    expect(getAssignmentPoints(assignment(), 'not-a-date').valid).toBe(false)
  })
})

describe('sumCompletedPoints', () => {
  it('totals points over completed assignments only', () => {
    const total = sumCompletedPoints([
      assignment({ completedDate: '2026-12-01', workloadPoints: 10 }),
      assignment({ completedDate: '2026-12-02', workloadPoints: 5 }),
      assignment({ workloadPoints: 20 }), // pending, excluded
    ])
    expect(total).toBe(15)
  })

  it('ignores duplicate assignment ids (duplicate completion prevention)', () => {
    const total = sumCompletedPoints([
      assignment({ id: 'dup-1', completedDate: '2026-12-01', workloadPoints: 10 }),
      assignment({ id: 'dup-1', completedDate: '2026-12-01', workloadPoints: 10 }),
    ])
    expect(total).toBe(10)
  })

  it('returns 0 for an empty list', () => {
    expect(sumCompletedPoints([])).toBe(0)
  })

  it('throws a TypeError for invalid workload points instead of corrupting totals', () => {
    expect(() =>
      sumCompletedPoints([assignment({ completedDate: '2026-12-01', workloadPoints: Number.NaN })]),
    ).toThrow(TypeError)
    expect(() =>
      sumCompletedPoints([assignment({ completedDate: '2026-12-01', workloadPoints: -5 })]),
    ).toThrow(/workloadPoints/)
    expect(() =>
      sumCompletedPoints([assignment({ completedDate: '2026-12-01', workloadPoints: 1.5 })]),
    ).toThrow(/integer/)
  })
})

describe('sumOutstandingPoints', () => {
  it('totals points over incomplete assignments only', () => {
    const total = sumOutstandingPoints([
      assignment({ workloadPoints: 12 }),
      assignment({ completedDate: '2026-12-01', workloadPoints: 10 }), // completed, excluded
      assignment({ workloadPoints: 8, dueDate: '2026-11-30' }), // overdue still outstanding
    ])
    expect(total).toBe(20)
  })

  it('ignores duplicate assignment ids', () => {
    const total = sumOutstandingPoints([
      assignment({ id: 'dup-2', workloadPoints: 7 }),
      assignment({ id: 'dup-2', workloadPoints: 7 }),
    ])
    expect(total).toBe(7)
  })

  it('throws a TypeError for invalid workload points instead of corrupting totals', () => {
    expect(() => sumOutstandingPoints([assignment({ workloadPoints: Number.POSITIVE_INFINITY })])).toThrow(TypeError)
    expect(() => sumOutstandingPoints([assignment({ workloadPoints: -1 })])).toThrow(/workloadPoints/)
    expect(() => sumOutstandingPoints([assignment({ workloadPoints: 0.5 })])).toThrow(/integer/)
  })
})

describe('buildContributionSummaries', () => {
  const members = [{ memberId: 'member-alex' }, { memberId: 'member-bayu' }]

  it('computes per-member completed and outstanding totals', () => {
    const summaries = buildContributionSummaries(members, [
      assignment({ assigneeId: 'member-alex', completedDate: '2026-12-01', workloadPoints: 10 }),
      assignment({ assigneeId: 'member-alex', workloadPoints: 5 }),
      assignment({ assigneeId: 'member-bayu', completedDate: '2026-12-02', workloadPoints: 20 }),
    ])
    expect(summaries).toEqual([
      { memberId: 'member-alex', completedPoints: 10, outstandingPoints: 5, totalAssignedPoints: 15 },
      { memberId: 'member-bayu', completedPoints: 20, outstandingPoints: 0, totalAssignedPoints: 20 },
    ])
  })

  it('keeps multiple members\' summaries independent', () => {
    const alexAssignments = [
      assignment({ assigneeId: 'member-alex', completedDate: '2026-12-01', workloadPoints: 30 }),
    ]
    const bayuAssignments = [
      assignment({ assigneeId: 'member-bayu', workloadPoints: 3 }),
      assignment({ assigneeId: 'member-bayu', workloadPoints: 2 }),
    ]
    const summaries = buildContributionSummaries(members, [...alexAssignments, ...bayuAssignments])
    const alex = summaries.find((s) => s.memberId === 'member-alex')!
    const bayu = summaries.find((s) => s.memberId === 'member-bayu')!
    expect(alex.completedPoints).toBe(30)
    expect(alex.outstandingPoints).toBe(0)
    expect(bayu.completedPoints).toBe(0)
    expect(bayu.outstandingPoints).toBe(5)
  })

  it('ignores assignments for unknown members', () => {
    const summaries = buildContributionSummaries(members, [
      assignment({ assigneeId: 'member-ghost', completedDate: '2026-12-01', workloadPoints: 99 }),
    ])
    expect(summaries).toEqual([
      { memberId: 'member-alex', completedPoints: 0, outstandingPoints: 0, totalAssignedPoints: 0 },
      { memberId: 'member-bayu', completedPoints: 0, outstandingPoints: 0, totalAssignedPoints: 0 },
    ])
  })

  it('ignores duplicate ids across a member\'s own assignments', () => {
    const summaries = buildContributionSummaries(members, [
      assignment({ id: 'dup-3', assigneeId: 'member-alex', completedDate: '2026-12-01', workloadPoints: 10 }),
      assignment({ id: 'dup-3', assigneeId: 'member-alex', completedDate: '2026-12-02', workloadPoints: 10 }),
    ])
    expect(summaries[0]).toEqual({ memberId: 'member-alex', completedPoints: 10, outstandingPoints: 0, totalAssignedPoints: 10 })
  })

  it('throws a TypeError for invalid workload points before producing totals', () => {
    expect(() =>
      buildContributionSummaries(members, [assignment({ assigneeId: 'member-alex', workloadPoints: Number.NaN })]),
    ).toThrow(TypeError)
    expect(() =>
      buildContributionSummaries(members, [assignment({ assigneeId: 'member-alex', workloadPoints: -2 })]),
    ).toThrow(/workloadPoints/)
    expect(() =>
      buildContributionSummaries(members, [assignment({ assigneeId: 'member-alex', workloadPoints: 4.25 })]),
    ).toThrow(/integer/)
  })

  it('preserves valid behaviour after validation was added (regression)', () => {
    const summaries = buildContributionSummaries(members, [
      assignment({ assigneeId: 'member-alex', completedDate: '2026-12-01', workloadPoints: 10 }),
      assignment({ assigneeId: 'member-bayu', workloadPoints: 6 }),
    ])
    expect(summaries).toEqual([
      { memberId: 'member-alex', completedPoints: 10, outstandingPoints: 0, totalAssignedPoints: 10 },
      { memberId: 'member-bayu', completedPoints: 0, outstandingPoints: 6, totalAssignedPoints: 6 },
    ])
  })
})

describe('getPointValueError', () => {
  it('accepts valid non-negative integers', () => {
    expect(getPointValueError(0, 'points')).toBeNull()
    expect(getPointValueError(42, 'points')).toBeNull()
  })

  it('rejects negative, decimal, NaN and Infinity values with labelled messages', () => {
    expect(getPointValueError(-1, 'points')).toContain('negative')
    expect(getPointValueError(2.5, 'points')).toContain('integer')
    expect(getPointValueError(Number.NaN, 'points')).toContain('finite')
    expect(getPointValueError(Number.POSITIVE_INFINITY, 'points')).toContain('finite')
    expect(getPointValueError(Number.NEGATIVE_INFINITY, 'points')).toContain('finite')
  })

  it('names the validated field in the message', () => {
    expect(getPointValueError(-1, 'Member "x" completedPoints')).toContain('completedPoints')
  })
})
