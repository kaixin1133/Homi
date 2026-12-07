import { describe, expect, it } from 'vitest'
import { suggestSettlements } from '../features/finance/settlements'
import { calculateHouseholdBalances } from '../features/finance/payments'
import type { MemberBalance } from '../features/finance/payments'

const balance = (userId: string, netSen: number): MemberBalance => ({ userId, netSen })

describe('suggestSettlements', () => {
  it('produces no transfers for a balanced household', () => {
    const result = suggestSettlements([balance('a', 0), balance('b', 0)])
    expect(result.isValid).toBe(true)
    expect(result.suggestions).toEqual([])
  })

  it('settles two members with one transfer', () => {
    const result = suggestSettlements([balance('a', 6000), balance('b', -6000)])
    expect(result.isValid).toBe(true)
    expect(result.suggestions).toEqual([{ fromUserId: 'b', toUserId: 'a', amountSen: 6000 }])
  })

  it('reduces three members to two transfers while preserving every net position', () => {
    // The PROJECT_CONTEXT.md example: A owes B 60, B owes C 40, A owes C 20.
    const result = suggestSettlements([balance('a', -6000), balance('b', 2000), balance('c', 4000)])
    expect(result.isValid).toBe(true)
    // Total paid by a (6000) equals total received by b and c (2000 + 4000).
    const paidByA = result.suggestions.filter((s) => s.fromUserId === 'a').reduce((acc, s) => acc + s.amountSen, 0)
    expect(paidByA).toBe(6000)
    const receivedBy = (userId: string) =>
      result.suggestions.filter((s) => s.toUserId === userId).reduce((acc, s) => acc + s.amountSen, 0)
    expect(receivedBy('b')).toBe(2000)
    expect(receivedBy('c')).toBe(4000)
    expect(result.suggestions.length).toBeLessThanOrEqual(2)
  })

  it('handles one member with a zero balance', () => {
    expect(suggestSettlements([balance('solo', 0)]).suggestions).toEqual([])
  })

  it('handles one-sen remainder cases exactly', () => {
    const result = suggestSettlements([balance('a', 1), balance('b', -1)])
    expect(result.suggestions).toEqual([{ fromUserId: 'b', toUserId: 'a', amountSen: 1 }])
  })

  it('handles uneven multi-member debts with exact net preservation', () => {
    const balances = [balance('a', -10000), balance('b', -3000), balance('c', 9000), balance('d', 4000)]
    const result = suggestSettlements(balances)
    expect(result.isValid).toBe(true)
    // Reconstruct the net from the suggestions: received − paid must equal the original.
    const netOf = (userId: string) =>
      result.suggestions.filter((s) => s.toUserId === userId).reduce((acc, s) => acc + s.amountSen, 0) -
      result.suggestions.filter((s) => s.fromUserId === userId).reduce((acc, s) => acc + s.amountSen, 0)
    for (const original of balances) {
      expect(netOf(original.userId)).toBe(original.netSen)
    }
  })

  it('is deterministic for identical inputs', () => {
    const balances = [balance('a', -5000), balance('b', 2000), balance('c', 3000)]
    const first = suggestSettlements(balances)
    const second = suggestSettlements(balances)
    expect(second).toEqual(first)
  })

  it('rejects duplicate members, invalid amounts and non-zero net totals', () => {
    expect(suggestSettlements([balance('a', 5), balance('a', 5)].map((b, i) => ({ ...b, userId: i === 0 ? 'a' : 'a' }))).isValid).toBe(false)
    expect(suggestSettlements([balance('a', Number.NaN)]).isValid).toBe(false)
    expect(suggestSettlements([balance('a', 1.5)]).isValid).toBe(false)
    expect(suggestSettlements([balance('a', 5), balance('b', 3)].map((b) => b)).issues.some((i) => i.code === 'NET_NOT_ZERO')).toBe(true)
  })

  it('integrates with calculateHouseholdBalances end-to-end', () => {
    // Household: expense 10000 paid by a, shares 5000/5000; b paid 2000 back.
    const balances = calculateHouseholdBalances(
      [
        {
          type: 'expense',
          id: 'e1',
          householdId: 'h1',
          totalSen: 10000,
          paidByUserId: 'user-a',
          status: 'partially_settled',
          participantUserIds: ['user-a', 'user-b'],
        },
      ],
      [
        {
          id: 'p1',
          householdId: 'h1',
          obligationType: 'expense',
          obligationId: 'e1',
          payerUserId: 'user-b',
          recipientUserId: null,
          amountSen: 2000,
          paymentDate: '2026-12-10',
          method: null,
          note: null,
          status: 'confirmed',
          createdAt: '2026-12-10T10:00:00.000Z',
          updatedAt: '2026-12-10T10:00:00.000Z',
        },
      ],
    )
    expect(balances.reduce((acc, x) => acc + x.netSen, 0)).toBe(0)
    const result = suggestSettlements(balances)
    expect(result.isValid).toBe(true)
    // The suggestion transfers exactly b's remaining debt to a.
    expect(result.suggestions).toEqual([{ fromUserId: 'user-b', toUserId: 'user-a', amountSen: 3000 }])
  })
})
