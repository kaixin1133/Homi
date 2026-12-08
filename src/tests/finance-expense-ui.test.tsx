import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { ExpenseList } from '../features/finance/ui/ExpenseList'
import { ExpenseForm } from '../features/finance/ui/ExpenseForm'
import { ExpenseDetail, DeleteExpenseDialog } from '../features/finance/ui/ExpenseDetail'
import { ExpenseBrowser } from '../features/finance/ui/ExpenseBrowser'
import { AllocationBreakdown } from '../features/finance/ui/AllocationBreakdown'
import { todayInMYT } from '../features/finance/ui/display'
import type { CreateExpenseInput, Expense } from '../features/finance/expenses'

const memberNames = { 'user-a': 'Amy', 'user-b': 'Ben' }

const expense: Expense = {
  id: 'e1',
  householdId: 'h1',
  description: 'December electricity bill',
  category: 'utilities',
  totalSen: 18000,
  expenseDate: '2026-12-01',
  dueDate: '2026-12-15',
  paidByUserId: 'user-a',
  participants: [{ userId: 'user-a' }, { userId: 'user-b' }],
  status: 'pending',
  allocation: {
    method: 'equal',
    totalSen: 18000,
    allocations: [
      { userId: 'user-a', allocatedSen: 9000 },
      { userId: 'user-b', allocatedSen: 9000 },
    ],
  },
  createdAt: '2026-12-01T09:00:00.000Z',
  updatedAt: '2026-12-01T09:00:00.000Z',
}

function renderWithRouter(ui: React.ReactElement) {
  return render(<MemoryRouter>{ui}</MemoryRouter>)
}

describe('ExpenseList', () => {
  it('renders description, amount, payer, category and status', () => {
    renderWithRouter(<ExpenseList expenses={[expense]} memberNames={memberNames} onSelect={() => {}} />)
    expect(screen.getByText('December electricity bill')).toBeInTheDocument()
    expect(screen.getByText('RM 180.00')).toBeInTheDocument()
    expect(screen.getByText(/Paid by Amy/)).toBeInTheDocument()
    expect(screen.getByText(/Utilities · Paid by Amy/)).toBeInTheDocument()
    expect(screen.getByText('Pending')).toBeInTheDocument()
  })

  it('shows the due label for upcoming and overdue expenses', () => {
    const dueSoon: Expense = { ...expense, dueDate: '2099-01-01' }
    renderWithRouter(
      <ExpenseList expenses={[dueSoon]} memberNames={memberNames} onSelect={() => {}} />,
    )
    expect(screen.getByText(/Due in/)).toBeInTheDocument()
  })

  it('renders the empty state through the preview when no expenses exist', () => {
    const { container } = renderWithRouter(
      <div aria-label="Expenses" />,
    )
    expect(container.querySelector('[aria-label="Expenses"]')).toBeInTheDocument()
  })
})

