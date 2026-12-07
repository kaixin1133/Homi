import { describe, expect, it } from 'vitest'
import {
  calculateMoveOutSettlement,
  moveOutOutcome,
  validateMoveOutInput,
  type MoveOutObligation,
} from '../features/finance/moveOut'
import type { MoveOutInput } from '../features/finance/moveOut'
import type { Payment } from '../features/finance/payments'

const payment = (overrides: Partial<Payment> = {}): Payment => ({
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
  ...overrides,
})

const obligation = (overrides: Partial<MoveOutObligation> = {}): MoveOutObligation => ({
  type: 'expense',
  id: 'e1',
  householdId: 'h1',
  totalSen: 10000,
  incurredDate: '2026-12-01',
  paidByUserId: 'user-a',
  participantUserIds: ['user-a', 'user-b'],
  allocation: null,
  ...overrides,
})

const baseInput: MoveOutInput = {
  householdId: 'h1',
  departingUserId: 'user-b',
  settlementDate: '2026-12-31',
  obligations: [obligation()],
  payments: [],
}

describe('validateMoveOutInput', () => {
  it('accepts a valid input', () => {
    expect(validateMoveOutInput(baseInput).isValid).toBe(true)
  })

  it('rejects invalid household, member, date, duplicates and wrong-household records', () => {
    const check = (patch: Partial<typeof baseInput>, codes: string[]) => {
      const result = validateMoveOutInput({ ...baseInput, ...patch })
      expect(result.issues.map((i) => i.code)).toEqual(expect.arrayContaining(codes))
    }
    check({ householdId: '' }, ['INVALID_HOUSEHOLD_ID'])
    check({ departingUserId: '' }, ['INVALID_MEMBER'])
    check({ settlementDate: '2026-13-40' }, ['INVALID_SETTLEMENT_DATE'])
    check({ obligations: [obligation(), obligation()] }, ['DUPLICATE_OBLIGATION'])
    check({ obligations: [{ ...obligation(), householdId: 'h2' }] }, ['OBLIGATION_WRONG_HOUSEHOLD'])
    check({ obligations: [{ ...obligation(), participantUserIds: ['user-a'] }] }, ['MEMBER_NOT_PARTICIPANT'])
    check({ payments: [payment(), payment({ id: 'p1' })] }, ['DUPLICATE_PAYMENT'])
    check({ payments: [{ ...payment(), householdId: 'h2' }] }, ['PAYMENT_WRONG_HOUSEHOLD'])
    check({ obligations: [{ ...obligation(), totalSen: -5 }] }, ['INVALID_RECORD'])
  })
})

