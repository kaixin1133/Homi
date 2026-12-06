import { useMemo, useState } from 'react'
import { Button } from '../../../components/ui/Button'
import { Card } from '../../../components/ui/Card'
import { SelectInput, TextInput } from '../../../components/ui/Input'
import { allocateExpense } from '../allocations'
import type { AllocationResult } from '../types'
import {
  HOUSEHOLD_PURCHASE_CATEGORIES,
  isHouseholdPurchaseCategory,
  validateCreateExpenseInput,
  validateUpdateExpenseInput,
  type CreateExpenseInput,
  type Expense,
  type ExpenseCategory,
  type ExpenseValidationIssue,
} from '../expenses'
import { CATEGORY_LABELS, formatMYR, parseMYRToSen, todayInMYT } from './display'
import { AllocationBreakdown } from './AllocationBreakdown'

export interface ExpenseFormMember {
  userId: string
  displayName: string
}

export interface ExpenseFormProps {
  members: ExpenseFormMember[]
  /** Authoritative household for the created/updated expense (supplied by
   * the caller — household context in production, demo value in previews). */
  householdId: string
  /** When provided the form edits this expense; otherwise it creates one. */
  expense?: Expense
  onSubmit: (input: CreateExpenseInput) => void
  onCancel: () => void
}

interface FormState {
  description: string
  category: ExpenseCategory
  amountText: string
  expenseDate: string
  dueDate: string
  paidByUserId: string
  participantIds: string[]
  allocationMethod: 'equal' | 'custom' | 'none'
  customAmounts: Record<string, string>
}

function toCreateInput(state: FormState, totalSen: number, householdId: string): CreateExpenseInput {
  return {
    householdId,
    description: state.description,
    category: state.category,
    totalSen,
    expenseDate: state.expenseDate,
    dueDate: state.dueDate === '' ? null : state.dueDate,
    paidByUserId: state.paidByUserId,
    participants: state.participantIds.map((userId) => ({ userId })),
  }
}

function defaultState(members: ExpenseFormMember[], expense?: Expense): FormState {
  const today = todayInMYT()
  return {
    description: expense?.description ?? '',
    category: expense && isHouseholdPurchaseCategory(expense.category) ? expense.category : 'groceries',
    amountText: expense ? (expense.totalSen / 100).toFixed(2) : '',
    expenseDate: expense?.expenseDate ?? today,
    dueDate: expense?.dueDate ?? '',
    paidByUserId: expense?.paidByUserId ?? members[0]?.userId ?? '',
    participantIds: expense?.participants.map((p) => p.userId) ?? members.map((m) => m.userId),
    allocationMethod: 'equal',
    customAmounts: {},
  }
}

/**
 * Add/edit expense form (PROJECT_CONTEXT.md Module 03). Amounts are entered
 * in MYR and converted to integer sen; the allocation preview runs through
 * the F1 engine before submission and stale/inconsistent allocations are
 * rejected by the domain validators on submit.
 */
