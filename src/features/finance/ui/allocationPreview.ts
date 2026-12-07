/**
 * Pure helpers to build allocation previews for the Expense UI. Thin wrappers
 * over the F1 engine — no calculation logic is duplicated here.
 */
import { allocateExpense, validateAllocations } from '../allocations'
import type { AllocationInput, AllocationResult } from '../types'

export type { AllocationInput } from '../types'

/**
 * Builds an allocation preview for the given input. Returns the F1 result
 * plus a reconciliation check; `reconciled` is always true for valid input
 * (the engine throws on invalid input), so callers can treat false as a bug.
 */
export function buildAllocationPreview(input: AllocationInput): {
  allocation: AllocationResult
  reconciled: boolean
} {
  const allocation = allocateExpense(input)
  return { allocation, reconciled: validateAllocations(allocation.totalSen, allocation.allocations).isValid }
}
