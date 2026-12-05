/**
 * Home greeting helpers (non-component exports, per the react-refresh rule).
 *
 * Time-based greeting and long date formatting for the Home screen, using the
 * project's Asia/Kuala_Lumpur convention from src/utils/datetime.ts. System
 * time is used for the wall-clock greeting; the demo household's fixed
 * observation date (DEMO_CURRENT_DATE) is used for the Today list so demo
 * statuses stay deterministic.
 */
import { KUALA_LUMPUR_TIME_ZONE } from '../../utils/datetime'

/** "Good morning" / "Good afternoon" / "Good evening" for MYT hour. */
export function getGreeting(date: Date = new Date()): string {
  const hour = Number(
    new Intl.DateTimeFormat('en-MY', {
      hour: 'numeric',
      hour12: false,
      timeZone: KUALA_LUMPUR_TIME_ZONE,
    }).format(date),
  )
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}

/** Long date, e.g. "Saturday, 5 Dec" for MYT. */
export function formatGreetingDate(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-MY', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    timeZone: KUALA_LUMPUR_TIME_ZONE,
  }).format(date)
}

/** "Ben" → "B" (uppercased initial). */
export function getInitial(name: string): string {
  const trimmed = name.trim()
  return trimmed === '' ? '?' : trimmed[0]!.toUpperCase()
}