export function ExpenseForm({ members, householdId, expense, onSubmit, onCancel }: ExpenseFormProps) {
  const [state, setState] = useState<FormState>(() => defaultState(members, expense))
  const [submittedIssues, setSubmittedIssues] = useState<ExpenseValidationIssue[]>([])

  const totalSen = parseMYRToSen(state.amountText)
  const amountInvalid = state.amountText !== '' && totalSen === null

  const preview: { allocation: AllocationResult | null; error: string | null } = useMemo(() => {
    if (totalSen === null || totalSen < 0 || state.participantIds.length === 0 || state.allocationMethod === 'none') {
      return { allocation: null, error: null }
    }
    try {
      if (state.allocationMethod === 'equal') {
        return {
          allocation: allocateExpense({
            method: 'equal',
            totalSen,
            participants: state.participantIds.map((userId) => ({ userId })),
          }),
          error: null,
        }
      }
      const participants = state.participantIds.map((userId) => ({
        userId,
        amountSen: parseMYRToSen(state.customAmounts[userId] ?? '') ?? -1,
      }))
      return {
        allocation: allocateExpense({ method: 'custom', totalSen, participants }),
        error: null,
      }
    } catch (error) {
      return {
        allocation: null,
        error: error instanceof Error ? error.message : 'Unable to build the allocation.',
      }
    }
  }, [totalSen, state.participantIds, state.allocationMethod, state.customAmounts])

  const toggleParticipant = (userId: string) => {
    setState((prev) => {
      const has = prev.participantIds.includes(userId)
      const next = has ? prev.participantIds.filter((id) => id !== userId) : [...prev.participantIds, userId]
      const customAmounts = { ...prev.customAmounts }
      if (!has) delete customAmounts[userId]
      return { ...prev, participantIds: next, customAmounts }
    })
  }

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    if (totalSen === null) {
      setSubmittedIssues([{ code: 'INVALID_TOTAL', field: 'totalSen', message: 'Enter a valid amount in MYR.' }])
      return
    }
    const input = toCreateInput(state, totalSen, householdId)
    if (state.allocationMethod !== 'none' && !preview.allocation) {
      setSubmittedIssues([
        {
          code: 'ALLOCATION_MISMATCH',
          field: 'allocation',
          message:
            preview.error ??
            'Enter the amount and participant details to build a valid allocation.',
        },
      ])
      return
    }
    const allocation = preview.allocation ? { ...preview.allocation, totalSen } : undefined
    const result = expense
      ? validateUpdateExpenseInput(expense, { ...input, allocation })
      : validateCreateExpenseInput({ ...input, allocation })
    if (!result.isValid) {
      setSubmittedIssues(result.issues)
      return
    }
    setSubmittedIssues([])
    onSubmit({ ...input, allocation })
  }

  const issueFor = (field: string) =>
    submittedIssues.find((issue) => issue.field === field)?.message

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      <Card title={expense ? 'Edit expense' : 'New expense'}>
        <div className="space-y-4">
          <TextInput
            label="Description"
            value={state.description}
            onChange={(e) => setState((prev) => ({ ...prev, description: e.target.value }))}
            error={issueFor('description')}
            placeholder="e.g. Groceries"
            maxLength={120}
            required
          />
          <div className="grid grid-cols-2 gap-3">
            <SelectInput
              label="Category"
              value={state.category}
              onChange={(e) => setState((prev) => ({ ...prev, category: e.target.value as ExpenseCategory }))}
              error={issueFor('category')}
            >
              {HOUSEHOLD_PURCHASE_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {CATEGORY_LABELS[category]}
                </option>
              ))}
            </SelectInput>
            <TextInput
              label="Amount (RM)"
              type="text"
              inputMode="decimal"
              value={state.amountText}
              onChange={(e) => setState((prev) => ({ ...prev, amountText: e.target.value }))}
              error={amountInvalid ? 'Enter an amount like 123.45.' : issueFor('totalSen')}
              placeholder="0.00"
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <TextInput
              label="Expense date"
              type="date"
              value={state.expenseDate}
              onChange={(e) => setState((prev) => ({ ...prev, expenseDate: e.target.value }))}
              error={issueFor('expenseDate')}
              required
            />
            <TextInput
              label="Due date (optional)"
              type="date"
              value={state.dueDate}
              onChange={(e) => setState((prev) => ({ ...prev, dueDate: e.target.value }))}
              error={issueFor('dueDate')}
            />
          </div>
        </div>
      </Card>

      <Card title="Who was involved">
        <div className="space-y-4">
          <SelectInput
            label="Paid by"
            value={state.paidByUserId}
            onChange={(e) => setState((prev) => ({ ...prev, paidByUserId: e.target.value }))}
            error={issueFor('paidByUserId')}
          >
            {members.map((member) => (
              <option key={member.userId} value={member.userId}>
                {member.displayName}
              </option>
            ))}
          </SelectInput>
          <fieldset>
            <legend className="mb-1.5 block text-sm font-medium text-forest">Participants</legend>
            <div className="space-y-2">
              {members.map((member) => (
                <label key={member.userId} className="flex min-h-touch items-center gap-3 text-sm">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-[#183B32]"
                    checked={state.participantIds.includes(member.userId)}
                    onChange={() => toggleParticipant(member.userId)}
                  />
                  {member.displayName}
                </label>
              ))}
            </div>
            {issueFor('participants') && <p className="mt-1 text-xs text-red-600">{issueFor('participants')}</p>}
          </fieldset>
        </div>
      </Card>

      <Card title="How to split">
        <div className="space-y-4">
          <SelectInput
            label="Allocation method"
            value={state.allocationMethod}
            onChange={(e) =>
              setState((prev) => ({ ...prev, allocationMethod: e.target.value as FormState['allocationMethod'] }))
            }
          >
            <option value="equal">Split equally</option>
            <option value="custom">Custom amounts</option>
            <option value="none">Decide later</option>
          </SelectInput>
          {state.allocationMethod === 'custom' && (
            <div className="space-y-3">
              {state.participantIds.map((userId) => (
                <TextInput
                  key={userId}
                  label={members.find((m) => m.userId === userId)?.displayName ?? userId}
                  type="text"
                  inputMode="decimal"
                  value={state.customAmounts[userId] ?? ''}
                  onChange={(e) =>
                    setState((prev) => ({ ...prev, customAmounts: { ...prev.customAmounts, [userId]: e.target.value } }))
                  }
                  placeholder="0.00"
                />
              ))}
              {preview.error && <p className="text-xs text-red-600">{preview.error}</p>}
            </div>
          )}
          {preview.allocation && (
            <AllocationBreakdown
              allocation={preview.allocation}
              memberNames={Object.fromEntries(members.map((m) => [m.userId, m.displayName]))}
            />
          )}
        </div>
      </Card>

      {submittedIssues.length > 0 && (
        <div role="alert" className="rounded-card bg-red-50 p-3 text-sm text-red-800">
          <p className="font-semibold">Please fix the following:</p>
          <ul className="mt-1 list-disc pl-5">
            {submittedIssues.map((issue, index) => (
              <li key={index}>{issue.message}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex gap-3">
        <Button type="submit" className="flex-1">
          {expense ? 'Save changes' : 'Save expense'}
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
      {totalSen !== null && totalSen >= 0 && (
        <p className="text-center text-xs text-forest/60">Total: {formatMYR(totalSen)}</p>
      )}
    </form>
  )
}
