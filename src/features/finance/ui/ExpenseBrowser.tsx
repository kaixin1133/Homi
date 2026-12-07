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
import { MujiProgress, MujiSectionIntro } from './mujiControls'
import { ExpenseList } from './ExpenseList'
import { applyListControls, byNumberField, byStringField, type SortDirection } from '../listControls'
import { HOUSEHOLD_PURCHASE_CATEGORIES } from '../expenses'
import type { Expense } from '../expenses'
import { formatMYR } from '../../../utils/currency'

export interface ExpenseBrowserProps {
  expenses: Expense[]
  memberNames: Record<string, string>
  paidByExpense: Map<string, number>
  onSelect: (expense: Expense) => void
  onAdd: () => void
}

type SortKey = 'date' | 'amount' | 'category'

const SORT_OPTIONS: { key: SortKey; label: string }[] = [
  { key: 'date', label: 'Date' },
  { key: 'amount', label: 'Amount' },
  { key: 'category', label: 'Category' },
]

/** Everyday household-purchase categories only (utility categories excluded). */
const EXPENSE_FILTER_CATEGORIES = HOUSEHOLD_PURCHASE_CATEGORIES

export function ExpenseBrowser({ expenses, memberNames, paidByExpense, onSelect, onAdd }: ExpenseBrowserProps) {
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState<string>('all')
  const [memberFilter, setMemberFilter] = useState<string>('all')
  const [statusFilter, setStatusFilter] = useState<'all' | 'outstanding' | 'settled'>('all')
  const [sortKey, setSortKey] = useState<SortKey>('date')
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc')
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null)

  // Category spending visualisation (information first).
  const categoryTotals = useMemo(() => {
    const totals = new Map<string, number>()
    for (const expense of expenses) {
      totals.set(expense.category, (totals.get(expense.category) ?? 0) + expense.totalSen)
    }
    return [...totals.keys()].sort().map((category) => ({
      category,
      totalSen: totals.get(category) ?? 0,
    }))
  }, [expenses])
  const maxCategoryTotal = Math.max(1, ...categoryTotals.map((c) => c.totalSen))
  const monthTotal = categoryTotals.reduce((acc, c) => acc + c.totalSen, 0)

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

  const memberOptions = useMemo(() => [...new Set(expenses.map((e) => e.paidByUserId))], [expenses])

  return (
    <div className="space-y-4">
      <MujiSectionIntro
        title="Everyday household spending"
        subtitle="Groceries, supplies, cleaning and other shared purchases. Recurring bills live in Utility Bills."
      />

      {/* Monthly summary + category spending visualisation */}
      <Card title="Spending by category">
        <p className="mb-3 text-sm text-forest/70">
          Total: <span className="font-bold">{formatMYR(monthTotal)}</span> across {expenses.length} expenses. Tap a
          category to focus it.
        </p>
        <div className="space-y-2.5">
          {categoryTotals.length === 0 && <p className="text-sm text-forest/60">No expenses recorded yet.</p>}
          {categoryTotals.map(({ category, totalSen }) => (
            <button
              key={category}
              type="button"
              className="w-full text-left min-h-touch"
              onClick={() => setSelectedCategory((prev) => (prev === category ? null : category))}
              aria-pressed={selectedCategory === category}
            >
              <div className="flex items-center justify-between gap-3">
                <span className={`text-sm ${selectedCategory === category ? 'font-bold text-[#B87961]' : 'font-medium'}`}>
                  {category.replace(/_/g, ' ')}
                </span>
                <span className="text-sm font-semibold">{formatMYR(totalSen)}</span>
              </div>
              <MujiProgress
                label={`${category} spending`}
                percent={(totalSen / maxCategoryTotal) * 100}
                tone={selectedCategory === category ? 'over' : 'ok'}
              />
            </button>
          ))}
        </div>
        {selectedCategory && (
          <p className="mt-3 text-xs text-forest/60" role="status">
            Showing only {selectedCategory.replace(/_/g, ' ')} expenses. Tap the category again to clear.
          </p>
        )}
      </Card>

      {/* Search / filter / sort controls */}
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
