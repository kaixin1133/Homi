/**
 * Budget Simulator domain model (PROJECT_CONTEXT.md Module 06).
 * Pure types, validation and calculations: no Supabase, React or auth.
 * All monetary values are integer sen; dates are "YYYY-MM-DD" (MYT display).
 *
 * Actual spending rule (documented decision — PROJECT_CONTEXT.md does not
 * define one): actual spending per category is the sum of F2 expense totals
 * and F3 utility-bill totals whose expenseDate / issueDate falls within the
 * budget period. Payment records are settlements of existing obligations and
 * are NEVER counted as spending. Each obligation is counted once, matched by
 * type + id, so no obligation is double counted.
 */
import { isValidDateOnly } from './expenses'
import { EXPENSE_CATEGORIES, isExpenseCategory, type ExpenseCategory } from './expenses'
import { UTILITY_TYPES, type UtilityType } from './utilityBills'

export const EXPENSE_CATEGORY_LIST = EXPENSE_CATEGORIES

export type BudgetCategory = ExpenseCategory | `utility:${UtilityType}`

export function isBudgetCategory(value: string): value is BudgetCategory {
  if (isExpenseCategory(value)) return true
  if (value.startsWith('utility:')) {
    return (UTILITY_TYPES as readonly string[]).includes(value.slice('utility:'.length))
  }
  return false
}

export type BudgetStatus = 'unused' | 'partially_used' | 'fully_used' | 'over_budget'

export interface Budget {
  id: string
  householdId: string
  category: BudgetCategory
  plannedSen: number
  periodStart: string
  periodEnd: string
  note: string | null
  createdAt: string
  updatedAt: string
}

export interface CreateBudgetInput {
  householdId: string
  category: BudgetCategory
  plannedSen: number
  periodStart: string
  periodEnd: string
  note?: string | null
}

export type UpdateBudgetInput = Partial<Omit<CreateBudgetInput, 'householdId'>>

export type BudgetIssueCode =
  | 'INVALID_HOUSEHOLD_ID'
  | 'INVALID_CATEGORY'
  | 'INVALID_AMOUNT'
  | 'INVALID_PERIOD'
  | 'INVALID_NOTE'
  | 'DUPLICATE_BUDGET'
  | 'NO_FIELDS_TO_UPDATE'
  | 'INVALID_SCENARIO'

export interface BudgetValidationIssue {
  code: BudgetIssueCode
  field?: string
  message: string
}

export interface BudgetValidationResult {
  isValid: boolean
  issues: BudgetValidationIssue[]
}

const NOTE_MAX_LENGTH = 200

function validateBudgetFields(
  issues: BudgetValidationIssue[],
  input: {
    householdId: string
    category: BudgetCategory
    plannedSen: number
    periodStart: string
    periodEnd: string
    note?: string | null
  },
): void {
  if (typeof input.householdId !== 'string' || input.householdId === '') {
    issues.push({ code: 'INVALID_HOUSEHOLD_ID', field: 'householdId', message: 'A household id is required.' })
  }
  if (!isBudgetCategory(input.category)) {
    issues.push({ code: 'INVALID_CATEGORY', field: 'category', message: `Unknown budget category: ${input.category}` })
  }
  // Negative planned budgets are not supported by the specification.
  if (!Number.isInteger(input.plannedSen) || input.plannedSen < 0 || input.plannedSen > Number.MAX_SAFE_INTEGER) {
    issues.push({
      code: 'INVALID_AMOUNT',
      field: 'plannedSen',
      message: `Planned amount must be a non-negative integer of sen, received: ${input.plannedSen}`,
    })
  }
  if (!isValidDateOnly(input.periodStart) || !isValidDateOnly(input.periodEnd)) {
    issues.push({ code: 'INVALID_PERIOD', field: 'periodStart', message: 'Budget period must be two valid YYYY-MM-DD dates.' })
  } else if (input.periodEnd < input.periodStart) {
    issues.push({ code: 'INVALID_PERIOD', field: 'periodEnd', message: 'The budget period cannot end before it starts.' })
  }
  if (input.note != null && (typeof input.note !== 'string' || input.note.length > NOTE_MAX_LENGTH)) {
    issues.push({ code: 'INVALID_NOTE', field: 'note', message: `Note must be at most ${NOTE_MAX_LENGTH} characters.` })
  }
}

