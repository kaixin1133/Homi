/**
 * Calendar-date arithmetic for the Chores module.
 *
 * Date-only values are "YYYY-MM-DD" strings representing calendar dates in
 * Asia/Kuala_Lumpur. All operations are calendar-based: day/month arithmetic
 * follows real calendar rules (month lengths, leap years) rather than blind
 * millisecond offsets. Millisecond values are used only on exact UTC anchors
 * of whole calendar days, where the difference is always a whole number of days.
 */
import type { ChoreDateOnly } from '../../types/chores'

const CHORE_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

export interface ParsedChoreDate {
  year: number
  month: number // 1-12
  day: number // 1-31
}

/** Returns true when the string is a real calendar date, e.g. "2026-02-29" only in leap years. */
export function isValidChoreDate(date: string): date is ChoreDateOnly {
  if (!CHORE_DATE_PATTERN.test(date)) return false
  const parsed = parseChoreDate(date)
  if (parsed === null) return false
  return parsed.day <= daysInMonth(parsed.year, parsed.month)
}

/** Parses a "YYYY-MM-DD" string into calendar parts, or null when malformed. */
export function parseChoreDate(date: string): ParsedChoreDate | null {
  if (!CHORE_DATE_PATTERN.test(date)) return null
  const [year, month, day] = date.split('-').map(Number)
  if (month < 1 || month > 12) return null
  if (day < 1 || day > 31) return null
  return { year, month, day }
}

/** Formats calendar parts back into the canonical "YYYY-MM-DD" string. */
export function formatDate(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/** UTC-midnight anchor of a calendar date; only for exact whole-day differences. */
function toUtcAnchor(date: ChoreDateOnly): number {
  const { year, month, day } = parseChoreDate(date)!
  return Date.UTC(year, month - 1, day)
}

/** Negative when `a` is an earlier calendar date than `b`. */
export function compareChoreDates(a: ChoreDateOnly, b: ChoreDateOnly): number {
  return toUtcAnchor(a) - toUtcAnchor(b) === 0 ? 0 : toUtcAnchor(a) < toUtcAnchor(b) ? -1 : 1
}

/** Whole calendar days from `a` to `b` (negative when `b` is earlier). */
export function daysBetween(a: ChoreDateOnly, b: ChoreDateOnly): number {
  return (toUtcAnchor(b) - toUtcAnchor(a)) / 86_400_000
}

/** Inclusive check: from <= date <= to. */
export function isDateInRange(date: ChoreDateOnly, from: ChoreDateOnly, to: ChoreDateOnly): boolean {
  return compareChoreDates(date, from) >= 0 && compareChoreDates(date, to) <= 0
}

/** Adds whole days to a calendar date. Handles month/year rollover and leap years. */
export function addDays(date: ChoreDateOnly, days: number): ChoreDateOnly {
  const anchor = new Date(toUtcAnchor(date) + days * 86_400_000)
  return formatDate(anchor.getUTCFullYear(), anchor.getUTCMonth() + 1, anchor.getUTCDate())
}

/** Number of days in a month (leap-year aware). */
export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

/**
 * Adds whole months, clamping the day to the target month's length
 * (e.g. 2026-01-31 + 1 month = 2026-02-28).
 */
export function addMonthsClamped(date: ChoreDateOnly, months: number): ChoreDateOnly {
  const { year, month, day } = parseChoreDate(date)!
  const totalMonths = (year * 12 + (month - 1)) + months
  const targetYear = Math.floor(totalMonths / 12)
  const targetMonth = (totalMonths % 12) + 1
  return formatDate(targetYear, targetMonth, Math.min(day, daysInMonth(targetYear, targetMonth)))
}
