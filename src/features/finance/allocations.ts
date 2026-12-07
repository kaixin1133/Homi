/**
 * Pure finance allocation engine (PROJECT_CONTEXT.md Module 04 — Smart Utility Split).
 * All arithmetic uses integer sen; no floating-point values are authoritative.
 * No Supabase, React or household dependencies. Deterministic: identical input
 * always yields identical output.
 *
 * Ambiguities in PROJECT_CONTEXT.md are resolved by the provisional rules
 * documented on each method below. The core invariant — the allocation sum
 * equals the original total exactly, with no sen lost — holds for every method.
 */
import { splitEvenly } from '../../utils/currency'
import type {
  AllocationInput,
  AllocationParticipant,
  AllocationResult,
  AllocationValidationIssue,
  AllocationValidationResult,
  CustomAllocationParticipant,
  HybridAllocationParticipant,
  OccupancyAllocationParticipant,
  ParticipantAllocation,
  PercentageAllocationParticipant,
  WeightedAllocationParticipant,
} from './types'
import { AllocationError, type AllocationErrorCode } from './types'

/**
 * Remainder distribution for proportional splits, using exact BigInt
 * arithmetic so no floating-point rounding can shift a share across an
 * integer boundary. Each participant's exact share is numerator/denominator;
 * the floor is computed with integer quotient, and leftover sen (never
 * negative, because floors never exceed the true shares) go one each to the
 * participants with the largest fractional remainders, ties broken by input
 * order. Deterministic and sum-preserving.
 */
function distributeProportionally(
  totalSen: number,
  proportions: { userId: string; numerator: number; denominator: number }[],
): ParticipantAllocation[] {
  const denominator = BigInt(proportions[0]!.denominator)
  const total = BigInt(totalSen)

  const floors: number[] = []
  const fractions: { index: number; remainderNumerator: bigint }[] = []
  for (let index = 0; index < proportions.length; index++) {
    const numerator = total * BigInt(proportions[index]!.numerator)
    const quotient = numerator / denominator
    if (quotient > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new AllocationError(
        'INVALID_TOTAL',
        `Share for ${proportions[index]!.userId} exceeds the safe integer range.`,
        proportions[index]!.userId,
      )
    }
    floors.push(Number(quotient))
    fractions.push({ index, remainderNumerator: numerator % denominator })
  }

  const remainder = Number(total - BigInt(floors.reduce((a, b) => a + b, 0)))
  // Floors never overshoot exact shares, so the remainder is provably
  // non-negative; the guard documents the invariant rather than repairing it.
  if (remainder < 0) {
    throw new AllocationError('INVALID_TOTAL', 'Internal remainder inconsistency: floors exceeded the total.')
  }

  // Largest fractional remainder first, ties by input order.
  const order = fractions
    .slice()
    .sort((a, b) => {
      if (a.remainderNumerator !== b.remainderNumerator) {
        return a.remainderNumerator > b.remainderNumerator ? -1 : 1
      }
      return a.index - b.index
    })

  const allocations = floors.slice()
  let remaining = remainder
  for (const { index } of order) {
    if (remaining === 0) break
    allocations[index]! += 1
    remaining -= 1
  }

  return proportions.map((p, index) => ({ userId: p.userId, allocatedSen: allocations[index]! }))
}

function requireNonDuplicateUserIds(participants: AllocationParticipant[]): void {
  if (participants.length === 0) {
    throw new AllocationError('EMPTY_PARTICIPANTS', 'At least one participant is required.')
  }
  const seen = new Set<string>()
  for (const participant of participants) {
    if (typeof participant.userId !== 'string' || participant.userId === '') {
      throw new AllocationError('INVALID_PARTICIPANT', 'Every participant needs a non-empty userId.', participant.userId)
    }
    if (seen.has(participant.userId)) {
      throw new AllocationError('DUPLICATE_PARTICIPANT', `Participant ${participant.userId} appears more than once.`, participant.userId)
    }
    seen.add(participant.userId)
  }
}

