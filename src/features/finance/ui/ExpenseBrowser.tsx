/**
 * Interactive Expenses browser (UX refinement section 2).
 * Category cards first (information before input), then search + filters +
 * sorting over actual records, then the record list. Uses the existing MUJI
 * ExpenseList for rendering — no business logic duplicated.
 */
import { useMemo, useState } from 'react'
import { Button } from '../../../components/ui/Button'
import { Card } from '../../../components/ui/Card'
import { EmptyState } from '../../../components/ui/Feedback'
import { MujiProgress, MujiSectionIntro, MujiStatCard } from './mujiControls'
import { PieChart, Pie, Cell, Tooltip, Legend, ResponsiveContainer } from 'recharts'
import { ExpenseList } from './ExpenseList'
import { applyListControls, byNumberField, byStringField, type SortDirection } from '../listControls'
import {
  deriveExpenseStatus,
  HOUSEHOLD_PURCHASE_CATEGORIES,
  type Expense,
  type ExpenseStatus,
} from '../expenses'
import { formatMYR } from '../../../utils/currency'
import { chartColour } from './chartPalette'

export interface ExpenseBrowserProps {
  expenses: Expense[]
  memberNames: Record<string, string>
  paidByExpense: Map<string, number>
  onSelect: (expense: Expense) => void
  onAdd: () => void
  /** Planned budget for the expense categories covered by this browser.
   * When absent or zero, the overview shows "No budget set". */
  budgetPlannedSen?: number
}

type SortKey = 'date' | 'amount' | 'category'

const SORT_OPTIONS: { key: SortKey; label: string }[] = [
  { key: 'date', label: 'Date' },
  { key: 'amount', label: 'Amount' },
  { key: 'category', label: 'Category' },
]

/** Everyday household-purchase categories only (utility categories excluded). */
const EXPENSE_FILTER_CATEGORIES = HOUSEHOLD_PURCHASE_CATEGORIES


function categoryLabel(category: string): string {
  return category.replace(/_/g, ' ').charAt(0).toUpperCase() + category.replace(/_/g, ' ').slice(1)
}

