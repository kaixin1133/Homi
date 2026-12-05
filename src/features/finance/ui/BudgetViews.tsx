import { Card } from '../../../components/ui/Card'
import { StatusIndicator } from '../../../components/ui/StatusIndicator'
import { formatMYR } from '../../../utils/currency'
import type { BudgetCategory, BudgetComparison } from '../budgets'

export interface BudgetCategoryListProps {
  comparisons: BudgetComparison[]
  categoryLabel: (category: BudgetCategory) => string
}

/** Category-level budget view with progress indicators (Part 5 view B). */
export function BudgetCategoryList({ comparisons, categoryLabel }: BudgetCategoryListProps) {
  return (
    <ul className="space-y-3" aria-label="Budget categories">
      {comparisons.map((comparison) => {
        // Zero-budget with spending has no meaningful percentage; the UI
        // explains via the status instead of showing Infinity.
        const percentLabel =
          comparison.plannedSen === 0
            ? comparison.actualSen === 0
              ? 'No budget set'
              : 'No budget (already spending)'
            : `${comparison.percentConsumed}% used`
        const barPercent =
          comparison.plannedSen === 0
            ? 100
            : Math.min(100, Math.round((comparison.actualSen / comparison.plannedSen) * 100))
        const tone =
          comparison.status === 'over_budget' ? 'danger'
          : comparison.status === 'fully_used' ? 'warning'
          : comparison.status === 'partially_used' ? 'info'
          : 'neutral'
        return (
          <li key={comparison.category}>
            <Card title={categoryLabel(comparison.category)}>
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <StatusIndicator tone={tone}>{percentLabel}</StatusIndicator>
                  <p className="text-sm font-bold">{formatMYR(comparison.actualSen)}</p>
                </div>
                <div
                  className="h-2 w-full overflow-hidden rounded-full bg-cream"
                  role="progressbar"
                  aria-valuenow={Math.min(100, barPercent)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`${categoryLabel(comparison.category)} budget usage`}
                >
                  <div
                    className={`h-full rounded-full transition-[width] duration-200 ${comparison.status === 'over_budget' ? 'bg-[#B87961]' : comparison.status === 'fully_used' ? 'bg-[#8A7358]' : 'bg-[#A99A88]'}`}
                    style={{ width: `${barPercent}%` }}
                  />
                </div>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-forest/70">
                  <div className="flex justify-between gap-2">
                    <dt>Planned</dt>
                    <dd>{formatMYR(comparison.plannedSen)}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt>Remaining</dt>
                    <dd className={comparison.remainingSen < 0 ? 'font-semibold text-red-700' : ''}>
                      {formatMYR(comparison.remainingSen)}
                    </dd>
                  </div>
                </dl>
                {comparison.status === 'over_budget' && (
                  <p className="text-xs font-semibold text-red-700">{`Over budget by ${formatMYR(comparison.overSen)}`}</p>
                )}
              </div>
            </Card>
          </li>
        )
      })}
    </ul>
  )
}

export interface BudgetOverviewProps {
  comparisons: BudgetComparison[]
}

/** Budget overview totals (Part 5 view A). */
export function BudgetOverview({ comparisons }: BudgetOverviewProps) {
  const totalPlanned = comparisons.reduce((acc, c) => acc + c.plannedSen, 0)
  const totalActual = comparisons.reduce((acc, c) => acc + c.actualSen, 0)
  const over = comparisons.filter((c) => c.status === 'over_budget')
  const remaining = totalPlanned - totalActual
  return (
    <div className="grid grid-cols-2 gap-3">
      <Card title="Planned spending">
        <p className="text-lg font-bold">{formatMYR(totalPlanned)}</p>
      </Card>
      <Card title="Spending so far">
        <p className="text-lg font-bold">{formatMYR(totalActual)}</p>
      </Card>
      <div className="col-span-2">
        <Card title="Money left to spend">
          <p className={`text-lg font-bold ${remaining < 0 ? 'text-red-700' : ''}`}>{formatMYR(remaining)}</p>
          {over.length > 0 && (
            <p className="mt-1 text-xs font-semibold text-red-700">
              Over budget: {over.length} categor{over.length === 1 ? 'y' : 'ies'}
            </p>
          )}
        </Card>
      </div>
    </div>
  )
}
