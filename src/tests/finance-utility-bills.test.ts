import { describe, expect, it } from 'vitest'
import {
  buildAllocationInput,
  calculateBillAllocation,
  deriveUtilityBillStatus,
  isUtilityType,
  validateCreateUtilityBillInput,
  validateUpdateUtilityBillInput,
  validateUtilityBillDeletion,
} from '../features/finance/utilityBills'
import type { CreateUtilityBillInput, UtilityBill } from '../features/finance/utilityBills'
import type { AllocationResult } from '../features/finance/types'

const baseInput: CreateUtilityBillInput = {
  householdId: 'household-1',
  utilityType: 'electricity',
  description: 'TNB December bill',
  totalSen: 24000,
  periodStart: '2026-12-01',
  periodEnd: '2026-12-31',
  issueDate: '2026-12-05',
  dueDate: '2026-12-20',
  paidByUserId: 'user-a',
  participants: [{ userId: 'user-a' }, { userId: 'user-b' }, { userId: 'user-c' }],
}

const equalAllocation: AllocationResult = {
  method: 'equal',
  totalSen: 24000,
  allocations: [
    { userId: 'user-a', allocatedSen: 8000 },
    { userId: 'user-b', allocatedSen: 8000 },
    { userId: 'user-c', allocatedSen: 8000 },
  ],
}

const baseBill: UtilityBill = {
  id: 'bill-1',
  householdId: 'household-1',
  utilityType: 'electricity',
  description: 'TNB December bill',
  totalSen: 24000,
  periodStart: '2026-12-01',
  periodEnd: '2026-12-31',
  issueDate: '2026-12-05',
  dueDate: '2026-12-20',
  paidByUserId: 'user-a',
  participants: baseInput.participants,
  allocation: equalAllocation,
  status: 'pending',
  createdAt: '2026-12-05T09:00:00.000Z',
  updatedAt: '2026-12-05T09:00:00.000Z',
}

const codesOf = (result: { issues: { code: string }[] }) => result.issues.map((issue) => issue.code)

describe('type guards', () => {
  it('accepts known utility types only', () => {
    expect(isUtilityType('electricity')).toBe(true)
    expect(isUtilityType('water')).toBe(true)
    expect(isUtilityType('internet')).toBe(true)
    expect(isUtilityType('other')).toBe(true)
    expect(isUtilityType('gas')).toBe(false)
    expect(isUtilityType('')).toBe(false)
  })
})

describe('validateCreateUtilityBillInput', () => {
  it('accepts a valid bill without an allocation', () => {
    expect(validateCreateUtilityBillInput(baseInput).isValid).toBe(true)
  })

  it('accepts a valid bill with a reconciled allocation', () => {
    expect(validateCreateUtilityBillInput({ ...baseInput, allocation: equalAllocation }).isValid).toBe(true)
  })

  it('rejects unknown utility types', () => {
    expect(codesOf(validateCreateUtilityBillInput({ ...baseInput, utilityType: 'gas' as CreateUtilityBillInput['utilityType'] })))
      .toContain('INVALID_UTILITY_TYPE')
  })

  it('rejects invalid amounts', () => {
    expect(codesOf(validateCreateUtilityBillInput({ ...baseInput, totalSen: -1 }))).toContain('INVALID_TOTAL')
    expect(codesOf(validateCreateUtilityBillInput({ ...baseInput, totalSen: 10.5 }))).toContain('INVALID_TOTAL')
    expect(validateCreateUtilityBillInput({ ...baseInput, totalSen: 0 }).isValid).toBe(true)
  })

  it('rejects invalid billing periods including end before start and impossible dates', () => {
    expect(codesOf(validateCreateUtilityBillInput({ ...baseInput, periodEnd: '2026-11-30' }))).toContain('INVALID_PERIOD')
    expect(codesOf(validateCreateUtilityBillInput({ ...baseInput, periodStart: '2026-02-30' }))).toContain('INVALID_PERIOD')
    expect(codesOf(validateCreateUtilityBillInput({ ...baseInput, periodStart: '2026-13-01' }))).toContain('INVALID_PERIOD')
    expect(validateCreateUtilityBillInput({ ...baseInput, periodEnd: '2026-12-01' }).isValid).toBe(true)
  })

  it('rejects invalid due dates and due before issue', () => {
    expect(codesOf(validateCreateUtilityBillInput({ ...baseInput, dueDate: '2026-12-32' }))).toContain('INVALID_DUE_DATE')
    expect(codesOf(validateCreateUtilityBillInput({ ...baseInput, dueDate: '2026-12-04' }))).toContain('DUE_BEFORE_ISSUE')
    expect(validateCreateUtilityBillInput({ ...baseInput, dueDate: null }).isValid).toBe(true)
  })

  it('rejects invalid payer and household', () => {
    expect(codesOf(validateCreateUtilityBillInput({ ...baseInput, paidByUserId: '' }))).toContain('INVALID_PAYER')
    expect(codesOf(validateCreateUtilityBillInput({ ...baseInput, householdId: '' }))).toContain('INVALID_HOUSEHOLD_ID')
  })

  it('rejects missing and duplicate participants', () => {
    expect(codesOf(validateCreateUtilityBillInput({ ...baseInput, participants: [] }))).toContain('EMPTY_PARTICIPANTS')
    expect(
      codesOf(validateCreateUtilityBillInput({ ...baseInput, participants: [{ userId: 'user-a' }, { userId: 'user-a' }] })),
    ).toContain('DUPLICATE_PARTICIPANT')
  })

  it('rejects allocations whose total, participants or reconciliation mismatch', () => {
    const wrongTotal = { ...equalAllocation, totalSen: 23999 }
    expect(codesOf(validateCreateUtilityBillInput({ ...baseInput, allocation: wrongTotal }))).toContain('ALLOCATION_MISMATCH')
    const missing = { ...equalAllocation, allocations: equalAllocation.allocations.slice(0, 2) }
    expect(codesOf(validateCreateUtilityBillInput({ ...baseInput, allocation: missing }))).toContain('ALLOCATION_MISMATCH')
    const tampered: AllocationResult = {
      ...equalAllocation,
      allocations: equalAllocation.allocations.map((a, i) => (i === 0 ? { ...a, allocatedSen: a.allocatedSen + 1 } : a)),
    }
    expect(codesOf(validateCreateUtilityBillInput({ ...baseInput, allocation: tampered }))).toContain('ALLOCATION_MISMATCH')
  })
})

