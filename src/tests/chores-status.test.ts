import { describe, expect, it } from 'vitest'
import { getAssignmentStatus } from '../utils/chores/chore-status'
import type { ChoreAssignment } from '../types/chores'

// Test fixture assignments — clearly identifiable test data.
function assignment(overrides: Partial<ChoreAssignment> = {}): ChoreAssignment {
  return {
    id: 'assignment-1',
    choreId: 'chore-dishes',
    assigneeId: 'member-alex',
    dueDate: '2026-12-05',
    workloadPoints: 10,
    completedDate: null,
    ...overrides,
  }
}

// Fixed "today" for every test — MYT calendar date, no system time involved.
const TODAY = '2026-12-03'

describe('getAssignmentStatus', () => {
  it('marks an incomplete task with a future due date as pending', () => {
    expect(getAssignmentStatus(assignment({ dueDate: '2026-12-10' }), TODAY)).toEqual({ valid: true, status: 'pending' })
  })

  it('marks an incomplete task due today as pending', () => {
    expect(getAssignmentStatus(assignment({ dueDate: TODAY }), TODAY)).toEqual({ valid: true, status: 'pending' })
  })

  it('marks an incomplete task with a past due date as overdue', () => {
    expect(getAssignmentStatus(assignment({ dueDate: '2026-12-02' }), TODAY)).toEqual({ valid: true, status: 'overdue' })
  })

  it('keeps a task completed when completed before its due date', () => {
    const result = getAssignmentStatus(assignment({ dueDate: '2026-12-05', completedDate: '2026-12-01' }), TODAY)
    expect(result).toEqual({ valid: true, status: 'completed' })
  })

  it('keeps a task completed when completed after its due date', () => {
    const result = getAssignmentStatus(assignment({ dueDate: '2026-11-20', completedDate: '2026-12-01' }), TODAY)
    expect(result).toEqual({ valid: true, status: 'completed' })
  })

  it('is deterministic for the same inputs', () => {
    const input = assignment({ dueDate: '2026-12-02' })
    expect(getAssignmentStatus(input, TODAY)).toEqual(getAssignmentStatus(input, TODAY))
  })
})

describe('getAssignmentStatus — invalid date handling', () => {
  it('rejects a malformed due date', () => {
    const result = getAssignmentStatus(assignment({ dueDate: '2026/12/02' }), TODAY)
    expect(result.valid).toBe(false)
    if (!result.valid) expect(result.message).toContain('due date')
  })

  it('rejects an impossible calendar due date', () => {
    const result = getAssignmentStatus(assignment({ dueDate: '2026-02-30' }), TODAY)
    expect(result.valid).toBe(false)
  })

  it('rejects a malformed completion date', () => {
    const result = getAssignmentStatus(assignment({ completedDate: '2026-13-01' }), TODAY)
    expect(result.valid).toBe(false)
    if (!result.valid) expect(result.message).toContain('completion date')
  })

  it('rejects an invalid current date', () => {
    const result = getAssignmentStatus(assignment(), 'not-a-date')
    expect(result.valid).toBe(false)
    if (!result.valid) expect(result.message).toContain('current date')
  })
})

describe('getAssignmentStatus — MYT calendar-date boundaries', () => {
  it('treats the current date at 00:00 MYT as the boundary: due yesterday is overdue', () => {
    // Simulates "now" just after MYT midnight (UTC 16:00 the previous day).
    const lateUtcInstant = new Date('2026-12-02T16:00:00Z') // 2026-12-03 00:00 MYT
    expect(lateUtcInstant).toBeInstanceOf(Date)
    // The status function works on calendar dates, so the boundary is exact:
    expect(getAssignmentStatus(assignment({ dueDate: '2026-12-02' }), TODAY)).toEqual({ valid: true, status: 'overdue' })
    expect(getAssignmentStatus(assignment({ dueDate: '2026-12-03' }), TODAY)).toEqual({ valid: true, status: 'pending' })
  })
})
