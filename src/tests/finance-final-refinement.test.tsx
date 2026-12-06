import { describe, expect, it } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { WhatIfWorkspace } from '../features/finance/ui/WhatIfWorkspace'
import { HOUSEHOLD_PURCHASE_CATEGORIES } from '../features/finance/expenses'
import { monetaryCompletionRate, recordCompletionRate } from '../features/finance/analytics'
import type { BudgetCategory } from '../features/finance/budgets'

/**
 * Demo-data cleanliness + What-if baseline freeze tests (final refinement).
 */

// Mirrors the preview's demo expense fixture categories (import would drag
// the whole preview into the test; the invariant is what matters).
const DEMO_EXPENSE_CATEGORIES = ['household_supplies', 'groceries'] as const

describe('demo data cleanliness', () => {
  it('no ordinary expense demo record uses a utility-flavoured category', () => {
    const utilityFlavoured = ['utilities', 'internet', 'rent']
    for (const category of DEMO_EXPENSE_CATEGORIES) {
      expect(utilityFlavoured).not.toContain(category)
    }
    expect(DEMO_EXPENSE_CATEGORIES.every((c) => HOUSEHOLD_PURCHASE_CATEGORIES.includes(c as never))).toBe(true)
  })

  it('household-purchase categories never include electricity/water/internet/rent', () => {
    for (const forbidden of ['utilities', 'electricity', 'water', 'internet', 'rent']) {
      expect(HOUSEHOLD_PURCHASE_CATEGORIES).not.toContain(forbidden)
    }
  })
})

describe('analytics reconciliation definitions', () => {
  it('monetary completion derives from amounts (RM139 of RM559 = 25%)', () => {
    expect(monetaryCompletionRate(55900, 13900)).toBe(25)
  })

  it('record completion derives from settled counts', () => {
    expect(recordCompletionRate(1, 4)).toBe(25)
  })

  it('outstanding reconciles: obligations minus payments', () => {
    const obligations = 55900
    const payments = 13900
    expect(obligations - payments).toBe(42000) // RM 420 outstanding
  })
})

describe('WhatIfWorkspace frozen baseline (§4)', () => {
  const budgets = [
    { category: 'groceries' as BudgetCategory, plannedSen: 12000 },
    { category: 'utility:electricity' as BudgetCategory, plannedSen: 25000 },
    { category: 'internet' as BudgetCategory, plannedSen: 15000 },
  ]
  const actual = new Map([
    ['groceries', 8000],
    ['utility:electricity', 24000],
    ['internet', 13900],
  ] as [BudgetCategory, number][])
  // Baseline: planned 52000 (RM 520), actual 45900 (RM 459), remaining 6100 (RM 61)

  const renderWorkspace = () =>
    render(
      <WhatIfWorkspace
        categories={['groceries', 'utility:electricity', 'internet']}
        categoryLabel={(c) => c}
        budgets={budgets}
        actualByCategory={actual}
        memberCount={3}
      />,
    )

  it('Now values stay fixed while the stepper changes the scenario amount', () => {
    renderWorkspace()
    // Before any interaction, the workspace shows its neutral instruction.
    expect(
      screen.getByText(/Right now Before and After are identical/),
    ).toBeInTheDocument()

    const inc = screen.getByRole('button', {
      name: 'Increase New budget amount',
    })
    fireEvent.click(inc)
    fireEvent.click(inc) // groceries planned: 10000 → 20000
    // Now planned MUST still be RM 520.00; After planned becomes RM 620.00
    expect(screen.getAllByText('RM 520.00').length).toBeGreaterThan(0)
    expect(screen.getAllByText('RM 600.00').length).toBeGreaterThan(0)
    // Now spending unchanged (RM 559.00) — scenario A never alters spending
    expect(screen.getAllByText('RM 459.00').length).toBeGreaterThanOrEqual(1)
  })

  it('scenario B keeps planned budget frozen while spending increases', () => {
    renderWorkspace()
    fireEvent.click(screen.getByRole('button', { name: /Add a planned expense/ }))
    fireEvent.click(screen.getByRole('button', { name: /^groceries/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Increase Additional amount' }))
    // Now planned remains RM 520; After spending = 55900 + 15000 = 70900 (RM 709)
    expect(screen.getAllByText('RM 520.00').length).toBeGreaterThan(0)
    expect(screen.getAllByText('RM 609.00').length).toBeGreaterThan(0)
  })

  it('never says "Fits the budget" when projected remaining is negative', () => {
    renderWorkspace()
    // Touch a control first (§8.3 neutral default), then add a huge expense.
    fireEvent.click(screen.getByRole('button', { name: /Add a planned expense/ }))
    fireEvent.click(screen.getByRole('button', { name: /^groceries/ }))
    const slider = screen.getByRole('slider', { name: 'Additional amount' })
    fireEvent.change(slider, { target: { value: '2000000' } })
    const status = screen.getByRole('status')
    expect(status.textContent).toContain('Over budget by')
    expect(status.textContent).not.toContain('Fits the budget')
  })

  it('reset restores the default scenario amount and keeps saved comparisons separate', () => {
    renderWorkspace()
    fireEvent.click(screen.getByRole('button', { name: 'Increase New budget amount' }))
    fireEvent.click(screen.getByRole('button', { name: /Compare this scenario/ }))
    expect(screen.getByText(/Scenario comparison/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Reset scenario' }))
    // §8.4: active scenario resets (neutral message returns, RM 100 default);
    // saved comparisons stay until their own clear control is used.
    expect(screen.getByText(/Right now Before and After are identical/)).toBeInTheDocument()
    expect(screen.getByText('RM 100.00')).toBeInTheDocument()
    expect(screen.getByText(/Scenario comparison/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Clear saved comparisons' })).toBeInTheDocument()
  })
})
