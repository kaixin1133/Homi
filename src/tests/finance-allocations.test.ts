import { describe, expect, it } from 'vitest'
import {
  allocateCustom,
  allocateEqual,
  allocateExpense,
  allocateHybrid,
  allocateOccupancy,
  allocatePercentage,
  allocateWeighted,
  validateAllocations,
} from '../features/finance/allocations'
import { AllocationError } from '../features/finance/types'
import type { ParticipantAllocation } from '../features/finance/types'

const sum = (allocations: ParticipantAllocation[]) =>
  allocations.reduce((acc, a) => acc + a.allocatedSen, 0)

describe('allocateEqual', () => {
  it('splits exactly when divisible', () => {
    const result = allocateEqual(10000, [{ userId: 'a' }, { userId: 'b' }, { userId: 'c' }, { userId: 'd' }])
    expect(result.allocations.map((a) => a.allocatedSen)).toEqual([2500, 2500, 2500, 2500])
  })

  it('distributes remainder sen deterministically to the earliest participants', () => {
    const result = allocateEqual(10001, [{ userId: 'a' }, { userId: 'b' }, { userId: 'c' }])
    expect(result.allocations.map((a) => a.allocatedSen)).toEqual([3334, 3334, 3333])
  })

  it('supports one participant receiving the whole amount', () => {
    expect(allocateEqual(500, [{ userId: 'a' }]).allocations).toEqual([{ userId: 'a', allocatedSen: 500 }])
  })

  it('permits a zero-value expense', () => {
    const result = allocateEqual(0, [{ userId: 'a' }, { userId: 'b' }])
    expect(sum(result.allocations)).toBe(0)
  })

  it('rejects negative or non-integer totals', () => {
    expect(() => allocateEqual(-1, [{ userId: 'a' }])).toThrow(AllocationError)
    expect(() => allocateEqual(10.5, [{ userId: 'a' }])).toThrow(AllocationError)
  })

  it('rejects duplicate participants', () => {
    expect(() => allocateEqual(100, [{ userId: 'a' }, { userId: 'a' }])).toThrow(
      expect.objectContaining({ code: 'DUPLICATE_PARTICIPANT' }),
    )
  })

  it('rejects an empty participant list', () => {
    expect(() => allocateEqual(100, [])).toThrow(expect.objectContaining({ code: 'EMPTY_PARTICIPANTS' }))
  })
})

describe('allocateCustom', () => {
  it('returns the stated amounts when they reconcile', () => {
    const result = allocateCustom(2550, [
      { userId: 'a', amountSen: 1000 },
      { userId: 'b', amountSen: 1550 },
    ])
    expect(result.allocations.map((a) => a.allocatedSen)).toEqual([1000, 1550])
  })

  it('rejects stated amounts that do not total the expense', () => {
    expect(() =>
      allocateCustom(2550, [{ userId: 'a', amountSen: 1000 }, { userId: 'b', amountSen: 1500 }]),
    ).toThrow(expect.objectContaining({ code: 'CUSTOM_TOTAL_MISMATCH' }))
  })

  it('rejects fractional or negative custom amounts', () => {
    expect(() => allocateCustom(100, [{ userId: 'a', amountSen: 50.5 }, { userId: 'b', amountSen: 49.5 }])).toThrow(
      expect.objectContaining({ code: 'INVALID_CUSTOM_AMOUNTS' }),
    )
    expect(() => allocateCustom(100, [{ userId: 'a', amountSen: -10 }, { userId: 'b', amountSen: 110 }])).toThrow(
      expect.objectContaining({ code: 'INVALID_CUSTOM_AMOUNTS' }),
    )
  })
})

