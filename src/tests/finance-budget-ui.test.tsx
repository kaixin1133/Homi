import { describe, expect, it, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { BudgetOverview, BudgetCategoryList } from '../features/finance/ui/BudgetViews'
import { BudgetEditor } from '../features/finance/ui/BudgetEditor'
import { WhatIfSimulator } from '../features/finance/ui/WhatIfSimulator'
import { MoveOutCalculator } from '../features/finance/ui/MoveOutCalculator'
import type { BudgetComparison } from '../features/finance/budgets'
import type { MoveOutObligation } from '../features/finance/moveOut'
import type { Payment } from '../features/finance/payments'

const categoryLabel = (category: string) =>
  category.startsWith('utility:') ? `Utility — ${category.slice(8)}` : category.charAt(0).toUpperCase() + category.slice(1)

const comparison = (overrides: Partial<BudgetComparison> = {}): BudgetComparison => ({
  category: 'groceries',
  plannedSen: 10000,
  actualSen: 4000,
  remainingSen: 6000,
  percentConsumed: 40,
  overSen: 0,
  underSen: 6000,
  status: 'partially_used',
  ...overrides,
})

describe('BudgetOverview', () => {
  it('sums planned, actual and remaining totals', () => {
    render(
      <BudgetOverview
        comparisons={[
          comparison(),
          comparison({ category: 'rent', plannedSen: 50000, actualSen: 50000, remainingSen: 0, status: 'fully_used' }),
        ]}
      />,
    )
    expect(screen.getByText('RM 600.00')).toBeInTheDocument()
    expect(screen.getByText('RM 540.00')).toBeInTheDocument()
    expect(screen.getByText('RM 60.00')).toBeInTheDocument()
  })

  it('flags over-budget categories', () => {
    render(<BudgetOverview comparisons={[comparison({ status: 'over_budget', actualSen: 12000, remainingSen: -2000, overSen: 2000 })]} />)
    expect(screen.getByText(/Over budget: 1 categor/)).toBeInTheDocument()
  })
})

describe('BudgetCategoryList', () => {
  it('renders progress, planned/actual/remaining and status wording', () => {
    render(
      <BudgetCategoryList
        comparisons={[
          comparison(),
          comparison({ category: 'utility:electricity', plannedSen: 0, actualSen: 500, remainingSen: -500, overSen: 500, status: 'over_budget' }),
        ]}
        categoryLabel={categoryLabel}
      />,
    )
    expect(screen.getByText('Groceries')).toBeInTheDocument()
    expect(screen.getByText('40% used')).toBeInTheDocument()
    expect(screen.getAllByText('RM 40.00').length).toBeGreaterThan(0)
    // Zero-budget category avoids a misleading percentage.
    expect(screen.getByText('No budget (already spending)')).toBeInTheDocument()
    const overP = screen.getByText((_, el) => el?.tagName === 'P' && (el?.textContent ?? '').includes('Over budget by RM 5.00'))
    expect(overP).toBeInTheDocument()
    const bars = screen.getAllByRole('progressbar')
    expect(bars.length).toBe(2)
  })
})

describe('BudgetEditor', () => {
  const categories = ['groceries', 'rent', 'utility:electricity'] as const

  it('creates a valid budget with the supplied household', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    renderWithRouter(
      <BudgetEditor
        householdId="household-9"
        categories={[...categories]}
        categoryLabel={categoryLabel}
        existingBudgets={[]}
        onSubmit={onSubmit}
        onCancel={() => {}}
      />,
    )
    await user.type(screen.getByLabelText('Planned amount (RM)'), '150.00')
    await user.click(screen.getByRole('button', { name: 'Create budget' }))
    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect((onSubmit.mock.calls[0]![0] as { householdId: string; plannedSen: number }).householdId).toBe('household-9')
    expect((onSubmit.mock.calls[0]![0] as { plannedSen: number }).plannedSen).toBe(15000)
  })

  it('blocks invalid amounts and shows an accessible error summary', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    renderWithRouter(
      <BudgetEditor householdId="h1" categories={[...categories]} categoryLabel={categoryLabel} existingBudgets={[]} onSubmit={onSubmit} onCancel={() => {}} />,
    )
    await user.type(screen.getByLabelText('Planned amount (RM)'), '12.345')
    await user.click(screen.getByRole('button', { name: 'Create budget' }))
    expect(onSubmit).not.toHaveBeenCalled()
    expect(document.body.textContent).toContain('Enter an amount like 123.45.')
  })

  it('submits a duplicate overlapping budget for merge into the existing budget', async () => {
    // Same-category overlap is no longer rejected: BudgetSection adds the
    // planned amount onto the existing budget (single row, same ID).
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    renderWithRouter(
      <BudgetEditor
        householdId="h1"
        categories={[...categories]}
        categoryLabel={categoryLabel}
        existingBudgets={[{ category: 'groceries', periodStart: '2026-12-01', periodEnd: '2026-12-31' }]}
        onSubmit={onSubmit}
        onCancel={() => {}}
      />,
    )
    fireEvent.change(screen.getByLabelText('Period start'), { target: { value: '2026-12-05' } })
    fireEvent.change(screen.getByLabelText('Period end'), { target: { value: '2026-12-25' } })
    await user.type(screen.getByLabelText('Planned amount (RM)'), '100.00')
    await user.click(screen.getByRole('button', { name: 'Create budget' }))
    expect(onSubmit).toHaveBeenCalled()
  })
})

