/**
 * Finance allocation types (PROJECT_CONTEXT.md Module 04 — Smart Utility Split).
 * Pure data contracts only: no Supabase, no React, no household context.
 * Shared row types (Profile, HouseholdMember, …) live in src/types/database.ts.
 */

export type AllocationMethod =
  | 'equal'
  | 'custom'
  | 'percentage'
  | 'weighted'
  | 'occupancy'
  | 'hybrid'

/** A person sharing the expense. userId = auth.users.id (never a membership UUID). */
export interface AllocationParticipant {
  userId: string
  displayName?: string
}

/** Custom amount: the participant's share is stated directly in integer sen. */
export interface CustomAllocationParticipant extends AllocationParticipant {
  amountSen: number
}

/**
 * Percentage share. At most two decimal places (quantised to hundredths of a
 * percent); the participants' percentages must total exactly 100%.
 */
export interface PercentageAllocationParticipant extends AllocationParticipant {
  /** 0–100, e.g. 33.33 means 33.33%. */
  percentage: number
}

/** Weighted share: allocated proportionally to a positive weight. */
export interface WeightedAllocationParticipant extends AllocationParticipant {
  /** Positive; integers preferred, fractional weights quantised to micro-units. */
  weight: number
}

/** Occupancy share: allocated proportionally to days occupied in the period. */
export interface OccupancyAllocationParticipant extends AllocationParticipant {
  /** Whole days occupied; must be a positive integer. */
  occupancyDays: number
}

/**
 * Hybrid split (Module 04): a fixed component split equally across all
 * participants, and the remaining variable component split proportionally
 * by optional weights (all weights omitted or equal ⇒ equal variable split).
 */
export interface HybridAllocationParticipant extends AllocationParticipant {
  /** Weight for the variable portion; defaults to 1 when omitted. */
  variableWeight?: number
}

/**
 * Allocation input. Discriminated on `method` so the compiler checks the
 * participant shape together with the method (e.g. percentage participants
 * cannot be passed to the weighted allocator).
 */
export type AllocationInput =
  | { method: 'equal'; totalSen: number; participants: AllocationParticipant[] }
  | { method: 'custom'; totalSen: number; participants: CustomAllocationParticipant[] }
  | { method: 'percentage'; totalSen: number; participants: PercentageAllocationParticipant[] }
  | { method: 'weighted'; totalSen: number; participants: WeightedAllocationParticipant[] }
  | { method: 'occupancy'; totalSen: number; participants: OccupancyAllocationParticipant[] }
  | {
      method: 'hybrid'
      totalSen: number
      participants: HybridAllocationParticipant[]
      /** Fixed component in integer sen, 0 ≤ fixedPortionSen ≤ totalSen. Defaults to 0. */
      fixedPortionSen?: number
    }

export interface ParticipantAllocation {
  userId: string
  /** Integer sen; sum across participants always equals totalSen. */
  allocatedSen: number
  /** Hybrid only: how this participant's share splits into fixed and variable. */
  fixedSen?: number
  variableSen?: number
}

export interface AllocationResult {
  method: AllocationMethod
  totalSen: number
  allocations: ParticipantAllocation[]
}

/** Issue codes reported by validateAllocations (never thrown). */
export type ReconciliationIssueCode =
  | AllocationErrorCode
  | 'NEGATIVE_ALLOCATION'
  | 'NON_INTEGER_ALLOCATION'
  | 'TOTAL_MISMATCH'
  | 'DUPLICATE_PARTICIPANT'
  | 'MISSING_PARTICIPANT'

export interface AllocationValidationIssue {
  /** Machine-readable issue, e.g. 'TOTAL_MISMATCH'. */
  code: ReconciliationIssueCode
  /** Stable identifier of the affected participant, when applicable. */
  userId?: string
  message: string
}

export interface AllocationValidationResult {
  isValid: boolean
  issues: AllocationValidationIssue[]
}

export type AllocationErrorCode =
  | 'EMPTY_PARTICIPANTS'
  | 'INVALID_TOTAL'
  | 'INVALID_FIXED_PORTION'
  | 'DUPLICATE_PARTICIPANT'
  | 'INVALID_PARTICIPANT'
  | 'INVALID_CUSTOM_AMOUNTS'
  | 'CUSTOM_TOTAL_MISMATCH'
  | 'INVALID_PERCENTAGE'
  | 'PERCENTAGE_TOTAL_MISMATCH'
  | 'INVALID_WEIGHT'
  | 'INVALID_OCCUPANCY'

/** Typed error thrown by the allocation engine for every invalid input. */
export class AllocationError extends Error {
  readonly code: AllocationErrorCode
  readonly userId?: string

  constructor(code: AllocationErrorCode, message: string, userId?: string) {
    super(message)
    this.name = 'AllocationError'
    this.code = code
    this.userId = userId
  }
}
