/**
 * Shared helpers for the Expense Management UI. Presentation-only; all
 * authoritative arithmetic stays in the F1 engine and domain validators.
 */
import { formatMYR, parseMYRToSen } from '../../../utils/currency'
import { formatDate, daysUntil } from '../../../utils/datetime'
import type { ExpenseCategory, ExpenseStatus } from '../expenses'
import type { UtilityBillStatus, UtilityType } from '../utilityBills'
import type { StatusTone } from '../../../components/ui/StatusIndicator'

export { formatMYR, parseMYRToSen }

export const CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  rent: 'Rent',
  utilities: 'Utilities',
  internet: 'Internet',
  groceries: 'Groceries',
  household_supplies: 'Household supplies',
  cleaning: 'Cleaning',
  maintenance: 'Maintenance',
  other: 'Other',
}

export const STATUS_LABELS: Record<ExpenseStatus, string> = {
  pending: 'Pending',
  partially_settled: 'Partially settled',
  settled: 'Settled',
}

export const STATUS_TONES: Record<ExpenseStatus, StatusTone> = {
  pending: 'warning',
  partially_settled: 'info',
  settled: 'success',
}

/** "2 Dec 2026" for a YYYY-MM-DD string; returns the raw value if invalid. */
export function formatExpenseDate(dateOnly: string): string {
  const [year, month, day] = dateOnly.split('-').map(Number)
  if (!year || !month || !day) return dateOnly
  return formatDate(new Date(Date.UTC(year, month - 1, day, 4, 0, 0)))
}

/**
 * "Due in 3 days" / "Overdue by 2 days" / "Due today" text, or null without a due date.
 */
export function formatDueLabel(dueDate: string | null, today: Date = new Date()): string | null {
  if (!dueDate) return null
  const [year, month, day] = dueDate.split('-').map(Number)
  if (!year || !month || !day) return null
  const due = new Date(Date.UTC(year, month - 1, day, 4, 0, 0))
  const diff = daysUntil(due, today)
  if (diff === 0) return 'Due today'
  if (diff === 1) return 'Due tomorrow'
  if (diff > 1) return `Due in ${diff} days`
  if (diff === -1) return 'Overdue by 1 day'
  return `Overdue by ${-diff} days`
}

/**
 * Today's calendar date in Asia/Kuala_Lumpur as "YYYY-MM-DD". MYT is a
 * fixed UTC+8 offset, so the date rolls over at Malaysia midnight — a UTC
 * toISOString would wrongly return the previous day between 00:00 and
 * 07:59 MYT. Follows the same noon-anchor convention as parseDateOnly.
 */
export function todayInMYT(now: Date = new Date()): string {
  const myt = new Date(now.getTime() + 8 * 60 * 60 * 1000)
  return myt.toISOString().slice(0, 10)
}

export const UTILITY_TYPE_LABELS: Record<UtilityType, string> = {
  electricity: 'Electricity',
  water: 'Water',
  internet: 'Internet',
  other: 'Other utility',
}

export const UTILITY_STATUS_LABELS: Record<UtilityBillStatus, string> = {
  pending: 'Pending',
  partially_settled: 'Partially settled',
  settled: 'Settled',
}

export const UTILITY_STATUS_TONES: Record<UtilityBillStatus, StatusTone> = {
  pending: 'warning',
  partially_settled: 'info',
  settled: 'success',
}

export const OBLIGATION_LABELS = {
  expense: 'Expense',
  utility_bill: 'Utility bill',
} as const
