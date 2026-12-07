import type { ChoreDateOnly } from '../types/chores'

/**
 * Today's calendar date in Asia/Kuala_Lumpur as "YYYY-MM-DD", matching the
 * Chores module's MYT date-only convention (see utils/chores/dates.ts).
 * MYT is a fixed UTC+8 offset with no daylight saving.
 */
export function todayMYT(now: Date = new Date()): ChoreDateOnly {
  const myt = new Date(now.getTime() + 8 * 3_600_000)
  return `${myt.getUTCFullYear()}-${String(myt.getUTCMonth() + 1).padStart(2, '0')}-${String(myt.getUTCDate()).padStart(2, '0')}`
}