describe('allocatePercentage', () => {
  it('allocates proportionally with exact percentages', () => {
    const result = allocatePercentage(10000, [
      { userId: 'a', percentage: 50 },
      { userId: 'b', percentage: 50 },
    ])
    expect(result.allocations.map((a) => a.allocatedSen)).toEqual([5000, 5000])
  })

  it('rounds remainder sen to the largest fractional remainders', () => {
    // 33.34%, 33.33%, 33.33% of 10000 → 3334, 3333, 3333 exactly reconciles.
    const result = allocatePercentage(10000, [
      { userId: 'a', percentage: 33.34 },
      { userId: 'b', percentage: 33.33 },
      { userId: 'c', percentage: 33.33 },
    ])
    expect(sum(result.allocations)).toBe(10000)
    expect(result.allocations[0]!.allocatedSen).toBe(3334)
  })

  it('rounds 1 sen deterministically for a three-way equal split', () => {
    const result = allocatePercentage(1, [
      { userId: 'a', percentage: 33.33 },
      { userId: 'b', percentage: 33.33 },
      { userId: 'c', percentage: 33.34 },
    ])
    expect(sum(result.allocations)).toBe(1)
    expect(result.allocations[2]!.allocatedSen).toBe(1)
  })

  it('rejects percentages that do not total 100', () => {
    expect(() =>
      allocatePercentage(100, [{ userId: 'a', percentage: 50 }, { userId: 'b', percentage: 40 }]),
    ).toThrow(expect.objectContaining({ code: 'PERCENTAGE_TOTAL_MISMATCH' }))
  })

  it('rejects out-of-range or over-precise percentages', () => {
    expect(() => allocatePercentage(100, [{ userId: 'a', percentage: 120 }])).toThrow(
      expect.objectContaining({ code: 'INVALID_PERCENTAGE' }),
    )
    expect(() => allocatePercentage(100, [{ userId: 'a', percentage: 33.333 }])).toThrow(
      expect.objectContaining({ code: 'INVALID_PERCENTAGE' }),
    )
  })
})

describe('allocateWeighted', () => {
  it('allocates proportionally to weights', () => {
    const result = allocateWeighted(900, [
      { userId: 'a', weight: 2 },
      { userId: 'b', weight: 1 },
    ])
    expect(result.allocations.map((a) => a.allocatedSen)).toEqual([600, 300])
  })

  it('deterministically rounds a non-divisible split', () => {
    const result = allocateWeighted(100, [
      { userId: 'a', weight: 1 },
      { userId: 'b', weight: 1 },
      { userId: 'c', weight: 1 },
    ])
    expect(sum(result.allocations)).toBe(100)
    expect(result.allocations.map((a) => a.allocatedSen)).toEqual([34, 33, 33])
  })

  it('supports fractional weights to six decimal places', () => {
    const result = allocateWeighted(300, [
      { userId: 'a', weight: 1.5 },
      { userId: 'b', weight: 1.5 },
    ])
    expect(result.allocations.map((a) => a.allocatedSen)).toEqual([150, 150])
  })

  it('rejects zero, negative or over-precise weights', () => {
    expect(() => allocateWeighted(100, [{ userId: 'a', weight: 0 }])).toThrow(
      expect.objectContaining({ code: 'INVALID_WEIGHT' }),
    )
    expect(() => allocateWeighted(100, [{ userId: 'a', weight: -1 }])).toThrow(
      expect.objectContaining({ code: 'INVALID_WEIGHT' }),
    )
    expect(() => allocateWeighted(100, [{ userId: 'a', weight: 1.0000001 }])).toThrow(
      expect.objectContaining({ code: 'INVALID_WEIGHT' }),
    )
  })
})

describe('allocateOccupancy', () => {
  it('allocates proportionally to days occupied', () => {
    const result = allocateOccupancy(3000, [
      { userId: 'a', occupancyDays: 30 },
      { userId: 'b', occupancyDays: 15 },
      { userId: 'c', occupancyDays: 15 },
    ])
    expect(result.allocations.map((a) => a.allocatedSen)).toEqual([1500, 750, 750])
  })

  it('deterministically rounds a non-divisible split', () => {
    const result = allocateOccupancy(100, [
      { userId: 'a', occupancyDays: 1 },
      { userId: 'b', occupancyDays: 2 },
    ])
    // Exact shares: 33.33 and 66.67 sen → remainder goes to the larger fraction.
    expect(sum(result.allocations)).toBe(100)
    expect(result.allocations.map((a) => a.allocatedSen)).toEqual([33, 67])
  })

  it('rejects zero, negative or fractional occupancy', () => {
    expect(() => allocateOccupancy(100, [{ userId: 'a', occupancyDays: 0 }])).toThrow(
      expect.objectContaining({ code: 'INVALID_OCCUPANCY' }),
    )
    expect(() => allocateOccupancy(100, [{ userId: 'a', occupancyDays: 2.5 }])).toThrow(
      expect.objectContaining({ code: 'INVALID_OCCUPANCY' }),
    )
  })
})

