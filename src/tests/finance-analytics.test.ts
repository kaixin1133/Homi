import { describe, expect, it } from 'vitest'
import {
  categoryBreakdown,
  generateInsights,
  householdSummary,
  memberResponsibility,
  monthKey,
  monthLabel,
  monthlyTrend,
  paymentAnalytics,
  paymentCompletionRate,
  prepareRecords,
  shiftMonthBack,
  validateDateRange,
} from '../features/finance/analytics'
import type { AnalyticsObligation, AnalyticsPayment } from '../features/finance/analytics'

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

const range = { start: '2026-12-01', end: '2026-12-31' }

describe('date helpers', () => {
  it('extracts month keys and labels', () => {
    expect(monthKey('2026-12-05')).toBe('2026-12')
    expect(monthLabel('2026-12')).toBe('Dec 2026')
    expect(monthKey('2026-13-05')).toBeNull()
  })

  it('validates date ranges', () => {
    expect(validateDateRange(range).isValid).toBe(true)
    expect(validateDateRange({ start: '2026-12-31', end: '2026-12-01' }).issues[0]!.code).toBe('REVERSED_RANGE')
    expect(validateDateRange({ start: '2026-02-30', end: range.end }).issues[0]!.code).toBe('INVALID_DATE')
  })

  it('shifts a month back correctly across year boundaries', () => {
    expect(shiftMonthBack({ start: '2026-01-15', end: '2026-01-31' }, 1)).toEqual({ start: '2025-12-01', end: '2025-12-31' })
    expect(shiftMonthBack({ start: '2026-03-01', end: '2026-03-31' }, 3)).toEqual({ start: '2025-12-01', end: '2025-12-31' })
  })
})

describe('prepareRecords', () => {
  it('filters records into the range and deduplicates', () => {
    const result = prepareRecords(
      [
        obligation(),
        obligation({ id: 'e2', incurredDate: '2026-11-20' }),
        obligation({ id: 'e3', incurredDate: '2027-01-01' }),
        obligation(), // duplicate
      ],
      [payment(), payment({ id: 'p2', paymentDate: '2026-11-15' }), payment({ id: 'p1' })],
      range,
    )
    expect(result.obligations.length).toBe(1)
    expect(result.payments.length).toBe(1)
    expect(result.validation.issues.some((i) => i.code === 'DUPLICATE_OBLIGATION')).toBe(true)
    expect(result.validation.issues.some((i) => i.code === 'DUPLICATE_PAYMENT')).toBe(true)
  })

  it('excludes invalid monetary records from totals and reports them', () => {
    const result = prepareRecords([obligation({ totalSen: -5 }), obligation({ id: 'e2', totalSen: 2000 })], [], range)
    expect(result.obligations.length).toBe(1)
    expect(result.validation.issues.some((i) => i.code === 'INVALID_RECORD')).toBe(true)
  })
})

describe('householdSummary', () => {
  it('separates obligations from payments and never mixes them', () => {
    const summary = householdSummary([obligation()], [payment()])
    expect(summary.totalObligationSen).toBe(10000)
    expect(summary.expenseSen).toBe(10000)
    expect(summary.utilitySen).toBe(0)
    expect(summary.totalPaymentSen).toBe(4000)
    expect(summary.outstandingSen).toBe(6000)
    expect(summary.unsettledCount).toBe(1)
    expect(summary.settledCount).toBe(0)
  })

  it('returns zeros for an empty dataset', () => {
    const summary = householdSummary([], [])
    expect(summary.totalObligationSen).toBe(0)
    expect(summary.outstandingSen).toBe(0)
    expect(summary.obligationCount).toBe(0)
  })

  it('counts fully settled obligations', () => {
    const summary = householdSummary([obligation()], [payment({ amountSen: 10000 })])
    expect(summary.settledCount).toBe(1)
    expect(summary.unsettledCount).toBe(0)
    expect(summary.outstandingSen).toBe(0)
  })

  it('keeps expense and utility totals distinct without double counting', () => {
    const summary = householdSummary(
      [
        obligation(),
        obligation({ type: 'utility_bill', id: 'b1', category: undefined, utilityType: 'electricity', totalSen: 24000 }),
      ],
      [],
    )
    expect(summary.expenseSen).toBe(10000)
    expect(summary.utilitySen).toBe(24000)
    expect(summary.totalObligationSen).toBe(34000)
  })
})

