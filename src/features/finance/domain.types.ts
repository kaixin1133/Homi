/**
 * Finance domain type re-exports (keeps service imports shallow and keeps
 * the Finance Database typing extension independent of deep module paths).
 */
export type { ExpenseCategory } from './expenses'
export type { BudgetCategory } from './budgets'
export type { UtilityType } from './utilityBills'