describe('WhatIfSimulator', () => {
  const budgets = [
    { category: 'groceries' as const, plannedSen: 10000 },
    { category: 'utility:electricity' as const, plannedSen: 24000 },
  ]
  const actual = new Map([['groceries' as const, 8000], ['utility:electricity' as const, 20000]])

  function fillAndAdd(user: ReturnType<typeof userEvent.setup>, kind: string, category: string, amount: string) {
    return userEventHelper(user, kind, category, amount)
  }
  async function userEventHelper(user: ReturnType<typeof userEvent.setup>, kind: string, category: string, amount: string) {
    await user.selectOptions(screen.getByLabelText('Adjustment type'), kind)
    await user.selectOptions(screen.getByLabelText('Category'), category)
    await user.type(screen.getByLabelText(kind === 'set_category_budget' ? 'New planned amount (RM)' : 'Amount (RM)'), amount)
    if (kind !== 'set_category_budget') {
      await user.type(screen.getByLabelText('Label'), 'Test item')
    }
    await user.click(screen.getByRole('button', { name: 'Add adjustment' }))
  }

  it('simulates a projected expense and labels it as simulated', async () => {
    const user = userEvent.setup()
    renderWithRouter(
      <WhatIfSimulator categories={['groceries', 'household_supplies']} categoryLabel={categoryLabel} budgets={budgets} actualByCategory={actual} />,
    )
    await fillAndAdd(user, 'projected_expense', 'household_supplies', '80.00')
    expect(screen.getAllByText((_, el) => (el?.textContent ?? '').startsWith('Simulated: ')).length).toBeGreaterThan(0)
    expect(screen.getByText('Simulated figures only — nothing here changes real expenses, bills or budgets.')).toBeInTheDocument()
    expect(screen.getAllByText((_, el) => (el?.textContent ?? '').includes('Your estimated spending')).length).toBeGreaterThan(0)
    expect(screen.getByText((_, el) => el?.tagName === 'P' && (el?.textContent ?? '').includes('Simulated over budget'))).toBeInTheDocument()
  })

  it('resets the scenario', async () => {
    const user = userEvent.setup()
    const onScenarioChange = vi.fn()
    renderWithRouter(
      <WhatIfSimulator categories={['groceries']} categoryLabel={categoryLabel} budgets={budgets} actualByCategory={actual} onScenarioChange={onScenarioChange} />,
    )
    await fillAndAdd(user, 'set_category_budget', 'groceries', '90.00')
    expect(screen.getByText(/Simulated: /)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Start over' }))
    expect(screen.queryByText(/Simulated: /)).not.toBeInTheDocument()
    expect(onScenarioChange).toHaveBeenCalledWith(null)
  })

  it('rejects an invalid adjustment amount without building a summary', async () => {
    const user = userEvent.setup()
    renderWithRouter(
      <WhatIfSimulator categories={['groceries']} categoryLabel={categoryLabel} budgets={budgets} actualByCategory={actual} />,
    )
    await user.selectOptions(screen.getByLabelText('Adjustment type'), 'projected_expense')
    await user.selectOptions(screen.getByLabelText('Category'), 'groceries')
    await user.type(screen.getByLabelText('Amount (RM)'), '12.345')
    await user.type(screen.getByLabelText('Label'), 'Bad')
    await user.click(screen.getByRole('button', { name: 'Add adjustment' }))
    expect(screen.queryByText(/Simulated: /)).not.toBeInTheDocument()
  })
})

describe('MoveOutCalculator', () => {
  const obligations: MoveOutObligation[] = [
    {
      type: 'expense',
      id: 'e1',
      householdId: 'h1',
      totalSen: 10000,
      incurredDate: '2026-12-01',
      paidByUserId: 'user-a',
      participantUserIds: ['user-a', 'user-b'],
      allocation: null,
    },
  ]
  const payments: Payment[] = []

  it('walks the select → calculate → result workflow', async () => {
    const user = userEvent.setup()
    renderWithRouter(
      <MoveOutCalculator
        members={[
          { userId: 'user-a', displayName: 'Amy' },
          { userId: 'user-b', displayName: 'Ben' },
        ]}
        householdId="h1"
        obligations={obligations}
        payments={payments}
        memberNames={{ 'user-a': 'Amy', 'user-b': 'Ben' }}
        obligationLabel={() => 'December expense'}
      />,
    )
    await user.selectOptions(screen.getByLabelText('Departing member'), 'user-b')
    fireEvent.change(screen.getByLabelText('Move-out date'), { target: { value: '2026-12-31' } })
    await user.click(screen.getByRole('button', { name: 'Calculate settlement' }))
    expect(screen.getByText(/Ben owes RM 50.00/)).toBeInTheDocument()
    expect(screen.getByText('Calculated — not finalised')).toBeInTheDocument()
    expect(screen.getByText('December expense')).toBeInTheDocument()
    expect(screen.getByText(/no payment has been recorded/i)).toBeInTheDocument()
  })

  it('shows a receivable for a member who advanced shared costs', async () => {
    const user = userEvent.setup()
    renderWithRouter(
      <MoveOutCalculator
        members={[
          { userId: 'user-a', displayName: 'Amy' },
          { userId: 'user-b', displayName: 'Ben' },
        ]}
        householdId="h1"
        obligations={[
          { ...obligations[0]!, paidByUserId: 'user-b' },
        ]}
        payments={payments}
        memberNames={{ 'user-a': 'Amy', 'user-b': 'Ben' }}
        obligationLabel={() => 'Shared cost'}
      />,
    )
    await user.selectOptions(screen.getByLabelText('Departing member'), 'user-b')
    fireEvent.change(screen.getByLabelText('Move-out date'), { target: { value: '2026-12-31' } })
    await user.click(screen.getByRole('button', { name: 'Calculate settlement' }))
    expect(screen.getByText(/Ben should receive RM 50.00/)).toBeInTheDocument()
  })

  it('blocks calculation for a non-participant member with a clear error', async () => {
    const user = userEvent.setup()
    renderWithRouter(
      <MoveOutCalculator
        members={[{ userId: 'user-z', displayName: 'Zack' }]}
        householdId="h1"
        obligations={obligations}
        payments={payments}
        memberNames={{ 'user-z': 'Zack' }}
        obligationLabel={() => 'Expense'}
      />,
    )
    await user.selectOptions(screen.getByLabelText('Departing member'), 'user-z')
    fireEvent.change(screen.getByLabelText('Move-out date'), { target: { value: '2026-12-31' } })
    await user.click(screen.getByRole('button', { name: 'Calculate settlement' }))
    expect(screen.getByRole('alert')).toHaveTextContent(/not a participant/)
  })
})

function renderWithRouter(ui: React.ReactElement) {
  return render(<MemoryRouter>{ui}</MemoryRouter>)
}