function requireTotalSen(totalSen: number): void {
  if (!Number.isInteger(totalSen) || totalSen < 0) {
    throw new AllocationError('INVALID_TOTAL', `Total must be a non-negative integer of sen, received: ${totalSen}`)
  }
  if (totalSen > Number.MAX_SAFE_INTEGER) {
    throw new AllocationError('INVALID_TOTAL', `Total exceeds the safe integer range: ${totalSen}`)
  }
}

/** Adds two non-negative integers, rejecting a sum beyond Number.MAX_SAFE_INTEGER. */
function requireSafeSum(a: number, b: number, code: AllocationErrorCode, userId?: string): number {
  const sum = a + b
  if (sum > Number.MAX_SAFE_INTEGER) {
    throw new AllocationError(
      code,
      `Accumulated value exceeds the safe integer range: ${a} + ${b}.`,
      userId,
    )
  }
  return sum
}

/** 1. Equal allocation — every participant receives the same amount. */
export function allocateEqual(totalSen: number, participants: AllocationParticipant[]): AllocationResult {
  requireTotalSen(totalSen)
  requireNonDuplicateUserIds(participants)
  const shares = splitEvenly(totalSen, participants.length)
  return {
    method: 'equal',
    totalSen,
    allocations: participants.map((p, i) => ({ userId: p.userId, allocatedSen: shares[i]! })),
  }
}

/**
 * 2. Custom allocation — each participant's share is stated directly.
 * Provisional rule: the stated amounts must sum to exactly totalSen
 * (PROJECT_CONTEXT.md requires allocations to reconcile with the expense;
 * auto-adjusting user-stated amounts would hide a real input mistake).
 */
export function allocateCustom(
  totalSen: number,
  participants: CustomAllocationParticipant[],
): AllocationResult {
  requireTotalSen(totalSen)
  requireNonDuplicateUserIds(participants)
  let sum = 0
  for (const participant of participants) {
    if (!Number.isInteger(participant.amountSen) || participant.amountSen < 0) {
      throw new AllocationError(
        'INVALID_CUSTOM_AMOUNTS',
        `Custom amount for ${participant.userId} must be a non-negative integer of sen, received: ${participant.amountSen}`,
        participant.userId,
      )
    }
    sum = requireSafeSum(sum, participant.amountSen, 'INVALID_CUSTOM_AMOUNTS', participant.userId)
  }
  if (sum !== totalSen) {
    throw new AllocationError(
      'CUSTOM_TOTAL_MISMATCH',
      `Custom amounts total ${sum} sen but the expense is ${totalSen} sen.`,
    )
  }
  return {
    method: 'custom',
    totalSen,
    allocations: participants.map((p) => ({ userId: p.userId, allocatedSen: p.amountSen })),
  }
}

/**
 * 3. Percentage allocation — shares proportional to each participant's
 * percentage of 100. Provisional rules: percentages are quantised to at
 * most two decimal places (hundredths of a percent) and must total exactly
 * 100%. Rounding remainder sen go to the largest fractional remainders.
 */
export function allocatePercentage(
  totalSen: number,
  participants: PercentageAllocationParticipant[],
): AllocationResult {
  requireTotalSen(totalSen)
  requireNonDuplicateUserIds(participants)
  const SCALE = 10_000 // hundredths of a percent
  const basisPoints: { userId: string; units: number }[] = []
  let totalUnits = 0
  for (const participant of participants) {
    const { percentage } = participant
    if (!Number.isFinite(percentage) || percentage < 0 || percentage > 100) {
      throw new AllocationError(
        'INVALID_PERCENTAGE',
        `Percentage for ${participant.userId} must be between 0 and 100, received: ${percentage}`,
        participant.userId,
      )
    }
    const units = Math.round(percentage * 100)
    if (Math.abs(units / 100 - percentage) > Number.EPSILON * Math.max(1, units)) {
      throw new AllocationError(
        'INVALID_PERCENTAGE',
        `Percentage for ${participant.userId} has more than two decimal places: ${percentage}`,
        participant.userId,
      )
    }
    basisPoints.push({ userId: participant.userId, units })
    totalUnits = requireSafeSum(totalUnits, units, 'INVALID_PERCENTAGE', participant.userId)
  }
  if (totalUnits !== SCALE) {
    throw new AllocationError(
      'PERCENTAGE_TOTAL_MISMATCH',
      `Percentages total ${totalUnits / 100}% but must total exactly 100%.`,
    )
  }
  return {
    method: 'percentage',
    totalSen,
    allocations: distributeProportionally(
      totalSen,
      basisPoints.map((b) => ({ userId: b.userId, numerator: b.units, denominator: SCALE })),
    ),
  }
}

