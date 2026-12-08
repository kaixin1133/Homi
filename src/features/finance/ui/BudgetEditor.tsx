import { useState } from 'react'
import { Button } from '../../../components/ui/Button'
import { Card } from '../../../components/ui/Card'
import { SelectInput, TextInput } from '../../../components/ui/Input'
import {
  validateUpdateBudgetInput,
  type Budget,
  type BudgetCategory,
  type BudgetValidationIssue,
  type CreateBudgetInput,
} from '../budgets'
import { formatMYR, parseMYRToSen, todayInMYT } from './display'

export interface BudgetEditorProps {
  householdId: string
  categories: BudgetCategory[]
  categoryLabel: (category: BudgetCategory) => string
  existingBudgets: Pick<Budget, 'category' | 'periodStart' | 'periodEnd'>[]
  /** When provided the editor updates this budget; otherwise it creates one. */
  budget?: Budget
  onSubmit: (input: CreateBudgetInput) => void
  onCancel: () => void
}

/** Budget create/edit form (Part 5 view C). */
export function BudgetEditor({ householdId, categories, categoryLabel, existingBudgets, budget, onSubmit, onCancel }: BudgetEditorProps) {
  const [category, setCategory] = useState<BudgetCategory>(budget?.category ?? categories[0] ?? 'other')
  const [amountText, setAmountText] = useState(budget ? (budget.plannedSen / 100).toFixed(2) : '')
  const [periodStart, setPeriodStart] = useState(budget?.periodStart ?? todayInMYT())
  const [periodEnd, setPeriodEnd] = useState(budget?.periodEnd ?? todayInMYT())
  const [note, setNote] = useState(budget?.note ?? '')
  const [issues, setIssues] = useState<BudgetValidationIssue[]>([])

  const plannedSen = parseMYRToSen(amountText)
  const amountInvalid = amountText !== '' && plannedSen === null

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    if (plannedSen === null) {
      setIssues([{ code: 'INVALID_AMOUNT', field: 'plannedSen', message: 'Enter a valid planned amount in MYR.' }])
      return
    }
    const input: CreateBudgetInput = {
      householdId,
      category,
      plannedSen,
      periodStart,
      periodEnd,
      note: note === '' ? null : note,
    }
    const result = budget
      ? validateUpdateBudgetInput(budget, input, { existingBudgets })
      // Creates skip duplicate rejection: BudgetSection merges same-category
      // submissions into the existing budget.
      : { isValid: input.periodEnd >= input.periodStart, issues: input.periodEnd >= input.periodStart ? [] : [{ code: 'INVALID_PERIOD' as const, field: 'periodEnd', message: 'The billing period cannot end before it starts.' }] }
    if (!result.isValid) {
      setIssues(result.issues)
      return
    }
    setIssues([])
    onSubmit(input)
  }

  const issueFor = (field: string) => issues.find((issue) => issue.field === field)?.message

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      <Card title={budget ? 'Edit budget' : 'New budget'}>
        <div className="space-y-4">
          <SelectInput
            label="Category"
            value={category}
            onChange={(e) => setCategory(e.target.value as BudgetCategory)}
            error={issueFor('category')}
          >
            {categories.map((value) => (
              <option key={value} value={value}>{categoryLabel(value)}</option>
            ))}
          </SelectInput>
          <TextInput
            label="Planned amount (RM)"
            type="text"
            inputMode="decimal"
            value={amountText}
            onChange={(e) => setAmountText(e.target.value)}
            error={amountInvalid ? 'Enter an amount like 123.45.' : issueFor('plannedSen')}
            placeholder="0.00"
            required
          />
          <div className="grid grid-cols-2 gap-3">
            <TextInput
              label="Period start"
              type="date"
              value={periodStart}
              onChange={(e) => setPeriodStart(e.target.value)}
              error={issueFor('periodStart')}
              required
            />
            <TextInput
              label="Period end"
              type="date"
              value={periodEnd}
              onChange={(e) => setPeriodEnd(e.target.value)}
              error={issueFor('periodEnd')}
              required
            />
          </div>
          <TextInput
            label="Note (optional)"
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            error={issueFor('note')}
            maxLength={200}
          />
        </div>
      </Card>

      {issues.length > 0 && (
        <div role="alert" className="rounded-card bg-red-50 p-3 text-sm text-red-800">
          <p className="font-semibold">Please fix the following:</p>
          <ul className="mt-1 list-disc pl-5">
            {issues.map((issue, index) => (
              <li key={index}>{issue.message}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex gap-3">
        <Button type="submit" className="flex-1">{budget ? 'Save changes' : 'Create budget'}</Button>
        <Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button>
      </div>
      {plannedSen !== null && plannedSen >= 0 && (
        <p className="text-center text-xs text-forest/60">Planned: {formatMYR(plannedSen)}</p>
      )}
    </form>
  )
}
