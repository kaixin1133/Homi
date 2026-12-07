import { describe, expect, it } from 'vitest'
import { allocateChore, allocateChores, DEFAULT_ALLOCATION_CONFIG } from '../utils/chores/allocation'
import type { ChoreMemberInput } from '../types/chores'

// Test fixture members — clearly identifiable test data, not production data.
// Reference date: allocation is evaluated on 2026-12-03 (MYT calendar dates).
const ALLOC_DATE = '2026-12-03'
const DUE_DATE = '2026-12-05'

function member(id: string, overrides: Partial<ChoreMemberInput> = {}): ChoreMemberInput {
  return {
    memberId: id,
    completedPoints: 0,
    outstandingPoints: 0,
    availability: [],
    lastAssignedByChore: {},
    ...overrides,
  }
}

describe('allocateChore — load score selection', () => {
  it('selects the member with the lowest workload score', () => {
    const result = allocateChore({
      choreId: 'chore-dishes',
      workloadPoints: 10,
      dueDate: DUE_DATE,
      allocationDate: ALLOC_DATE,
      members: [member('alex', { completedPoints: 40 }), member('bayu', { completedPoints: 10 }), member('ching', { completedPoints: 25 })],
    })
    expect(result.outcome).toBe('assigned')
    expect(result.assignedMemberId).toBe('bayu')
  })

  it('accounts for outstanding workload points', () => {
    const result = allocateChore({
      choreId: 'chore-trash',
      workloadPoints: 5,
      dueDate: DUE_DATE,
      allocationDate: ALLOC_DATE,
      members: [member('alex', { completedPoints: 10, outstandingPoints: 30 }), member('bayu', { completedPoints: 20, outstandingPoints: 0 })],
    })
    // bayu 20 < alex 40
    expect(result.assignedMemberId).toBe('bayu')
  })

  it('combines completed and outstanding points in the score', () => {
    const result = allocateChore({
      choreId: 'chore-laundry',
      workloadPoints: 8,
      dueDate: DUE_DATE,
      allocationDate: ALLOC_DATE,
      members: [member('alex', { completedPoints: 15, outstandingPoints: 10 }), member('bayu', { completedPoints: 10, outstandingPoints: 20 })],
    })
    // alex 25 < bayu 30
    expect(result.assignedMemberId).toBe('alex')
  })
})

describe('allocateChore — same-chore recency penalty', () => {
  it('penalises a member recently assigned the same chore', () => {
    const result = allocateChore({
      choreId: 'chore-dishes',
      workloadPoints: 10,
      dueDate: DUE_DATE,
      allocationDate: ALLOC_DATE,
      members: [
        member('alex', { completedPoints: 0, lastAssignedByChore: { 'chore-dishes': '2026-11-30' } }),
        member('bayu', { completedPoints: 12 }),
      ],
      // alex: 0 + 0 + penalty(20) = 20; bayu: 12 — bayu wins despite more completed points.
    })
    expect(result.assignedMemberId).toBe('bayu')
  })

  it('applies no penalty when the window has elapsed', () => {
    const result = allocateChore({
      choreId: 'chore-dishes',
      workloadPoints: 10,
      dueDate: DUE_DATE,
      allocationDate: ALLOC_DATE,
      members: [
        member('alex', { completedPoints: 5, lastAssignedByChore: { 'chore-dishes': '2026-11-25' } }), // 8 days ago > 7
        member('bayu', { completedPoints: 10 }),
      ],
    })
    expect(result.assignedMemberId).toBe('alex')
  })

  it('uses the configured penalty and window', () => {
    const result = allocateChore({
      choreId: 'chore-dishes',
      workloadPoints: 10,
      dueDate: DUE_DATE,
      allocationDate: ALLOC_DATE,
      members: [
        member('alex', { lastAssignedByChore: { 'chore-dishes': '2026-11-28' } }), // 5 days ago
        member('bayu', { completedPoints: 4 }),
      ],
      config: { sameChoreRecencyPenaltyPoints: 3, sameChoreRecencyWindowDays: 7 },
    })
    // alex: 0 + 0 + 3 = 3; bayu: 4 — alex wins with the reduced penalty.
    expect(result.assignedMemberId).toBe('alex')
    expect(result.explanation?.recencyPenalty).toBe(3)
  })

  it('other chores in the history do not trigger the penalty', () => {
    const result = allocateChore({
      choreId: 'chore-dishes',
      workloadPoints: 10,
      dueDate: DUE_DATE,
      allocationDate: ALLOC_DATE,
      members: [
        member('alex', { completedPoints: 0, lastAssignedByChore: { 'chore-trash': '2026-12-02' } }),
        member('bayu', { completedPoints: 12 }),
      ],
    })
    expect(result.assignedMemberId).toBe('alex')
  })
})