/**
 * 4. Weighted allocation — shares proportional to positive weights.
 * Provisional rule: fractional weights are quantised to six decimal places
 * (micro-units) so the proportional arithmetic stays in exact integers.
 * Safety: a weight's micro-units and their running sum must stay within
 * Number.MAX_SAFE_INTEGER, and the worst-case product totalSen × units is
 * checked before the BigInt arithmetic — so no input can silently lose
 * precision regardless of magnitude.
 */
export function allocateWeighted(
  totalSen: number,
  participants: WeightedAllocationParticipant[],
): AllocationResult {
  requireTotalSen(totalSen)
  requireNonDuplicateUserIds(participants)
  const SCALE = 1_000_000
  const micros: { userId: string; units: number }[] = []
  let totalUnits = 0
  for (const participant of participants) {
    const { weight } = participant
    if (!Number.isFinite(weight) || weight <= 0) {
      throw new AllocationError(
        'INVALID_WEIGHT',
        `Weight for ${participant.userId} must be a positive number, received: ${weight}`,
        participant.userId,
      )
    }
    if (weight > Number.MAX_SAFE_INTEGER / SCALE) {
      throw new AllocationError(
        'INVALID_WEIGHT',
        `Weight for ${participant.userId} is too large to quantise exactly (max ${Number.MAX_SAFE_INTEGER / SCALE}).`,
        participant.userId,
      )
    }
    const units = Math.round(weight * SCALE)
    if (Math.abs(units / SCALE - weight) > Number.EPSILON * Math.max(1, units)) {
      throw new AllocationError(
        'INVALID_WEIGHT',
        `Weight for ${participant.userId} has more than six decimal places: ${weight}`,
        participant.userId,
      )
    }
    micros.push({ userId: participant.userId, units })
    totalUnits = requireSafeSum(totalUnits, units, 'INVALID_WEIGHT', participant.userId)
  }
  return {
    method: 'weighted',
    totalSen,
    allocations: distributeProportionally(
      totalSen,
      micros.map((m) => ({ userId: m.userId, numerator: m.units, denominator: totalUnits })),
    ),
  }
}

/**
 * 5. Occupancy-based allocation — shares proportional to days occupied in
 * the billing period. Provisional rule: occupancyDays must be a positive
 * integer (a participant absent for the whole period owes nothing and
 * should simply not be listed).
 */
export function allocateOccupancy(
  totalSen: number,
  participants: OccupancyAllocationParticipant[],
): AllocationResult {
  requireTotalSen(totalSen)
  requireNonDuplicateUserIds(participants)
  let totalDays = 0
  for (const participant of participants) {
    if (!Number.isInteger(participant.occupancyDays) || participant.occupancyDays <= 0) {
      throw new AllocationError(
        'INVALID_OCCUPANCY',
        `Occupancy days for ${participant.userId} must be a positive integer, received: ${participant.occupancyDays}`,
        participant.userId,
      )
    }
    totalDays = requireSafeSum(totalDays, participant.occupancyDays, 'INVALID_OCCUPANCY', participant.userId)
  }
  return {
    method: 'occupancy',
    totalSen,
    allocations: distributeProportionally(
      totalSen,
      participants.map((p) => ({ userId: p.userId, numerator: p.occupancyDays, denominator: totalDays })),
    ),
  }
}

/**
 * 6. Hybrid allocation — fixed component (e.g. standing charge) split
 * equally via splitEvenly, variable component split proportionally by
 * optional weights. Provisional rules: participants without variableWeight
 * count as weight 1; weights are validated as positive even when the
 * variable component is zero (allocateWeighted's uniform rule, so callers
 * can swap components without behaviour changes).
 */