describe('allocateHybrid', () => {
  it('splits the fixed portion equally and the variable portion by weights', () => {
    // 10000 total, 4000 fixed (1250 each), 6000 variable split 2:1 → 4000/2000.
    // Fixed 4000 split equally: 2000 each. Variable 6000 split 2:1: 4000 and 2000.
    const result = allocateHybrid(10000, [
      { userId: 'a', variableWeight: 2 },
      { userId: 'b', variableWeight: 1 },
    ], 4000)
    expect(result.allocations).toEqual([
      { userId: 'a', allocatedSen: 6000, fixedSen: 2000, variableSen: 4000 },
      { userId: 'b', allocatedSen: 4000, fixedSen: 2000, variableSen: 2000 },
    ])
    expect(sum(result.allocations)).toBe(10000)
  })

  it('treats omitted weights as equal for the variable portion', () => {
    const result = allocateHybrid(300, [{ userId: 'a' }, { userId: 'b' }], 100)
    // Fixed: 50/50. Variable: 100/100.
    expect(result.allocations.map((a) => a.allocatedSen)).toEqual([150, 150])
    expect(result.allocations.every((a) => a.fixedSen === 50 && a.variableSen === 100)).toBe(true)
  })

  it('handles a fully fixed expense', () => {
    const result = allocateHybrid(400, [{ userId: 'a' }, { userId: 'b' }, { userId: 'c' }], 400)
    expect(result.allocations.map((a) => a.allocatedSen)).toEqual([134, 133, 133])
    expect(result.allocations.every((a) => a.variableSen === 0)).toBe(true)
  })

  it('handles a fully variable expense', () => {
    const result = allocateHybrid(600, [{ userId: 'a', variableWeight: 1 }], 0)
    expect(result.allocations).toEqual([{ userId: 'a', allocatedSen: 600, fixedSen: 0, variableSen: 600 }])
  })

  it('rejects a fixed portion outside 0..total or non-integer', () => {
    expect(() => allocateHybrid(100, [{ userId: 'a' }], 101)).toThrow(
      expect.objectContaining({ code: 'INVALID_FIXED_PORTION' }),
    )
    expect(() => allocateHybrid(100, [{ userId: 'a' }], -1)).toThrow(
      expect.objectContaining({ code: 'INVALID_FIXED_PORTION' }),
    )
    expect(() => allocateHybrid(100, [{ userId: 'a' }], 10.5)).toThrow(
      expect.objectContaining({ code: 'INVALID_FIXED_PORTION' }),
    )
  })
})

describe('allocateExpense dispatch', () => {
  it('dispatches to the requested method', () => {
    const result = allocateExpense({
      method: 'equal',
      totalSen: 100,
      participants: [{ userId: 'a' }, { userId: 'b' }],
    })
    expect(result.method).toBe('equal')
    expect(sum(result.allocations)).toBe(100)
  })

  it('defaults the hybrid fixed portion to 0', () => {
    const result = allocateExpense({
      method: 'hybrid',
      totalSen: 200,
      participants: [{ userId: 'a' }, { userId: 'b' }],
    })
    expect(sum(result.allocations)).toBe(200)
    expect(result.allocations.every((a) => a.fixedSen === 0)).toBe(true)
  })
})

