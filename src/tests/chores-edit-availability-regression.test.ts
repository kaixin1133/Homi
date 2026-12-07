import { expect, it } from 'vitest'
import * as ops from '../chores/operations'
it('rejects initial assignment during approved time away without creating a chore', () => {
  const state: ops.ChoresState = {
    ...ops.emptyChoresState({ householdId: 'house', currentUserId: 'alice', currentDate: '2026-12-01' }),
    members: [{ id: 'alice', name: 'Alice' }],
    availability: [{ id: 'away', memberId: 'alice', startDate: '2026-12-07', endDate: '2026-12-08', reason: 'Away', approved: true, status: 'approved' }],
  }
  expect(ops.createChore(state, { title: 'Clean', description: '', assigneeId: 'alice', dueDate: '2026-12-07', workloadPoints: 5, recurrencePattern: 'one-time' }, { choreId: 'chore', assignmentId: 'assignment' }).ok).toBe(false)
  expect(state.chores).toHaveLength(0)
  expect(state.assignments).toHaveLength(0)
})
it('independent audit: edit must reject an approved-unavailable assignee', () => {
  const state: ops.ChoresState = {
    members: [{ id: 'alice', name: 'Alice' }, { id: 'bob', name: 'Bob' }],
    currentUserId: 'alice', currentDate: '2026-12-01', exchanges: [],
    chores: [{ id: 'chore', title: 'Clean', workloadPoints: 5, startDate: '2026-12-07', recurrence: { pattern: 'one-time' } }],
    assignments: [{ id: 'assignment', choreId: 'chore', assigneeId: 'alice', dueDate: '2026-12-07', workloadPoints: 5, completedDate: null }],
    availability: [{ id: 'away', memberId: 'bob', startDate: '2026-12-07', endDate: '2026-12-08', reason: 'Away', approved: true, status: 'approved' }],
  }
  const result = ops.updateChore(state, 'chore', { title: 'Clean', description: '', assigneeId: 'bob', dueDate: '2026-12-07', workloadPoints: 5, recurrencePattern: 'one-time' })
  expect(result.ok).toBe(false)
})

it('checks retained recurring dates as well as the edited start date', () => {
  const state: ops.ChoresState = {
    ...ops.emptyChoresState({ householdId: 'house', currentUserId: 'alice', currentDate: '2026-12-01' }),
    members: [{ id: 'alice', name: 'Alice' }, { id: 'bob', name: 'Bob' }],
    chores: [{ id: 'chore', title: 'Clean', workloadPoints: 5, startDate: '2026-12-07', recurrence: { pattern: 'daily' } }],
    assignments: [{ id: 'assignment', choreId: 'chore', assigneeId: 'bob', dueDate: '2026-12-10', workloadPoints: 5, completedDate: null }],
    availability: [{ id: 'away', memberId: 'bob', startDate: '2026-12-10', endDate: '2026-12-10', reason: 'Away', approved: true, status: 'approved' }],
  }
  const result = ops.updateChore(state, 'chore', { title: 'Renamed', description: '', assigneeId: 'bob', dueDate: '2026-12-07', workloadPoints: 5, recurrencePattern: 'daily' })
  expect(result.ok).toBe(false)
  expect(state.assignments[0].assigneeId).toBe('bob')
  expect(state.chores[0].title).toBe('Clean')
})

it('allows a one-time task to move outside an excluded period', () => {
  const state: ops.ChoresState = {
    ...ops.emptyChoresState({ householdId: 'house', currentUserId: 'alice', currentDate: '2026-12-01' }),
    members: [{ id: 'alice', name: 'Alice' }],
    chores: [{ id: 'chore', title: 'Clean', workloadPoints: 5, startDate: '2026-12-07', recurrence: { pattern: 'one-time' } }],
    assignments: [{ id: 'assignment', choreId: 'chore', assigneeId: 'alice', dueDate: '2026-12-07', workloadPoints: 5, completedDate: null }],
    availability: [{ id: 'away', memberId: 'alice', startDate: '2026-12-07', endDate: '2026-12-08', reason: 'Away', approved: true, status: 'approved' }],
  }
  const result = ops.updateChore(state, 'chore', { title: 'Clean', description: '', assigneeId: 'alice', dueDate: '2026-12-09', workloadPoints: 5, recurrencePattern: 'one-time' })
  expect(result.ok).toBe(true)
  if (result.ok) expect(result.next.assignments[0].dueDate).toBe('2026-12-09')
})
