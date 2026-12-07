/**
 * Production Budget section (budget redesign).
 * Three summary metrics (planned / spent / remaining) + per-category stacked
 * bar rows. The What-if simulator was removed by design decision — no
 * simulation UI, no scenario state. Budget CRUD (create/edit via the editor
 * screen, ID-preserving update) is preserved; actual spending keeps the
 * documented rule: expenses + utility bills within each budget's own period,
 * payments never counted as spending.
 */
import { ChartPie, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/Feedback'
import { PageHeader } from '../../components/ui/PageHeader'
import { BudgetEditor } from './ui/BudgetEditor'
import { CategoryBudgetChart, type CategoryBarDatum } from './ui/CategoryBudgetChart'
import {
  calculateActualSpending,
  compareBudget,
  isBudgetCategory,
  validateCreateBudgetInput,
  validateUpdateBudgetInput,
  type Budget,
  type BudgetCategory,
  type CreateBudgetInput,
  type BudgetObligation,
} from './budgets'
import type { FinanceMember } from './financeContext'
import { createBudget, updateBudget } from './services/billBudgetService'
import { formatMYR } from '../../utils/currency'

export interface BudgetSectionProps {
  householdId: string
  members: FinanceMember[]
  /** Real obligations from loaded expenses + utility bills. */
  obligations: BudgetObligation[]
  /** Already-loaded budgets (managed by the parent FinancePage). */
  budgets: Budget[]
  onDataChanged: () => void
  onError: (message: string) => void
}

const BUDGET_CATEGORY_OPTIONS: BudgetCategory[] = [
  'groceries',
  'rent',
  'internet',
  'household_supplies',
  'cleaning',
  'maintenance',
  'other',
  'utility:electricity',
  'utility:water',
  'utility:internet',
  'utility:other',
]

type Screen = { name: 'overview' } | { name: 'editor'; budget?: Budget }

export function BudgetSection({ householdId, obligations, budgets, onDataChanged, onError }: BudgetSectionProps) {
  const [screen, setScreen] = useState<Screen>({ name: 'overview' })
  const [editingBudget, setEditingBudget] = useState<Budget | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const budgetCategories = BUDGET_CATEGORY_OPTIONS.filter(isBudgetCategory)

  // Per-budget actual spending: each budget is compared against the
  // obligations within ITS OWN period (documented rule) — payments are
  // settlements and never counted as spending.
  const comparisons = useMemo(
    () =>
      budgets.map((budget) => ({
        ...compareBudget(
          budget.plannedSen,
          calculateActualSpending(obligations, budget.periodStart, budget.periodEnd).get(budget.category) ?? 0,
        ),
        category: budget.category,
      })),
    [budgets, obligations],
  )

  // Household totals: over-budget excess is reported separately, never as a
  // negative remaining figure.
  const householdTotals = useMemo(() => {
    const planned = budgets.reduce((acc, b) => acc + b.plannedSen, 0)
    const spent = comparisons.reduce((acc, c) => acc + Math.min(c.actualSen, c.plannedSen), 0)
    const over = comparisons.reduce((acc, c) => acc + Math.max(0, c.actualSen - c.plannedSen), 0)
    return { planned, spent, remaining: planned - spent, over }
  }, [budgets, comparisons])

  const chartData: CategoryBarDatum[] = useMemo(
    () =>
      comparisons.map((c) => ({
        category: c.category,
        plannedSen: c.plannedSen,
        spentSen: c.actualSen,
        remainingSen: c.remainingSen,
      })),
    [comparisons],
  )

  const budgetCategoryLabel = (category: BudgetCategory | string): string => {
    if (category.startsWith('utility:')) {
      const type = category.slice('utility:'.length)
      return `Utility — ${type.charAt(0).toUpperCase()}${type.slice(1)}`
    }
    return category.replace(/_/g, ' ').charAt(0).toUpperCase() + category.replace(/_/g, ' ').slice(1)
  }

  const handleCreate = (input: CreateBudgetInput) => {
    // Same category: ALWAYS merge — add the planned amount onto the existing
    // budget (in-place update, same ID) and widen the period to cover both.
    // One budget per category per household, no duplicates.
    const overlapping = budgets.find((b) => b.category === input.category)
    if (overlapping) {
      void updateBudget({
        householdId,
        budgetId: overlapping.id,
        category: overlapping.category,
        plannedSen: overlapping.plannedSen + input.plannedSen,
        periodStart: input.periodStart < overlapping.periodStart ? input.periodStart : overlapping.periodStart,
        periodEnd: input.periodEnd > overlapping.periodEnd ? input.periodEnd : overlapping.periodEnd,
        note: overlapping.note,
      }).then((updated) => {
        if ('error' in updated) {
          onError(updated.error.message)
          return
        }
        onDataChanged()
        setScreen({ name: 'overview' })
        setNotice(`Added to your existing ${input.category.replace(/_/g, ' ')} budget — now ${((overlapping.plannedSen + input.plannedSen) / 100).toFixed(2)} RM total.`)
      })
      return
    }
    const result = validateCreateBudgetInput(input, { existingBudgets: budgets })
    if (!result.isValid) {
      onError(result.issues[0]?.message ?? 'The budget could not be created.')
      return
    }
    void createBudget({ ...input, note: input.note ?? null }).then((created) => {
      if ('error' in created) {
        onError(created.error.message)
        return
      }
      onDataChanged()
      setScreen({ name: 'overview' })
      setNotice('Budget created.')
    })
  }

  const handleUpdate = (input: CreateBudgetInput) => {
    if (screen.name !== 'editor' || !screen.budget) return
    const editing = screen.budget
    if (!validateUpdateBudgetInput(editing, input, { existingBudgets: budgets }).isValid) {
      onError('The budget changes are not valid. Check the amount, period and category.')
      return
    }
    // True in-place update: the same budget ID is preserved — never a
    // duplicate create.
    void updateBudget({
      householdId,
      budgetId: editing.id,
      category: input.category,
      plannedSen: input.plannedSen,
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      note: input.note ?? null,
    }).then((updated) => {
      if ('error' in updated) {
        onError(updated.error.message)
        return
      }
      onDataChanged()
      setEditingBudget(null)
      setScreen({ name: 'overview' })
      setNotice('Budget updated.')
    })
  }

  if (screen.name === 'editor') {
    return (
      <div className="space-y-4">
        <PageHeader
          title={editingBudget ? 'Edit budget' : 'New budget'}
          actions={<Button variant="secondary" onClick={() => setScreen({ name: 'overview' })}>Cancel</Button>}
        />
        <BudgetEditor
          householdId={householdId}
          categories={budgetCategories}
          categoryLabel={budgetCategoryLabel}
          existingBudgets={budgets}
          budget={editingBudget ?? undefined}
          onSubmit={editingBudget ? handleUpdate : handleCreate}
          onCancel={() => setScreen({ name: 'overview' })}
        />
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Budget" icon={ChartPie}
        actions={<Button onClick={() => setScreen({ name: 'editor' })}><Plus size={16} aria-hidden="true" /> New budget</Button>}
      />
      {notice && (
        <p role="status" className="rounded-control border border-[#A99A88]/40 bg-[#E9E1D4] px-4 py-2.5 text-sm text-forest">
          {notice}
        </p>
      )}
      {budgets.length === 0 ? (
        <EmptyState
          title="No budgets yet"
          description="Create your first category budget to start comparing planned and actual spending."
          action={<Button onClick={() => setScreen({ name: 'editor' })}><Plus size={16} aria-hidden="true" /> New budget</Button>}
        />
      ) : (
        <>
          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-card bg-surface border border-forest/10 px-4 py-3">
              <p className="text-xs uppercase tracking-wide text-forest/60">Planned budget</p>
              <p className="mt-1 text-lg font-bold text-forest">{formatMYR(householdTotals.planned)}</p>
            </div>
            <div className="rounded-card bg-surface border border-forest/10 px-4 py-3">
              <p className="text-xs uppercase tracking-wide text-forest/60">Spent so far</p>
              <p className="mt-1 text-lg font-bold text-forest">{formatMYR(householdTotals.spent)}</p>
            </div>
            <div className="rounded-card bg-surface border border-forest/10 px-4 py-3">
              <p className="text-xs uppercase tracking-wide text-forest/60">Budget remaining</p>
              <p className={`mt-1 text-lg font-bold ${householdTotals.remaining < 0 ? 'text-[#B87961]' : 'text-forest'}`}>
                {formatMYR(householdTotals.remaining)}
              </p>
              {householdTotals.over > 0 && (
                <p className="text-xs font-semibold text-[#B87961]">Over budget by {formatMYR(householdTotals.over)}</p>
              )}
            </div>
          </div>
          <CategoryBudgetChart data={chartData} categoryLabel={budgetCategoryLabel} />
          <p className="text-xs text-forest/60">
            Spent amounts come from your recorded expenses and utility bills inside each budget's period (payments are settlements, not spending).
          </p>
        </>
      )}
    </div>
  )
}
