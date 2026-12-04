/**
 * Recurring task calculations (pure functions).
 *
 * Derivation rules follow src/types/chores.ts (ChoreRecurrence):
 * - daily: every calendar day from the start date.
 * - weekly: every 7 calendar days from the start date (same weekday).
 * - monthly: same day-of-month as the start date, clamped to shorter months.
 *
 * Only the patterns specified in PROJECT_CONTEXT.md Module 07 are supported.
 * "custom" has no approved rule set, so it is rejected with a clear reason.
 */
import type { Chore, ChoreDateOnly, ChoreRecurrence } from '../../types/chores'
import { addDays, addMonthsClamped, compareChoreDates, daysBetween, isValidChoreDate } from './dates'

export interface RecurrenceError {
  valid: false
  message: string
}

export interface RecurrenceResult {
  valid: true
  /** Occurrence due dates within the window, sorted ascending, no duplicates. */
  occurrences: ChoreDateOnly[]
}

export type RecurrenceOutcome = RecurrenceResult | RecurrenceError

/** Validates a recurrence configuration, including its start date. */
export function validateRecurrence(startDate: ChoreDateOnly, recurrence: ChoreRecurrence): RecurrenceError | null {
  if (!isValidChoreDate(startDate)) {
    return { valid: false, message: `Invalid start date "${startDate}"; expected a real calendar date (YYYY-MM-DD).` }
  }
  const supported: ChoreRecurrence['pattern'][] = ['one-time', 'daily', 'weekly', 'monthly']
  if (!supported.includes(recurrence.pattern)) {
    return {
      valid: false,
      message:
        recurrence.pattern === 'custom'
          ? 'Custom recurrence rules are not specified in the approved project specification and are not supported.'
          : `Unsupported recurrence pattern "${String(recurrence.pattern)}".`,
    }
  }
  return null
}

/**
 * Calculates all occurrence due dates for a chore within an inclusive window.
 * Malformed window bounds or a start-after-end window are reported as errors.
 */
export function getOccurrences(chore: Chore, windowStart: ChoreDateOnly, windowEnd: ChoreDateOnly): RecurrenceOutcome {
  const configError = validateRecurrence(chore.startDate, chore.recurrence)
  if (configError !== null) return configError

  if (!isValidChoreDate(windowStart)) {
    return { valid: false, message: `Invalid window start "${windowStart}"; expected a real calendar date (YYYY-MM-DD).` }
  }
  if (!isValidChoreDate(windowEnd)) {
    return { valid: false, message: `Invalid window end "${windowEnd}"; expected a real calendar date (YYYY-MM-DD).` }
  }
  if (compareChoreDates(windowStart, windowEnd) > 0) {
    return { valid: false, message: `Window start "${windowStart}" must not be after window end "${windowEnd}".` }
  }

  const occurrences: ChoreDateOnly[] = []
  // Calendar stepping (clamped months, leap days) never repeats a date, but the
  // guard guarantees the no-duplicates contract for any future pattern.
  const push = (date: ChoreDateOnly): void => {
    if (occurrences.length === 0 || compareChoreDates(date, occurrences[occurrences.length - 1]) > 0) {
      occurrences.push(date)
    }
  }

  if (chore.recurrence.pattern === 'one-time') {
    // A one-time chore's only occurrence is its start date, included only when
    // the start date falls within the window.
    if (compareChoreDates(chore.startDate, windowStart) >= 0 && compareChoreDates(chore.startDate, windowEnd) <= 0) {
      push(chore.startDate)
    }
    return { valid: true, occurrences }
  }

  // Every occurrence is derived from the start-date anchor (index n), never
  // stepped from a clamped intermediate date: monthly stays on day-of-month
  // (Jan 31 -> Feb 28 -> Mar 31), and weekly preserves the start weekday even
  // when the window begins mid-cycle.
  const pattern = chore.recurrence.pattern
  let index = 0
  if (pattern === 'monthly') {
    // Smallest month count whose anchored occurrence is not before the window.
    let current = addMonthsClamped(chore.startDate, index)
    while (compareChoreDates(current, windowStart) < 0) {
      index += 1
      current = addMonthsClamped(chore.startDate, index)
    }
  } else {
    const stepDays = pattern === 'weekly' ? 7 : 1
    const daysToWindow = daysBetween(chore.startDate, windowStart)
    index = Math.max(0, Math.ceil(daysToWindow / stepDays))
  }

  let current = pattern === 'monthly' ? addMonthsClamped(chore.startDate, index) : addDays(chore.startDate, index * (pattern === 'weekly' ? 7 : 1))
  while (compareChoreDates(current, windowEnd) <= 0) {
    push(current)
    index += 1
    current = pattern === 'monthly' ? addMonthsClamped(chore.startDate, index) : addDays(chore.startDate, index * (pattern === 'weekly' ? 7 : 1))
  }

  return { valid: true, occurrences }
}
