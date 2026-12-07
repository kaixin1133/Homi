import { useMemo, useState } from 'react'
import { Button } from '../../../components/ui/Button'
import { Card } from '../../../components/ui/Card'
import { SelectInput, TextInput } from '../../../components/ui/Input'
import {
  simulateScenario,
  type ScenarioAdjustment,
  type ScenarioSummary,
} from '../whatIf'
import type { BudgetCategory } from '../budgets'
import { formatMYR, parseMYRToSen } from './display'

export interface WhatIfSimulatorProps {
  categories: BudgetCategory[]
  categoryLabel: (category: BudgetCategory) => string
  budgets: { category: BudgetCategory; plannedSen: number }[]
  actualByCategory: Map<BudgetCategory, number>
  /** Scenario applied but not saved: simulation is discarded by unmount/reset. */
  onScenarioChange?: (scenario: { name: string; adjustments: ScenarioAdjustment[] } | null) => void
}

type AdjustmentKind = 'set_category_budget' | 'projected_expense' | 'projected_utility'

interface DraftAdjustment {
  kind: AdjustmentKind
  category: string
  amountText: string
  label: string
}

const emptyDraft: DraftAdjustment = { kind: 'set_category_budget', category: '', amountText: '', label: '' }

/**
 * What-if simulator (Part 5 view D). Simulated figures are labelled and
 * never applied to real records; Reset discards the scenario entirely.
 */
export function WhatIfSimulator({ categories, categoryLabel, budgets, actualByCategory, onScenarioChange }: WhatIfSimulatorProps) {
  const [name, setName] = useState('What-if scenario')
  const [draft, setDraft] = useState<DraftAdjustment>(emptyDraft)
  const [adjustments, setAdjustments] = useState<ScenarioAdjustment[]>([])

  const buildAdjustment = (input: DraftAdjustment): ScenarioAdjustment | { error: string } => {
    const amountSen = parseMYRToSen(input.amountText)
    if (amountSen === null || amountSen < 0) return { error: 'Enter a valid non-negative amount.' }
    if (input.kind === 'set_category_budget') {
      return { kind: 'set_category_budget', category: input.category as BudgetCategory, plannedSen: amountSen }
    }
    if (input.kind === 'projected_expense') {
      return { kind: 'projected_expense', category: input.category as BudgetCategory, amountSen, label: input.label.trim() }
    }
    // projected_utility: the category carries the utility type.
    const utilityType = input.category.startsWith('utility:') ? input.category.slice('utility:'.length) : 'other'
    return { kind: 'projected_utility', utilityType, amountSen, label: input.label.trim() }
  }

  const addAdjustment = () => {
    const built = buildAdjustment(draft)
    if ('error' in built) return
    setAdjustments((prev) => [...prev, built])
    setDraft(emptyDraft)
  }

  const summary: ScenarioSummary | null = useMemo(
    () =>
      adjustments.length === 0
        ? null
        : simulateScenario({ name, adjustments }, { budgets, actualByCategory }),
    [adjustments, name, budgets, actualByCategory],
  )

  if (adjustments.length === 0) {
    onScenarioChange?.(null)
  }

  return (
    <div className="space-y-4">
      <Card title="What if we spend more?">
        <div className="space-y-4">
          <p className="text-xs text-forest/60">
            Simulated figures only — nothing here changes real expenses, bills or budgets.
          </p>
          <TextInput
            label="Scenario name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={80}
          />
          <SelectInput
            label="Adjustment type"
            value={draft.kind}
            onChange={(e) => setDraft((prev) => ({ ...prev, kind: e.target.value as AdjustmentKind }))}
          >
            <option value="set_category_budget">Change a category budget</option>
            <option value="projected_expense">Add a projected expense</option>
            <option value="projected_utility">Adjust expected utility cost</option>
          </SelectInput>
          <div className="grid grid-cols-2 gap-3">
            <SelectInput
              label="Category"
              value={draft.category}
              onChange={(e) => setDraft((prev) => ({ ...prev, category: e.target.value }))}
            >
              <option value="">Select…</option>
              {categories.map((value) => (
                <option key={value} value={value}>{categoryLabel(value)}</option>
              ))}
            </SelectInput>
            <TextInput
              label={draft.kind === 'set_category_budget' ? 'New planned amount (RM)' : 'Amount (RM)'}
              type="text"
              inputMode="decimal"
              value={draft.amountText}
              onChange={(e) => setDraft((prev) => ({ ...prev, amountText: e.target.value }))}
              placeholder="0.00"
            />
          </div>
          {draft.kind !== 'set_category_budget' && (
            <TextInput
              label="Label"
              type="text"
              value={draft.label}
              onChange={(e) => setDraft((prev) => ({ ...prev, label: e.target.value }))}
              placeholder="e.g. New fridge"
              maxLength={80}
            />
          )}
          <Button type="button" onClick={addAdjustment} disabled={draft.category === '' || draft.amountText === ''}>
            Add adjustment
          </Button>
          {adjustments.length > 0 && (
            <ul className="space-y-1.5 text-sm" aria-label="Adjustments">
              {adjustments.map((adjustment, index) => {
                const category =
                  (adjustment.kind === 'projected_utility' ? `utility:${adjustment.utilityType}` : adjustment.category) as BudgetCategory
                const amount =
                  adjustment.kind === 'set_category_budget' ? adjustment.plannedSen : adjustment.amountSen
                const verb =
                  adjustment.kind === 'set_category_budget' ? 'Budget →' : adjustment.kind === 'projected_expense' ? 'Projected +' : 'Utility +'
                return (
                  <li key={index} className="flex justify-between gap-3">
                    <span>
                      {verb} {categoryLabel(category)}
                      {'label' in adjustment && adjustment.label ? ` (${adjustment.label})` : ''}
                    </span>
                    <span className="shrink-0 font-semibold">{formatMYR(amount)}</span>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </Card>

      {summary && !summary.isValid && (
        <div role="alert" className="rounded-card bg-red-50 p-3 text-sm text-red-800">
          {summary.issues.map((issue, index) => (
            <p key={index}>{issue.message}</p>
          ))}
        </div>
      )}

      {summary && summary.isValid && (
        <Card title={`Simulated: ${summary.name}`}>
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-forest/60">Your estimated budget</dt>
              <dd className="font-bold">{formatMYR(summary.totalPlannedSen)}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-forest/60">Your estimated spending</dt>
              <dd className="font-bold">{formatMYR(summary.totalActualSen)}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-forest/60">Money left to spend</dt>
              <dd className={`font-bold ${summary.totalRemainingSen < 0 ? 'text-red-700' : ''}`}>
                {formatMYR(summary.totalRemainingSen)}
              </dd>
            </div>
          </dl>
          {summary.overBudgetCategories.length > 0 && (
            <p className="mt-2 text-xs font-semibold text-red-700">
              Simulated over budget: {summary.overBudgetCategories.map(categoryLabel).join(', ')}
            </p>
          )}
          <p className="mt-3 text-xs text-forest/60">
            How this is calculated: baseline planned/actual totals plus your adjustments, all in integer sen.
          </p>
          <Button
            variant="secondary"
            className="mt-3"
            onClick={() => {
              setAdjustments([])
              onScenarioChange?.(null)
            }}
          >
            Start over
          </Button>
        </Card>
      )}
    </div>
  )
}