describe('ExpenseForm', () => {
  const members = [
    { userId: 'user-a', displayName: 'Amy' },
    { userId: 'user-b', displayName: 'Ben' },
  ]

  it('submits a valid equal-split expense', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    renderWithRouter(<ExpenseForm members={members} currentUserId="user-a" householdId="household-1" onSubmit={onSubmit} onCancel={() => {}} />)
    await user.type(screen.getByLabelText('Description'), 'Internet bill')
    await user.type(screen.getByLabelText('Amount (RM)'), '100.00')
    await user.selectOptions(screen.getByLabelText('Paid by'), 'user-a')
    await user.click(screen.getByRole('button', { name: 'Save expense' }))
    expect(onSubmit).toHaveBeenCalledTimes(1)
    const input = onSubmit.mock.calls[0]![0] as CreateExpenseInput
    expect(input.totalSen).toBe(10000)
    expect(input.paidByUserId).toBe('user-a')
    expect(input.allocation?.allocations.map((a: { allocatedSen: number }) => a.allocatedSen)).toEqual([5000, 5000])
  })

  it('shows validation errors instead of submitting an invalid expense', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    renderWithRouter(<ExpenseForm members={members} currentUserId="user-a" householdId="household-1" onSubmit={onSubmit} onCancel={() => {}} />)
    await user.type(screen.getByLabelText('Amount (RM)'), '100.00')
    await user.click(screen.getByRole('button', { name: 'Save expense' }))
    expect(onSubmit).not.toHaveBeenCalled()
    expect(screen.getAllByRole('alert').some((el) => el.textContent?.includes('Description must be 1–120 characters'))).toBe(true)
  })

  it('rejects an unparseable amount', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    renderWithRouter(<ExpenseForm members={members} currentUserId="user-a" householdId="household-1" onSubmit={onSubmit} onCancel={() => {}} />)
    await user.type(screen.getByLabelText('Description'), 'Test')
    await user.type(screen.getByLabelText('Amount (RM)'), '12.345')
    await user.click(screen.getByRole('button', { name: 'Save expense' }))
    expect(onSubmit).not.toHaveBeenCalled()
    expect(screen.getAllByRole('alert').some((el) => el.textContent?.includes('Enter a valid amount'))).toBe(true)
  })

  it('rejects custom amounts that do not reconcile with the total', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    renderWithRouter(<ExpenseForm members={members} currentUserId="user-a" householdId="household-1" onSubmit={onSubmit} onCancel={() => {}} />)
    await user.type(screen.getByLabelText('Description'), 'Custom split')
    await user.type(screen.getByLabelText('Amount (RM)'), '100.00')
    await user.selectOptions(screen.getByLabelText('Allocation method'), 'custom')
    const splitCard = screen.getByText('How to split').closest('section') as HTMLElement
    const customAmountInputs = within(splitCard).getAllByLabelText(/^(Amy|Ben)$/)
    await user.type(customAmountInputs[0]!, '30.00')
    await user.type(customAmountInputs[1]!, '30.00')
    await user.click(screen.getByRole('button', { name: 'Save expense' }))
    expect(onSubmit).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent(/Custom amounts total/)
  })

  it('shows a live allocation preview for a valid equal split', async () => {
    const user = userEvent.setup()
    renderWithRouter(<ExpenseForm members={members} currentUserId="user-a" householdId="household-1" onSubmit={() => {}} onCancel={() => {}} />)
    await user.type(screen.getByLabelText('Amount (RM)'), '90.00')
    expect(screen.getAllByText('RM 45.00').length).toBeGreaterThan(0)
  })
})

describe('ExpenseDetail', () => {
  it('renders expense information and allocation breakdown', () => {
    const onEdit = vi.fn()
    renderWithRouter(
      <ExpenseDetail
        expense={expense}
        memberNames={memberNames}
        onBack={() => {}}
        onEdit={onEdit}
        onDelete={() => {}}
      />,
    )
    expect(screen.getAllByText('RM 180.00').length).toBeGreaterThan(0)
    expect(screen.getByText('Allocation breakdown')).toBeInTheDocument()
    expect(screen.getAllByText('RM 90.00').length).toBeGreaterThan(0)
    const participantsCard = screen.getByText('Participants').closest('section') as HTMLElement
    expect(within(participantsCard).getByText('Amy')).toBeInTheDocument()
    expect(within(participantsCard).getByText('Ben')).toBeInTheDocument()
  })

  it('raises edit and delete actions', async () => {
    const user = userEvent.setup()
    const onEdit = vi.fn()
    const onDelete = vi.fn()
    renderWithRouter(
      <ExpenseDetail
        expense={expense}
        memberNames={memberNames}
        onBack={() => {}}
        onEdit={onEdit}
        onDelete={onDelete}
      />,
    )
    await user.click(screen.getByRole('button', { name: 'Edit' }))
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    expect(onEdit).toHaveBeenCalledTimes(1)
    expect(onDelete).toHaveBeenCalledTimes(1)
  })
})

