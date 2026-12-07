/**
 * Student Lifestyle Mode (PROJECT_CONTEXT.md Module 10).
 *
 * A lifestyle mode is attached to an availability request (a date range the
 * member asks for, approved by an admin/owner). "Normal" is the absence of a
 * request. Each mode has exactly one allocation effect:
 *
 * - `reduced`  — the member stays eligible, but the fair-allocation engine adds
 *                a flat integer penalty to their load score, so other members
 *                are preferred while the period is active.
 * - `excluded` — the member is not eligible for chores due inside the period.
 *
 * "Other" covers situations outside the named modes (illness, family
 * emergency, …): it is excluded and REQUIRES a reason so the approver knows
 * why. For the named modes the text is an optional note.
 *
 * Periods without a mode (created before Module 10) keep their original
 * meaning: approved = excluded.
 */
import type { ChoreAvailability, ChoreDateOnly, LifestyleMode } from '../../types/chores'
import { isDateInRange } from './dates'

export type LifestyleEffect = 'reduced' | 'excluded'

export interface LifestyleModeInfo {
  mode: LifestyleMode
  label: string
  effect: LifestyleEffect
  /** One-line, user-facing description of what approval changes. */
  description: string
  /** True when the request must include a reason (the mode alone is not self-explanatory). */
  requiresReason: boolean
}

/** Selectable modes, in display order. "Normal" is implicit (no request). */
export const LIFESTYLE_MODES: ReadonlyArray<LifestyleModeInfo> = [
  { mode: 'exam', label: 'Exam', effect: 'reduced', requiresReason: false, description: 'Lighter load: others are picked first for new chores.' },
  { mode: 'assignment', label: 'Assignment', effect: 'reduced', requiresReason: false, description: 'Lighter load: others are picked first for new chores.' },
  { mode: 'semester-break', label: 'Semester break', effect: 'excluded', requiresReason: false, description: 'No new chores while you are on break.' },
  { mode: 'away', label: 'Internship / Away', effect: 'excluded', requiresReason: false, description: 'No new chores while you are away.' },
  { mode: 'other', label: 'Other', effect: 'excluded', requiresReason: true, description: 'No new chores. Tell the approver why below.' },
]

const MODE_VALUES: ReadonlySet<string> = new Set(LIFESTYLE_MODES.map((m) => m.mode))

export function isLifestyleMode(value: unknown): value is LifestyleMode {
  return typeof value === 'string' && MODE_VALUES.has(value)
}

export function getLifestyleModeInfo(mode: LifestyleMode): LifestyleModeInfo {
  // MODE_VALUES is derived from LIFESTYLE_MODES, so every LifestyleMode is present.
  return LIFESTYLE_MODES.find((m) => m.mode === mode)!
}

/** Effect of a period; periods without a mode are legacy exclusions. */
export function getAvailabilityEffect(period: Pick<ChoreAvailability, 'mode'>): LifestyleEffect {
  return period.mode === undefined ? 'excluded' : getLifestyleModeInfo(period.mode).effect
}

/** Display label for a period's mode, or null for legacy periods. */
export function getAvailabilityModeLabel(period: Pick<ChoreAvailability, 'mode'>): string | null {
  return period.mode === undefined ? null : getLifestyleModeInfo(period.mode).label
}

/** True when an APPROVED, non-revoked period covers the date. */
function isActiveOn(period: ChoreAvailability, date: ChoreDateOnly): boolean {
  return period.approved && period.status !== 'revoked' && isDateInRange(date, period.startDate, period.endDate)
}

/** True when an approved period with the `excluded` effect covers the date. */
export function isExcludedOn(periods: ReadonlyArray<ChoreAvailability>, date: ChoreDateOnly): boolean {
  return periods.some((p) => isActiveOn(p, date) && getAvailabilityEffect(p) === 'excluded')
}

/** True when an approved period with the `reduced` effect covers the date. */
export function isReducedOn(periods: ReadonlyArray<ChoreAvailability>, date: ChoreDateOnly): boolean {
  return periods.some((p) => isActiveOn(p, date) && getAvailabilityEffect(p) === 'reduced')
}
