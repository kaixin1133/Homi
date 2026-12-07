/**
 * Redesigned What-if Simulator (UX task section 3).
 * An interactive scenario workspace — not a form. Three large visual scenario
 * choices, slider/stepper amount controls, immediate recalculation on every
 * change, before/after comparison bars, and side-by-side scenario comparison.
 *
 * Data integrity unchanged: simulations run through the existing pure
 * `simulateScenario` engine; nothing touches real expenses, bills, payments
 * or budgets.
 */
import { useMemo, useState } from 'react'
import { Card } from '../../../components/ui/Card'
import { Button } from '../../../components/ui/Button'
import {
  MujiChoiceCard,
  MujiStepper,
  MujiComparisonBar,
  MujiProgress,
  MujiSectionIntro,
} from './mujiControls'
import { simulateScenario, type ScenarioAdjustment } from '../whatIf'
import type { BudgetCategory } from '../budgets'
import { formatMYR } from '../../../utils/currency'

export interface WhatIfWorkspaceProps {
  categories: BudgetCategory[]
  categoryLabel: (category: BudgetCategory) => string
  budgets: { category: BudgetCategory; plannedSen: number }[]
  actualByCategory: Map<BudgetCategory, number>
  memberCount: number
}

type ScenarioKind = 'increase_budget' | 'add_expense' | 'utility_cost'

interface DraftScenario {
  kind: ScenarioKind
  category: BudgetCategory | ''
  amountSen: number
  name: string
}

const SCENARIO_CHOICES: { kind: ScenarioKind; title: string; description: string; example: string }[] = [
  {
    kind: 'increase_budget',
    title: 'Increase a category budget',
    description: 'Change the planned budget. Your actual spending stays the same.',
    example: 'Raise Groceries from RM120 to RM180',
  },
  {
    kind: 'add_expense',
    title: 'Add a planned expense',
    description: 'Estimate an additional household purchase. Your budget stays the same, but projected spending increases.',
    example: 'Hire a cleaner for RM120',
  },
  {
    kind: 'utility_cost',
    title: 'Adjust an expected utility bill',
    description: 'Change the expected utility cost. Your budget stays the same, while projected spending changes by the difference.',
    example: 'Aircon month adds RM80 to electricity',
  },
]

const STEP_SEN = 5000 // RM 50 slider step

/**
 * Builds the engine adjustment for a draft scenario. Pure mapping — the
 * simulateScenario engine does the arithmetic exactly as before.
 */
function toAdjustment(
  draft: DraftScenario,
  actualByCategory: Map<BudgetCategory, number>,
): ScenarioAdjustment {
  if (draft.kind === 'increase_budget') {
    // §8.6: RM X is the NEW category budget. The total planned budget must
    // change only by the DIFFERENCE from the category's real current budget
    // (not assume a default), so compute the delta from the baseline entry.
    // The engine's set_category_budget sets the ABSOLUTE new category budget;
    // the total planned budget changes only by the difference automatically
    // (simulateScenario replaces that category's planned amount).
    return { kind: 'set_category_budget', category: draft.category as BudgetCategory, plannedSen: draft.amountSen }
  }
  if (draft.kind === 'add_expense') {
    return {
      kind: 'projected_expense',
      category: draft.category as BudgetCategory,
      amountSen: draft.amountSen,
      label: draft.name || 'Planned expense',
    }
  }
  // §8.8: utility scenario changes spending by the DIFFERENCE between the
  // current expected cost and the new one — never the full new amount.
  const utilityType = draft.category.startsWith('utility:') ? draft.category.slice('utility:'.length) : 'other'
  const currentUtilitySen = actualByCategory.get(('utility:' + utilityType) as BudgetCategory) ?? 0
  const delta = draft.amountSen - currentUtilitySen
  return { kind: 'projected_utility', utilityType, amountSen: delta, label: draft.name || 'Utility change' }
}