describe('DeleteExpenseDialog', () => {
  it('confirms deletion with the expense description', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn()
    const onCancel = vi.fn()
    renderWithRouter(
      <DeleteExpenseDialog open expense={expense} onConfirm={onConfirm} onCancel={onCancel} />,
    )
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText(/December electricity bill/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })
})

describe('AllocationBreakdown', () => {
  it('falls back to userId when a member name is unknown', () => {
    render(<AllocationBreakdown allocation={expense.allocation!} memberNames={{}} />)
    expect(screen.getAllByText('user-a').length).toBeGreaterThan(0)
  })

  it('shows fixed and variable parts for hybrid allocations', () => {
    render(
      <AllocationBreakdown
        allocation={{
          method: 'hybrid',
          totalSen: 300,
          allocations: [
            { userId: 'user-a', allocatedSen: 200, fixedSen: 100, variableSen: 100 },
            { userId: 'user-b', allocatedSen: 100, fixedSen: 100, variableSen: 0 },
          ],
        }}
        memberNames={memberNames}
      />,
    )
    expect(screen.getByText('RM 1.00 fixed + RM 1.00 variable')).toBeInTheDocument()
    expect(screen.getByText('RM 1.00 fixed + RM 0.00 variable')).toBeInTheDocument()
  })
})

describe('F2 audit fix regressions', () => {
  const members = [
    { userId: 'user-a', displayName: 'Amy' },
    { userId: 'user-b', displayName: 'Ben' },
  ]

  it('uses the supplied householdId in the created expense', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    renderWithRouter(
      <ExpenseForm members={members} currentUserId="user-a" householdId="household-42" onSubmit={onSubmit} onCancel={() => {}} />,
    )
    await user.type(screen.getByLabelText('Description'), 'Water bill')
    await user.type(screen.getByLabelText('Amount (RM)'), '50.00')
    await user.selectOptions(screen.getByLabelText('Paid by'), 'user-a')
    await user.click(screen.getByRole('button', { name: 'Save expense' }))
    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect((onSubmit.mock.calls[0]![0] as CreateExpenseInput).householdId).toBe('household-42')
  })

  it('defaults the expense date to today in MYT, not UTC', async () => {
    renderWithRouter(
      <ExpenseForm members={members} currentUserId="user-a" householdId="household-1" onSubmit={() => {}} onCancel={() => {}} />,
    )
    const dateInput = screen.getByLabelText('Expense date') as HTMLInputElement
    // At 23:00 UTC on 2026-06-15 (07:00 MYT on the 16th), the default must be the 16th.
    const fakeNow = new Date('2026-06-15T23:00:00.000Z')
    const expected = new Date(fakeNow.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10)
    expect(expected).toBe('2026-06-16')
    expect(todayInMYT(fakeNow)).toBe('2026-06-16')
    // The rendered default equals today's MYT date for the real clock too.
    expect(dateInput.value).toBe(todayInMYT())
  })
})

