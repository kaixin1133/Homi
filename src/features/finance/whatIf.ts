/**
 * Budget what-if simulation (PROJECT_CONTEXT.md Module 06 — simulate
 * different spending scenarios, compare allocation/spending outcomes).
 *
 * Rules:
 * - Simulations are pure: they never mutate budgets, expenses, bills or
 *   payments. A scenario is a list of deltas applied on top of the baseline.
 * - Reproducible: identical inputs produce identical outputs.
 * - Integer sen everywhere; scenario amounts validated as non-negative.
 * - Simulated figures are clearly typed as simulated (see ScenarioSummary),
 *   never merged into actual records.
 */
import { isBudgetCategory, type Budget, type BudgetCategory, type BudgetComparison } from './budgets'
import { compareBudget } from './budgets'

/** One adjustment applied to the baseline. */
export type ScenarioAdjustment =
  /** Change a category's planned budget to a new absolute amount. */
  | { kind: 'set_category_budget'; category: BudgetCategory; plannedSen: number }
  /** Add a projected expense (e.g. "what if we buy a new fridge"). */
  | { kind: 'projected_expense'; category: BudgetCategory; amountSen: number; label: string }
  /** Adjust expected utility cost for one utility type. */
  | { kind: 'projected_utility'; utilityType: string; amountSen: number; label: string }

export interface ScenarioInput {
  /** A stable name for the scenario, shown in comparisons. */
  name: string
  adjustments: ScenarioAdjustment[]
}

export interface ScenarioSummary {
  name: string
  isValid: boolean
  issues: { code: string; message: string }[]
  /** Simulated planned totals per category (baseline + set adjustments). */
  plannedByCategory: { category: BudgetCategory; plannedSen: number }[]
  /** Simulated actual totals per category (baseline actual + projections). */
  actualByCategory: { category: BudgetCategory; actualSen: number }[]
  totalPlannedSen: number
  totalActualSen: number
  totalRemainingSen: number
  overBudgetCategories: BudgetCategory[]
  /** Per-category comparison identical in shape to real budget comparisons. */
  comparisons: BudgetComparison[]
}

function validateAdjustment(
  adjustment: ScenarioAdjustment,
  issues: { code: string; message: string }[],
): void {
  if (adjustment.kind === 'set_category_budget') {
    if (!isBudgetCategory(adjustment.category)) {
      issues.push({ code: 'INVALID_CATEGORY', message: `Unknown budget category: ${adjustment.category}` })
    }
    if (!Number.isInteger(adjustment.plannedSen) || adjustment.plannedSen < 0) {
      issues.push({ code: 'INVALID_AMOUNT', message: `Planned amount must be a non-negative integer of sen: ${adjustment.plannedSen}` })
    }
  } else {
    const category = adjustment.kind === 'projected_expense' ? adjustment.category : `utility:${adjustment.utilityType}`
    if (!isBudgetCategory(category)) {
      issues.push({ code: 'INVALID_CATEGORY', message: `Unknown budget category: ${category}` })
    }
    if (!Number.isInteger(adjustment.amountSen) || adjustment.amountSen < 0) {
      issues.push({ code: 'INVALID_AMOUNT', message: `Projected amount must be a non-negative integer of sen: ${adjustment.amountSen}` })
    }
    if (typeof adjustment.label !== 'string' || adjustment.label.trim() === '') {
      issues.push({ code: 'INVALID_LABEL', message: 'Projected items need a label.' })
    }
  }
}

/**
 * Builds a simulated summary from the baseline budgets, baseline actual
 * spending and a scenario. Pure: nothing outside `scenario` and the supplied
 * baselines is read, and nothing is mutated.
 */
export function simulateScenario(
  scenario: ScenarioInput,
  baseline: {
    budgets: Pick<Budget, 'category' | 'plannedSen'>[]
    /** Baseline actual spending per category (from calculateActualSpending). */
    actualByCategory: Map<BudgetCategory, number>
  },
): ScenarioSummary {
  const issues: { code: string; message: string }[] = []
  for (const adjustment of scenario.adjustments) {
    validateAdjustment(adjustment, issues)
  }
  if (issues.length > 0) {
    return {
      name: scenario.name,
      isValid: false,
      issues,
      plannedByCategory: [],
      actualByCategory: [],
      totalPlannedSen: 0,
      totalActualSen: 0,
      totalRemainingSen: 0,
      overBudgetCategories: [],
      comparisons: [],
    }
  }

  // Baseline planned: budget per category; actual: supplied map.
  const planned = new Map<BudgetCategory, number>(baseline.budgets.map((b) => [b.category, b.plannedSen]))
  const actual = new Map<BudgetCategory, number>(baseline.actualByCategory)

  for (const adjustment of scenario.adjustments) {
    if (adjustment.kind === 'set_category_budget') {
      planned.set(adjustment.category, adjustment.plannedSen)
      // A newly-budgeted category also appears in the simulated plan even
      // without baseline actuals.
      if (!actual.has(adjustment.category)) actual.set(adjustment.category, 0)
    } else if (adjustment.kind === 'projected_expense') {
      actual.set(adjustment.category, (actual.get(adjustment.category) ?? 0) + adjustment.amountSen)
      if (!planned.has(adjustment.category)) planned.set(adjustment.category, 0)
    } else {
      const category = `utility:${adjustment.utilityType}` as BudgetCategory
      actual.set(category, (actual.get(category) ?? 0) + adjustment.amountSen)
      if (!planned.has(category)) planned.set(category, 0)
    }
  }

  const comparisons: BudgetComparison[] = [...planned.keys()].sort().map((category) => ({
    ...compareBudget(planned.get(category) ?? 0, actual.get(category) ?? 0),
    category,
  }))

  const totalPlannedSen = comparisons.reduce((acc, c) => acc + c.plannedSen, 0)
  const totalActualSen = comparisons.reduce((acc, c) => acc + c.actualSen, 0)
  return {
    name: scenario.name,
    isValid: true,
    issues: [],
    plannedByCategory: [...planned.keys()].sort().map((category) => ({ category, plannedSen: planned.get(category) ?? 0 })),
    actualByCategory: [...actual.keys()].sort().map((category) => ({ category, actualSen: actual.get(category) ?? 0 })),
    totalPlannedSen,
    totalActualSen,
    totalRemainingSen: totalPlannedSen - totalActualSen,
    overBudgetCategories: comparisons.filter((c) => c.status === 'over_budget').map((c) => c.category),
    comparisons,
  }
}