describe('validateAllocations', () => {
  it('accepts a reconciled allocation', () => {
    expect(validateAllocations(100, [{ userId: 'a', allocatedSen: 60 }, { userId: 'b', allocatedSen: 40 }]).isValid)
      .toBe(true)
  })

  it('reports a total mismatch', () => {
    const result = validateAllocations(100, [{ userId: 'a', allocatedSen: 90 }])
    expect(result.isValid).toBe(false)
    expect(result.issues.some((issue) => issue.code === 'TOTAL_MISMATCH')).toBe(true)
  })

  it('reports negative and non-integer allocations', () => {
    expect(validateAllocations(100, [{ userId: 'a', allocatedSen: -5 }]).issues.some((i) => i.code === 'NEGATIVE_ALLOCATION')).toBe(true)
    expect(validateAllocations(100, [{ userId: 'a', allocatedSen: 50.5 }]).issues.some((i) => i.code === 'NON_INTEGER_ALLOCATION')).toBe(true)
  })

  it('reports duplicate and missing participants', () => {
    const duplicate = validateAllocations(100, [
      { userId: 'a', allocatedSen: 50 },
      { userId: 'a', allocatedSen: 50 },
    ])
    expect(duplicate.issues.some((issue) => issue.code === 'DUPLICATE_PARTICIPANT')).toBe(true)
    const missing = validateAllocations(100, [{ userId: '', allocatedSen: 100 }])
    expect(missing.issues.some((issue) => issue.code === 'MISSING_PARTICIPANT')).toBe(true)
  })

  it('reports an invalid expense total', () => {
    const result = validateAllocations(-100, [{ userId: 'a', allocatedSen: -100 }])
    expect(result.isValid).toBe(false)
    expect(result.issues.some((issue) => issue.code === 'INVALID_TOTAL')).toBe(true)
  })
})

describe('determinism and reconciliation invariants', () => {
  const cases = [
    { method: 'equal' as const, participants: [{ userId: 'a' }, { userId: 'b' }, { userId: 'c' }] },
    { method: 'weighted' as const, participants: [{ userId: 'a', weight: 3 }, { userId: 'b', weight: 2 }] },
    { method: 'occupancy' as const, participants: [{ userId: 'a', occupancyDays: 20 }, { userId: 'b', occupancyDays: 10 }] },
  ]

  it.each(cases)('produces identical output for repeated $method calls', (input) => {
    const first = allocateExpense({ ...input, totalSen: 1237 })
    const second = allocateExpense({ ...input, totalSen: 1237 })
    expect(second).toEqual(first)
    expect(sum(first.allocations)).toBe(1237)
  })

  it('reconciles every valid method result exactly', () => {
    const results = [
      allocateEqual(1237, [{ userId: 'a' }, { userId: 'b' }, { userId: 'c' }, { userId: 'd' }]),
      allocatePercentage(9999, [
        { userId: 'a', percentage: 40 },
        { userId: 'b', percentage: 35.5 },
        { userId: 'c', percentage: 24.5 },
      ]),
      allocateWeighted(5431, [{ userId: 'a', weight: 1.5 }, { userId: 'b', weight: 2.25 }]),
      allocateOccupancy(777, [{ userId: 'a', occupancyDays: 7 }, { userId: 'b', occupancyDays: 14 }]),
      allocateHybrid(8888, [{ userId: 'a', variableWeight: 3 }, { userId: 'b' }], 2000),
    ]
    for (const result of results) {
      const validation = validateAllocations(result.totalSen, result.allocations)
      expect(validation.isValid).toBe(true)
      expect(sum(result.allocations)).toBe(result.totalSen)
    }
  })
})

