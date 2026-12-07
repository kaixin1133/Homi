/**
 * Task status calculation (pure functions).
 *
 * Status is always derived from recorded facts (completedDate + dueDate) and an
 * explicitly supplied current MYT calendar date — never from system time.
 *
 * Rules:
 * 1. A completed assignment stays completed regardless of its due date.
 * 2. An incomplete assignment whose due date is before the current date is overdue.
 * 3. An incomplete assignment due today or later is pending.
 */
import type { ChoreAssignment, ChoreDateOnly, ChoreStatus } from '../../types/chores'
import { compareChoreDates, isValidChoreDate } from './dates'

export type ChoreStatusOutcome =
  | { valid: true; status: ChoreStatus }
  | { valid: false; message: string }

/**
 * Derives an assignment's status. Returns an error outcome for invalid dates
 * (malformed strings, impossible calendar dates, or a completion date before
 * the assignment existed) rather than throwing.
 */
export function getAssignmentStatus(assignment: ChoreAssignment, currentDate: ChoreDateOnly): ChoreStatusOutcome {
  if (!isValidChoreDate(assignment.dueDate)) {
    return { valid: false, message: `Invalid due date "${assignment.dueDate}".` }
  }
  if (!isValidChoreDate(currentDate)) {
    return { valid: false, message: `Invalid current date "${currentDate}".` }
  }
  if (assignment.completedDate !== null && !isValidChoreDate(assignment.completedDate)) {
    return { valid: false, message: `Invalid completion date "${assignment.completedDate}".` }
  }

  if (assignment.completedDate !== null) {
    return { valid: true, status: 'completed' }
  }
  return compareChoreDates(assignment.dueDate, currentDate) < 0
    ? { valid: true, status: 'overdue' }
    : { valid: true, status: 'pending' }
}
