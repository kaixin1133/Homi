/**
 * Production expense management screen (Phase B).
 * Composes the existing MUJI-styled Finance UI components (ExpenseList,
 * ExpenseForm, ExpenseDetail) with the persistence services. Converts
 * service rows into the domain `Expense` shape the UI components already
 * consume — no business logic is duplicated.
 *
 * Rules preserved:
 * - Payments are the source of truth for settlement status: the status shown
 *   is derived via deriveExpenseStatus from recorded payments, never stored
 *   client-side or overwritten from a form.
 * - Allocation edits must reconcile exactly (validated by allocateExpense /
 *   validateAllocations before persistence, and by the DB deferred trigger).
 * - Failed persistence shows the error state — never a false success.
 */
import { useMemo, useState } from 'react'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { EmptyState, LoadingIndicator } from '../../components/ui/Feedback'
import { ExpenseList } from './ui/ExpenseList'
import { ExpenseForm } from './ui/ExpenseForm'
import { ExpenseDetail, DeleteExpenseDialog } from './ui/ExpenseDetail'
import { validateUpdateExpenseInput, type Expense, type CreateExpenseInput } from './expenses'
import { toDomainExpense, type FinanceMember } from './financeAdapters'
import { createExpense, deleteExpense, type ExpenseRow, type ExpenseAllocationRow } from './services/expenseService'
import { updateExpense } from './services/updateService'
import { formatMYR } from '../../utils/currency'

export type ExpenseWithAllocations = ExpenseRow & { allocations: ExpenseAllocationRow[] }

export interface ExpenseSectionProps {
  householdId: string
  userId: string
  members: FinanceMember[]
  expenses: ExpenseWithAllocations[]
  paymentsByExpense: Map<string, number>
  /** Refresh callback issued after any successful persistence. */
  onDataChanged: () => void
  onError: (message: string) => void
}

type Screen =
  | { name: 'list' }
  | { name: 'form'; expense?: Expense }
  | { name: 'detail'; expense: Expense }

export function ExpenseSection({ householdId, userId, members, expenses, paymentsByExpense, onDataChanged, onError }: ExpenseSectionProps) {
  const [screen, setScreen] = useState<Screen>({ name: 'list' })
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<Expense | null>(null)

  const memberNames = useMemo(
    () => Object.fromEntries(members.map((m) => [m.userId, m.displayName])),
    [members],
  )
  const domainExpenses = useMemo(
    () => expenses.map((row) => toDomainExpense(row, paymentsByExpense.get(row.id) ?? 0)),
    [expenses, paymentsByExpense],
  )

  const financeMembers = useMemo(
    () => members.map((m) => ({ userId: m.userId, displayName: m.displayName })),
    [members],
  )

  const persistAllocation = (input: CreateExpenseInput) =>
    input.allocation
      ? input.allocation.allocations.map((a) => ({
          userId: a.userId,
          allocatedSen: a.allocatedSen,
          method: input.allocation!.method as 'equal' | 'custom' | 'percentage' | 'weighted' | 'occupancy' | 'hybrid',
        }))
      : []

  const handleCreate = async (input: CreateExpenseInput) => {
    setSaving(true)
    const result = await createExpense({
      householdId,
      createdBy: userId,
      paidByUserId: input.paidByUserId,
      title: input.description,
      description: null,
      totalSen: input.totalSen,
      category: input.category,
      expenseDate: input.expenseDate,
      dueDate: input.dueDate ?? null,
      allocations: persistAllocation(input),
    })
    setSaving(false)
    if ('error' in result) {
      onError(result.error.message)
      return
    }
    setNotice('Expense saved.')
    setScreen({ name: 'list' })
    onDataChanged()
  }

  const handleUpdate = async (input: CreateExpenseInput) => {
    if (screen.name !== 'form' || !screen.expense) return
    const current = screen.expense
    // Client-side validation first (same rules as the preview).
    const validation = validateUpdateExpenseInput(current, input)
    if (!validation.isValid) {
      onError(validation.issues[0]?.message ?? 'The expense could not be updated.')
      return
    }
    setSaving(true)
    const result = await updateExpense({
      householdId,
      expenseId: current.id,
      title: input.description,
      category: input.category,
      expenseDate: input.expenseDate,
      dueDate: input.dueDate ?? null,
      ...(input.allocation
        ? {
            totalSen: input.totalSen,
            allocations: persistAllocation(input),
          }
        : {}),
    })
    setSaving(false)
    if ('error' in result) {
      onError(result.error.message)
      return
    }
    setNotice('Expense updated.')
    setScreen({ name: 'list' })
    onDataChanged()
  }

  const handleDelete = async (expense: Expense) => {
    setSaving(true)
    const result = await deleteExpense(householdId, expense.id)
    setSaving(false)
    if ('error' in result) {
      onError(result.error.message)
      return
    }
    setNotice('Expense deleted.')
    setScreen({ name: 'list' })
    onDataChanged()
  }

  if (screen.name === 'form') {
    return (
      <div className="space-y-4">
        <ExpenseForm
          members={financeMembers}
          householdId={householdId}
          currentUserId={userId}
          expense={screen.expense}
          onSubmit={screen.expense ? handleUpdate : handleCreate}
          onCancel={() => setScreen({ name: 'list' })}
        />
        {saving && <LoadingIndicator label="Saving…" />}
      </div>
    )
  }

  if (screen.name === 'detail') {
    return (
      <div className="space-y-4">
        <ExpenseDetail
          expense={screen.expense}
          memberNames={memberNames}
          onBack={() => setScreen({ name: 'list' })}
          onEdit={() => setScreen({ name: 'form', expense: screen.expense })}
          onDelete={() => setDeleting(screen.expense)}
        />
        <DeleteExpenseDialog
          open={deleting !== null}
          expense={deleting}
          onCancel={() => setDeleting(null)}
          onConfirm={() => {
            if (deleting) handleDelete(deleting)
            setDeleting(null)
          }}
        />
        <Card title="Record a payment">
          <p className="text-sm text-forest/70">
            Use the Payments section to record payments toward this expense. Status here updates automatically from
            recorded payments.
          </p>
        </Card>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Expenses</h2>
        <Button onClick={() => setScreen({ name: 'form' })}>Add expense</Button>
      </div>
      {notice && (
        <p role="status" className="rounded-control border border-[#A99A88]/40 bg-[#E9E1D4] px-4 py-2.5 text-sm text-forest">
          {notice}
        </p>
      )}
      {domainExpenses.length === 0 ? (
        <EmptyState
          title="Nothing here yet"
          description="Add your first household expense to start tracking shared costs."
          action={<Button onClick={() => setScreen({ name: 'form' })}>Add expense</Button>}
        />
      ) : (
        <ExpenseList expenses={domainExpenses} memberNames={memberNames} onSelect={(expense) => setScreen({ name: 'detail', expense })} />
      )}
      <p className="text-xs text-forest/60">Total obligations: {formatMYR(domainExpenses.reduce((acc, e) => acc + e.totalSen, 0))}</p>
    </div>
  )
}