describe('allocateChore — eligibility', () => {
  it('excludes members with an approved availability period covering the due date', () => {
    const result = allocateChore({
      choreId: 'chore-dishes',
      workloadPoints: 10,
      dueDate: '2026-12-10',
      allocationDate: ALLOC_DATE,
      members: [
        member('alex', { availability: [{ id: 'a1', startDate: '2026-12-08', endDate: '2026-12-15', approved: true, reason: 'Exam week' }] }),
        member('bayu', { completedPoints: 50 }),
      ],
    })
    expect(result.assignedMemberId).toBe('bayu')
  })

  it('ignores unapproved availability periods', () => {
    const result = allocateChore({
      choreId: 'chore-dishes',
      workloadPoints: 10,
      dueDate: '2026-12-10',
      allocationDate: ALLOC_DATE,
      members: [
        member('alex', { availability: [{ id: 'a1', startDate: '2026-12-08', endDate: '2026-12-15', approved: false }] }),
        member('bayu', { completedPoints: 50 }),
      ],
    })
    expect(result.assignedMemberId).toBe('alex')
  })

  it('handles members with no history (defaults win against loaded members)', () => {
    const result = allocateChore({
      choreId: 'chore-dishes',
      workloadPoints: 10,
      dueDate: DUE_DATE,
      allocationDate: ALLOC_DATE,
      members: [member('new-member'), member('veteran', { completedPoints: 5 })],
    })
    expect(result.assignedMemberId).toBe('new-member')
  })

  it('returns a clear result when all members are unavailable', () => {
    const result = allocateChore({
      choreId: 'chore-dishes',
      workloadPoints: 10,
      dueDate: '2026-12-10',
      allocationDate: ALLOC_DATE,
      members: [
        member('alex', { availability: [{ id: 'a1', startDate: '2026-12-01', endDate: '2026-12-31', approved: true }] }),
        member('bayu', { availability: [{ id: 'a2', startDate: '2026-12-09', endDate: '2026-12-11', approved: true }] }),
      ],
    })
    expect(result.outcome).toBe('no-eligible-members')
    expect(result.assignedMemberId).toBeNull()
    expect(result.reason).toContain('unavailable')
  })

  it('returns a clear result for an empty member list', () => {
    const result = allocateChore({
      choreId: 'chore-dishes',
      workloadPoints: 10,
      dueDate: DUE_DATE,
      allocationDate: ALLOC_DATE,
      members: [],
    })
    expect(result.outcome).toBe('no-members')
    expect(result.assignedMemberId).toBeNull()
    expect(result.reason).not.toBeNull()
  })

  it('rejects invalid due dates without assigning anyone', () => {
    const result = allocateChore({
      choreId: 'chore-dishes',
      workloadPoints: 10,
      dueDate: '2026-02-30',
      allocationDate: ALLOC_DATE,
      members: [member('alex')],
    })
    expect(result.outcome).toBe('no-eligible-members')
    expect(result.assignedMemberId).toBeNull()
    expect(result.reason).toContain('due date')
  })
})