describe('buildAllocationInput and calculateBillAllocation', () => {
  it('maps participants into each F1 method input and reconciles exactly', () => {
    // Percentage
    const pct = calculateBillAllocation('percentage', 10000, [
      { userId: 'user-a', percentage: 50 },
      { userId: 'user-b', percentage: 50 },
    ])
    expect(pct.allocations.map((a) => a.allocatedSen)).toEqual([5000, 5000])
    // Weighted
    const weighted = calculateBillAllocation('weighted', 900, [
      { userId: 'user-a', weight: 2 },
      { userId: 'user-b', weight: 1 },
    ])
    expect(weighted.allocations.map((a) => a.allocatedSen)).toEqual([600, 300])
    // Occupancy
    const occupancy = calculateBillAllocation('occupancy', 3000, [
      { userId: 'user-a', occupancyDays: 20 },
      { userId: 'user-b', occupancyDays: 10 },
    ])
    expect(occupancy.allocations.map((a) => a.allocatedSen)).toEqual([2000, 1000])
    // Custom
    const custom = calculateBillAllocation('custom', 1000, [
      { userId: 'user-a', amountSen: 700 },
      { userId: 'user-b', amountSen: 300 },
    ])
    expect(custom.allocations.map((a) => a.allocatedSen)).toEqual([700, 300])
    // Hybrid
    const hybrid = calculateBillAllocation('hybrid', 10000, [
      { userId: 'user-a', variableWeight: 3 },
      { userId: 'user-b' },
    ], 2000)
    expect(hybrid.allocations.reduce((acc, a) => acc + a.allocatedSen, 0)).toBe(10000)
    expect(hybrid.allocations[0]!.fixedSen).toBe(1000)
    // Equal one-sen remainder
    const equal = calculateBillAllocation('equal', 10001, baseInput.participants)
    expect(equal.allocations.reduce((acc, a) => acc + a.allocatedSen, 0)).toBe(10001)
  })

  it('throws the F1 engine errors for invalid method inputs', () => {
    expect(() => calculateBillAllocation('percentage', 100, [{ userId: 'user-a', percentage: 120 }])).toThrow()
    expect(() => calculateBillAllocation('weighted', 100, [{ userId: 'user-a', weight: 0 }])).toThrow()
    expect(() => calculateBillAllocation('occupancy', 100, [{ userId: 'user-a', occupancyDays: 0 }])).toThrow()
    expect(() =>
      calculateBillAllocation('custom', 100, [{ userId: 'user-a', amountSen: 60 }, { userId: 'user-b', amountSen: 30 }]),
    ).toThrow()
    expect(() => calculateBillAllocation('hybrid', 100, [{ userId: 'user-a' }], 101)).toThrow()
    expect(buildAllocationInput('equal', 100, [])).toEqual({ method: 'equal', totalSen: 100, participants: [] })
  })
})

