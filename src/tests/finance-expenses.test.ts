import { describe, expect, it } from 'vitest'
import {
  deriveExpenseStatus,
  isExpenseCategory,
  isExpenseStatus,
  validateCreateExpenseInput,
  validateUpdateExpenseInput,
} from '../features/finance/expenses'
import type { CreateExpenseInput, Expense, ExpenseStatus } from '../features/finance/expenses'
import { allocateEqual, allocateExpense } from '../features/finance/allocations'
import type { AllocationResult } from '../features/finance/types'

const baseInput: CreateExpenseInput = {
  householdId: 'household-1',
  description: 'December electricity bill',
  category: 'utilities',
  totalSen: 10000,
  expenseDate: '2026-12-01',
  dueDate: '2026-12-15',
  paidByUserId: 'user-a',
  participants: [{ userId: 'user-a' }, { userId: 'user-b' }],
}

/** A valid equal allocation for the base expense (2 × 5000). */
const baseAllocation: AllocationResult = {
  method: 'equal',
  totalSen: 10000,
  allocations: [
    { userId: 'user-a', allocatedSen: 5000 },
    { userId: 'user-b', allocatedSen: 5000 },
  ],
}

const baseExpense: Expense = {
  id: 'expense-1',
  householdId: 'household-1',
  description: 'December electricity bill',
  category: 'utilities',
  totalSen: 10000,
  expenseDate: '2026-12-01',
  dueDate: '2026-12-15',
  paidByUserId: 'user-a',
  participants: [{ userId: 'user-a' }, { userId: 'user-b' }],
  status: 'pending',
  allocation: baseAllocation,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
}

const codesOf = (result: { issues: { code: string }[] }) => result.issues.map((issue) => issue.code)

describe('type guards', () => {
  it('accepts known categories and statuses', () => {
    expect(isExpenseCategory('utilities')).toBe(true)
    expect(isExpenseCategory('rent')).toBe(true)
    expect(isExpenseCategory('holiday')).toBe(false)
    expect(isExpenseStatus('pending')).toBe(true)
    expect(isExpenseStatus('settled')).toBe(true)
    expect(isExpenseStatus('overdue')).toBe(false)
  })
})

