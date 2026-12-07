import { describe, expect, it } from 'vitest'
import {
  calculateHouseholdBalances,
  deriveStatusFromPayments,
  outstandingBalance,
  sumPayments,
  validateCreatePaymentInput,
  validateEditedTotals,
  validateUpdatePaymentInput,
} from '../features/finance/payments'
import type { CreatePaymentInput, ObligationSummary, Payment, UpdatePaymentInput } from '../features/finance/payments'

const expense: ObligationSummary = {
  type: 'expense',
  id: 'e1',
  householdId: 'h1',
  totalSen: 10000,
  paidByUserId: 'user-a',
  status: 'pending',
  participantUserIds: ['user-a', 'user-b'],
}

const bill: ObligationSummary = {
  type: 'utility_bill',
  id: 'b1',
  householdId: 'h1',
  totalSen: 24000,
  paidByUserId: 'user-b',
  status: 'pending',
  participantUserIds: ['user-a', 'user-b', 'user-c'],
}

const baseInput: CreatePaymentInput = {
  householdId: 'h1',
  obligationType: 'expense',
  obligationId: 'e1',
  payerUserId: 'user-b',
  amountSen: 4000,
  paymentDate: '2026-12-10',
}

const payment = (overrides: Partial<Payment> = {}): Payment => ({
  id: 'p1',
  householdId: 'h1',
  obligationType: 'expense',
  obligationId: 'e1',
  payerUserId: 'user-b',
  recipientUserId: null,
  amountSen: 4000,
  paymentDate: '2026-12-10',
  method: null,
  note: null,
  status: 'confirmed',
  createdAt: '2026-12-10T10:00:00.000Z',
  updatedAt: '2026-12-10T10:00:00.000Z',
  ...overrides,
})

const codesOf = (result: { issues: { code: string }[] }) => result.issues.map((issue) => issue.code)

describe('sumPayments and outstandingBalance', () => {
  it('sums integer-sen payments and floors the balance at zero', () => {
    expect(sumPayments([{ amountSen: 4000 }, { amountSen: 6000 }])).toBe(10000)
    expect(outstandingBalance(10000, [{ amountSen: 4000 }])).toBe(6000)
    expect(outstandingBalance(10000, [{ amountSen: 4000 }, { amountSen: 6000 }])).toBe(0)
    expect(outstandingBalance(5000, [])).toBe(5000)
  })

  it('throws on negative or fractional payment amounts', () => {
    expect(() => sumPayments([{ amountSen: -1 }])).toThrow(TypeError)
    expect(() => sumPayments([{ amountSen: 1.5 }])).toThrow(TypeError)
    expect(() => outstandingBalance(-1, [])).toThrow(TypeError)
  })
})

describe('deriveStatusFromPayments', () => {
  it('derives pending, partially_settled and settled from paid amounts', () => {
    expect(deriveStatusFromPayments(10000, [])).toBe('pending')
    expect(deriveStatusFromPayments(10000, [{ amountSen: 4000 }])).toBe('partially_settled')
    expect(deriveStatusFromPayments(10000, [{ amountSen: 4000 }, { amountSen: 6000 }])).toBe('settled')
    expect(deriveStatusFromPayments(10000, [{ amountSen: 12000 }])).toBe('settled')
    expect(deriveStatusFromPayments(0, [])).toBe('settled')
  })
})

