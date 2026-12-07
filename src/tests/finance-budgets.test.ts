import { describe, expect, it } from 'vitest'
import type { CreateBudgetInput } from '../features/finance/budgets'
import {
  budgetCategoryFor,
  calculateActualSpending,
  compareBudget,
  compareBudgets,
  isBudgetCategory,
  validateCreateBudgetInput,
  validateUpdateBudgetInput,
  type BudgetObligation,
} from '../features/finance/budgets'
import { simulateScenario } from '../features/finance/whatIf'

const obligation = (overrides: Partial<BudgetObligation> = {}): BudgetObligation => ({
  type: 'expense',
  id: 'e1',
  incurredDate: '2026-12-10',
  expenseCategory: 'groceries',
  totalSen: 5000,
  ...overrides,
})

const baseBudget = {
  category: 'groceries' as const,
  plannedSen: 10000,
}

describe('isBudgetCategory and budgetCategoryFor', () => {
  it('accepts expense categories and utility-prefixed categories', () => {
    expect(isBudgetCategory('groceries')).toBe(true)
    expect(isBudgetCategory('utility:electricity')).toBe(true)
    expect(isBudgetCategory('holiday')).toBe(false)
    expect(isBudgetCategory('utility:nuclear')).toBe(false)
  })

  it('maps expenses to their category and bills to utility:<type>', () => {
    expect(budgetCategoryFor(obligation())).toBe('groceries')
    expect(budgetCategoryFor(obligation({ type: 'utility_bill', id: 'b1', utilityType: 'electricity', expenseCategory: undefined })))
      .toBe('utility:electricity')
    expect(budgetCategoryFor(obligation({ expenseCategory: undefined }))).toBeNull()
  })
})

describe('calculateActualSpending', () => {
  it('aggregates obligations within the period by category', () => {
    const totals = calculateActualSpending(
      [
        obligation({ id: 'e1', totalSen: 5000 }),
        obligation({ id: 'e2', totalSen: 3000, incurredDate: '2026-12-20' }),
        obligation({ id: 'b1', type: 'utility_bill', utilityType: 'electricity', expenseCategory: undefined, totalSen: 24000 }),
      ],
      '2026-12-01',
      '2026-12-31',
    )
    expect(totals.get('groceries')).toBe(8000)
    expect(totals.get('utility:electricity')).toBe(24000)
  })

  it('excludes obligations outside the period and deduplicates by type+id', () => {
    const totals = calculateActualSpending(
      [
        obligation({ id: 'e-nov', incurredDate: '2026-11-30' }),
        obligation({ id: 'e-jan', incurredDate: '2027-01-01' }),
        obligation(),
        obligation({ id: 'e2', incurredDate: '2026-12-15', totalSen: 3000 }),
      ],
      '2026-12-01',
      '2026-12-31',
    )
    // Only the in-period obligations count: e1 (5000) + e2 (3000).
    expect(totals.get('groceries')).toBe(8000)
  })
})

describe('compareBudget', () => {
  it('computes remaining, percent, over and under amounts', () => {
    const result = compareBudget(10000, 4000)
    expect(result.remainingSen).toBe(6000)
    expect(result.percentConsumed).toBe(40)
    expect(result.overSen).toBe(0)
    expect(result.underSen).toBe(6000)
    expect(result.status).toBe('partially_used')
  })

  it('distinguishes unused, fully used and over-budget states', () => {
    expect(compareBudget(10000, 0).status).toBe('unused')
    expect(compareBudget(10000, 10000).status).toBe('fully_used')
    expect(compareBudget(10000, 12000).status).toBe('over_budget')
    expect(compareBudget(10000, 12000).overSen).toBe(2000)
    expect(compareBudget(10000, 12000).remainingSen).toBe(-2000)
  })

  it('handles zero-budget categories without division by zero', () => {
    const unused = compareBudget(0, 0)
    expect(unused.status).toBe('unused')
    expect(Number.isFinite(unused.percentConsumed)).toBe(true)
    const exceeded = compareBudget(0, 500)
    expect(exceeded.status).toBe('over_budget')
    expect(exceeded.overSen).toBe(500)
    expect(exceeded.percentConsumed).toBe(Number.POSITIVE_INFINITY)
  })

  it('rounds percent deterministically and rejects invalid amounts', () => {
    expect(compareBudget(3, 1).percentConsumed).toBe(33)
    expect(() => compareBudget(-1, 0)).toThrow(TypeError)
    expect(() => compareBudget(0, 1.5)).toThrow(TypeError)
  })
})

describe('compareBudgets', () => {
  it('matches budgets to actual spending by category with zero defaults', () => {
    const results = compareBudgets(
      [baseBudget, { category: 'utility:water' as const, plannedSen: 5000 }],
      new Map([['groceries', 12000]]),
    )
    expect(results.find((r) => r.category === 'groceries')?.status).toBe('over_budget')
    expect(results.find((r) => r.category === 'utility:water')?.status).toBe('unused')
  })
})