describe('allocateChore — workload and member value validation', () => {
  const baseInput = {
    choreId: 'chore-dishes',
    workloadPoints: 10,
    dueDate: DUE_DATE,
    allocationDate: ALLOC_DATE,
    members: [member('alex'), member('bayu')],
  }

  it('rejects negative chore workload points', () => {
    const result = allocateChore({ ...baseInput, workloadPoints: -5 })
    expect(result.outcome).toBe('no-eligible-members')
    expect(result.assignedMemberId).toBeNull()
    expect(result.reason).toContain('workloadPoints')
  })

  it('rejects decimal chore workload points', () => {
    const result = allocateChore({ ...baseInput, workloadPoints: 2.5 })
    expect(result.outcome).toBe('no-eligible-members')
    expect(result.reason).toContain('integer')
  })

  it('rejects NaN and Infinity chore workload points', () => {
    for (const workloadPoints of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const result = allocateChore({ ...baseInput, workloadPoints })
      expect(result.outcome).toBe('no-eligible-members')
      expect(result.reason).toContain('finite')
    }
  })

  it('rejects negative member completed points', () => {
    const result = allocateChore({ ...baseInput, members: [member('alex', { completedPoints: -1 }), member('bayu')] })
    expect(result.outcome).toBe('no-eligible-members')
    expect(result.reason).toContain('completedPoints')
    expect(result.reason).toContain('alex')
  })

  it('rejects NaN member outstanding points', () => {
    const result = allocateChore({ ...baseInput, members: [member('alex'), member('bayu', { outstandingPoints: Number.NaN })] })
    expect(result.outcome).toBe('no-eligible-members')
    expect(result.reason).toContain('outstandingPoints')
    expect(result.reason).toContain('bayu')
  })

  it('rejects decimal member outstanding points', () => {
    const result = allocateChore({ ...baseInput, members: [member('alex', { outstandingPoints: 3.5 })] })
    expect(result.outcome).toBe('no-eligible-members')
    expect(result.reason).toContain('integer')
  })

  it('accepts valid normal inputs unchanged (regression)', () => {
    const result = allocateChore({
      ...baseInput,
      members: [member('alex', { completedPoints: 12, outstandingPoints: 5 }), member('bayu', { completedPoints: 8 })],
    })
    expect(result.outcome).toBe('assigned')
    expect(result.assignedMemberId).toBe('bayu')
    expect(result.reason).toBeNull()
  })
})

describe('allocateChore — allocation configuration validation', () => {
  const baseInput = {
    choreId: 'chore-dishes',
    workloadPoints: 10,
    dueDate: DUE_DATE,
    allocationDate: ALLOC_DATE,
    members: [member('alex'), member('bayu')],
  }

  it('rejects a negative recency penalty', () => {
    const result = allocateChore({ ...baseInput, config: { sameChoreRecencyPenaltyPoints: -1 } })
    expect(result.outcome).toBe('no-eligible-members')
    expect(result.reason).toContain('sameChoreRecencyPenaltyPoints')
  })

  it('rejects a NaN recency penalty', () => {
    const result = allocateChore({ ...baseInput, config: { sameChoreRecencyPenaltyPoints: Number.NaN } })
    expect(result.outcome).toBe('no-eligible-members')
    expect(result.reason).toContain('finite')
  })

  it('rejects a decimal recency penalty', () => {
    const result = allocateChore({ ...baseInput, config: { sameChoreRecencyPenaltyPoints: 2.5 } })
    expect(result.outcome).toBe('no-eligible-members')
    expect(result.reason).toContain('integer')
  })

  it('rejects a negative recency window', () => {
    const result = allocateChore({ ...baseInput, config: { sameChoreRecencyWindowDays: -7 } })
    expect(result.outcome).toBe('no-eligible-members')
    expect(result.reason).toContain('sameChoreRecencyWindowDays')
  })

  it('rejects an Infinity recency window', () => {
    const result = allocateChore({ ...baseInput, config: { sameChoreRecencyWindowDays: Number.POSITIVE_INFINITY } })
    expect(result.outcome).toBe('no-eligible-members')
    expect(result.reason).toContain('sameChoreRecencyWindowDays')
  })

  it('rejects invalid configuration in multi-chore batches too', () => {
    const result = allocateChores({
      chores: [{ choreId: 'c1', workloadPoints: 10, dueDate: DUE_DATE }],
      members: [member('alex')],
      allocationDate: ALLOC_DATE,
      config: { sameChoreRecencyWindowDays: -1 },
    })
    expect(result.results[0].outcome).toBe('no-eligible-members')
    expect(result.results[0].reason).toContain('sameChoreRecencyWindowDays')
  })

  it('accepts a zero recency window (penalty disabled) as valid', () => {
    // A zero window legitimately disables the recency penalty; it is valid.
    const result = allocateChore({
      ...baseInput,
      members: [member('alex', { completedPoints: 0, lastAssignedByChore: { 'chore-dishes': '2026-12-02' } }), member('bayu', { completedPoints: 10 })],
      config: { sameChoreRecencyWindowDays: 0 },
    })
    expect(result.outcome).toBe('assigned')
    expect(result.assignedMemberId).toBe('alex')
  })
})