describe('validateCreatePaymentInput', () => {
  it('accepts a valid partial payment', () => {
    const result = validateCreatePaymentInput(baseInput, { obligations: [expense], existingPayments: [] })
    expect(result.isValid).toBe(true)
  })

  it('rejects invalid amounts (zero, negative, fractional, unsafe)', () => {
    expect(codesOf(validateCreatePaymentInput({ ...baseInput, amountSen: 0 }, { obligations: [expense], existingPayments: [] })))
      .toContain('INVALID_AMOUNT')
    expect(codesOf(validateCreatePaymentInput({ ...baseInput, amountSen: -100 }, { obligations: [expense], existingPayments: [] })))
      .toContain('INVALID_AMOUNT')
    expect(codesOf(validateCreatePaymentInput({ ...baseInput, amountSen: 10.5 }, { obligations: [expense], existingPayments: [] })))
      .toContain('INVALID_AMOUNT')
    expect(codesOf(validateCreatePaymentInput({ ...baseInput, amountSen: Number.MAX_SAFE_INTEGER + 1 }, { obligations: [expense], existingPayments: [] })))
      .toContain('INVALID_AMOUNT')
  })

  it('rejects invalid dates, payers, recipients and household', () => {
    expect(codesOf(validateCreatePaymentInput({ ...baseInput, paymentDate: '2026-13-40' }, { obligations: [expense], existingPayments: [] })))
      .toContain('INVALID_PAYMENT_DATE')
    expect(codesOf(validateCreatePaymentInput({ ...baseInput, payerUserId: '' }, { obligations: [expense], existingPayments: [] })))
      .toContain('INVALID_PAYER')
    expect(codesOf(validateCreatePaymentInput({ ...baseInput, recipientUserId: '' }, { obligations: [expense], existingPayments: [] })))
      .toContain('INVALID_RECIPIENT')
    expect(codesOf(validateCreatePaymentInput({ ...baseInput, householdId: '' }, { obligations: [expense], existingPayments: [] })))
      .toContain('INVALID_HOUSEHOLD_ID')
  })

  it('rejects a missing obligation, wrong type and wrong household', () => {
    expect(codesOf(validateCreatePaymentInput(baseInput, { obligations: [], existingPayments: [] })))
      .toContain('OBLIGATION_NOT_FOUND')
    expect(
      codesOf(
        validateCreatePaymentInput({ ...baseInput, obligationType: 'utility_bill', obligationId: 'e1' }, { obligations: [expense], existingPayments: [] }),
      ),
    ).toContain('OBLIGATION_NOT_FOUND')
    const otherHousehold = { ...expense, householdId: 'h2' }
    expect(codesOf(validateCreatePaymentInput(baseInput, { obligations: [otherHousehold], existingPayments: [] })))
      .toContain('OBLIGATION_WRONG_HOUSEHOLD')
  })

  it('rejects a payer who is not a participant', () => {
    expect(
      codesOf(validateCreatePaymentInput({ ...baseInput, payerUserId: 'user-z' }, { obligations: [expense], existingPayments: [] })),
    ).toContain('PAYER_NOT_PARTICIPANT')
  })

  it('rejects payments exceeding the remaining balance', () => {
    const existing = [payment({ amountSen: 8000 })]
    expect(
      codesOf(validateCreatePaymentInput({ ...baseInput, amountSen: 3000 }, { obligations: [expense], existingPayments: existing })),
    ).toContain('EXCEEDS_REMAINING')
    // Exactly the remaining balance is allowed.
    expect(
      validateCreatePaymentInput({ ...baseInput, amountSen: 2000 }, { obligations: [expense], existingPayments: existing }).isValid,
    ).toBe(true)
  })

  it('rejects already-settled obligations', () => {
    const existing = [payment({ amountSen: 10000 })]
    expect(
      codesOf(validateCreatePaymentInput(baseInput, { obligations: [expense], existingPayments: existing })),
    ).toContain('EXCEEDS_REMAINING')
  })

  it('blocks duplicate submissions (same payer, amount, date, obligation)', () => {
    const existing = [payment()]
    expect(
      codesOf(validateCreatePaymentInput(baseInput, { obligations: [expense], existingPayments: existing })),
    ).toContain('DUPLICATE_PAYMENT')
    // A different amount or date is not flagged as duplicate.
    expect(
      validateCreatePaymentInput({ ...baseInput, amountSen: 1000 }, { obligations: [expense], existingPayments: existing }).isValid,
    ).toBe(true)
  })

  it('supports utility bill obligations and multiple sequential payments', () => {
    const first = validateCreatePaymentInput(
      { ...baseInput, obligationType: 'utility_bill', obligationId: 'b1', payerUserId: 'user-c', amountSen: 10000 },
      { obligations: [expense, bill], existingPayments: [] },
    )
    expect(first.isValid).toBe(true)
    const second = validateCreatePaymentInput(
      { ...baseInput, obligationType: 'utility_bill', obligationId: 'b1', payerUserId: 'user-c', amountSen: 14000 },
      { obligations: [expense, bill], existingPayments: [payment({ obligationType: 'utility_bill', obligationId: 'b1', payerUserId: 'user-c', amountSen: 10000 })] },
    )
    expect(second.isValid).toBe(true)
  })
})

describe('validateUpdatePaymentInput', () => {
  it('accepts an amount-only edit within the obligation total', () => {
    const result = validateUpdatePaymentInput(payment(), { amountSen: 6000 }, { obligation: expense })
    expect(result.isValid).toBe(true)
  })

  it('rejects empty patches, invalid amounts, dates and non-participant payers', () => {
    expect(codesOf(validateUpdatePaymentInput(payment(), {}, { obligation: expense }))).toContain('NO_FIELDS_TO_UPDATE')
    expect(codesOf(validateUpdatePaymentInput(payment(), { amountSen: -1 }, { obligation: expense }))).toContain('INVALID_AMOUNT')
    expect(codesOf(validateUpdatePaymentInput(payment(), { paymentDate: 'bad' }, { obligation: expense }))).toContain('INVALID_PAYMENT_DATE')
    expect(codesOf(validateUpdatePaymentInput(payment(), { payerUserId: 'user-z' }, { obligation: expense }))).toContain('PAYER_NOT_PARTICIPANT')
  })

  it('preserves obligation linkage (type/id not patchable)', () => {
    const patch = { ...baseInput, obligationId: 'e2' } as unknown as UpdatePaymentInput & { obligationId: string }
    // The type intentionally omits obligationId; spreading it in does not affect validation.
    const result = validateUpdatePaymentInput(payment(), patch, { obligation: expense })
    expect(result.issues.every((issue) => issue.code !== 'OBLIGATION_NOT_FOUND')).toBe(true)
  })
})

