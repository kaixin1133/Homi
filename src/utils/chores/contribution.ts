/**
 * Contribution-point calculations (pure functions).
 *
 * Documented rule (per Prompt 03 §8): the approved specification defines no
 * difficulty multipliers or conversion formulas. Contribution points are
 * therefore simply the integer workload points configured on the assignment,
 * awarded in full upon a valid completion.
 */
import type { ChoreAssignment, ChoreDateOnly, ContributionSummary } from '../../types/chores'
import { isValidChoreDate } from './dates'

export type PointsOutcome =
  | { valid: true; points: number; awarded: boolean }
  | { valid: false; message: string }

/**
 * Validates an integer, non-negative, finite point value.
 * Returns a clear error message, or null when the value is valid.
 */
export function getPointValueError(value: number, label: string): string | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return `${label} must be a finite number, received: ${value}`
  }
  if (!Number.isInteger(value)) {
    return `${label} must be an integer, received: ${value}`
  }
  if (value < 0) {
    return `${label} must not be negative, received: ${value}`
  }
  return null
}

/** Throws a TypeError for an invalid point value (matches the currency.ts convention). */
function assertPointValue(value: number, label: string): void {
  const error = getPointValueError(value, label)
  if (error !== null) throw new TypeError(error)
}

/**
 * Points earned by an assignment relative to a current date.
 * Awards the full workloadPoints only when the assignment is already recorded
 * as completed (completion date present); pending and overdue assignments
 * award 0. Recomputing after a completion returns the same value — the points
 * come from the recorded completion, not from how often the function runs.
 */
export function getAssignmentPoints(assignment: ChoreAssignment, currentDate: ChoreDateOnly): PointsOutcome {
  if (!isValidChoreDate(assignment.dueDate)) {
    return { valid: false, message: `Invalid due date "${assignment.dueDate}".` }
  }
  if (!isValidChoreDate(currentDate)) {
    return { valid: false, message: `Invalid current date "${currentDate}".` }
  }
  if (assignment.completedDate !== null && !isValidChoreDate(assignment.completedDate)) {
    return { valid: false, message: `Invalid completion date "${assignment.completedDate}".` }
  }

  if (assignment.completedDate === null) {
    return { valid: true, points: 0, awarded: false }
  }
  const workloadError = getPointValueError(assignment.workloadPoints, 'Assignment workloadPoints')
  if (workloadError !== null) {
    return { valid: false, message: workloadError }
  }
  return { valid: true, points: assignment.workloadPoints, awarded: true }
}

/**
 * Sum of points over completed assignments. Assignments are expected to be
 * deduplicated by id upstream; this function additionally ignores any
 * duplicate ids so a member's total never counts one completion twice.
 * Invalid workload points throw a TypeError rather than corrupting the total.
 */
export function sumCompletedPoints(assignments: ChoreAssignment[]): number {
  const seen = new Set<string>()
  let total = 0
  for (const assignment of assignments) {
    if (seen.has(assignment.id)) continue
    seen.add(assignment.id)
    if (assignment.completedDate !== null) {
      assertPointValue(assignment.workloadPoints, `Assignment "${assignment.id}" workloadPoints`)
      total += assignment.workloadPoints
    }
  }
  return total
}

/**
 * Sum of workload points over incomplete assignments (duplicate ids ignored).
 * Invalid workload points throw a TypeError rather than corrupting the total.
 */
export function sumOutstandingPoints(assignments: ChoreAssignment[]): number {
  const seen = new Set<string>()
  let total = 0
  for (const assignment of assignments) {
    if (seen.has(assignment.id)) continue
    seen.add(assignment.id)
    // Retired assignments (archived chores) carry no outstanding workload.
    if (assignment.completedDate === null && assignment.retiredDate == null) {
      assertPointValue(assignment.workloadPoints, `Assignment "${assignment.id}" workloadPoints`)
      total += assignment.workloadPoints
    }
  }
  return total
}

/**
 * Per-member workload summaries for contribution tracking and fair
 * allocation. Member totals are computed independently — one member's
 * assignments never affect another's summary. Assignments referencing an
 * unknown member id are ignored.
 */
export function buildContributionSummaries(
  members: ReadonlyArray<{ memberId: string }>,
  assignments: ChoreAssignment[],
): ContributionSummary[] {
  // Validate every assignment's points up front so invalid input fails
  // predictably before any totals are produced.
  for (const assignment of assignments) {
    assertPointValue(assignment.workloadPoints, `Assignment "${assignment.id}" workloadPoints`)
  }
  return members.map((member) => {
    const own = assignments.filter((assignment) => assignment.assigneeId === member.memberId)
    return {
      memberId: member.memberId,
      completedPoints: sumCompletedPoints(own),
      outstandingPoints: sumOutstandingPoints(own),
      totalAssignedPoints: sumCompletedPoints(own) + sumOutstandingPoints(own),
    }
  })
}