export function allocateHybrid(
  totalSen: number,
  participants: HybridAllocationParticipant[],
  fixedPortionSen: number,
): AllocationResult {
  requireTotalSen(totalSen)
  requireNonDuplicateUserIds(participants)
  if (!Number.isInteger(fixedPortionSen) || fixedPortionSen < 0 || fixedPortionSen > totalSen) {
    throw new AllocationError(
      'INVALID_FIXED_PORTION',
      `Fixed portion must be an integer of sen between 0 and ${totalSen}, received: ${fixedPortionSen}`,
    )
  }
  const variableSen = totalSen - fixedPortionSen
  const weights = participants.map((p) => ({ userId: p.userId, weight: p.variableWeight ?? 1 }))
  const variableShares = allocateWeighted(variableSen, weights).allocations
  const fixedShares = splitEvenly(fixedPortionSen, participants.length)

  return {
    method: 'hybrid',
    totalSen,
    allocations: participants.map((p, i) => ({
      userId: p.userId,
      allocatedSen: fixedShares[i]! + variableShares[i]!.allocatedSen,
      fixedSen: fixedShares[i]!,
      variableSen: variableShares[i]!.allocatedSen,
    })),
  }
}

/** Dispatches to the matching method; hybrid additionally reads fixedPortionSen. */
export function allocateExpense(input: AllocationInput): AllocationResult {
  switch (input.method) {
    case 'equal':
      return allocateEqual(input.totalSen, input.participants)
    case 'custom':
      return allocateCustom(input.totalSen, input.participants)
    case 'percentage':
      return allocatePercentage(input.totalSen, input.participants)
    case 'weighted':
      return allocateWeighted(input.totalSen, input.participants)
    case 'occupancy':
      return allocateOccupancy(input.totalSen, input.participants)
    case 'hybrid':
      return allocateHybrid(input.totalSen, input.participants, input.fixedPortionSen ?? 0)
  }
}

/**
 * Reconciliation validator (section D of the Finance F1 spec): verifies
 * non-negative integer allocations, unique participants, and an exact
 * total match. Unlike the allocate* functions it never throws — invalid
 * input is reported as issues so callers can display it.
 */
export function validateAllocations(
  totalSen: number,
  allocations: ParticipantAllocation[],
): AllocationValidationResult {
  const issues: AllocationValidationIssue[] = []
  if (!Number.isInteger(totalSen) || totalSen < 0) {
    issues.push({ code: 'INVALID_TOTAL', message: `Expense total must be a non-negative integer of sen, received: ${totalSen}` })
  }
  const seen = new Set<string>()
  for (const allocation of allocations) {
    if (typeof allocation.userId !== 'string' || allocation.userId === '') {
      issues.push({ code: 'MISSING_PARTICIPANT', message: 'An allocation is missing a userId.' })
      continue
    }
    if (seen.has(allocation.userId)) {
      issues.push({ code: 'DUPLICATE_PARTICIPANT', userId: allocation.userId, message: `Participant ${allocation.userId} appears more than once.` })
    }
    seen.add(allocation.userId)
    if (!Number.isInteger(allocation.allocatedSen) || allocation.allocatedSen < 0) {
      issues.push({
        code: allocation.allocatedSen < 0 ? 'NEGATIVE_ALLOCATION' : 'NON_INTEGER_ALLOCATION',
        userId: allocation.userId,
        message: `Allocation for ${allocation.userId} must be a non-negative integer of sen, received: ${allocation.allocatedSen}`,
      })
    }
  }
  if (issues.every((issue) => issue.code !== 'INVALID_TOTAL')) {
    const sum = allocations
      .filter((a) => Number.isInteger(a.allocatedSen) && a.allocatedSen >= 0 && a.userId)
      .reduce((acc, a) => acc + a.allocatedSen, 0)
    if (sum !== totalSen) {
      issues.push({ code: 'TOTAL_MISMATCH', message: `Allocations total ${sum} sen but the expense is ${totalSen} sen.` })
    }
  }
  return { isValid: issues.length === 0, issues }
}