/** Pure validation for creating a budget. Never throws. */
export function validateCreateBudgetInput(
  input: CreateBudgetInput,
  context: { existingBudgets: Pick<Budget, 'category' | 'periodStart' | 'periodEnd'>[] },
): BudgetValidationResult {
  const issues: BudgetValidationIssue[] = []
  validateBudgetFields(issues, input)
  // Duplicate rule (documented decision): one budget per category per
  // overlapping period — overlapping budgets for the same category would
  // make "actual vs planned" ambiguous.
  const overlaps = context.existingBudgets.some(
    (b) =>
      b.category === input.category &&
      isValidDateOnly(b.periodStart) &&
      isValidDateOnly(b.periodEnd) &&
      input.periodStart <= b.periodEnd &&
      b.periodStart <= input.periodEnd,
  )
  if (overlaps) {
    issues.push({
      code: 'DUPLICATE_BUDGET',
      field: 'category',
      message: 'A budget for this category already overlaps this period.',
    })
  }
  return { isValid: issues.length === 0, issues }
}

/** Pure validation for a budget update. Never throws; rejects empty patches. */
export function validateUpdateBudgetInput(
  current: Pick<Budget, 'category' | 'periodStart' | 'periodEnd'> & { id?: string },
  patch: UpdateBudgetInput,
  context: { existingBudgets?: (Pick<Budget, 'category' | 'periodStart' | 'periodEnd'> & { id?: string })[] } = {},
): BudgetValidationResult {
  const issues: BudgetValidationIssue[] = []
  const definedKeys = (Object.keys(patch) as (keyof UpdateBudgetInput)[]).filter(
    (key) => patch[key] !== undefined,
  )
  if (definedKeys.length === 0) {
    issues.push({ code: 'NO_FIELDS_TO_UPDATE', message: 'The update contains no fields.' })
    return { isValid: false, issues }
  }
  const merged = {
    householdId: 'checked-at-creation',
    category: patch.category ?? current.category,
    plannedSen: patch.plannedSen ?? 0,
    periodStart: patch.periodStart ?? current.periodStart,
    periodEnd: patch.periodEnd ?? current.periodEnd,
    note: patch.note,
  }
  validateBudgetFields(issues, { ...merged, plannedSen: patch.plannedSen ?? 0 })
  // For a patch we only check fields actually present; period end-before-start
  // uses the merged dates.
  const filtered = issues.filter((issue) => {
    if (patch.plannedSen === undefined && issue.field === 'plannedSen') return false
    if (patch.category === undefined && issue.field === 'category') return false
    if (patch.note === undefined && issue.field === 'note') return false
    return true
  })
  if (isValidDateOnly(merged.periodStart) && isValidDateOnly(merged.periodEnd) && merged.periodEnd >= merged.periodStart) {
    const overlaps = (context.existingBudgets ?? []).some(
      (budget) =>
        budget.id !== current.id &&
        budget.category === merged.category &&
        isValidDateOnly(budget.periodStart) &&
        isValidDateOnly(budget.periodEnd) &&
        merged.periodStart <= budget.periodEnd &&
        budget.periodStart <= merged.periodEnd,
    )
    if (overlaps) {
      filtered.push({
        code: 'DUPLICATE_BUDGET',
        field: 'category',
        message: 'A budget for this category already overlaps this period.',
      })
    }
  }
  return { isValid: filtered.length === 0, issues: filtered }
}

