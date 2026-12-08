import { useMemo, useState } from 'react'
import {
  Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import { Button } from '../../../components/ui/Button'
import { Card } from '../../../components/ui/Card'
import { EmptyState } from '../../../components/ui/Feedback'
import { TextInput } from '../../../components/ui/Input'
import { formatMYR } from '../../../utils/currency'
import { chartColour } from './chartPalette'
import {
  categoryBreakdown,
  generateInsights,
  householdSummary,
  memberResponsibility,
  monthLabel,
  monthlyTrend,
  paymentAnalytics,
  paymentCompletionRate,
  prepareRecords,
  type AnalyticsDateRange,
  type AnalyticsObligation,
  type AnalyticsPayment,
  type CategorySlice,
  type Insight,
  type MonthlyPoint,
  recordCompletionRate,
} from '../analytics'
import { resolveRange, type QuickRangeKey } from './analyticsHelpers'
import type { BudgetCategory } from '../budgets'


export interface AnalyticsViewProps {
  obligations: AnalyticsObligation[]
  payments: AnalyticsPayment[]
  budgets: { category: string; plannedSen: number }[]
  budgetActualByCategory: Map<string, number>
  overlappingBudgetCategories?: string[]
  memberNames: Record<string, string>
  /** Display label for a budget category key. */
  categoryLabel: (category: string) => string
  today: AnalyticsDateRange
}

interface RangeSelection {
  quick: QuickRangeKey
  custom: AnalyticsDateRange
}

/** Accessible textual summary for a chart (colour is never the only channel). */
function ChartSummary({ points }: { points: MonthlyPoint[] }) {
  const active = points.filter((p) => p.obligationsSen > 0 || p.paymentsSen > 0)
  if (active.length === 0) return <p className="text-xs text-forest/60">No activity in this period.</p>
  return (
    <ul className="mt-3 space-y-1 text-xs text-forest/70">
      {active.map((point) => (
        <li key={point.month}>
          {monthLabel(point.month)}: obligations {formatMYR(point.obligationsSen)}, payments recorded {formatMYR(point.paymentsSen)}
        </li>
      ))}
    </ul>
  )
}

function sliceSummary(slices: CategorySlice[]): string {
  if (slices.length === 0) return 'No obligations in this period.'
  const total = slices.reduce((acc, s) => acc + s.totalSen, 0)
  return slices.map((s) => `${s.label}: ${formatMYR(s.totalSen)} (${s.percent}%)`).join('; ') + `. Total ${formatMYR(total)}.`
}

/**
 * Finance Analytics view (Module 17): summary cards, monthly trend,
 * category breakdown, payment activity, budget performance, member summary
 * and rule-based insights — all reacting to one shared date range.
 */
export function AnalyticsView({ obligations, payments, budgets, budgetActualByCategory, overlappingBudgetCategories = [], memberNames, categoryLabel, today }: AnalyticsViewProps) {
  const [selection, setSelection] = useState<RangeSelection>({ quick: 'this_month', custom: { start: today.start, end: today.end } })
  const resolved = resolveRange(selection, today.start)

  const data = useMemo(() => {
    const prepared = prepareRecords(obligations, payments, resolved.range)
    const summary = householdSummary(prepared.obligations, prepared.payments)
    const trend = monthlyTrend(prepared.obligations, prepared.payments)
    const slices = categoryBreakdown(prepared.obligations)
    const payAnalytics = paymentAnalytics(prepared.payments)
    // Budget analytics reuse F5 comparison semantics via compareBudgets-compatible inputs.
    const budgetComparisons = budgets.map((budget) => ({
      category: budget.category as BudgetCategory,
      plannedSen: budget.plannedSen,
      actualSen: budgetActualByCategory.get(budget.category) ?? 0,
    }))
    const members = memberResponsibility(prepared.obligations, prepared.payments)
    const rate = paymentCompletionRate(summary)
    const insights = generateInsights({
      current: summary,
      previous: null,
      currentTrend: trend,
      categories: slices,
      budgets: budgetComparisons.map((b) => ({
        ...b,
        remainingSen: b.plannedSen - b.actualSen,
        percentConsumed: b.plannedSen === 0 ? 0 : Math.round((b.actualSen / b.plannedSen) * 100),
        overSen: Math.max(0, b.actualSen - b.plannedSen),
        underSen: Math.max(0, b.plannedSen - b.actualSen),
        status: b.actualSen === 0 ? 'unused' as const : b.actualSen > b.plannedSen ? 'over_budget' as const : b.actualSen === b.plannedSen ? 'fully_used' as const : 'partially_used' as const,
      })),
    })
    return { prepared, summary, trend, slices, payAnalytics, budgetComparisons, members, rate, insights }
  }, [obligations, payments, resolved.range, budgets, budgetActualByCategory])

  const { summary, trend, slices, payAnalytics, budgetComparisons, members, insights } = data
  const monetaryRate =
    summary.totalObligationSen === 0
      ? 0
      : Math.min(100, Math.round((summary.totalPaymentSen / summary.totalObligationSen) * 100))
  // Record completion: share of obligation RECORDS fully settled — a count
  // metric, deliberately separate from the monetary rate above.
  const recordRate = recordCompletionRate(summary.settledCount, summary.obligationCount)
  const emptyPeriod = summary.obligationCount === 0 && summary.paymentCount === 0

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Analytics period">
        <select
          aria-label="Date range"
          className="min-h-touch rounded-control border border-forest/25 bg-white px-3 text-sm"
          value={selection.quick}
          onChange={(e) => setSelection((prev) => ({ ...prev, quick: e.target.value as QuickRangeKey }))}
        >
          <option value="this_month">This month</option>
          <option value="last_month">Last month</option>
          <option value="last_3_months">Last three months</option>
          <option value="this_year">This year</option>
          <option value="custom">Custom range</option>
        </select>
        {selection.quick === 'custom' && (
          <div className="flex flex-wrap items-end gap-2">
            <TextInput
              label="From"
              type="date"
              value={selection.custom.start}
              onChange={(e) => setSelection((prev) => ({ ...prev, custom: { ...prev.custom, start: e.target.value } }))}
              className="w-40"
            />
            <TextInput
              label="To"
              type="date"
              value={selection.custom.end}
              onChange={(e) => setSelection((prev) => ({ ...prev, custom: { ...prev.custom, end: e.target.value } }))}
              className="w-40"
            />
          </div>
        )}
        <Button variant="secondary" onClick={() => setSelection({ quick: 'this_month', custom: { start: today.start, end: today.end } })}>
          Reset
        </Button>
        <p className="text-xs text-forest/60" role="status">
          Showing: {resolved.label}
          {resolved.error ? ` — ${resolved.error} (fell back to this month)` : ''}
        </p>
      </div>

      {emptyPeriod ? (
        <EmptyState
          title="Nothing here yet"
          description="There are no obligations or payments in the selected date range. Try a wider range."
        />
      ) : (
        <>
          <div className="grid grid-cols-3 gap-3">
            <Card title="Household spending">
              <p className="text-lg font-bold">{formatMYR(summary.totalObligationSen)}</p>
              <p className="mt-1 text-xs text-forest/60">{summary.obligationCount} recorded (money owed, not yet paid)</p>
            </Card>
            <Card title="Payments made">
              <p className="text-lg font-bold">{formatMYR(summary.totalPaymentSen)}</p>
              <p className="mt-1 text-xs text-forest/60">
                {`Monetary completion ${monetaryRate}% · Record completion ${recordRate}%`}
              </p>
            </Card>
            <Card title="Still to settle">
              <p className="text-lg font-bold">{formatMYR(summary.outstandingSen)}</p>
              <p className="mt-1 text-xs text-forest/60">{summary.unsettledCount} unsettled · {summary.settledCount} settled</p>
            </Card>

          </div>

          {insights.length > 0 && (
            <Card title="Insights from your data">
              <ul className="list-disc space-y-1.5 pl-5 text-sm" aria-label="Rule-based insights">
                {insights.map((insight: Insight, index) => (
                  <li key={index}>{insight.message}</li>
                ))}
              </ul>
            </Card>
          )}

          <Card title="Your monthly overview">
            <div className="h-56 w-full" role="img" aria-label={`Monthly obligations and payments chart. ${trend.map((p) => `${monthLabel(p.month)}: ${formatMYR(p.obligationsSen)} owed, ${formatMYR(p.paymentsSen)} paid`).join('; ')}`}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trend.map((point) => ({ ...point, label: monthLabel(point.month) }))} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E3EBD9" />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                  <YAxis tickFormatter={(value: number) => `RM${(value / 100).toFixed(0)}`} tick={{ fontSize: 11 }} width={56} />
                  <Tooltip formatter={(value) => formatMYR(Number(value))} />
                  <Legend />
                  <Line type="monotone" dataKey="obligationsSen" name="Obligations owed" stroke="#393631" strokeWidth={2} />
                  <Line type="monotone" dataKey="paymentsSen" name="Payments recorded" stroke="#B87961" strokeWidth={2} />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <ChartSummary points={trend} />
          </Card>

          <Card title="Where money goes">
            <div className="h-56 w-full" role="img" aria-label={`Obligations by category. ${sliceSummary(slices)}`}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={slices} layout="vertical" margin={{ top: 4, right: 12, bottom: 4, left: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#D5C6B2" />
                  <XAxis type="number" tickFormatter={(value: number) => `RM${(value / 100).toFixed(0)}`} tick={{ fontSize: 11 }} />
                  <YAxis type="category" dataKey="label" tick={{ fontSize: 11 }} width={110} />
                  <Tooltip formatter={(value) => formatMYR(Number(value))} />
                  <Bar dataKey="totalSen" name="Obligations" fill="#B87961" radius={[0, 6, 6, 0]}>
                    {slices.map((slice, index) => (
                      <Cell key={slice.category} fill={chartColour(index)} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <p className="mt-3 text-xs text-forest/70">{sliceSummary(slices)}</p>
          </Card>

          <Card title="Payments over time">
            <p className="text-xs text-forest/60">
              Payments recorded ({formatMYR(payAnalytics.totalSen)} across {payAnalytics.count} payments) — outstanding
              amounts are shown separately above and are not payments.
            </p>
            <div className="h-48 w-full" role="img" aria-label={`Payments by month: ${payAnalytics.monthly.map((m) => `${monthLabel(m.month)} ${formatMYR(m.paymentsSen)}`).join('; ') || 'none'}`}>
              {payAnalytics.monthly.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={payAnalytics.monthly.map((m) => ({ ...m, label: monthLabel(m.month) }))} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E3EBD9" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis tickFormatter={(value: number) => `RM${(value / 100).toFixed(0)}`} tick={{ fontSize: 11 }} width={56} />
                    <Tooltip formatter={(value) => formatMYR(Number(value))} />
                    <Bar dataKey="paymentsSen" name="Payments" fill="#2563EB" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <p className="text-sm text-forest/60">No payments recorded in this period.</p>
              )}
            </div>
          </Card>

          {(budgetComparisons.length > 0 || overlappingBudgetCategories.length > 0) && (
            <Card title="Budget performance">
              <p className="mb-2 text-xs text-forest/60">
                Planned versus actual spending in the categories that have a budget. Budget-scoped spending is smaller
                than total household spending whenever some categories have no budget.
              </p>
              {overlappingBudgetCategories.length > 0 && (
                <p role="status" className="mb-3 rounded-control border border-amber/50 bg-amber/10 p-3 text-sm text-forest">
                  Comparisons are hidden for categories with overlapping budget periods: {overlappingBudgetCategories.map(categoryLabel).join(', ')}. Edit those periods so each category has one active budget at a time.
                </p>
              )}
              {budgetComparisons.length === 0 && <p className="text-sm text-forest/60">No comparable budget periods yet.</p>}
              {budgetComparisons.length > 0 && <>
              <div className="h-56 w-full" role="img" aria-label={`Planned versus actual spending per budgeted category: ${budgetComparisons.map((b) => `${categoryLabel(b.category)} planned ${formatMYR(b.plannedSen)}, actual ${formatMYR(b.actualSen)}`).join('; ')}`}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={budgetComparisons.map((b) => ({ ...b, label: categoryLabel(b.category) }))}
                    margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#D5C6B2" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis tickFormatter={(value: number) => `RM${(value / 100).toFixed(0)}`} tick={{ fontSize: 11 }} width={56} />
                    <Tooltip formatter={(value) => formatMYR(Number(value))} />
                    <Legend />
                    <Bar dataKey="plannedSen" name="Planned budget" fill="#0E7490" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="actualSen" name="Actual spending" fill="#D97706" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <table className="w-full text-sm">
                <caption className="sr-only">Budget versus actual spending per category</caption>
                <thead>
                  <tr className="text-left text-xs text-forest/60">
                    <th scope="col" className="pb-2">Category</th>
                    <th scope="col" className="pb-2 text-right">Planned</th>
                    <th scope="col" className="pb-2 text-right">Actual</th>
                    <th scope="col" className="pb-2 text-right">Remaining</th>
                    <th scope="col" className="pb-2 text-right">Over</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-forest/10">
                  {budgetComparisons.map((b) => (
                    <tr key={b.category}>
                      <td className="py-2">{categoryLabel(b.category)}</td>
                      <td className="py-2 text-right">{formatMYR(b.plannedSen)}</td>
                      <td className="py-2 text-right">{formatMYR(b.actualSen)}</td>
                      <td className={`py-2 text-right ${b.plannedSen - b.actualSen < 0 ? 'font-semibold text-red-700' : ''}`}>{formatMYR(b.plannedSen - b.actualSen)}</td>
                      <td className="py-2 text-right">{b.actualSen > b.plannedSen ? formatMYR(b.actualSen - b.plannedSen) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </>}
            </Card>
          )}

          <Card title="How we each contribute">
            <ul className="space-y-2 text-sm" aria-label="Member financial summary">
              {members.map((member) => (
                <li key={member.userId} className="flex flex-wrap justify-between gap-2">
                  <span>{memberNames[member.userId] ?? member.userId}</span>
                  <span className="text-forest/60">
                    responsible {formatMYR(member.allocatedSen)} · paid {formatMYR(member.paidSen)} ·{' '}
                    {member.netSen >= 0 ? 'fully covered' : `outstanding ${formatMYR(-member.netSen)}`}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        </>
      )}
    </div>
  )
}