describe('allocateChore — availability date validation', () => {
  const baseInput = {
    choreId: 'chore-dishes',
    workloadPoints: 10,
    dueDate: '2026-12-10',
    allocationDate: ALLOC_DATE,
    members: [member('alex'), member('bayu', { completedPoints: 50 })],
  }

  it('rejects an invalid availability start date', () => {
    const result = allocateChore({
      ...baseInput,
      members: [member('alex', { availability: [{ id: 'a1', startDate: 'not-a-date', endDate: '2026-12-15', approved: true }] }), member('bayu', { completedPoints: 50 })],
    })
    expect(result.outcome).toBe('no-eligible-members')
    expect(result.reason).toContain('start date')
    expect(result.reason).toContain('alex')
  })

  it('rejects an impossible availability end date', () => {
    const result = allocateChore({
      ...baseInput,
      members: [member('alex', { availability: [{ id: 'a1', startDate: '2026-12-01', endDate: '2026-02-30', approved: true }] }), member('bayu', { completedPoints: 50 })],
    })
    expect(result.outcome).toBe('no-eligible-members')
    expect(result.reason).toContain('end date')
  })

  it('rejects an availability end date earlier than its start date', () => {
    const result = allocateChore({
      ...baseInput,
      members: [member('alex', { availability: [{ id: 'a1', startDate: '2026-12-15', endDate: '2026-12-08', approved: true }] }), member('bayu', { completedPoints: 50 })],
    })
    expect(result.outcome).toBe('no-eligible-members')
    expect(result.reason).toContain('earlier than')
  })

  it('still excludes unavailable members for valid approved periods (regression)', () => {
    const result = allocateChore({
      ...baseInput,
      members: [
        member('alex', { availability: [{ id: 'a1', startDate: '2026-12-08', endDate: '2026-12-15', approved: true }] }),
        member('bayu', { completedPoints: 50 }),
      ],
    })
    expect(result.assignedMemberId).toBe('bayu')
  })
})

