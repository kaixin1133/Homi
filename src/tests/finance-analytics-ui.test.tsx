import { describe, expect, it, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AnalyticsView } from '../features/finance/ui/AnalyticsView'
import { resolveRange } from '../features/finance/ui/analyticsHelpers'
import type { AnalyticsObligation, AnalyticsPayment } from '../features/finance/analytics'

vi.mock('recharts', () => ({
  ResponsiveContainer: ({ children }: { children: React.ReactNode }) => <div data-testid="chart">{children}</div>,
  LineChart: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  BarChart: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  PieChart: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Line: () => null,
  Bar: () => null,
  Pie: () => null,
  Cell: () => null,
  XAxis: () => null,
  YAxis: () => null,
  CartesianGrid: () => null,
  Tooltip: () => null,
  Legend: () => null,
}))

const obligation = (overrides: Partial<AnalyticsObligation> = {}): AnalyticsObligation => ({
  type: 'expense',
  id: 'e1',
  householdId: 'h1',
  totalSen: 10000,
  incurredDate: '2026-12-10',
  category: 'groceries',
  paidByUserId: 'user-a',
  participantUserIds: ['user-a', 'user-b'],
  allocation: null,
  ...overrides,
})

const payment = (overrides: Partial<AnalyticsPayment> = {}): AnalyticsPayment => ({
  id: 'p1',
  householdId: 'h1',
  obligationType: 'expense',
  obligationId: 'e1',
  payerUserId: 'user-b',
  amountSen: 4000,
  paymentDate: '2026-12-15',
  ...overrides,
})

const memberNames = { 'user-a': 'Amy', 'user-b': 'Ben' }

const renderView = (props?: Partial<Parameters<typeof AnalyticsView>[0]>) =>
  render(
    <AnalyticsView
      obligations={[obligation(), obligation({ id: 'e2', category: 'rent', totalSen: 30000, incurredDate: '2026-12-01' })]}
      payments={[payment()]}
      budgets={[{ category: 'groceries', plannedSen: 12000 }]}
      budgetActualByCategory={new Map([['groceries', 8000]])}
      memberNames={memberNames}
      categoryLabel={(category) => category}
      today={{ start: '2026-12-05', end: '2026-12-05' }}
      {...props}
    />,
  )

describe('resolveRange', () => {
  it('resolves quick ranges deterministically', () => {
    const thisMonth = resolveRange({ quick: 'this_month', custom: { start: '2026-12-01', end: '2026-12-31' } }, '2026-12-05')
    expect(thisMonth.range).toEqual({ start: '2026-12-01', end: '2026-12-31' })
    const lastMonth = resolveRange({ quick: 'last_month', custom: { start: '', end: '' } }, '2026-01-15')
    expect(lastMonth.range.start).toBe('2025-12-01')
    expect(lastMonth.range.end).toBe('2025-12-31')
    const year = resolveRange({ quick: 'this_year', custom: { start: '', end: '' } }, '2026-12-05')
    expect(year.range).toEqual({ start: '2026-01-01', end: '2026-12-31' })
  })

  it('validates custom ranges and falls back with an error', () => {
    const bad = resolveRange({ quick: 'custom', custom: { start: '2026-12-31', end: '2026-12-01' } }, '2026-12-05')
    expect(bad.error).toContain('cannot be after')
    expect(bad.range.start).toBe('2026-12-01')
    const good = resolveRange({ quick: 'custom', custom: { start: '2026-11-01', end: '2026-11-30' } }, '2026-12-05')
    expect(good.error).toBeNull()
    expect(good.label).toBe('2026-11-01 to 2026-11-30')
  })
})

describe('AnalyticsView', () => {
  it('renders summary cards with obligations and payments distinct', () => {
    renderView()
    expect(screen.getAllByText('RM 400.00').length).toBeGreaterThan(0)
    expect(screen.getAllByText('RM 40.00').length).toBeGreaterThan(0)
    // Monetary 40% (RM 40 of RM 100); record completion 0% (0 of 1 settled) —
    // both render in the Payments made card with separate labels.
    expect(screen.getAllByText((_, el) => (el?.textContent ?? '').includes('Record completion 0%')).length).toBeGreaterThan(0)
    expect(screen.getByText('Monetary completion 10% · Record completion 0%')).toBeInTheDocument()
    expect(screen.getAllByText('RM 360.00').length).toBeGreaterThan(0)
  })

  it('shows rule-based insights derived from the data', () => {
    renderView()
    expect(screen.getAllByText((_, el) => (el?.textContent ?? '').includes('obligations remain outstanding')).length).toBeGreaterThan(0)
    expect(screen.getAllByText((_, el) => (el?.textContent ?? '').includes('is the largest obligation category')).length).toBeGreaterThan(0)
  })

  it('updates all sections when the date filter changes', async () => {
    const user = userEvent.setup()
    renderView()
    await user.selectOptions(screen.getByLabelText('Date range'), 'last_month')
    expect(screen.getByText('Nothing here yet')).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Date range'), 'this_month')
    expect(screen.queryByText('Nothing here yet')).not.toBeInTheDocument()
  })

  it('resets the filter', async () => {
    const user = userEvent.setup()
    renderView()
    await user.selectOptions(screen.getByLabelText('Date range'), 'last_month')
    expect(screen.getByText('Nothing here yet')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Reset' }))
    expect(screen.queryByText('Nothing here yet')).not.toBeInTheDocument()
  })

  it('validates a custom reversed range and shows the error', async () => {
    const user = userEvent.setup()
    renderView()
    await user.selectOptions(screen.getByLabelText('Date range'), 'custom')
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-31' } })
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-12-01' } })
    expect(screen.getByText(/cannot be after/)).toBeInTheDocument()
  })

  it('renders charts with accessible textual summaries', () => {
    renderView()
    expect(screen.getAllByRole('img', { name: /Monthly obligations/ }).length).toBe(1)
    expect(screen.getAllByText((_, el) => (el?.textContent ?? '').includes('Dec 2026: obligations RM 400.00, payments recorded RM 40.00')).length).toBeGreaterThan(0)
    expect(screen.getByText(/Groceries: RM 100.00/)).toBeInTheDocument()
  })

  it('renders the budget performance table', () => {
    renderView()
    expect(screen.getByText('Budget performance')).toBeInTheDocument()
    expect(screen.getAllByText('RM 120.00').length).toBeGreaterThan(0)
    expect(screen.getAllByText('RM 80.00').length).toBeGreaterThan(0)
    expect(screen.getAllByText('RM 40.00').length).toBeGreaterThan(0)
  })

  it('renders the member contribution summary', () => {
    renderView()
    expect(screen.getAllByText((_, el) => (el?.textContent ?? '').includes('responsible RM 200.00 · paid RM 0.00')).length).toBeGreaterThan(0)
    expect(screen.getAllByText((_, el) => (el?.textContent ?? '').includes('responsible RM 200.00 · paid RM 40.00')).length).toBeGreaterThan(0)
  })

  it('shows the empty state for an empty dataset', () => {
    renderView({ obligations: [], payments: [] })
    expect(screen.getByText('Nothing here yet')).toBeInTheDocument()
  })
})