describe('validateCreateExpenseInput', () => {
  it('accepts a valid expense without an allocation', () => {
    const result = validateCreateExpenseInput(baseInput)
    expect(result.isValid).toBe(true)
    expect(result.issues).toEqual([])
  })

  it('accepts a valid expense whose F1 allocation reconciles', () => {
    const result = validateCreateExpenseInput({ ...baseInput, allocation: baseAllocation })
    expect(result.isValid).toBe(true)
  })

  it('rejects an allocation whose total differs from the expense', () => {
    const mismatched = { ...baseAllocation, totalSen: 9999 }
    const result = validateCreateExpenseInput({ ...baseInput, allocation: mismatched })
    expect(result.isValid).toBe(false)
    expect(codesOf(result).filter((code) => code === 'ALLOCATION_MISMATCH').length).toBeGreaterThan(0)
  })

  it('rejects an allocation missing or exceeding the participant set', () => {
    const missing = { ...baseAllocation, allocations: [baseAllocation.allocations[0]!] }
    expect(validateCreateExpenseInput({ ...baseInput, allocation: missing }).isValid).toBe(false)
    const extra: AllocationResult = {
      ...baseAllocation,
      allocations: [...baseAllocation.allocations, { userId: 'user-c', allocatedSen: 0 }],
    }
    expect(validateCreateExpenseInput({ ...baseInput, allocation: extra }).isValid).toBe(false)
  })

  it('rejects an allocation that fails F1 reconciliation (non-integer share)', () => {
    const broken: AllocationResult = {
      method: 'equal',
      totalSen: 10000,
      allocations: [
        { userId: 'user-a', allocatedSen: 5000.5 },
        { userId: 'user-b', allocatedSen: 4999.5 },
      ],
    }
    const result = validateCreateExpenseInput({ ...baseInput, allocation: broken })
    expect(result.isValid).toBe(false)
    expect(codesOf(result).some((code) => code === 'ALLOCATION_MISMATCH')).toBe(true)
  })

  it('requires a description within the length limit', () => {
    expect(codesOf(validateCreateExpenseInput({ ...baseInput, description: '   ' }))).toContain('INVALID_DESCRIPTION')
    expect(codesOf(validateCreateExpenseInput({ ...baseInput, description: 'x'.repeat(121) }))).toContain('INVALID_DESCRIPTION')
  })

  it('rejects unknown categories', () => {
    const result = validateCreateExpenseInput({ ...baseInput, category: 'holiday' as CreateExpenseInput['category'] })
    expect(codesOf(result)).toContain('INVALID_CATEGORY')
  })

  it('permits zero totals but rejects negative or fractional sen', () => {
    expect(validateCreateExpenseInput({ ...baseInput, totalSen: 0 }).isValid).toBe(true)
    expect(codesOf(validateCreateExpenseInput({ ...baseInput, totalSen: -1 }))).toContain('INVALID_TOTAL')
    expect(codesOf(validateCreateExpenseInput({ ...baseInput, totalSen: 10.5 }))).toContain('INVALID_TOTAL')
  })

  it('validates dates and rejects a due date before the expense date', () => {
    expect(codesOf(validateCreateExpenseInput({ ...baseInput, expenseDate: '31/12/2026' }))).toContain('INVALID_EXPENSE_DATE')
    expect(codesOf(validateCreateExpenseInput({ ...baseInput, expenseDate: '2026-02-30' }))).toContain('INVALID_EXPENSE_DATE')
    expect(codesOf(validateCreateExpenseInput({ ...baseInput, dueDate: '2026-11-30' }))).toContain('DUE_BEFORE_EXPENSE')
    expect(validateCreateExpenseInput({ ...baseInput, dueDate: null }).isValid).toBe(true)
    expect(validateCreateExpenseInput({ ...baseInput, dueDate: '2026-12-01' }).isValid).toBe(true)
  })

  it('requires a payer and non-duplicate participants', () => {
    expect(codesOf(validateCreateExpenseInput({ ...baseInput, paidByUserId: '' }))).toContain('INVALID_PAYER')
    expect(codesOf(validateCreateExpenseInput({ ...baseInput, householdId: '' }))).toContain('INVALID_HOUSEHOLD_ID')
    expect(
      codesOf(validateCreateExpenseInput({ ...baseInput, participants: [{ userId: 'user-a' }, { userId: 'user-a' }] })),
    ).toContain('DUPLICATE_PARTICIPANT')
    expect(codesOf(validateCreateExpenseInput({ ...baseInput, participants: [] }))).toContain('EMPTY_PARTICIPANTS')
  })

  it('reports multiple issues at once', () => {
    const result = validateCreateExpenseInput({ ...baseInput, description: '', totalSen: -5, paidByUserId: '' })
    expect(result.isValid).toBe(false)
    expect(result.issues.length).toBeGreaterThanOrEqual(3)
  })
})