describe('validateUpdateUtilityBillInput', () => {
  it('accepts a simple status change and rejects unknown statuses and empty patches', () => {
    expect(validateUpdateUtilityBillInput(baseBill, { status: 'partially_settled' }).isValid).toBe(true)
    expect(codesOf(validateUpdateUtilityBillInput(baseBill, { status: 'overdue' as UtilityBill['status'] }))).toContain('INVALID_STATUS')
    expect(codesOf(validateUpdateUtilityBillInput(baseBill, {}))).toContain('NO_FIELDS_TO_UPDATE')
  })

  it('rejects invalid totals, payers, descriptions and periods in patches', () => {
    expect(codesOf(validateUpdateUtilityBillInput(baseBill, { totalSen: -5 }))).toContain('INVALID_TOTAL')
    expect(codesOf(validateUpdateUtilityBillInput(baseBill, { paidByUserId: '' }))).toContain('INVALID_PAYER')
    expect(codesOf(validateUpdateUtilityBillInput(baseBill, { description: '  ' }))).toContain('INVALID_DESCRIPTION')
    expect(codesOf(validateUpdateUtilityBillInput(baseBill, { periodStart: '2026-12-32' }))).toContain('INVALID_PERIOD')
    expect(codesOf(validateUpdateUtilityBillInput(baseBill, { periodEnd: '2026-11-30' }))).toContain('INVALID_PERIOD')
    expect(validateUpdateUtilityBillInput(baseBill, { periodStart: '2026-12-03' }).isValid).toBe(true)
  })

  it('rejects a stale allocation when total or participants change without a new allocation', () => {
    expect(codesOf(validateUpdateUtilityBillInput(baseBill, { totalSen: 30000 }))).toContain('ALLOCATION_MISMATCH')
    expect(codesOf(validateUpdateUtilityBillInput(baseBill, { participants: [{ userId: 'user-a' }] }))).toContain('ALLOCATION_MISMATCH')
  })

  it('accepts a consistent total + participants + allocation update', () => {
    const newAllocation: AllocationResult = {
      method: 'equal',
      totalSen: 30000,
      allocations: [
        { userId: 'user-a', allocatedSen: 15000 },
        { userId: 'user-b', allocatedSen: 15000 },
      ],
    }
    expect(
      validateUpdateUtilityBillInput(baseBill, {
        totalSen: 30000,
        participants: [{ userId: 'user-a' }, { userId: 'user-b' }],
        allocation: newAllocation,
      }).isValid,
    ).toBe(true)
  })

  it('reports patch and allocation issues together without discarding any', () => {
    const result = validateUpdateUtilityBillInput(baseBill, {
      status: 'overdue' as UtilityBill['status'],
      totalSen: -1,
    })
    const codes = codesOf(result)
    expect(codes).toContain('INVALID_STATUS')
    expect(codes).toContain('INVALID_TOTAL')
  })
})

describe('validateUtilityBillDeletion', () => {
  it('allows deleting a pending bill without settlement history', () => {
    expect(validateUtilityBillDeletion({ status: 'pending' }).isValid).toBe(true)
    expect(validateUtilityBillDeletion({ status: 'pending' }, { hasSettlementHistory: false }).isValid).toBe(true)
  })

  it('blocks deleting settled bills and bills with recorded settlement history', () => {
    expect(validateUtilityBillDeletion({ status: 'settled' }).isValid).toBe(false)
    expect(validateUtilityBillDeletion({ status: 'partially_settled' }).isValid).toBe(false)
    expect(validateUtilityBillDeletion({ status: 'pending' }, { hasSettlementHistory: true }).isValid).toBe(false)
    expect(codesOf(validateUtilityBillDeletion({ status: 'settled' }))).toContain('DELETION_BLOCKED')
  })
})

describe('deriveUtilityBillStatus', () => {
  const pending = { status: 'pending' as const, totalSen: 24000 }
  it('derives pending, partially settled and settled states', () => {
    expect(deriveUtilityBillStatus(pending, 0)).toBe('pending')
    expect(deriveUtilityBillStatus(pending, 8000)).toBe('partially_settled')
    expect(deriveUtilityBillStatus(pending, 24000)).toBe('settled')
    expect(deriveUtilityBillStatus(pending, 25000)).toBe('settled')
    expect(deriveUtilityBillStatus({ status: 'pending', totalSen: 0 }, 0)).toBe('settled')
    expect(deriveUtilityBillStatus({ status: 'settled', totalSen: 100 }, 0)).toBe('settled')
  })

  it('throws on negative, fractional or non-finite settled amounts', () => {
    expect(() => deriveUtilityBillStatus(pending, -1)).toThrow(TypeError)
    expect(() => deriveUtilityBillStatus(pending, 1.5)).toThrow(TypeError)
    expect(() => deriveUtilityBillStatus(pending, Number.NaN)).toThrow(TypeError)
    expect(() => deriveUtilityBillStatus(pending, Number.POSITIVE_INFINITY)).toThrow(TypeError)
  })
})
