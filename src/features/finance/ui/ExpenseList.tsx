import { formatMYR } from '../../../utils/currency'
import { Card } from '../../../components/ui/Card'
import { StatusIndicator } from '../../../components/ui/StatusIndicator'
import type { Expense } from '../expenses'
import { CATEGORY_LABELS, STATUS_LABELS, STATUS_TONES, formatExpenseDate, formatDueLabel } from './display'

export interface ExpenseListProps {
  expenses: Expense[]
  /** userId → display name map; falls back to the userId. */
  memberNames: Record<string, string>
  onSelect: (expense: Expense) => void
}

/**
 * Expense list (PROJECT_CONTEXT.md Module 03): description, category,
 * amount, payer, date and settlement status per row.
 */
export function ExpenseList({ expenses, memberNames, onSelect }: ExpenseListProps) {
  const nameOf = (userId: string) => memberNames[userId] ?? userId
  return (
    <ul className="space-y-3" aria-label="Expenses">
      {expenses.map((expense) => {
        const dueLabel = formatDueLabel(expense.dueDate)
        const overdue = expense.status !== 'settled' && dueLabel?.startsWith('Overdue')
        return (
          <li key={expense.id}>
            <Card className="transition-shadow hover:shadow-md">
              <button
                type="button"
                onClick={() => onSelect(expense)}
                className="flex w-full flex-col gap-2 text-left"
                aria-label={`View expense ${expense.description}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{expense.description}</p>
                    <p className="mt-0.5 text-xs text-forest/60">
                      {CATEGORY_LABELS[expense.category]} · Paid by {expense.paidByUserId ? nameOf(expense.paidByUserId) : 'Not recorded'} ·{' '}
                      {formatExpenseDate(expense.expenseDate)}
                    </p>
                  </div>
                  <p className="shrink-0 text-sm font-bold">{formatMYR(expense.totalSen)}</p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusIndicator tone={STATUS_TONES[expense.status]}>{STATUS_LABELS[expense.status]}</StatusIndicator>
                  {dueLabel && (
                    <span className={`text-xs ${overdue ? 'font-semibold text-red-700' : 'text-forest/60'}`}>
                      {dueLabel}
                    </span>
                  )}
                </div>
              </button>
            </Card>
          </li>
        )
      })}
    </ul>
  )
}