describe('validateUpdateExpenseInput', () => {
  it('accepts a simple status change', () => {
    const result = validateUpdateExpenseInput(baseExpense, { status: 'partially_settled' })
    expect(result.isValid).toBe(true)
  })

  it('rejects unknown statuses and empty patches', () => {
    expect(codesOf(validateUpdateExpenseInput(baseExpense, { status: 'overdue' as ExpenseStatus }))).toContain('INVALID_STATUS')
    expect(codesOf(validateUpdateExpenseInput(baseExpense, {}))).toContain('NO_FIELDS_TO_UPDATE')
    expect(codesOf(validateUpdateExpenseInput(baseExpense, { description: undefined }))).toContain('NO_FIELDS_TO_UPDATE')
  })

  it('rejects an invalid new total', () => {
    const result = validateUpdateExpenseInput(baseExpense, { totalSen: -100 })
    expect(result.isValid).toBe(false)
    expect(codesOf(result)).toContain('INVALID_TOTAL')
  })

  it('rejects duplicate replacement participants', () => {
    const result = validateUpdateExpenseInput(baseExpense, { participants: [{ userId: 'user-a' }, { userId: 'user-a' }] })
    expect(codesOf(result)).toContain('DUPLICATE_PARTICIPANT')
  })

  it('validates an updated allocation against merged totals and participants', () => {
    // New total 20000 with a matching equal allocation.
    const newAllocation: AllocationResult = {
      method: 'equal',
      totalSen: 20000,
      allocations: [
        { userId: 'user-a', allocatedSen: 10000 },
        { userId: 'b', allocatedSen: 10000 },
      ],
    }
    // Mismatched participant set → rejected.
    const bad = validateUpdateExpenseInput(baseExpense, { totalSen: 20000, allocation: newAllocation })
    expect(codesOf(bad)).toContain('ALLOCATION_MISMATCH')
    // Matching replacement participants → accepted.
    const good = validateUpdateExpenseInput(baseExpense, {
      totalSen: 20000,
      participants: [{ userId: 'user-a' }, { userId: 'b' }],
      allocation: newAllocation,
    })
    expect(good.isValid).toBe(true)
  })

  it('flags a stale allocation when only participants change', () => {
    const result = validateUpdateExpenseInput(baseExpense, { participants: [{ userId: 'user-a' }] })
    expect(result.isValid).toBe(false)
    expect(codesOf(result)).toContain('ALLOCATION_MISMATCH')
  })

  it('ignores the stored allocation when it is absent', () => {
    const noAllocation: typeof baseExpense = { ...baseExpense, allocation: null }
    expect(validateUpdateExpenseInput(noAllocation, { totalSen: 5000 }).isValid).toBe(true)
  })
})

describe('deriveExpenseStatus', () => {
  const pending: Pick<Expense, 'status' | 'totalSen'> = { status: 'pending', totalSen: 10000 }

  it('derives pending, partially settled and settled from settled amounts', () => {
    expect(deriveExpenseStatus(pending, 0)).toBe('pending')
    expect(deriveExpenseStatus(pending, 4000)).toBe('partially_settled')
    expect(deriveExpenseStatus(pending, 10000)).toBe('settled')
    expect(deriveExpenseStatus(pending, 12000)).toBe('settled')
  })

  it('treats zero-total expenses as settled and keeps stored settled status', () => {
    expect(deriveExpenseStatus({ status: 'pending', totalSen: 0 }, 0)).toBe('settled')
    expect(deriveExpenseStatus({ status: 'settled', totalSen: 10000 }, 0)).toBe('settled')
  })
})

describe('F1 engine integration', () => {
  it('produces an allocation accepted by the expense validator', () => {
    const result = allocateEqual(9999, [
      { userId: 'user-a' },
      { userId: 'user-b' },
      { userId: 'user-c' },
    ])
    const input: CreateExpenseInput = {
      ...baseInput,
      totalSen: 9999,
      participants: [{ userId: 'user-a' }, { userId: 'user-b' }, { userId: 'user-c' }],
      allocation: result,
    }
    expect(validateCreateExpenseInput(input).isValid).toBe(true)
  })

  it('detects a tampered allocation through F1 reconciliation', () => {
    const result = allocateEqual(9999, [{ userId: 'user-a' }, { userId: 'user-b' }, { userId: 'user-c' }])
    const tampered: AllocationResult = {
      ...result,
      allocations: result.allocations.map((a, i) =>
        i === 0 ? { ...a, allocatedSen: a.allocatedSen + 1 } : a,
      ),
    }
    const input: CreateExpenseInput = {
      ...baseInput,
      totalSen: 9999,
      participants: [{ userId: 'user-a' }, { userId: 'user-b' }, { userId: 'user-c' }],
      allocation: tampered,
    }
    expect(validateCreateExpenseInput(input).isValid).toBe(false)
  })
})