describe('F1.1 precision and safety regressions', () => {
  it('handles large but valid monetary amounts exactly', () => {
    // RM 100,000.00 across three equal shares: 10000000/3 = 3333333.33…
    const result = allocateEqual(10_000_000, [{ userId: 'a' }, { userId: 'b' }, { userId: 'c' }])
    expect(sum(result.allocations)).toBe(10_000_000)
    expect(result.allocations.map((a) => a.allocatedSen)).toEqual([3333334, 3333333, 3333333])
  })

  it('reconciles large weighted allocations with unequal weights', () => {
    const result = allocateWeighted(9_000_000, [
      { userId: 'a', weight: 999999 },
      { userId: 'b', weight: 1 },
    ])
    // Exact: 8999991 and 9 sen — no precision loss at magnitude.
    expect(result.allocations.map((a) => a.allocatedSen)).toEqual([8999991, 9])
    expect(sum(result.allocations)).toBe(9_000_000)
  })

  it('reconciles large percentage and occupancy allocations', () => {
    const percentage = allocatePercentage(9_999_999, [
      { userId: 'a', percentage: 33.33 },
      { userId: 'b', percentage: 33.33 },
      { userId: 'c', percentage: 33.34 },
    ])
    expect(sum(percentage.allocations)).toBe(9_999_999)
    const occupancy = allocateOccupancy(7_654_321, [
      { userId: 'a', occupancyDays: 1 },
      { userId: 'b', occupancyDays: 1_000_000 },
    ])
    expect(sum(occupancy.allocations)).toBe(7_654_321)
    expect(validateAllocations(7_654_321, occupancy.allocations).isValid).toBe(true)
  })

  it('rejects totals and shares beyond the safe integer range', () => {
    expect(() => allocateEqual(Number.MAX_SAFE_INTEGER + 1, [{ userId: 'a' }])).toThrow(
      expect.objectContaining({ code: 'INVALID_TOTAL' }),
    )
    expect(() =>
      allocateWeighted(10_000_000, [{ userId: 'huge', weight: Number.MAX_SAFE_INTEGER / 1_000_000 + 1 }]),
    ).toThrow(expect.objectContaining({ code: 'INVALID_WEIGHT' }))
  })

  it('rejects non-finite totals and weights', () => {
    expect(() => allocateEqual(Number.NaN, [{ userId: 'a' }])).toThrow(AllocationError)
    expect(() => allocateEqual(Number.POSITIVE_INFINITY, [{ userId: 'a' }])).toThrow(AllocationError)
    expect(() => allocateWeighted(100, [{ userId: 'a', weight: Number.POSITIVE_INFINITY }])).toThrow(
      expect.objectContaining({ code: 'INVALID_WEIGHT' }),
    )
    expect(() => allocateWeighted(100, [{ userId: 'a', weight: Number.NaN }])).toThrow(
      expect.objectContaining({ code: 'INVALID_WEIGHT' }),
    )
  })

  it('accepts zero-share custom allocations', () => {
    const result = allocateCustom(1000, [
      { userId: 'a', amountSen: 0 },
      { userId: 'b', amountSen: 1000 },
    ])
    expect(result.allocations.map((a) => a.allocatedSen)).toEqual([0, 1000])
    expect(sum(result.allocations)).toBe(1000)
  })

  it('accepts zero-percent participants without breaking reconciliation', () => {
    const result = allocatePercentage(1000, [
      { userId: 'a', percentage: 0 },
      { userId: 'b', percentage: 100 },
    ])
    expect(result.allocations.map((a) => a.allocatedSen)).toEqual([0, 1000])
    expect(sum(result.allocations)).toBe(1000)
  })

  it('breaks proportional remainder ties by input order', () => {
    // 100 sen over four identical weights: exact 25 each, no remainder.
    // 103 sen: 25.75 each — three leftover sen must go to the first three participants.
    const result = allocateWeighted(103, [
      { userId: 'a', weight: 1 },
      { userId: 'b', weight: 1 },
      { userId: 'c', weight: 1 },
      { userId: 'd', weight: 1 },
    ])
    expect(result.allocations.map((a) => a.allocatedSen)).toEqual([26, 26, 26, 25])
    expect(sum(result.allocations)).toBe(103)
  })

  it('splits hybrid fully-fixed expenses without any variable component', () => {
    const result = allocateHybrid(900, [
      { userId: 'a', variableWeight: 5 },
      { userId: 'b', variableWeight: 5 },
      { userId: 'c' },
    ], 900)
    expect(result.allocations.map((a) => a.allocatedSen)).toEqual([300, 300, 300])
    expect(result.allocations.every((a) => a.fixedSen === 300 && a.variableSen === 0)).toBe(true)
    expect(sum(result.allocations)).toBe(900)
  })

  it('validates large hybrid allocations end-to-end', () => {
    const result = allocateHybrid(9_999_999, [
      { userId: 'a', variableWeight: 3 },
      { userId: 'b', variableWeight: 1 },
    ], 1_000_000)
    expect(sum(result.allocations)).toBe(9_999_999)
    expect(validateAllocations(9_999_999, result.allocations).isValid).toBe(true)
    // Per-participant fixed + variable decomposition also reconciles.
    for (const allocation of result.allocations) {
      expect(allocation.fixedSen! + allocation.variableSen!).toBe(allocation.allocatedSen)
    }
  })
})
