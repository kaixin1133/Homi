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
  const parsedDue = parseChoreDate(dueDate)
  const parsedNow = parseChoreDate(currentDate)
  if (parsedDue === null || parsedNow === null) return ''
  const diff = Math.round((Date.UTC(parsedDue.year, parsedDue.month - 1, parsedDue.day) - Date.UTC(parsedNow.year, parsedNow.month - 1, parsedNow.day)) / 86_400_000)
  if (diff === 0) return 'today'
  if (diff > 0) return `in ${diff} day${diff === 1 ? '' : 's'}`
  return `${-diff} day${diff === -1 ? '' : 's'} overdue`
}