describe('allocateChore — prior-assignment date validation', () => {
  const baseInput = {
    choreId: 'chore-dishes',
    workloadPoints: 10,
    dueDate: DUE_DATE,
    allocationDate: ALLOC_DATE,
    members: [member('alex'), member('bayu')],
  }

  it('rejects a malformed last-assigned date', () => {
    const result = allocateChore({
      ...baseInput,
      members: [member('alex', { lastAssignedByChore: { 'chore-dishes': '2026/12/01' } }), member('bayu')],
    })
    expect(result.outcome).toBe('no-eligible-members')
    expect(result.reason).toContain('last-assigned date')
  })

  it('rejects an impossible last-assigned calendar date', () => {
    const result = allocateChore({
      ...baseInput,
      members: [member('alex', { lastAssignedByChore: { 'chore-dishes': '2026-02-30' } }), member('bayu')],
    })
    expect(result.outcome).toBe('no-eligible-members')
    expect(result.reason).toContain('last-assigned date')
  })

  it('identifies the member and chore in the error', () => {
    const result = allocateChore({
      ...baseInput,
      members: [member('alex'), member('bayu', { lastAssignedByChore: { 'chore-trash': 'bad-date' } })],
    })
    expect(result.reason).toContain('bayu')
    expect(result.reason).toContain('chore-trash')
  })

  it('keeps valid last-assigned dates working in tie-breaking (regression)', () => {
    const result = allocateChore({
      ...baseInput,
      members: [
        member('alex', { completedPoints: 10, lastAssignedByChore: { 'chore-dishes': '2026-12-01' } }),
        member('bayu', { completedPoints: 10, lastAssignedByChore: { 'chore-dishes': '2026-11-20' } }),
      ],
    })
    expect(result.assignedMemberId).toBe('bayu')
  })
})

describe('allocateChore — deterministic tie-breaking', () => {
  const tiedMembers = (): ChoreMemberInput[] => [
    member('alex', { completedPoints: 10 }),
    member('bayu', { completedPoints: 10 }),
    member('ching', { completedPoints: 10 }),
  ]

  it('prefers the member who has gone longest without this chore', () => {
    const result = allocateChore({
      choreId: 'chore-dishes',
      workloadPoints: 10,
      dueDate: DUE_DATE,
      allocationDate: ALLOC_DATE,
      members: [
        member('alex', { completedPoints: 10, lastAssignedByChore: { 'chore-dishes': '2026-12-01' } }),
        member('bayu', { completedPoints: 10, lastAssignedByChore: { 'chore-dishes': '2026-11-20' } }),
      ],
    })
    expect(result.assignedMemberId).toBe('bayu')
  })

  it('treats "never assigned" as gone longest', () => {
    const result = allocateChore({
      choreId: 'chore-dishes',
      workloadPoints: 10,
      dueDate: DUE_DATE,
      allocationDate: ALLOC_DATE,
      members: [
        member('alex', { completedPoints: 10, lastAssignedByChore: { 'chore-dishes': '2026-11-20' } }),
        member('bayu', { completedPoints: 10 }),
      ],
    })
    expect(result.assignedMemberId).toBe('bayu')
  })

  it('falls back to stable member-id ordering when fully tied', () => {
    const result = allocateChore({
      choreId: 'chore-dishes',
      workloadPoints: 10,
      dueDate: DUE_DATE,
      allocationDate: ALLOC_DATE,
      members: tiedMembers().reverse(),
    })
    expect(result.assignedMemberId).toBe('alex')
  })

  it('produces identical results for identical inputs', () => {
    const input = {
      choreId: 'chore-dishes',
      workloadPoints: 10,
      dueDate: DUE_DATE,
      allocationDate: ALLOC_DATE,
      members: tiedMembers(),
    }
    const first = allocateChore(input)
    const second = allocateChore(JSON.parse(JSON.stringify(input)) as typeof input)
    expect(second).toEqual(first)
  })
})

describe('allocateChore — explanations', () => {
  it('reports actual computed values, including a runner-up comparison', () => {
    const result = allocateChore({
      choreId: 'chore-dishes',
      workloadPoints: 10,
      dueDate: DUE_DATE,
      allocationDate: ALLOC_DATE,
      members: [member('alex', { completedPoints: 8 }), member('bayu', { completedPoints: 14 })],
    })
    expect(result.explanation).not.toBeNull()
    const explanation = result.explanation!
    expect(explanation.selectedMemberId).toBe('alex')
    expect(explanation.loadScore).toBe(8)
    expect(explanation.completedPoints).toBe(8)
    expect(explanation.outstandingPoints).toBe(0)
    expect(explanation.recencyPenalty).toBe(0)
    expect(explanation.runnerUpMemberId).toBe('bayu')
    expect(explanation.runnerUpLoadScore).toBe(14)
    expect(explanation.eligibleMemberCount).toBe(2)
    expect(explanation.message).toContain('alex was selected')
    expect(explanation.message).toContain('8')
    expect(explanation.message).toContain('14')
  })

  it('explains recency penalties in the message', () => {
    const result = allocateChore({
      choreId: 'chore-dishes',
      workloadPoints: 10,
      dueDate: DUE_DATE,
      allocationDate: ALLOC_DATE,
      members: [member('alex', { lastAssignedByChore: { 'chore-dishes': '2026-12-01' } }), member('bayu', { completedPoints: 40 })],
    })
    expect(result.explanation!.recencyPenalty).toBe(DEFAULT_ALLOCATION_CONFIG.sameChoreRecencyPenaltyPoints)
    expect(result.explanation!.message).toContain('recently')
  })
})

