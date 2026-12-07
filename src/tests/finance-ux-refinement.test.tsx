import { describe, expect, it } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { applyListControls, byNumberField, byStringField } from '../features/finance/listControls'
import { monetaryCompletionRate, recordCompletionRate } from '../features/finance/analytics'
import { isHouseholdPurchaseCategory, HOUSEHOLD_PURCHASE_CATEGORIES } from '../features/finance/expenses'
import { WhatIfWorkspace } from '../features/finance/ui/WhatIfWorkspace'
import type { BudgetCategory } from '../features/finance/budgets'

describe('list controls (search/filter/sort primitives)', () => {
  const records = [
    { name: 'TNB bill', amount: 24000, category: 'bills' },
    { name: 'Groceries run', amount: 12350, category: 'groceries' },
    { name: 'Cleaner service', amount: 8000, category: 'cleaning' },
  ]

  it('searches across provided fields, case-insensitively', () => {
    const result = applyListControls(records, {
      search: 'tnb',
      searchFields: (r) => [r.name, r.category],
    })
    expect(result).toHaveLength(1)
    expect(result[0]!.name).toBe('TNB bill')
  })

  it('applies multiple filters', () => {
    const result = applyListControls(records, {
      filters: [(r) => r.category === 'groceries', (r) => r.amount > 10000],
    })
    expect(result).toHaveLength(1)
  })

  it('sorts numerically and alphabetically with direction', () => {
    const asc = applyListControls(records, { sort: { compare: byNumberField((r) => r.amount), direction: 'asc' } })
    expect(asc.map((r) => r.amount)).toEqual([8000, 12350, 24000])
    const descName = applyListControls(records, { sort: { compare: byStringField((r) => r.name), direction: 'desc' } })
    expect(descName[0]!.name).toBe('TNB bill')
  })

  it('ignores empty/whitespace search terms', () => {
    expect(applyListControls(records, { search: '   ', searchFields: (r) => [r.name] })).toHaveLength(3)
  })
})

describe('completion-rate definitions (never confused)', () => {
  it('monetary completion measures MONEY settled', () => {
    // RM 139 paid of RM 559 obligations → 25%.
    expect(monetaryCompletionRate(55900, 13900)).toBe(25)
    expect(monetaryCompletionRate(10000, 4000)).toBe(40)
    expect(monetaryCompletionRate(10000, 0)).toBe(0)
    expect(monetaryCompletionRate(0, 0)).toBe(0)
  })

  it('monetary completion never exceeds 100 even on overpayment', () => {
    expect(monetaryCompletionRate(10000, 12000)).toBe(100)
  })

  it('record completion measures COUNTS of fully settled records', () => {
    expect(recordCompletionRate(1, 4)).toBe(25)
    expect(recordCompletionRate(3, 3)).toBe(100)
    expect(recordCompletionRate(0, 0)).toBe(0)
  })

  it('rejects invalid inputs', () => {
    expect(() => monetaryCompletionRate(-1, 0)).toThrow(TypeError)
    expect(() => recordCompletionRate(1.5, 2)).toThrow(TypeError)
  })
})

describe('expense category separation (UX refinement §2)', () => {
  it('household-purchase categories exclude utility-flavoured ones', () => {
    expect(isHouseholdPurchaseCategory('groceries')).toBe(true)
    expect(isHouseholdPurchaseCategory('cleaning')).toBe(true)
    expect(isHouseholdPurchaseCategory('utilities')).toBe(false)
    expect(isHouseholdPurchaseCategory('internet')).toBe(false)
    expect(isHouseholdPurchaseCategory('rent')).toBe(false)
    // No utility-flavoured category appears in the creation list.
    const labels = HOUSEHOLD_PURCHASE_CATEGORIES as readonly string[]
    expect(labels.some((c) => ['utilities', 'internet'].includes(c))).toBe(false)
  })
})

