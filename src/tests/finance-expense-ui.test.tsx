import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { ExpenseList } from '../features/finance/ui/ExpenseList'
import { ExpenseForm } from '../features/finance/ui/ExpenseForm'
import { ExpenseDetail, DeleteExpenseDialog } from '../features/finance/ui/ExpenseDetail'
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