describe('allocateChores — multi-chore batches', () => {
  it('spreads chores across members by updating simulated workload', () => {
    const result = allocateChores({
      chores: [
        { choreId: 'c1', workloadPoints: 10, dueDate: DUE_DATE },
        { choreId: 'c2', workloadPoints: 10, dueDate: DUE_DATE },
        { choreId: 'c3', workloadPoints: 10, dueDate: DUE_DATE },
      ],
      members: [member('alex'), member('bayu'), member('ching')],
      allocationDate: ALLOC_DATE,
    })
    expect(result.results.map((r) => r.assignedMemberId)).toEqual(['alex', 'bayu', 'ching'])
  })

  it('accounts for same-chore recency within a batch', () => {
    const result = allocateChores({
      chores: [
        { choreId: 'c1', workloadPoints: 10, dueDate: DUE_DATE },
        { choreId: 'c1', workloadPoints: 10, dueDate: '2026-12-06' },
      ],
      members: [member('alex'), member('bayu')],
      allocationDate: ALLOC_DATE,
    })
    // After alex gets c1, his simulated score (0 + 10 + 20 recency) exceeds
    // bayu's 0, so the second instance goes to bayu.
    expect(result.results.map((r) => r.assignedMemberId)).toEqual(['alex', 'bayu'])
  })

  it('returns projected per-member summaries', () => {
    const result = allocateChores({
      chores: [
        { choreId: 'c1', workloadPoints: 10, dueDate: DUE_DATE },
        { choreId: 'c2', workloadPoints: 6, dueDate: DUE_DATE },
      ],
      members: [member('alex', { completedPoints: 4 }), member('bayu', { completedPoints: 4 })],
      allocationDate: ALLOC_DATE,
    })
    expect(result.projectedSummaries).toEqual([
      { memberId: 'alex', completedPoints: 4, outstandingPoints: 10, totalAssignedPoints: 14 },
      { memberId: 'bayu', completedPoints: 4, outstandingPoints: 6, totalAssignedPoints: 10 },
    ])
  })

  it('does not mutate the input objects', () => {
    const members = [member('alex'), member('bayu')]
    const chores = [
      { choreId: 'c1', workloadPoints: 10, dueDate: DUE_DATE },
      { choreId: 'c1', workloadPoints: 10, dueDate: '2026-12-06' },
    ]
    const inputSnapshot = JSON.parse(JSON.stringify({ members, chores }))
    allocateChores({ chores, members, allocationDate: ALLOC_DATE })
    expect({ members, chores }).toEqual(inputSnapshot)
  })

  it('keeps deterministic ordering across runs', () => {
    const makeInput = () => ({
      chores: [
        { choreId: 'c1', workloadPoints: 10, dueDate: DUE_DATE },
        { choreId: 'c2', workloadPoints: 5, dueDate: '2026-12-07' },
        { choreId: 'c3', workloadPoints: 7, dueDate: '2026-12-08' },
      ],
      members: [member('ching'), member('alex'), member('bayu')],
      allocationDate: ALLOC_DATE,
    })
    expect(allocateChores(makeInput())).toEqual(allocateChores(makeInput()))
  })
})