describe('validateCreateBudgetInput', () => {
  const valid: CreateBudgetInput = {
    householdId: 'h1',
    category: 'groceries',
    plannedSen: 10000,
    periodStart: '2026-12-01',
    periodEnd: '2026-12-31',
  }

  it('accepts a valid budget', () => {
    expect(validateCreateBudgetInput(valid, { existingBudgets: [] }).isValid).toBe(true)
  })

  it('rejects invalid amounts, periods, categories and households', () => {
    const check = (patch: Partial<CreateBudgetInput>, codes: string[]) => {
      const result = validateCreateBudgetInput({ ...valid, ...patch }, { existingBudgets: [] })
      expect(result.issues.map((i) => i.code)).toEqual(expect.arrayContaining(codes))
    }
    check({ plannedSen: -1 }, ['INVALID_AMOUNT'])
    check({ plannedSen: 10.5 }, ['INVALID_AMOUNT'])
    check({ plannedSen: Number.MAX_SAFE_INTEGER + 1 }, ['INVALID_AMOUNT'])
    check({ periodStart: '2026-13-01' }, ['INVALID_PERIOD'])
    check({ periodEnd: '2026-11-30' }, ['INVALID_PERIOD'])
    check({ periodStart: '2026-02-30' }, ['INVALID_PERIOD'])
    check({ category: 'holiday' as typeof valid.category }, ['INVALID_CATEGORY'])
    check({ householdId: '' }, ['INVALID_HOUSEHOLD_ID'])
    check({ note: 'x'.repeat(201) }, ['INVALID_NOTE'])
  })

  it('rejects duplicate budgets for the same overlapping category period', () => {
    const existing = [{ category: 'groceries' as const, periodStart: '2026-12-01', periodEnd: '2026-12-31' }]
    expect(validateCreateBudgetInput(valid, { existingBudgets: existing }).issues.map((i) => i.code))
      .toContain('DUPLICATE_BUDGET')
    // Non-overlapping period is fine.
    expect(
      validateCreateBudgetInput({ ...valid, periodStart: '2027-01-01', periodEnd: '2027-01-31' }, { existingBudgets: existing }).isValid,
    ).toBe(true)
    // Same period, different category is fine.
    expect(
      validateCreateBudgetInput({ ...valid, category: 'rent' as const }, { existingBudgets: existing }).isValid,
    ).toBe(true)
  })
})

describe('validateUpdateBudgetInput', () => {
  const current = { category: 'groceries' as const, periodStart: '2026-12-01', periodEnd: '2026-12-31' }

  it('accepts a planned-amount change and rejects empty patches', () => {
    expect(validateUpdateBudgetInput(current, { plannedSen: 12000 }).isValid).toBe(true)
    expect(validateUpdateBudgetInput(current, {}).issues.map((i) => i.code)).toContain('NO_FIELDS_TO_UPDATE')
  })

  it('rejects negative amounts and backwards periods', () => {
    expect(validateUpdateBudgetInput(current, { plannedSen: -5 }).issues.map((i) => i.code)).toContain('INVALID_AMOUNT')
    expect(validateUpdateBudgetInput(current, { periodStart: '2027-01-01' }).issues.map((i) => i.code)).toContain('INVALID_PERIOD')
  })
})

describe('simulateScenario', () => {
  const baseline = {
    budgets: [baseBudget, { category: 'utility:electricity' as const, plannedSen: 24000 }],
    actualByCategory: new Map([[ 'groceries' as const, 8000], ['utility:electricity' as const, 20000]]),
  }

  it('increasing a category budget changes only that category', () => {
    const result = simulateScenario(
      { name: 'More groceries', adjustments: [{ kind: 'set_category_budget', category: 'groceries', plannedSen: 15000 }] },
      baseline,
    )
    expect(result.isValid).toBe(true)
    expect(result.plannedByCategory.find((p) => p.category === 'groceries')?.plannedSen).toBe(15000)
    expect(result.plannedByCategory.find((p) => p.category === 'utility:electricity')?.plannedSen).toBe(24000)
    expect(result.totalPlannedSen).toBe(39000)
    // Baseline untouched (no over-budget groceries anymore).
    expect(result.overBudgetCategories).toEqual([])
  })

  it('decreasing a category budget can produce over-budget states', () => {
    const result = simulateScenario(
      { name: 'Tight month', adjustments: [{ kind: 'set_category_budget', category: 'groceries', plannedSen: 5000 }] },
      baseline,
    )
    expect(result.overBudgetCategories).toContain('groceries')
  })

  it('adds projected expenses as simulated actual spending', () => {
    const result = simulateScenario(
      { name: 'New fridge', adjustments: [{ kind: 'projected_expense', category: 'household_supplies', amountSen: 80000, label: 'Fridge' }] },
      baseline,
    )
    expect(result.actualByCategory.find((a) => a.category === 'household_supplies')?.actualSen).toBe(80000)
    expect(result.overBudgetCategories).toContain('household_supplies')
    expect(result.totalActualSen).toBe(8000 + 20000 + 80000)
  })

  it('adjusts projected utility costs', () => {
    const result = simulateScenario(
      { name: 'Hot month', adjustments: [{ kind: 'projected_utility', utilityType: 'electricity', amountSen: 6000, label: 'Aircon' }] },
      baseline,
    )
    expect(result.actualByCategory.find((a) => a.category === 'utility:electricity')?.actualSen).toBe(26000)
    expect(result.overBudgetCategories).toContain('utility:electricity')
  })

  it('is reproducible and never mutates the baseline', () => {
    const budgets = baseline.budgets.map((b) => ({ ...b }))
    const actual = new Map(baseline.actualByCategory)
    const scenario = { name: 'Repeat', adjustments: [{ kind: 'set_category_budget' as const, category: 'groceries' as const, plannedSen: 9000 }] }
    const first = simulateScenario(scenario, { budgets, actualByCategory: actual })
    const second = simulateScenario(scenario, { budgets, actualByCategory: actual })
    expect(second).toEqual(first)
    expect(budgets).toEqual(baseline.budgets)
    expect(actual).toEqual(baseline.actualByCategory)
  })

  it('rejects invalid scenario inputs', () => {
    const result = simulateScenario(
      { name: 'Bad', adjustments: [{ kind: 'set_category_budget', category: 'holiday' as never, plannedSen: -5 }] },
      baseline,
    )
    expect(result.isValid).toBe(false)
    expect(result.issues.length).toBeGreaterThan(0)
    expect(result.comparisons).toEqual([])
  })
})