describe('F2 audit corrections', () => {
  const staleProne: Expense = {
    ...baseExpense,
    status: 'pending',
    allocation: baseAllocation,
  }

  it('reports both status and total issues in a combined invalid patch', () => {
    const result = validateUpdateExpenseInput(staleProne, {
      status: 'overdue' as ExpenseStatus,
      totalSen: -100,
    })
    expect(result.isValid).toBe(false)
    expect(codesOf(result)).toContain('INVALID_STATUS')
    expect(codesOf(result)).toContain('INVALID_TOTAL')
  })

  it('reports description, payer and total issues together', () => {
    const result = validateUpdateExpenseInput(staleProne, {
      description: '   ',
      paidByUserId: '',
      totalSen: 10.5,
    })
    const codes = codesOf(result)
    expect(codes).toContain('INVALID_DESCRIPTION')
    expect(codes).toContain('INVALID_PAYER')
    expect(codes).toContain('INVALID_TOTAL')
  })

  it('rejects invalid payer updates and preserves the payer when omitted', () => {
    expect(codesOf(validateUpdateExpenseInput(staleProne, { paidByUserId: '' }))).toContain('INVALID_PAYER')
    expect(validateUpdateExpenseInput(staleProne, { description: 'New description' }).isValid).toBe(true)
  })

  it('rejects invalid dates in updates', () => {
    expect(codesOf(validateUpdateExpenseInput(staleProne, { expenseDate: '2026-13-40' }))).toContain('INVALID_EXPENSE_DATE')
    expect(codesOf(validateUpdateExpenseInput(staleProne, { dueDate: '2026-11-30' }))).toContain('DUE_BEFORE_EXPENSE')
    expect(validateUpdateExpenseInput(staleProne, { dueDate: '2026-12-20' }).isValid).toBe(true)
  })

  it('rejects whitespace-only description updates', () => {
    expect(codesOf(validateUpdateExpenseInput(staleProne, { description: '  \t ' }))).toContain('INVALID_DESCRIPTION')
  })

  it('throws on negative, fractional or non-finite settled amounts', () => {
    expect(() => deriveExpenseStatus({ status: 'pending', totalSen: 1000 }, -1)).toThrow(TypeError)
    expect(() => deriveExpenseStatus({ status: 'pending', totalSen: 1000 }, 10.5)).toThrow(TypeError)
    expect(() => deriveExpenseStatus({ status: 'pending', totalSen: 1000 }, Number.NaN)).toThrow(TypeError)
    expect(() => deriveExpenseStatus({ status: 'pending', totalSen: 1000 }, Number.POSITIVE_INFINITY)).toThrow(TypeError)
  })

  it('derives settled for over-payment and zero-total expenses', () => {
    expect(deriveExpenseStatus({ status: 'pending', totalSen: 1000 }, 1500)).toBe('settled')
    expect(deriveExpenseStatus({ status: 'pending', totalSen: 0 }, 0)).toBe('settled')
  })

  it('accepts allocations from every F1 method', () => {
    const participants = [{ userId: 'user-a' }, { userId: 'user-b' }, { userId: 'user-c' }]
    const inputs = [
      { method: 'equal' as const, totalSen: 9999, participants },
      { method: 'percentage' as const, totalSen: 9999, participants: [{ userId: 'user-a', percentage: 40 }, { userId: 'user-b', percentage: 35.5 }, { userId: 'user-c', percentage: 24.5 }] },
      { method: 'weighted' as const, totalSen: 9999, participants: [{ userId: 'user-a', weight: 2 }, { userId: 'user-b', weight: 1 }, { userId: 'user-c', weight: 1 }] },
      { method: 'occupancy' as const, totalSen: 9999, participants: [{ userId: 'user-a', occupancyDays: 30 }, { userId: 'user-b', occupancyDays: 15 }, { userId: 'user-c', occupancyDays: 5 }] },
      { method: 'hybrid' as const, totalSen: 9999, participants: [{ userId: 'user-a', variableWeight: 2 }, { userId: 'user-b', variableWeight: 1 }, { userId: 'user-c' }], fixedPortionSen: 3000 },
    ]
    const customInput = { method: 'custom' as const, totalSen: 9999, participants: [{ userId: 'user-a', amountSen: 4999 }, { userId: 'user-b', amountSen: 3000 }, { userId: 'user-c', amountSen: 2000 }] }
    for (const input of [...inputs, customInput]) {
      const allocation = allocateExpense(input)
      const createInput: CreateExpenseInput = {
        ...baseInput,
        totalSen: 9999,
        participants: input.participants.map((p) => ({ userId: p.userId })),
        allocation,
      }
      expect(validateCreateExpenseInput(createInput).isValid).toBe(true)
    }
  })
})