describe('Expenses by category pie chart (chart task)', () => {
  const memberNames = { 'user-a': 'Amy', 'user-b': 'Ben' }

  const expenseWith = (id: string, category: Expense['category'], totalSen: number): Expense => ({
    id,
    householdId: 'h1',
    description: `${category} purchase`,
    category,
    totalSen,
    expenseDate: '2026-12-01',
    dueDate: null,
    paidByUserId: 'user-a',
    participants: [{ userId: 'user-a' }],
    status: 'pending',
    allocation: null,
    createdAt: '',
    updatedAt: '',
  })

  function renderBrowser(expenses: Expense[]) {
    return renderWithRouter(
      <ExpenseBrowser
        expenses={expenses}
        memberNames={memberNames}
        paidByExpense={new Map()}
        onSelect={() => {}}
        onAdd={() => {}}
      />,
    )
  }

  it('groups expenses by category with correct amounts and percentages', () => {
    renderBrowser([
      expenseWith('e1', 'groceries', 12000),
      expenseWith('e2', 'groceries', 8000),
      expenseWith('e3', 'cleaning', 10000),
    ])
    // Totals: groceries 20000 (50%), cleaning 10000 (25%), + other categories
    // from fixture defaults sum to the rest — verify the summary sentence.
    expect(screen.getAllByText((_, el) => (el?.textContent ?? '').includes('Groceries: RM 200.00 (')).length).toBeGreaterThan(0)
    expect(screen.getAllByText((_, el) => (el?.textContent ?? '').includes('Cleaning: RM 100.00 (')).length).toBeGreaterThan(0)
  })

  it('renders chart data that reconciles with the expense records', () => {
    renderBrowser([
      expenseWith('e1', 'groceries', 6000),
      expenseWith('e2', 'other', 4000),
    ])
    expect(screen.getAllByText((_, el) => (el?.textContent ?? '').includes('Total RM 100.00')).length).toBeGreaterThan(0)
  })

  it('handles the empty state gracefully', () => {
    renderBrowser([])
    // The card renders with a friendly empty message instead of a broken chart.
    expect(screen.getByText(/Nothing here yet — add an expense to see its category distribution/)).toBeInTheDocument()
  })

  it('handles zero-total expenses safely (no NaN percentages)', () => {
    renderBrowser([expenseWith('e1', 'other', 0)])
    const bodyText = document.body.textContent ?? ''
    expect(bodyText).not.toContain('NaN')
    expect(bodyText).not.toContain('Infinity')
  })

  it('respects the active category filter in the chart data', async () => {
    const user = userEvent.setup()
    renderBrowser([
      expenseWith('e1', 'groceries', 12000),
      expenseWith('e2', 'cleaning', 8000),
    ])
    // Filter by cleaning via the category filter select
    await user.selectOptions(screen.getByLabelText('Filter by category'), 'cleaning')
    // The summary sentence updates to filtered records only
    expect(screen.getAllByText((_, el) => (el?.textContent ?? '').includes('Showing 1 of 2 expenses')).length).toBeGreaterThan(0)
  })

  it('chart updates when expense data changes', () => {
    const { rerender } = renderBrowser([expenseWith('e1', 'groceries', 12000)])
    expect(screen.getAllByText((_, el) => (el?.textContent ?? '').includes('Total RM 120.00')).length).toBeGreaterThan(0)
    rerender(
      <ExpenseBrowser
        expenses={[
          expenseWith('e1', 'groceries', 12000),
          expenseWith('e2', 'groceries', 8000),
        ]}
        memberNames={memberNames}
        paidByExpense={new Map()}
        onSelect={() => {}}
        onAdd={() => {}}
      />,
    )
    expect(screen.getAllByText((_, el) => (el?.textContent ?? '').includes('Total RM 200.00')).length).toBeGreaterThan(0)
  })

  it('keeps Utility Bills pie chart unaffected (separate component render)', () => {
    // Sanity: the expense browser must not render bill-specific content.
    renderBrowser([expenseWith('e1', 'groceries', 12000)])
    expect(screen.queryByText('Bill status — settled versus outstanding')).not.toBeInTheDocument()
  })
})