describe('WhatIfWorkspace reset and switching (§7)', () => {
  const budgets = [
    { category: 'groceries' as BudgetCategory, plannedSen: 12000 },
    { category: 'utility:electricity' as BudgetCategory, plannedSen: 25000 },
  ]
  const actual = new Map([
    ['groceries', 8000],
    ['utility:electricity', 20000],
  ] as [BudgetCategory, number][])

  const renderWorkspace = () =>
    render(
      <WhatIfWorkspace
        categories={['groceries', 'utility:electricity']}
        categoryLabel={(c) => c}
        budgets={budgets}
        actualByCategory={actual}
        memberCount={3}
      />,
    )

  it('scenario A (budget change) alters planned budget but not spending', () => {
    renderWorkspace()
    // §8.3: neutral until a control is touched.
    expect(screen.getByText(/Choose a scenario to explore/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Increase New budget amount' }))
    // groceries raised to RM 150 → planned = 15000 + 25000 = 40000 (RM 400);
    // spending unchanged = RM 280.
    const status = screen.getByRole('status')
    expect(status.textContent).toContain('Fits the budget')
    expect(screen.getByText('Projected spending')).toBeInTheDocument()
    expect(screen.getAllByText('RM 400.00').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('RM 280.00').length).toBeGreaterThanOrEqual(2)
  })

  it('scenario B (projected expense) keeps planned budget unchanged and increases spending', () => {
    renderWorkspace()
    fireEvent.click(screen.getByRole('button', { name: /Add a planned expense/ }))
    fireEvent.click(screen.getByRole('button', { name: /^groceries/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Increase Additional amount' }))
    // planned stays RM 370; spending = 28000 + 15000 = 43000 (RM 430) → over budget.
    const status = screen.getByRole('status')
    expect(status.textContent).toContain('Over budget by')
    expect(screen.getAllByText('RM 430.00').length).toBeGreaterThanOrEqual(1)
  })

  it('reset returns draft, calculations and comparisons to the baseline', () => {
    renderWorkspace()
    fireEvent.click(screen.getByRole('button', { name: 'Increase New budget amount' }))
    fireEvent.click(screen.getByRole('button', { name: /Compare this scenario/ }))
    expect(screen.getByText(/Scenario comparison/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Reset scenario' }))
    // §8.4: Reset clears the ACTIVE scenario (After returns to Before, neutral
    // message returns). Saved comparisons are deliberately separate and have
    // their own "Clear saved comparisons" control.
    expect(screen.getByText(/Right now Before and After are identical/)).toBeInTheDocument()
    expect(screen.getByText('RM 100.00')).toBeInTheDocument()
    expect(screen.getByText(/Scenario comparison/)).toBeInTheDocument()
    // Clearing saved comparisons is a separate, clearly labelled action.
    expect(screen.getByRole('button', { name: 'Clear saved comparisons' })).toBeInTheDocument()
  })

  it('switching scenario kind resets the amount and adapts the category list', () => {
    renderWorkspace()
    fireEvent.click(screen.getByRole('button', { name: 'Increase New budget amount' }))
    // switch to utility_cost: amount resets to RM 100 default and only utility categories offered
    fireEvent.click(screen.getByRole('button', { name: /Adjust an expected utility bill/ }))
    expect(screen.getByRole('button', { name: 'Increase Additional amount' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Increase New budget amount' })).not.toBeInTheDocument()
    // utility category cards only
    expect(screen.queryByRole('button', { name: /^groceries/ })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /utility:electricity/ })).toBeInTheDocument()
  })

  it('never displays "Fits the budget" when the projected remaining is negative', () => {
    renderWorkspace()
    fireEvent.click(screen.getByRole('button', { name: /Add a planned expense/ }))
    fireEvent.click(screen.getByRole('button', { name: /^groceries/ }))
    const slider = screen.getByRole('slider', { name: 'Additional amount' })
    fireEvent.change(slider, { target: { value: '2000000' } })
    const status = screen.getByRole('status')
    expect(status.textContent).toContain('Over budget by')
    expect(status.textContent).not.toContain('Fits the budget')
  })

  it('omits per-member projection rather than showing a misleading equal split (§8.11)', () => {
    renderWorkspace()
    fireEvent.click(screen.getByRole('button', { name: /Add a planned expense/ }))
    fireEvent.click(screen.getByRole('button', { name: /^groceries/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Increase Additional amount' }))
    expect(screen.queryByText(/Projected spending per member/)).not.toBeInTheDocument()
  })
})