export function WhatIfWorkspace({ categories, categoryLabel, budgets, actualByCategory }: WhatIfWorkspaceProps) {
  const [draft, setDraft] = useState<DraftScenario>({
    kind: 'increase_budget',
    category: categories[0] ?? '',
    amountSen: 10000,
    name: '',
  })
  // Side-by-side comparison: up to three saved scenarios (purely client-side,
  // never persisted into real records).
  const [saved, setSaved] = useState<DraftScenario[]>([])
  // §8.3: no hypothetical change is applied until the user deliberately
  // adjusts a control. Before opening/adjusting, After == Before and a
  // neutral message is shown instead of a scenario result.
  const [touched, setTouched] = useState(false)

  // §8.4 Reset: clears the active adjustment, restores default controls,
  // sets After equal to Before and restores the neutral instruction.
  // Saved comparisons are separate — they have their own clear control.
  const resetScenario = () => {
    setDraft({ kind: 'increase_budget', category: categories[0] ?? '', amountSen: 10000, name: '' })
    setTouched(false)
  }

  const clearSaved = () => setSaved([])

  // Switching scenario type resets incompatible controls: the utility choice
  // only lists utility categories, and the label only applies to add/utility
  // scenarios. Category returns to a valid default for the new kind.
  const switchScenarioKind = (kind: ScenarioKind) => {
    setDraft((prev) => {
      const defaultCategory =
        kind === 'utility_cost'
          ? (categories.find((c) => c.startsWith('utility:')) ?? '')
          : (categories.find((c) => !c.startsWith('utility:')) ?? prev.category)
      return {
        kind,
        category: defaultCategory || prev.category,
        amountSen: 10000,
        name: '',
      }
    })
    // §8.3: switching scenarios clears the previous projection — the user
    // must deliberately adjust the new scenario's controls.
    setTouched(false)
  }

  // FROZEN BASELINE (UX task §4.1): captured once when the workspace mounts
  // from the household data passed at that moment. Slider/stepper/scenario
  // changes and saved comparisons NEVER refresh it — "Now" always means the
  // real current household situation. Only a deliberate data refresh
  // (identity/household change remounting this component) re-captures it.
  const [baseline] = useState(() => ({
    budgets,
    actualByCategory,
  }))
  const baselinePlanned = useMemo(
    () => baseline.budgets.reduce((acc, b) => acc + b.plannedSen, 0),
    [baseline],
  )
  const baselineActual = useMemo(
    () => [...baseline.actualByCategory.values()].reduce((acc, v) => acc + v, 0),
    [baseline],
  )
  const baselineRemaining = baselinePlanned - baselineActual
  const baselinePercent = baselinePlanned === 0 ? 0 : Math.round((baselineActual / baselinePlanned) * 100)

  const draftValid = draft.category !== '' && draft.amountSen >= 0
  // §8.3: with no deliberate interaction, no adjustment is applied — After
  // equals Before. simulateScenario with ZERO adjustments returns exactly
  // the baseline (its own contract), so After == Before by construction.
  const simulation = useMemo(() => {
    if (!draftValid) return null
    const adjustments = touched ? [toAdjustment(draft, baseline.actualByCategory)] : []
    return simulateScenario({ name: draft.name || 'Scenario', adjustments }, baseline)
  }, [draft, draftValid, touched, baseline])

  const after = simulation?.isValid
    ? {
        planned: simulation.totalPlannedSen,
        actual: simulation.totalActualSen,
        remaining: simulation.totalRemainingSen,
        percent: simulation.totalPlannedSen === 0 ? 0 : Math.round((simulation.totalActualSen / simulation.totalPlannedSen) * 100),
        over: simulation.overBudgetCategories.length > 0,
      }
    : null

  // §8.9: result message only after deliberate interaction; untouched state
  // shows the neutral instruction (rendered below).
  const affordability =
    after === null || !touched
      ? null
      : after.remaining > 0
        ? { ok: true, text: `Fits the budget — ${formatMYR(after.remaining)} left` }
        : after.remaining === 0
          ? { ok: true, text: 'Exactly within budget.' }
          : { ok: false, text: `Over budget by ${formatMYR(-after.remaining)}` }

  return (
    <div className="space-y-4">
      <MujiSectionIntro
        title="What if…?"
        subtitle="Try a change and see instantly whether it fits the household budget. Nothing here is saved or applied to real records."
      />

      {/* Step 1 — three large visual scenario choices */}
      <div className="grid gap-3 sm:grid-cols-3">
        {SCENARIO_CHOICES.map((choice) => (
          <MujiChoiceCard
            key={choice.kind}
            title={choice.title}
            description={choice.description}
            example={choice.example}
            selected={draft.kind === choice.kind}
            onSelect={() => switchScenarioKind(choice.kind)}
          />
        ))}
      </div>

      {/* Step 2 — interactive controls: visual category cards + slider */}
      {draft.kind !== 'utility_cost' ? (
        <Card title="Which category?">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {categories.map((category) => (
              <button
                key={category}
                type="button"
                onClick={() => {
                  setTouched(true)
                  setDraft((prev) => ({ ...prev, category }))
                }}
                aria-pressed={draft.category === category}
                className={`min-h-touch rounded-control border px-3 py-2 text-left text-xs transition-colors ${
                  draft.category === category
                    ? 'border-[#B87961] bg-[#B87961]/10 font-semibold'
                    : 'border-[#A99A88]/40 bg-[#E9E1D4] hover:bg-[#D5C6B2]/40'
                }`}
              >
                {categoryLabel(category)}
                {actualByCategory.get(category) !== undefined && (
                  <span className="block text-forest/50">now {formatMYR(actualByCategory.get(category) ?? 0)}</span>
                )}
              </button>
            ))}
          </div>
        </Card>
      ) : (
        <Card title="Which utility?">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {categories
              .filter((c) => c.startsWith('utility:'))
              .map((category) => (
                <button
                  key={category}
                  type="button"
                  onClick={() => {
                    setTouched(true)
                    setDraft((prev) => ({ ...prev, category }))
                  }}
                  aria-pressed={draft.category === category}
                  className={`min-h-touch rounded-control border px-3 py-2 text-xs transition-colors ${
                    draft.category === category
                      ? 'border-[#B87961] bg-[#B87961]/10 font-semibold'
                      : 'border-[#A99A88]/40 bg-[#E9E1D4] hover:bg-[#D5C6B2]/40'
                  }`}
                >
                  {categoryLabel(category)}
                </button>
              ))}
          </div>
        </Card>
      )}

      {draft.category !== '' && (
        <Card title="How much?">
          <MujiStepper
            label={draft.kind === 'increase_budget' ? 'New budget amount' : 'Additional amount'}
            valueSen={draft.amountSen}
            stepSen={STEP_SEN}
            minSen={draft.kind === 'increase_budget' ? 0 : 0}
            onChange={(valueSen) => {
              setTouched(true)
              setDraft((prev) => ({ ...prev, amountSen: valueSen }))
            }}
            format={formatMYR}
          />
          {draft.kind === 'increase_budget' && (
            <p className="text-xs text-forest/60">
              This is the new budget for the selected category. The household total changes only by the difference from
              its current budget (
              {formatMYR(baseline.budgets.find((b) => b.category === draft.category)?.plannedSen ?? 0)} now).
            </p>
          )}
          {draft.kind === 'utility_cost' && (
            <p className="text-xs text-forest/60">
              This is the new expected utility cost. Projected spending changes only by the difference from the current
              estimate ({formatMYR(baseline.actualByCategory.get(draft.category as BudgetCategory) ?? 0)} now).
            </p>
          )}
          {draft.kind !== 'increase_budget' && (
            <input
              type="text"
              className="mt-3 w-full min-h-touch rounded-control border border-[#A99A88]/55 bg-[#F7F4ED] px-3 text-sm"
              placeholder="Label (e.g. Cleaner, Aircon month)"
              aria-label="Scenario item label"
              value={draft.name}
              onChange={(e) => {
                setTouched(true)
                setDraft((prev) => ({ ...prev, name: e.target.value }))
              }}
              maxLength={80}
            />
          )}
        </Card>
      )}

      {/* Step 3 — Before/After comparison; neutral until deliberately adjusted */}
      {after !== null && !touched && (
        <Card title="Choose a scenario to explore a possible change">
          <p className="text-sm text-forest/70">
            Right now Before and After are identical — nothing has been simulated yet. Adjust the controls above and the
            After column will update immediately.
          </p>
        </Card>
      )}
      {after !== null && touched && (
        <Card title="Before and after">
          <p className="mb-2 text-xs text-forest/60">
            Before — the current household situation · After — if you apply this change.
          </p>
          <div
            className={`rounded-control border p-3 text-sm font-semibold ${
              affordability?.ok ? 'border-[#7C8A6E]/50 bg-[#EAE9DC] text-[#5C6B50]' : 'border-[#B87961]/50 bg-[#F3E4DC] text-[#B87961]'
            }`}
            role="status"
          >
            {affordability?.text}
          </div>
          {baselineRemaining < 0 && (
            <p className="mt-2 text-xs text-forest/70">
              You are already over budget by {formatMYR(-baselineRemaining)}. This scenario changes the deficit from{' '}
              {formatMYR(-baselineRemaining)} to {after.remaining < 0 ? formatMYR(-after.remaining) : formatMYR(after.remaining)}.
            </p>
          )}
          <div className="mt-4 space-y-4">
            <MujiComparisonBar label="Planned budget" beforeSen={baselinePlanned} afterSen={after.planned} format={formatMYR} />
            <MujiComparisonBar label="Projected spending" beforeSen={baselineActual} afterSen={after.actual} format={formatMYR} />
            <MujiComparisonBar label="Remaining budget" beforeSen={baselineRemaining} afterSen={after.remaining} format={formatMYR} />
          </div>
          <div className="mt-4 space-y-2">
            <MujiProgress
              label="Projected budget utilisation"
              percent={after.percent}
              tone={after.over ? 'over' : after.percent >= 80 ? 'warn' : 'ok'}
              detail={`${formatMYR(after.actual)} of ${formatMYR(after.planned)}`}
            />
            <p className="text-xs text-forest/60">
              Current utilisation: {baselinePercent}% · projected: {after.percent}%
            </p>
          </div>
          <p className="mt-3 text-xs text-forest/60">
            Planned budget — what your household allows itself to spend. Projected spending — actual obligations plus
            this scenario's adjustments. Remaining budget — planned budget minus projected spending. Simulated figures
            never create expenses, bills, payments or budget changes.
          </p>
        </Card>
      )}

      {/* Step 4 — save scenario for side-by-side comparison */}
      {after !== null && (
        <div className="flex gap-3">
          <Button
            variant="secondary"
            onClick={() => setSaved((prev) => (prev.length >= 3 ? prev : [...prev, { ...draft }]))}
            disabled={saved.length >= 3 || !touched}
          >
            Compare this scenario ({saved.length}/3)
          </Button>
          <Button variant="secondary" onClick={resetScenario}>
            Reset scenario
          </Button>
          {saved.length > 0 && (
            <Button variant="secondary" onClick={clearSaved}>
              Clear saved comparisons
            </Button>
          )}
        </div>
      )}

      {saved.length > 0 && (
        <Card title="Scenario comparison">
          <div className="space-y-3">
            {saved.map((scenario, index) => {
              const result = simulateScenario({ name: `Scenario ${String.fromCharCode(65 + index)}`, adjustments: [toAdjustment(scenario, baseline.actualByCategory)] }, baseline)
              const remaining = result.isValid ? result.totalRemainingSen : 0
              return (
                <div key={index} className="flex items-center justify-between gap-3 rounded-control border border-[#A99A88]/30 bg-[#F7F4ED] px-3 py-2.5">
                  <div>
                    <p className="text-sm font-semibold">Scenario {String.fromCharCode(65 + index)}</p>
                    <p className="text-xs text-forest/60">
                      {SCENARIO_CHOICES.find((c) => c.kind === scenario.kind)?.title}
                      {scenario.kind !== 'increase_budget' && scenario.name ? ` — ${scenario.name}` : ''}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className={`text-sm font-bold ${remaining < 0 ? 'text-[#B87961]' : 'text-forest'}`}>{formatMYR(remaining)}</p>
                    <p className="text-[10px] uppercase tracking-wide text-forest/50">left after</p>
                  </div>
                </div>
              )
            })}
          </div>
          <p className="mt-3 text-xs text-forest/50">Comparing remaining budget after each simulated change. Higher is better.</p>
        </Card>
      )}
    </div>
  )
}
