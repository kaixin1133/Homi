/**
 * Date/time conventions (see PROJECT_CONTEXT.md §9):
 * - Display timezone: Asia/Kuala_Lumpur (MYT, UTC+8 — no daylight saving).
 * - All display formatting goes through these helpers for consistency.
 */

export const KUALA_LUMPUR_TIME_ZONE = 'Asia/Kuala_Lumpur'

function format(date: Date, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat('en-MY', { ...options, timeZone: KUALA_LUMPUR_TIME_ZONE }).format(date)
}

/** e.g. "2 Dec 2026" */
export function formatDate(date: Date): string {
  return format(date, { day: 'numeric', month: 'short', year: 'numeric' })
}

/** e.g. "2 Dec 2026, 9:30 PM" */
export function formatDateTime(date: Date): string {
  return format(date, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
}

/** e.g. "Dec 2026" */
export function formatMonth(date: Date): string {
  return format(date, { month: 'short', year: 'numeric' })
}

/** Days from now until the date (negative when already past). */
export function daysUntil(date: Date, from: Date = new Date()): number {
  const msPerDay = 86_400_000
  return Math.floor((date.getTime() - from.getTime()) / msPerDay)
}

/** Parses "YYYY-MM-DD" as a calendar date in Asia/Kuala_Lumpur. */
export function parseDateOnly(input: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input)) return null
  const [y, m, d] = input.split('-').map(Number)
  if (m < 1 || m > 12 || d < 1 || d > 31) return null
  // MYT is a fixed UTC+8 offset, so a noon-midday anchor is unambiguous.
  return new Date(Date.UTC(y, m - 1, d, 4, 0, 0))
}
