/**
 * Chores display helpers (UI layer only — no business logic).
 *
 * Presentation formatting for MYT calendar dates and recurrence labels.
 * Derived from the YYYY-MM-DD string form directly so display never depends
 * on system time or timezone conversion.
 */
import type { ChoreDateOnly, ChoreRecurrencePattern } from '../../types/chores'
import { parseChoreDate } from './dates'

/** Short weekday names used for recurrence labels (Mon-start). */
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const

/** e.g. "3 Dec 2026". Returns the raw string when unparseable. */
export function formatChoreDateLabel(date: ChoreDateOnly): string {
  const parsed = parseChoreDate(date)
  if (parsed === null) return date
  const js = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day))
  const month = js.toLocaleDateString('en-MY', { month: 'short', timeZone: 'UTC' })
  return `${parsed.day} ${month} ${parsed.year}`
}

/** e.g. "Fri". Returns null when unparseable. */
export function getWeekdayLabel(date: ChoreDateOnly): string | null {
  const parsed = parseChoreDate(date)
  if (parsed === null) return null
  return WEEKDAYS[new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day)).getUTCDay()]
}

const PATTERN_LABELS: Record<ChoreRecurrencePattern, string> = {
  'one-time': 'One-time',
  daily: 'Daily',
  weekly: 'Weekly',
  monthly: 'Monthly',
  custom: 'Custom',
}

/** "Daily" / "Weekly" / … */
export function getRecurrenceLabel(pattern: ChoreRecurrencePattern): string {
  return PATTERN_LABELS[pattern]
}

/** Human summary, e.g. "Weekly (Fri)" or "Monthly (day 15)". */
export function getRecurrenceSummary(recurrence: { pattern: ChoreRecurrencePattern }, startDate: ChoreDateOnly): string {
  if (recurrence.pattern === 'weekly') {
    const weekday = getWeekdayLabel(startDate)
    return weekday === null ? 'Weekly' : `Weekly (${weekday})`
  }
  if (recurrence.pattern === 'monthly') {
    const parsed = parseChoreDate(startDate)
    return parsed === null ? 'Monthly' : `Monthly (day ${parsed.day})`
  }
  return getRecurrenceLabel(recurrence.pattern)
}

/** True when the MYT calendar date equals the given date. */
export function isToday(dueDate: ChoreDateOnly, currentDate: ChoreDateOnly): boolean {
  return dueDate === currentDate
}

/** Non-negative "in X days" / "X days ago" label; "today" when equal. */
export function getRelativeDaysLabel(dueDate: ChoreDateOnly, currentDate: ChoreDateOnly): string {
  const diff = getChoreDayDiff(dueDate, currentDate)
  if (diff === 0) return 'today'
  if (diff > 0) return `in ${diff} day${diff === 1 ? '' : 's'}`
  return `${-diff} day${diff === -1 ? '' : 's'} overdue`
}

/** Whole-day difference due − current (date-only, no timezone math). */
export function getChoreDayDiff(dueDate: ChoreDateOnly, currentDate: ChoreDateOnly): number {
  const parsedDue = parseChoreDate(dueDate)
  const parsedNow = parseChoreDate(currentDate)
  if (parsedDue === null || parsedNow === null) return 0
  return Math.round(
    (Date.UTC(parsedDue.year, parsedDue.month - 1, parsedDue.day) -
      Date.UTC(parsedNow.year, parsedNow.month - 1, parsedNow.day)) /
      86_400_000,
  )
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const

/**
 * Friendly due-date label for open chores: "Today" / "Tomorrow" / weekday
 * abbreviation ("Fri") within the coming week / otherwise "12 Dec". No year,
 * no countdown suffix. The same date-only MYT calendar convention as the
 * other helpers.
 */
export function formatDueLabel(dueDate: ChoreDateOnly, currentDate: ChoreDateOnly): string {
  const diff = getChoreDayDiff(dueDate, currentDate)
  if (diff === 0) return 'Today'
  if (diff === 1) return 'Tomorrow'
  if (diff > 1 && diff <= 7) {
    const weekday = getWeekdayLabel(dueDate)
    return weekday ?? 'This week'
  }
  const parsed = parseChoreDate(dueDate)
  if (parsed === null) return dueDate
  return `${parsed.day} ${MONTHS[parsed.month - 1]}`
}

/** "2 days late" for open past-due chores (never used for completed ones). */
export function formatLateLabel(dueDate: ChoreDateOnly, currentDate: ChoreDateOnly): string {
  const diff = getChoreDayDiff(dueDate, currentDate)
  if (diff >= 0) return ''
  return `${-diff} day${diff === -1 ? '' : 's'} late`
}

/**
 * Plain-language workload change for a swap, from the point of view of the
 * person named by `who` ('you' or a name). `delta` = points received − points
 * given (integers only).
 */
export function describePointChange(delta: number, who: string): string {
  const subject = who === 'you' ? 'you' : who
  const verb = who === 'you' ? 'do' : 'does'
  if (delta === 0) return 'an even swap'
  return delta > 0 ? `${subject} ${verb} ${delta} pts more` : `${subject} ${verb} ${-delta} pts fewer`
}
