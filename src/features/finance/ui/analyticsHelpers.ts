/**
 * Analytics date-range helpers (non-component module; react-refresh rule).
 * Quick filters resolve to concrete YYYY-MM-DD ranges in MYT date-only
 * semantics; custom ranges are validated with the domain validator.
 */
import { validateDateRange, type AnalyticsDateRange } from '../analytics'

export type QuickRangeKey = 'this_month' | 'last_month' | 'last_3_months' | 'this_year' | 'custom'

export interface RangeSelection {
  quick: QuickRangeKey
  custom: AnalyticsDateRange
}

export function resolveRange(selection: RangeSelection, today: string): { range: AnalyticsDateRange; label: string; error: string | null } {
  const [y, m] = today.slice(0, 7).split('-').map(Number)
  const monthStart = (year: number, month: number) => `${year}-${String(month).padStart(2, '0')}-01`
  const monthEnd = (year: number, month: number) =>
    `${year}-${String(month).padStart(2, '0')}-${String(new Date(Date.UTC(year, month, 0)).getUTCDate()).padStart(2, '0')}`
  const addMonths = (year: number, month: number, delta: number) => {
    const total = year * 12 + (month - 1) + delta
    return { year: Math.floor(total / 12), month: (total % 12) + 1 }
  }
  switch (selection.quick) {
    case 'this_month':
      return { range: { start: monthStart(y!, m!), end: monthEnd(y!, m!) }, label: `This month (${monthLabelOf(y!, m!)})`, error: null }
    case 'last_month': {
      const prev = addMonths(y!, m!, -1)
      return { range: { start: monthStart(prev.year, prev.month), end: monthEnd(prev.year, prev.month) }, label: `Last month (${monthLabelOf(prev.year, prev.month)})`, error: null }
    }
    case 'last_3_months': {
      const from = addMonths(y!, m!, -2)
      return { range: { start: monthStart(from.year, from.month), end: monthEnd(y!, m!) }, label: 'Last three months', error: null }
    }
    case 'this_year':
      return { range: { start: `${y}-01-01`, end: `${y}-12-31` }, label: `Year ${y}`, error: null }
    case 'custom': {
      const check = validateDateRange(selection.custom)
      if (!check.isValid) {
        return { range: { start: monthStart(y!, m!), end: monthEnd(y!, m!) }, label: 'This month', error: check.issues[0]?.message ?? 'Invalid date range.' }
      }
      return { range: selection.custom, label: `${selection.custom.start} to ${selection.custom.end}`, error: null }
    }
  }
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const

function monthLabelOf(year: number, month: number): string {
  return `${MONTH_NAMES[month - 1]} ${year}`
}