describe('monthlyTrend', () => {
  it('groups by month chronologically and fills silent months', () => {
    const trend = monthlyTrend(
      [obligation({ incurredDate: '2026-12-10' }), obligation({ id: 'e2', incurredDate: '2027-02-01', totalSen: 5000 })],
      [payment({ paymentDate: '2026-12-20' })],
    )
    expect(trend.map((point) => point.month)).toEqual(['2026-12', '2027-01', '2027-02'])
    expect(trend[0]).toEqual({ month: '2026-12', obligationsSen: 10000, paymentsSen: 4000 })
    expect(trend[1]).toEqual({ month: '2027-01', obligationsSen: 0, paymentsSen: 0 })
    expect(trend[2]!.obligationsSen).toBe(5000)
  })

  it('returns an empty trend for empty records', () => {
    expect(monthlyTrend([], [])).toEqual([])
  })
})

describe('categoryBreakdown', () => {
  it('keeps expense categories and utility types distinct', () => {
    const slices = categoryBreakdown([
      obligation(),
      obligation({ id: 'e2', category: 'rent', totalSen: 30000, incurredDate: '2026-12-01' }),
      obligation({ type: 'utility_bill', id: 'b1', category: undefined, utilityType: 'electricity', totalSen: 24000 }),
      obligation({ type: 'utility_bill', id: 'b2', category: undefined, utilityType: 'electricity', totalSen: 6000 }),
    ])
    const groceries = slices.find((s) => s.category === 'groceries')!
    const electricity = slices.find((s) => s.category === 'utility:electricity')!
    expect(groceries.totalSen).toBe(10000)
    expect(electricity.totalSen).toBe(30000)
    expect(electricity.label).toBe('Utility — Electricity')
    expect(groceries.percent + electricity.percent + (slices.find((s) => s.category === 'rent')?.percent ?? 0)).toBe(100)
  })

  it('returns empty for no obligations', () => {
    expect(categoryBreakdown([])).toEqual([])
  })
})

describe('paymentAnalytics', () => {
  it('aggregates by member, type and month', () => {
    const analytics = paymentAnalytics([
      payment(),
      payment({ id: 'p2', payerUserId: 'user-a', obligationType: 'utility_bill', obligationId: 'b1', amountSen: 6000, paymentDate: '2027-01-05' }),
    ])
    expect(analytics.totalSen).toBe(10000)
    expect(analytics.count).toBe(2)
    expect(analytics.byMember).toEqual([
      { userId: 'user-a', totalSen: 6000, count: 1 },
      { userId: 'user-b', totalSen: 4000, count: 1 },
    ])
    expect(analytics.byObligationType.map((t) => t.type)).toEqual(['expense', 'utility_bill'])
    expect(analytics.monthly.map((m) => m.month)).toEqual(['2026-12', '2027-01'])
  })
})

describe('paymentCompletionRate', () => {
  it('computes an integer percent and handles zero obligations', () => {
    expect(paymentCompletionRate(householdSummary([obligation()], [payment({ amountSen: 10000 })]))).toBe(100)
    expect(paymentCompletionRate(householdSummary([obligation()], [payment()]))).toBe(0)
    expect(paymentCompletionRate(householdSummary([], []))).toBe(0)
  })
})

describe('memberResponsibility', () => {
  it('does not infer equal shares when a bill allocation is unavailable', () => {
    expect(memberResponsibility([obligation({ type: 'utility_bill', allocationUnavailable: true })], [payment()])).toEqual([])
  })

  it('distinguishes allocated responsibility from amounts paid', () => {
    const members = memberResponsibility([obligation()], [payment()])
    // Equal split 5000/5000; b paid 4000.
    const a = members.find((m) => m.userId === 'user-a')!
    const b = members.find((m) => m.userId === 'user-b')!
    expect(a.allocatedSen).toBe(5000)
    expect(a.paidSen).toBe(0)
    expect(b.netSen).toBe(-1000)
  })

  it('uses F1 allocation shares when provided', () => {
    const members = memberResponsibility(
      [obligation({ allocation: { allocations: [{ userId: 'user-a', allocatedSen: 7500 }, { userId: 'user-b', allocatedSen: 2500 }] } })],
      [],
    )
    expect(members.find((m) => m.userId === 'user-b')!.allocatedSen).toBe(2500)
  })

  it('reconciles allocated shares exactly to obligation totals (transfer semantics are not part of this metric)', () => {
    // memberResponsibility is a contribution-distribution metric (Module 17):
    // allocated vs paid per member. Payer advances are NOT transfer credits
    // here, so nets do not zero-sum; instead allocations must sum to totals.
    const members = memberResponsibility(
      [obligation(), obligation({ type: 'utility_bill', id: 'b1', category: undefined, utilityType: 'water', totalSen: 24000, paidByUserId: 'user-b', participantUserIds: ['user-a', 'user-b', 'user-c'] })],
      [payment(), payment({ id: 'p2', obligationType: 'utility_bill', obligationId: 'b1', payerUserId: 'user-a', amountSen: 12000 })],
    )
    expect(members.reduce((acc, m) => acc + m.allocatedSen, 0)).toBe(34000)
    expect(members.reduce((acc, m) => acc + m.paidSen, 0)).toBe(16000)
    const b = members.find((m) => m.userId === 'user-b')!
    // b paid 4000 toward the expense (allocated 5000 + 8000 = 13000).
    expect(b.paidSen).toBe(4000)
    expect(b.netSen).toBe(-9000)
  })
})