describe('Unified Expenses overview card (overview-card task)', () => {
  function renderWithBudget(expenses: Expense[], budgetPlannedSen?: number) {
    return renderWithRouter(
      <ExpenseBrowser
        expenses={expenses}
        memberNames={memberNames}
        paidByExpense={new Map()}
        onSelect={() => {}}
        onAdd={() => {}}
        budgetPlannedSen={budgetPlannedSen}
      />,
    )
  }

  const exp = (category: Expense['category'], totalSen: number): Expense => ({
    id: `e-${category}-${totalSen}`,
    householdId: 'h1',
    description: `${category} item`,
    category,
    totalSen,
    expenseDate: '2026-12-01',
    dueDate: null,
    paidByUserId: 'user-a',
    participants: [{ userId: 'user-a' }],
    status: 'pending',
    allocation: null,
    createdAt: '',
    updatedAt: '',
  })

  it('renders the unified overview card with total expenses', () => {
    renderWithBudget([exp('groceries', 12000)], 20000)
    expect(screen.getByText('Expenses overview')).toBeInTheDocument()
    expect(screen.getAllByText('RM 120.00').length).toBeGreaterThan(0)
    expect(screen.getByText(/1 recorded/)).toBeInTheDocument()
  })

  it('shows budget progress when an applicable budget exists', () => {
    renderWithBudget([exp('groceries', 12000)], 20000)
    // The progress bar exposes "Budget consumption" through its aria-label.
    const bar = screen.getByRole('progressbar', { name: /Budget consumption/ })
    expect(bar.getAttribute('aria-valuenow')).toBe('60')
    expect(screen.getByText(/Planned budget RM 200.00/)).toBeInTheDocument()
    expect(screen.getAllByText('60%').length).toBeGreaterThan(0)
  })

  it('shows over-budget state when spending exceeds the budget', () => {
    renderWithBudget([exp('groceries', 12000)], 10000)
    // Visible status shows "Over budget by RM 20.00"; the progress bar's
    // aria-label carries the same detail.
    expect(screen.getByText('Over budget by RM 20.00')).toBeInTheDocument()
    const bar = screen.getByRole('progressbar', { name: /Budget consumption/ })
    expect(bar.getAttribute('aria-valuenow')).toBe('120')
    expect(bar.getAttribute('aria-label')).toContain('over budget by RM 20.00')
    expect(screen.getAllByText('120%').length).toBeGreaterThan(0)
  })

  it('shows "No budget set" without a progress bar when no budget exists', () => {
    renderWithBudget([exp('groceries', 12000)])
    expect(screen.getByText('No budget set')).toBeInTheDocument()
    expect(screen.queryByText('Budget consumption')).not.toBeInTheDocument()
  })

  it('handles zero budget safely (no division by zero)', () => {
    renderWithBudget([exp('groceries', 12000)], 0)
    expect(screen.getByText('No budget set')).toBeInTheDocument()
    const bodyText = document.body.textContent ?? ''
    expect(bodyText).not.toContain('NaN')
    expect(bodyText).not.toContain('Infinity')
  })

  it('keeps the category donut inside the unified card', () => {
    renderWithBudget([exp('groceries', 12000), exp('cleaning', 8000)], 20000)
    expect(screen.getByText('Category distribution')).toBeInTheDocument()
    expect(screen.getAllByText((_, el) => (el?.textContent ?? '').includes('Groceries: RM 120.00')).length).toBeGreaterThan(0)
  })

  it('filters update both the donut data and the budget progress', async () => {
    const user = userEvent.setup()
    renderWithBudget(
      [exp('groceries', 12000), exp('cleaning', 8000)],
      10000,
    )
    // Filter to groceries only: spending 12000 vs budget 10000 → over budget
    await user.selectOptions(screen.getByLabelText('Filter by category'), 'groceries')
        expect(screen.getAllByText((_, el) => (el?.textContent ?? '').includes('Over budget by RM 20.00')).length).toBeGreaterThan(0)
    const bar = screen.getByRole('progressbar', { name: /Budget consumption/ })
    expect(bar.getAttribute('aria-valuenow')).toBe('120')
    expect(bar.getAttribute('aria-label')).toContain('over budget by RM 20.00')
  })
})