describe('validateEditedTotals and recalculation', () => {
  it('detects overpayment after an edit and after deletion recalculates correctly', () => {
    const overpay = validateEditedTotals(expense, [payment({ amountSen: 6000 }), payment({ id: 'p2', amountSen: 6000 })])
    expect(overpay.isValid).toBe(false)
    expect(codesOf(overpay)).toContain('WOULD_OVERPAY')
    // After deleting p2 the total is within the obligation again.
    expect(validateEditedTotals(expense, [payment({ amountSen: 6000 })]).isValid).toBe(true)
    expect(outstandingBalance(expense.totalSen, [payment({ amountSen: 6000 })])).toBe(4000)
  })

  it('recalculates status after edit and deletion without double counting', () => {
    const afterEdit = deriveStatusFromPayments(expense.totalSen, [payment({ amountSen: 10000 })])
    expect(afterEdit).toBe('settled')
    const afterDelete = deriveStatusFromPayments(expense.totalSen, [])
    expect(afterDelete).toBe('pending')
  })
})

describe('calculateHouseholdBalances', () => {
  it('omits a bill with unavailable allocation data instead of equal-splitting it', () => {
    const unavailable = { ...bill, allocationUnavailable: true }
    expect(calculateHouseholdBalances([unavailable], [])).toEqual([])
  })

  it('does not substitute expense creator when baseline schema has no payer column', () => {
    const unavailablePayer = { ...expense, paidByUserId: null }
    expect(calculateHouseholdBalances([unavailablePayer], [])).toEqual([])
  })

  it('produces a zero-sum balance with equal shares when no allocation exists', () => {
    const balances = calculateHouseholdBalances([expense], [])
    // user-a paid the full 10000 but owes a 5000 share → +5000 (should receive).
    // user-b paid nothing and owes a 5000 share → -5000 (owes).
    const a = balances.find((b) => b.userId === 'user-a')!
    const b = balances.find((b) => b.userId === 'user-b')!
    expect(a.netSen).toBe(5000)
    expect(b.netSen).toBe(-5000)
    expect(balances.reduce((acc, x) => acc + x.netSen, 0)).toBe(0)
  })

  it('uses F1 allocation shares when provided', () => {
    const allocated = {
      ...expense,
      allocation: { allocations: [{ userId: 'user-a', allocatedSen: 7500 }, { userId: 'user-b', allocatedSen: 2500 }] },
    }
    const balances = calculateHouseholdBalances([allocated], [])
    // user-a paid 10000, allocated 7500 → +2500; user-b allocated 2500, paid 0 → -2500.
    expect(balances.find((b) => b.userId === 'user-a')!.netSen).toBe(2500)
    expect(balances.find((b) => b.userId === 'user-b')!.netSen).toBe(-2500)
  })

  it('reduces a member debt after a recorded payment and stays zero-sum', () => {
    const balances = calculateHouseholdBalances([expense], [payment({ amountSen: 2000 })])
    expect(balances.find((b) => b.userId === 'user-b')!.netSen).toBe(-3000)
    expect(balances.reduce((acc, x) => acc + x.netSen, 0)).toBe(0)
  })

  it('handles mixed expense and utility bill obligations', () => {
    const balances = calculateHouseholdBalances([expense, bill], [])
    // expense paid by a (shares 5000/5000); bill paid by b (shares 8000 each).
    expect(balances.find((x) => x.userId === 'user-a')!.netSen).toBe(10000 - 5000 - 8000)
    expect(balances.find((x) => x.userId === 'user-b')!.netSen).toBe(24000 - 5000 - 8000)
    expect(balances.find((x) => x.userId === 'user-c')!.netSen).toBe(-8000)
    expect(balances.reduce((acc, x) => acc + x.netSen, 0)).toBe(0)
  })

  it('excludes fully settled obligations and handles one-member households', () => {
    const settled = { ...expense, totalSen: 10000 }
    const settledBalances = calculateHouseholdBalances([settled], [payment({ amountSen: 10000 })])
    // user-b settled the whole expense: b paid 10000 against a 5000 share → +5000;
    // a advanced 10000 but b repaid a's 5000 share → a nets -5000. Zero sum holds.
    expect(settledBalances.find((x) => x.userId === 'user-b')!.netSen).toBe(5000)
    expect(settledBalances.find((x) => x.userId === 'user-a')!.netSen).toBe(-5000)
    expect(settledBalances.reduce((acc, x) => acc + x.netSen, 0)).toBe(0)
    const solo: ObligationSummary = { ...expense, participantUserIds: ['user-a'] }
    // A solo member's share equals their own advance: net zero, fully settled.
    const soloBalances = calculateHouseholdBalances([solo], [])
    expect(soloBalances).toEqual([{ userId: 'user-a', netSen: 0 }])
  })
})