describe('calculateMoveOutSettlement', () => {
  it('does not equal-split an obligation marked allocation-unavailable', () => {
    const { settlement } = calculateMoveOutSettlement({
      ...baseInput,
      obligations: [obligation({ type: 'utility_bill', allocationUnavailable: true })],
    })
    expect(settlement.lines).toEqual([])
    expect(settlement.totalResponsibilitySen).toBe(0)
  })

  it('gives a member with no obligations a settled position', () => {
    const { settlement } = calculateMoveOutSettlement({ ...baseInput, obligations: [] })
    expect(settlement.lines).toEqual([])
    expect(settlement.netSen).toBe(0)
    expect(moveOutOutcome(settlement.netSen)).toEqual({ kind: 'settled' })
  })

  it('charges an equal share of an unpaid expense owed to another payer', () => {
    const { settlement } = calculateMoveOutSettlement(baseInput)
    // 10000 split equally: b owes 5000 to a.
    expect(settlement.lines[0]!.memberShareSen).toBe(5000)
    expect(settlement.netSen).toBe(-5000)
    expect(moveOutOutcome(settlement.netSen)).toEqual({ kind: 'owes', amountSen: 5000 })
  })

  it('reduces the member debt by their own recorded payments', () => {
    const { settlement } = calculateMoveOutSettlement({ ...baseInput, payments: [payment({ amountSen: 2000 })] })
    expect(settlement.lines[0]!.memberPaidSen).toBe(2000)
    expect(settlement.netSen).toBe(-3000)
  })

  it('keeps fully settled obligations traceable and credits overpayment', () => {
    // b repays the full 10000 that a advanced — overshooting b's 5000 share
    // by 5000, so b ends up with a receivable.
    const { settlement } = calculateMoveOutSettlement({ ...baseInput, payments: [payment({ amountSen: 10000 })] })
    expect(settlement.lines[0]!.status).toBe('settled')
    expect(settlement.lines[0]!.outstandingSen).toBe(0)
    expect(settlement.netSen).toBe(5000)
    expect(moveOutOutcome(settlement.netSen)).toEqual({ kind: 'receives', amountSen: 5000 })
  })

  it('credits a departing member who advanced an obligation for others', () => {
    // b paid the bill; a and c owe b their shares.
    const bill = obligation({
      type: 'utility_bill',
      id: 'b1',
      totalSen: 24000,
      incurredDate: '2026-12-05',
      paidByUserId: 'user-b',
      participantUserIds: ['user-a', 'user-b', 'user-c'],
    })
    const { settlement } = calculateMoveOutSettlement({
      ...baseInput,
      obligations: [bill],
      payments: [],
    })
    // b advanced 24000, own share 8000 cancels: b should receive 16000.
    expect(settlement.netSen).toBe(16000)
    expect(moveOutOutcome(settlement.netSen)).toEqual({ kind: 'receives', amountSen: 16000 })
  })

  it('reduces the receivable when others have partially repaid', () => {
    const bill = obligation({
      type: 'utility_bill',
      id: 'b1',
      totalSen: 24000,
      paidByUserId: 'user-b',
      participantUserIds: ['user-a', 'user-b', 'user-c'],
    })
    const { settlement } = calculateMoveOutSettlement({
      ...baseInput,
      obligations: [bill],
      payments: [payment({ obligationType: 'utility_bill', obligationId: 'b1', payerUserId: 'user-a', amountSen: 4000 })],
    })
    expect(settlement.netSen).toBe(12000)
  })

  it('uses F1 allocation shares when provided', () => {
    const allocated = obligation({
      allocation: { allocations: [{ userId: 'user-a', allocatedSen: 7500 }, { userId: 'user-b', allocatedSen: 2500 }] },
    })
    const { settlement } = calculateMoveOutSettlement({ ...baseInput, obligations: [allocated] })
    expect(settlement.lines[0]!.memberShareSen).toBe(2500)
    expect(settlement.netSen).toBe(-2500)
  })

  it('excludes obligations incurred after the move-out date', () => {
    const { settlement } = calculateMoveOutSettlement({
      ...baseInput,
      obligations: [obligation({ incurredDate: '2027-01-05' })],
    })
    expect(settlement.lines).toEqual([])
    expect(settlement.netSen).toBe(0)
  })

  it('includes obligations on the move-out date itself (inclusive boundary)', () => {
    const { settlement } = calculateMoveOutSettlement({
      ...baseInput,
      obligations: [obligation({ incurredDate: '2026-12-31' })],
    })
    expect(settlement.lines.length).toBe(1)
  })

  it('includes bills issued before move-out even if the period overlaps it', () => {
    // Documented rule: issue date governs; no proration.
    const bill = obligation({
      type: 'utility_bill',
      id: 'b1',
      totalSen: 24000,
      incurredDate: '2026-12-05',
      paidByUserId: 'user-a',
      participantUserIds: ['user-a', 'user-b'],
    })
    const { settlement } = calculateMoveOutSettlement({
      ...baseInput,
      obligations: [bill],
      settlementDate: '2026-12-15',
    })
    expect(settlement.lines.length).toBe(1)
    expect(settlement.netSen).toBe(-12000)
  })

  it('aggregates mixed expenses and utility bills exactly', () => {
    const { settlement } = calculateMoveOutSettlement({
      ...baseInput,
      obligations: [
        obligation(),
        obligation({ type: 'utility_bill', id: 'b1', totalSen: 24000, incurredDate: '2026-12-05', paidByUserId: 'user-b', participantUserIds: ['user-a', 'user-b', 'user-c'] }),
      ],
    })
    // Expense: -5000 (owes a). Bill: b advanced, own share cancels, +16000 from a and c.
    expect(settlement.netSen).toBe(-5000 + 16000)
    expect(settlement.lines.length).toBe(2)
    // Traceable: each line's share reconciles within the obligation total.
    for (const line of settlement.lines) {
      expect(line.memberShareSen).toBeLessThanOrEqual(line.totalSen)
      expect(line.outstandingSen).toBeLessThanOrEqual(line.totalSen)
    }
  })

  it('handles multiple household members with deterministic equal shares', () => {
    const four = obligation({ participantUserIds: ['user-a', 'user-b', 'user-c', 'user-d'] })
    const { settlement } = calculateMoveOutSettlement({ ...baseInput, obligations: [four] })
    // 10000 / 4 = 2500 exactly.
    expect(settlement.lines[0]!.memberShareSen).toBe(2500)
  })

  it('absorbs the rounding remainder in the last participant position', () => {
    const odd = obligation({ totalSen: 10001, participantUserIds: ['user-a', 'user-b', 'user-c'] })
    const { settlement } = calculateMoveOutSettlement({ ...baseInput, obligations: [odd] })
    // b is the second participant: base share 3333.
    expect(settlement.lines[0]!.memberShareSen).toBe(3333)
  })

  it('falls back to an equal share when the member has no allocation entry', () => {
    const allocated = obligation({
      allocation: { allocations: [{ userId: 'user-a', allocatedSen: 10000 }] },
      participantUserIds: ['user-a', 'user-b'],
    })
    const { settlement } = calculateMoveOutSettlement({ ...baseInput, obligations: [allocated] })
    // Conservative default: half of the allocated total.
    expect(settlement.lines[0]!.memberShareSen).toBe(5000)
  })

  it('returns an empty settlement with issues for invalid input', () => {
    const { settlement, validation } = calculateMoveOutSettlement({ ...baseInput, householdId: '' })
    expect(validation.isValid).toBe(false)
    expect(settlement.netSen).toBe(0)
    expect(settlement.lines).toEqual([])
  })

  it('never counts a payment twice across obligations and calculations', () => {
    const input = { ...baseInput, payments: [payment({ amountSen: 2000 })] }
    const first = calculateMoveOutSettlement(input).settlement
    const second = calculateMoveOutSettlement(input).settlement
    expect(second).toEqual(first)
    // Both expense payments and bill payments are matched to their own obligation only.
    const mixed = calculateMoveOutSettlement({
      ...baseInput,
      obligations: [
        obligation(),
        obligation({ type: 'utility_bill', id: 'b1', totalSen: 24000, paidByUserId: 'user-a', participantUserIds: ['user-a', 'user-b'] }),
      ],
      payments: [payment({ amountSen: 2000 })],
    }).settlement
    expect(mixed.lines[0]!.memberPaidSen).toBe(2000)
    expect(mixed.lines[1]!.memberPaidSen).toBe(0)
  })
})

describe('moveOutOutcome wording helper', () => {
  it('translates the sign convention', () => {
    expect(moveOutOutcome(-5000)).toEqual({ kind: 'owes', amountSen: 5000 })
    expect(moveOutOutcome(16000)).toEqual({ kind: 'receives', amountSen: 16000 })
    expect(moveOutOutcome(0)).toEqual({ kind: 'settled' })
    expect(() => moveOutOutcome(1.5)).toThrow(TypeError)
  })
})