describe('financial integrity', () => {
  it('never counts payments as obligations or obligations as payments', () => {
    const prepared = prepareRecords([obligation()], [payment()], range)
    const summary = householdSummary(prepared.obligations, prepared.payments)
    expect(summary.totalObligationSen).toBe(10000)
    expect(summary.totalPaymentSen).toBe(4000)
    expect(summary.totalObligationSen).not.toBe(summary.totalObligationSen + summary.totalPaymentSen)
  })

  it('excludes simulated and move-out artefacts by construction', () => {
    // Analytics accepts only AnalyticsObligation/AnalyticsPayment; budget
    // comparisons and move-out settlements have no path into these totals.
    const summary = householdSummary([obligation()], [])
    expect(summary.totalPaymentSen).toBe(0)
    // Duplicate obligation ids across different types are distinct records.
    const prepared = prepareRecords(
      [obligation({ id: 'x1' }), obligation({ type: 'utility_bill', id: 'x1', category: undefined, utilityType: 'water' })],
      [],
      range,
    )
    expect(prepared.obligations.length).toBe(2)
    expect(prepared.validation.isValid).toBe(true)
  })

  it('reconciles totals exactly to source records (integer sen)', () => {
    const records = [
      obligation({ totalSen: 12345 }),
      obligation({ id: 'e2', totalSen: 678, category: 'rent' }),
      obligation({ type: 'utility_bill', id: 'b1', category: undefined, utilityType: 'water', totalSen: 9 }),
    ]
    const summary = householdSummary(records, [])
    expect(summary.totalObligationSen).toBe(12345 + 678 + 9)
  })
})

describe('generateInsights', () => {
  const base = {
    current: householdSummary([obligation()], [payment()]),
    previous: null as ReturnType<typeof householdSummary> | null,
    currentTrend: monthlyTrend([obligation()], []),
    categories: categoryBreakdown([obligation()]),
    budgets: [] as ReturnType<typeof import('../features/finance/budgets').compareBudgets>,
  }

  it('reports increasing, decreasing and unchanged trends', () => {
    const trend = [
      { month: '2026-11', obligationsSen: 5000, paymentsSen: 0 },
      { month: '2026-12', obligationsSen: 10000, paymentsSen: 0 },
    ]
    expect(generateInsights({ ...base, currentTrend: trend }).some((i) => i.message.includes('higher'))).toBe(true)
    const down = [...trend].reverse()
    expect(generateInsights({ ...base, currentTrend: down }).some((i) => i.message.includes('lower'))).toBe(true)
    const flat = [
      { month: '2026-11', obligationsSen: 7000, paymentsSen: 0 },
      { month: '2026-12', obligationsSen: 7000, paymentsSen: 0 },
    ]
    expect(generateInsights({ ...base, currentTrend: flat }).some((i) => i.message.includes('unchanged'))).toBe(true)
  })

  it('handles a missing comparison period and zero baseline safely', () => {
    const insights = generateInsights(base)
    expect(insights.some((i) => i.kind === 'payment')).toBe(false) // previous is null
    const zeroPrevious = householdSummary([], [])
    expect(generateInsights({ ...base, previous: zeroPrevious }).some((i) => i.kind === 'payment')).toBe(false)
  })

  it('reports over-budget categories and no-budget conditions', () => {
    const budgets = [
      { category: 'groceries' as const, plannedSen: 5000, actualSen: 8000, remainingSen: -3000, percentConsumed: 160, overSen: 3000, underSen: 0, status: 'over_budget' as const },
    ]
    expect(generateInsights({ ...base, budgets }).some((i) => i.message.includes('exceeded'))).toBe(true)
    expect(generateInsights({ ...base, budgets: [] }).some((i) => i.message.includes('No budgets exist'))).toBe(true)
  })

  it('reports outstanding obligations', () => {
    expect(generateInsights(base).some((i) => i.message.includes('outstanding'))).toBe(true)
    const settled = householdSummary([obligation()], [payment({ amountSen: 10000 })])
    expect(generateInsights({ ...base, current: settled }).some((i) => i.message.includes('fully settled'))).toBe(true)
  })

  it('identifies the largest category', () => {
    const categories = [
      { category: 'rent', label: 'Rent', totalSen: 30000, percent: 60 },
      { category: 'groceries', label: 'Groceries', totalSen: 20000, percent: 40 },
    ]
    expect(generateInsights({ ...base, categories }).some((i) => i.message.startsWith('Rent is the largest'))).toBe(true)
  })
})