/** A financial obligation reduced to what budget aggregation needs. */
export interface BudgetObligation {
  type: 'expense' | 'utility_bill'
  id: string
  /** Expense date or issue date — the date the obligation was incurred. */
  incurredDate: string
  /** Expense category, or the utility type for bills. */
  expenseCategory?: ExpenseCategory
  utilityType?: UtilityType
  totalSen: number
}

/**
 * Maps an obligation to its budget category. Expenses use their expense
 * category; utility bills are tracked per utility type (utility:electricity,
 * utility:water, …) or grouped under 'utilities' for the generic expense
 * category of the same name.
 */
export function budgetCategoryFor(obligation: BudgetObligation): BudgetCategory | null {
  if (obligation.type === 'expense') return obligation.expenseCategory ?? null
  return `utility:${obligation.utilityType ?? 'other'}`
}

/**
 * Actual spending per budget category within a period. Deduplicated by
 * type+id; an obligation is included when its incurred date falls within
 * [periodStart, periodEnd] inclusive. No payment records involved.
 */
export function calculateActualSpending(
  obligations: BudgetObligation[],
  periodStart: string,
  periodEnd: string,
): Map<BudgetCategory, number> {
  const totals = new Map<BudgetCategory, number>()
  const seen = new Set<string>()
  for (const obligation of obligations) {
    const key = `${obligation.type}:${obligation.id}`
    if (seen.has(key)) continue // deduplicate: never count an obligation twice
    seen.add(key)
    if (
      !isValidDateOnly(obligation.incurredDate) ||
      obligation.incurredDate < periodStart ||
      obligation.incurredDate > periodEnd
    ) {
      continue
    }
    const category = budgetCategoryFor(obligation)
    if (!category) continue
    totals.set(category, (totals.get(category) ?? 0) + obligation.totalSen)
  }
  return totals
}

export interface BudgetComparison {
  category: BudgetCategory
  plannedSen: number
  actualSen: number
  /** planned − actual; negative when over budget. */
  remainingSen: number
  /** 0–100+ integer percent; safe division. */
  percentConsumed: number
  overSen: number
  underSen: number
  status: BudgetStatus
}

/**
 * Compares one budget against actual spending. Zero-budget rule: a planned
 * amount of 0 with any actual spending reads as over_budget (100%+ shown as
 * a capped 999 indicator would be misleading — we report percentConsumed as
 * the exact integer only when planned > 0, otherwise null-like sentinel of
 * -1 is avoided by using the over/under fields for explanation).
 */
export function compareBudget(plannedSen: number, actualSen: number): BudgetComparison {
  if (!Number.isInteger(plannedSen) || plannedSen < 0 || !Number.isInteger(actualSen) || actualSen < 0) {
    throw new TypeError(`Budget amounts must be non-negative integers of sen, received: ${plannedSen}, ${actualSen}`)
  }
  const remainingSen = plannedSen - actualSen
  let percentConsumed: number
  if (plannedSen === 0) {
    // Zero budget: undefined percentage; signal via sentinel of exact math.
    percentConsumed = actualSen === 0 ? 0 : Number.POSITIVE_INFINITY
  } else {
    percentConsumed = Math.round((actualSen / plannedSen) * 100)
  }
  let status: BudgetStatus
  if (actualSen === 0) status = 'unused'
  else if (actualSen > plannedSen) status = 'over_budget'
  else if (actualSen === plannedSen) status = 'fully_used'
  else status = 'partially_used'
  return {
    category: 'other', // assigned by caller; placeholder for the pure math form
    plannedSen,
    actualSen,
    remainingSen,
    percentConsumed,
    overSen: Math.max(0, actualSen - plannedSen),
    underSen: Math.max(0, plannedSen - actualSen),
    status,
  }
}

/** Convenience: compare a list of budgets against actual spending. */
export function compareBudgets(
  budgets: Pick<Budget, 'category' | 'plannedSen'>[],
  actual: Map<BudgetCategory, number>,
): BudgetComparison[] {
  return budgets.map((budget) => ({
    ...compareBudget(budget.plannedSen, actual.get(budget.category) ?? 0),
    category: budget.category,
  }))
}