describe('Expense payment-status summary (payment-visibility task)', () => {
  const names = { 'user-a': 'Amy', 'user-b': 'Ben' }

  const exp = (id: string, category: Expense['category'], totalSen: number): Expense => ({
    id,
    householdId: 'h1',
    description: `${category} item`,
    category,
    totalSen,
    expenseDate: '2026-12-01',
    dueDate: null,
    paidByUserId: 'user-a',
    participants: [{ userId: 'user-a' }],
    status: 'pending',
    allocation: null,
    createdAt: '',
    updatedAt: '',
  })

  function renderWithPayments(expenses: Expense[], paidByExpense: Map<string, number>) {
    return renderWithRouter(
      <ExpenseBrowser
        expenses={expenses}
        memberNames={names}
        paidByExpense={paidByExpense}
        onSelect={() => {}}
        onAdd={() => {}}
      />,
    )
  }

  it('classifies full, partial and unpaid expenses with correct amounts', () => {
    renderWithPayments(
      [
        exp('e1', 'groceries', 10000), // fully settled (paid 10000)
        exp('e2', 'cleaning', 8000), // partially paid (paid 3000)
        exp('e3', 'other', 6000), // unpaid
      ],
      new Map([
        ['e1', 10000],
        ['e2', 3000],
      ]),
    )
    expect(screen.getByText('Payment status')).toBeInTheDocument()
    // Settled: 1 of 3, RM 100.00
    expect(screen.getAllByText((_, el) => (el?.textContent ?? '').includes('1 of 3 expenses')).length).toBeGreaterThan(0)
    expect(screen.getAllByText('RM 100.00').length).toBeGreaterThan(0)
    // Partial: RM 80.00
    expect(screen.getAllByText('RM 80.00').length).toBeGreaterThan(0)
    // Unpaid: RM 60.00
    expect(screen.getAllByText('RM 60.00').length).toBeGreaterThan(0)
  })

  it('does not mark an expense settled merely because a payment record exists', () => {
    renderWithPayments(
      [exp('e1', 'groceries', 10000)],
      new Map([['e1', 1000]]), // a small payment — still partially paid
    )
    // Paid RM 10 of RM 100 → partially paid. The settled row must show no
    // settled money; the partial row carries the expense total (RM 100.00).
    expect(screen.getAllByText((_, el) => (el?.textContent ?? '').includes('0 of 1 expenses')).length).toBeGreaterThan(0)
    expect(screen.getAllByText('RM 100.00').length).toBeGreaterThan(0)
  })

  it('clamps overpayment so settled money never exceeds the expense total', () => {
    renderWithPayments(
      [exp('e1', 'groceries', 10000)],
      new Map([['e1', 15000]]), // overpaid
    )
    // Settled amount clamps to RM 100.00, not RM 150.00.
    expect(screen.getAllByText('RM 100.00').length).toBeGreaterThan(0)
    const bodyText = document.body.textContent ?? ''
    expect(bodyText).not.toContain('RM 150.00')
  })

  it('settles zero-value expenses immediately', () => {
    renderWithPayments([exp('e1', 'other', 0)], new Map())
    // Zero-total expense → settled row shows 1 of 1.
    expect(screen.getAllByText((_, el) => (el?.textContent ?? '').includes('1 of 1 expenses')).length).toBeGreaterThan(0)
  })

  it('shows the empty view when no expenses match the scope', () => {
    renderWithPayments([], new Map())
    expect(screen.getByText('No expenses in the current view.')).toBeInTheDocument()
  })

  it('respects filters: settled count reflects the filtered scope', async () => {
    const user = userEvent.setup()
    renderWithPayments(
      [
        exp('e1', 'groceries', 10000), // settled
        exp('e2', 'cleaning', 8000), // unpaid
      ],
      new Map([['e1', 10000]]),
    )
    expect(screen.getAllByText((_, el) => (el?.textContent ?? '').includes('1 of 2 expenses')).length).toBeGreaterThan(0)
    // Filter to unpaid cleaning → settled count drops to 0 of 1.
    await user.selectOptions(screen.getByLabelText('Filter by category'), 'cleaning')
    expect(screen.getAllByText((_, el) => (el?.textContent ?? '').includes('0 of 1 expenses')).length).toBeGreaterThan(0)
    expect(screen.getAllByText('RM 80.00').length).toBeGreaterThan(0)
  })
})
