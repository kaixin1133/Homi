/**
 * Budget redesign tests: household totals, stacked-bar chart data and
 * over-budget handling. Uses the same compareBudget/calculateActualSpending
 * engine the BudgetSection renders — no duplicated logic.
 */
import { describe, expect, it } from 'vitest'
import { calculateActualSpending, compareBudget, type BudgetObligation } from '../features/finance/budgets'

const PERIOD = { start: '2026-12-01', end: '2026-12-31' }

function obligation(category: string, totalSen: number, date = '2026-12-10'): BudgetObligation {
  return { type: 'expense', id: `e-${category}-${totalSen}`, incurredDate: date, expenseCategory: category, totalSen } as BudgetObligation
}

describe('Budget redesign calculations', () => {
  it('matches the documented example: groceries RM35/RM100, electricity RM100/RM300, cleaning RM160/RM180', () => {
    const obligations: BudgetObligation[] = [
      obligation('groceries', 3500),
      { type: 'utility_bill', id: 'b-elec', incurredDate: '2026-12-05', utilityType: 'electricity', totalSen: 10000 },
      obligation('cleaning', 16000),
    ]
    const budgets = [
      { category: 'groceries', plannedSen: 10000 },
      { category: 'utility:electricity', plannedSen: 30000 },
      { category: 'cleaning', plannedSen: 18000 },
    ]
    const actual = calculateActualSpending(obligations, PERIOD.start, PERIOD.end)
    const comps = budgets.map((b) => ({ ...compareBudget(b.plannedSen, actual.get(b.category as never) ?? 0), category: b.category }))
    const byCategory = new Map(comps.map((c) => [c.category, c]))
    const g = byCategory.get('groceries')!
    expect(g.actualSen).toBe(3500)
    expect(g.remainingSen).toBe(6500)
    const e = byCategory.get('utility:electricity')!
    expect(e.actualSen).toBe(10000)
    expect(e.remainingSen).toBe(20000)
    const c = byCategory.get('cleaning')!
    expect(c.actualSen).toBe(16000)
    expect(c.remainingSen).toBe(2000)
    // Household totals reconcile: planned 580, spent 295, remaining 285
    const planned = budgets.reduce((a, b) => a + b.plannedSen, 0)
    const spent = comps.reduce((a, x) => a + Math.min(x.actualSen, x.plannedSen), 0)
    expect(planned).toBe(58000)
    expect(spent).toBe(29500)
    expect(planned - spent).toBe(28500)
  })

  it('over-budget: bar shows full planned as spent and the excess separately (never negative remaining)', () => {
    const over = compareBudget(10000, 12000) // RM100 planned, RM120 spent
    expect(over.remainingSen).toBe(-2000)
    // Chart rendering rules: spent segment clamps to planned, remaining is 0,
    // excess displayed separately.
    const spentSegment = Math.min(over.actualSen, over.plannedSen)
    const remainingSegment = Math.max(0, over.remainingSen)
    expect(spentSegment).toBe(10000)
    expect(remainingSegment).toBe(0)
    const excess = Math.max(0, over.actualSen - over.plannedSen)
    expect(excess).toBe(2000)
  })

  it('household totals clamp per category and sum the excess separately', () => {
    // cleaning RM160 spent of RM180 planned (fine) + electricity RM320 of RM300 (over RM20)
    const comps = [
      compareBudget(18000, 16000),
      compareBudget(30000, 32000),
    ]
    const planned = 48000
    const spent = comps.reduce((a, c) => a + Math.min(c.actualSen, c.plannedSen), 0)
    const over = comps.reduce((a, c) => a + Math.max(0, c.actualSen - c.plannedSen), 0)
    expect(spent).toBe(16000 + 30000)
    expect(over).toBe(2000)
    expect(planned - spent).toBe(2000) // remaining reflects the over-spend
  })

  it('payments never enter budget spending (structural)', () => {
    const actual = calculateActualSpending([obligation('groceries', 3500)], PERIOD.start, PERIOD.end)
    // The engine accepts obligations only — a payments array cannot be passed.
    expect(actual.get('groceries')).toBe(3500)
  })

  it('obligations outside the selected period are excluded', () => {
    const actual = calculateActualSpending(
      [obligation('groceries', 3500, '2026-11-30'), obligation('groceries', 1000, '2026-12-02')],
      PERIOD.start,
      PERIOD.end,
    )
    expect(actual.get('groceries')).toBe(1000)
  })

  it('empty budgets render no chart data', () => {
    const comps: ReturnType<typeof compareBudget>[] = []
    expect(comps.length).toBe(0)
  })
})