export function ExpenseBrowser({ expenses, memberNames, paidByExpense, onSelect, onAdd, budgetPlannedSen = 0 }: ExpenseBrowserProps) {
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState<string>('all')
  const [memberFilter, setMemberFilter] = useState<string>('all')
  const [statusFilter, setStatusFilter] = useState<'all' | 'outstanding' | 'settled'>('all')
  const [sortKey, setSortKey] = useState<SortKey>('date')
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc')
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null)

  // Filtering pipeline first: the overview card, category chart and budget
  // progress all derive from the FILTERED records (task section 5 — filters
  // update both chart and progress).
  const filtered = useMemo(() => {
    return applyListControls(expenses, {
      search,
      searchFields: (record) => [record.description, record.category],
      filters: [
        (record) => (categoryFilter === 'all' ? true : record.category === categoryFilter),
        (record) => (memberFilter === 'all' ? true : record.paidByUserId === memberFilter),
        (record) => {
          if (statusFilter === 'all') return true
          const paid = paidByExpense.get(record.id) ?? 0
          const settled = record.status === 'settled' || paid >= record.totalSen
          return statusFilter === 'settled' ? settled : !settled
        },
        (record) => (selectedCategory ? record.category === selectedCategory : true),
      ],
      sort: {
        compare:
          sortKey === 'date'
            ? byStringField((r) => r.expenseDate)
            : sortKey === 'amount'
              ? byNumberField((r) => r.totalSen)
              : byStringField((r) => r.category),
        direction: sortDirection,
      },
    })
  }, [expenses, search, categoryFilter, memberFilter, statusFilter, selectedCategory, sortKey, sortDirection, paidByExpense])

  // Category spending visualisation (information first) — from filtered records.
  const categoryTotals = useMemo(() => {
    const totals = new Map<string, number>()
    for (const expense of filtered) {
      totals.set(expense.category, (totals.get(expense.category) ?? 0) + expense.totalSen)
    }
    const grandTotal = [...totals.values()].reduce((acc, v) => acc + v, 0)
    return [...totals.keys()].sort().map((category) => {
      const totalSen = totals.get(category) ?? 0
      return {
        category,
        totalSen,
        // Integer percent of the total expense amount; 0 when the total is 0
        // (safe division — no NaN/Infinity).
        percent: grandTotal === 0 ? 0 : Math.round((totalSen / grandTotal) * 100),
      }
    })
  }, [filtered])
  const monthTotal = categoryTotals.reduce((acc, c) => acc + c.totalSen, 0)

  const memberOptions = useMemo(() => [...new Set(expenses.flatMap((e) => e.paidByUserId ? [e.paidByUserId] : []))], [expenses])

  // Budget progress (task section 1B): actual spending in THIS browser's
  // expense categories vs the applicable planned budget. Zero-safe; over-
  // budget spending renders >100% with a red tone. Integer sen throughout.
  const budgetProgress = useMemo(() => {
    const hasBudget = budgetPlannedSen > 0
    const remaining = budgetPlannedSen - monthTotal
    const percent = budgetPlannedSen === 0 ? 0 : Math.round((monthTotal / budgetPlannedSen) * 100)
    const tone: 'ok' | 'warn' | 'over' = remaining < 0 ? 'over' : percent >= 80 ? 'warn' : 'ok'
    return { hasBudget, remaining, percent, tone }
  }, [budgetPlannedSen, monthTotal])

  // Payment-status summary (payment-status visibility task): derived from
  // ACTUAL linked expense payments via deriveExpenseStatus — a payment
  // record alone never marks an expense settled. Paid amounts clamp to the
  // expense total so overpayment cannot inflate settled money. Zero-total
  // expenses settle immediately. Integer sen; empty/filtered-safe.
  const paymentStatusSummary = useMemo(() => {
    const summary: Record<ExpenseStatus, { count: number; totalSen: number }> = {
      settled: { count: 0, totalSen: 0 },
      partially_settled: { count: 0, totalSen: 0 },
      pending: { count: 0, totalSen: 0 },
    }
    for (const expense of filtered) {
      const paidRaw = paidByExpense.get(expense.id) ?? 0
      const paid = Math.min(paidRaw, expense.totalSen)
      const status = deriveExpenseStatus({ status: 'pending', totalSen: expense.totalSen }, paid)
      summary[status].count += 1
      summary[status].totalSen += expense.totalSen
    }
    return summary
  }, [filtered, paidByExpense])

  return (
    <div className="space-y-4">
      <MujiSectionIntro
        title="Everyday household spending"
        subtitle="Groceries, supplies, cleaning and other shared purchases. Recurring bills live in Utility Bills."
      />

      {/* Unified Expenses overview card (task section 1): summary,
          budget progress, then the category distribution donut. */}
      <Card title="Expenses overview">
        {/* A. Summary */}
        <div className="grid grid-cols-2 gap-3">
          <MujiStatCard label="Total expenses" value={formatMYR(monthTotal)} hint={`${expenses.length} recorded`} />
          {budgetProgress.hasBudget ? (
            <>
              <MujiStatCard
                label="Budget used"
                value={`${budgetProgress.percent}%`}
                hint={`of ${formatMYR(budgetPlannedSen)}`}
                tone={budgetProgress.tone === 'over' ? 'over' : budgetProgress.tone === 'warn' ? 'warn' : 'good'}
              />
              <div className="col-span-2">
                <MujiStatCard
                  label="Remaining budget"
                  value={formatMYR(budgetProgress.remaining)}
                  tone={budgetProgress.remaining < 0 ? 'over' : 'default'}
                  hint={budgetProgress.remaining < 0 ? 'Over budget' : undefined}
                />
                {budgetProgress.remaining < 0 && (
                  <p role="status" className="mt-2 text-sm font-semibold text-[#B87961]">
                    Over budget by {formatMYR(-budgetProgress.remaining)}
                  </p>
                )}
              </div>
            </>
          ) : (
            <MujiStatCard label="Remaining budget" value="No budget set" hint="Create a budget to track progress" />
          )}
        </div>

        {/* B. Budget progress bar — only when an applicable budget exists */}
        {budgetProgress.hasBudget && (
          <div className="mt-4">
            <div className="mb-1.5 flex items-center justify-between text-xs text-forest/60">
              <span>Actual spending {formatMYR(monthTotal)}</span>
              <span>Planned budget {formatMYR(budgetPlannedSen)}</span>
            </div>
            <MujiProgress
              label="Budget consumption"
              percent={budgetProgress.percent}
              tone={budgetProgress.tone}
              detail={`${formatMYR(monthTotal)} of ${formatMYR(budgetPlannedSen)}${budgetProgress.remaining < 0 ? ` — over budget by ${formatMYR(-budgetProgress.remaining)}` : ''}`}
            />
          </div>
        )}

        {/* C. Payment-status summary (green settled / amber partial / red unpaid) */}
        <div className="mt-4">
          <p className="mb-2 text-sm font-medium text-forest">Payment status</p>
          {filtered.length === 0 ? (
            <p className="text-sm text-forest/60">No expenses in the current view.</p>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3 rounded-control border border-[#7C8A6E]/40 bg-[#EAE9DC] px-3 py-2">
                <span className="text-sm font-medium text-[#5C6B50]">Fully settled</span>
                <span className="text-right text-sm">
                  <span className="font-bold text-[#5C6B50]">{formatMYR(paymentStatusSummary.settled.totalSen)}</span>
                  <span className="block text-xs text-forest/60">
                    {paymentStatusSummary.settled.count} of {filtered.length} expenses
                  </span>
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 rounded-control border border-[#8A7358]/40 bg-[#EFE7D8] px-3 py-2">
                <span className="text-sm font-medium text-[#8A7358]">Partially paid</span>
                <span className="text-right text-sm">
                  <span className="font-bold text-[#8A7358]">{formatMYR(paymentStatusSummary.partially_settled.totalSen)}</span>
                  <span className="block text-xs text-forest/60">
                    {paymentStatusSummary.partially_settled.count}{' '}
                    {paymentStatusSummary.partially_settled.count === 1 ? 'expense' : 'expenses'}
                  </span>
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 rounded-control border border-[#B87961]/40 bg-[#F3E4DC] px-3 py-2">
                <span className="text-sm font-medium text-[#B87961]">Unpaid</span>
                <span className="text-right text-sm">
                  <span className="font-bold text-[#B87961]">{formatMYR(paymentStatusSummary.pending.totalSen)}</span>
                  <span className="block text-xs text-forest/60">
                    {paymentStatusSummary.pending.count}{' '}
                    {paymentStatusSummary.pending.count === 1 ? 'expense' : 'expenses'}
                  </span>
                </span>
              </div>
            </div>
          )}
        </div>

        {/* D. Category distribution donut (existing chart, kept as-is) */}
        <div className="mt-4">
          <p className="mb-2 text-sm font-medium text-forest">Category distribution</p>
          {categoryTotals.length === 0 ? (
            <p className="text-sm text-forest/60">
              Nothing here yet — add an expense to see its category distribution.
            </p>
          ) : (
            <>
              <div
                className="h-48 w-full"
                role="img"
                aria-label={`Expenses by category: ${categoryTotals
                  .map((c) => `${c.category.replace(/_/g, ' ')} ${formatMYR(c.totalSen)} (${c.percent}%)`)
                  .join('; ')}`}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={categoryTotals} dataKey="totalSen" nameKey="category" innerRadius="50%" outerRadius="80%">
                      {categoryTotals.map((slice, index) => (
                        <Cell key={slice.category} fill={chartColour(index)} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(value, name) => [formatMYR(Number(value)), categoryLabel(String(name))]} />
                    <Legend />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {categoryTotals.map(({ category }) => (
                  <button
                    key={category}
                    type="button"
                    aria-pressed={selectedCategory === category}
                    onClick={() => setSelectedCategory((prev) => (prev === category ? null : category))}
                    className={`min-h-touch rounded-control border px-3 text-xs transition-colors ${
                      selectedCategory === category
                        ? 'border-[#B87961] bg-[#B87961]/10 font-semibold text-[#B87961]'
                        : 'border-[#A99A88]/40 bg-[#E9E1D4] text-forest hover:bg-[#D5C6B2]/40'
                    }`}
                  >
                    Focus {categoryLabel(category)}
                  </button>
                ))}
                {selectedCategory && (
                  <p className="w-full text-xs text-forest/60" role="status">
                    Showing only {selectedCategory.replace(/_/g, ' ')} expenses. Tap the chip again to clear.
                  </p>
                )}
              </div>
              <p className="mt-3 text-xs text-forest/70">
                {categoryTotals.map((c) => `${categoryLabel(c.category)}: ${formatMYR(c.totalSen)} (${c.percent}%)`).join('; ')}.
                Total {formatMYR(monthTotal)}.
              </p>
            </>
          )}
        </div>
      </Card>

      {/* Search, filters and sorting over the expense records */}
      <Card title="Find expenses">
        <div className="space-y-3">
          <input
            type="search"
            className="w-full min-h-touch rounded-control border border-[#A99A88]/55 bg-[#F7F4ED] px-3 text-sm"
            placeholder="Search by name or description…"
            aria-label="Search expenses"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="grid grid-cols-3 gap-2">
            <select
              className="min-h-touch rounded-control border border-[#A99A88]/55 bg-[#F7F4ED] px-2 text-xs"
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
            >
              <option value="all">All categories</option>
              {EXPENSE_FILTER_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {category.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
            <select
              className="min-h-touch rounded-control border border-[#A99A88]/55 bg-[#F7F4ED] px-2 text-xs"
              aria-label="Filter by member"
              value={memberFilter}
              onChange={(e) => setMemberFilter(e.target.value)}
            >
              <option value="all">All members</option>
              {memberOptions.map((userId) => (
                <option key={userId} value={userId}>
                  {memberNames[userId] ?? userId}
                </option>
              ))}
            </select>
            <select
              className="min-h-touch rounded-control border border-[#A99A88]/55 bg-[#F7F4ED] px-2 text-xs"
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'outstanding' | 'settled')}
            >
              <option value="all">All statuses</option>
              <option value="outstanding">Outstanding</option>
              <option value="settled">Settled</option>
            </select>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-forest/60">Sort by</span>
            {SORT_OPTIONS.map((option) => (
              <button
                key={option.key}
                type="button"
                aria-pressed={sortKey === option.key}
                onClick={() => {
                  if (sortKey === option.key) {
                    setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'))
                  } else {
                    setSortKey(option.key)
                    setSortDirection('desc')
                  }
                }}
                className={`min-h-touch rounded-control border px-3 text-xs ${
                  sortKey === option.key ? 'border-[#B87961] bg-[#B87961]/10 font-semibold' : 'border-[#A99A88]/40 bg-[#E9E1D4]'
                }`}
              >
                {option.label}
                {sortKey === option.key ? (sortDirection === 'asc' ? ' ↑' : ' ↓') : ''}
              </button>
            ))}
          </div>
        </div>
      </Card>

      {/* Records */}
      {filtered.length === 0 ? (
        <EmptyState
          title={expenses.length === 0 ? 'Nothing here yet' : 'No matching expenses'}
          description={
            expenses.length === 0
              ? 'Add your first household expense to start tracking shared costs.'
              : 'Try clearing the search or filters.'
          }
          action={expenses.length === 0 ? <Button onClick={onAdd}>Add expense</Button> : undefined}
        />
      ) : (
        <>
          <p className="text-xs text-forest/60" role="status">
            Showing {filtered.length} of {expenses.length} expenses
          </p>
          <ExpenseList expenses={filtered} memberNames={memberNames} onSelect={onSelect} />
        </>
      )}

      <div className="flex justify-end">
        <Button onClick={onAdd}>Add expense</Button>
      </div>
    </div>
  )
}
