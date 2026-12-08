/**
 * Smart Utility Split domain model (PROJECT_CONTEXT.md Module 04).
 * Pure types and validation only: no Supabase, React or auth dependencies.
 *
 * Relationship to F2 expenses: a utility bill is the authoritative source of
 * its own financial obligation. It is NOT converted into an Expense row;
 * converting would double-count the same bill in expense management. Any
 * future cross-module summary must read bills and expenses separately.
 * All monetary values are integer sen; dates are "YYYY-MM-DD" (MYT display).
 *
 * Allocation reuses the audited F1 engine (allocations.ts) — no competing
 * or duplicated calculation logic lives here.
 */
import { allocateExpense, validateAllocations } from './allocations'
import type { AllocationInput, AllocationResult } from './types'
import { isValidDateOnly } from './expenses'

export const UTILITY_TYPES = ['electricity', 'water', 'internet', 'other'] as const

export type UtilityType = (typeof UTILITY_TYPES)[number]

export function isUtilityType(value: string): value is UtilityType {
  return (UTILITY_TYPES as readonly string[]).includes(value)
}

/** Settlement statuses follow the F2 expense convention (overdue is derived). */
export type UtilityBillStatus = 'pending' | 'partially_settled' | 'settled'

export interface UtilityBillParticipant {
  userId: string
  membershipId?: string
  /** Occupancy only: days occupied within the billing period. */
  occupancyDays?: number
  /** Percentage only: 0–100 with at most two decimals. */
  percentage?: number
  /** Weighted only: positive weight (≤ six decimal places). */
  weight?: number
  /** Custom only: the participant's stated share in integer sen. */
  amountSen?: number
  /** Hybrid only: weight for the variable component (defaults to 1). */
  variableWeight?: number
}

export interface UtilityBill {
  id: string
  householdId: string
  utilityType: UtilityType
  description: string
  totalSen: number
  /** Inclusive billing period, periodEnd ≥ periodStart. */
  periodStart: string
  periodEnd: string
  issueDate: string
  dueDate: string | null
  paidByUserId: string
  participants: UtilityBillParticipant[]
  allocation: AllocationResult | null
  /** False means participant method inputs could not be loaded from the schema. */
  allocationInputAvailable?: boolean
  /** Persisted allocations cover every participant and sum to totalSen. */
  allocationSharesComplete?: boolean
  status: UtilityBillStatus
  createdAt: string
  updatedAt: string
}

export interface CreateUtilityBillInput {
  householdId: string
  utilityType: UtilityType
  description: string
  totalSen: number
  periodStart: string
  periodEnd: string
  issueDate: string
  dueDate?: string | null
  paidByUserId: string
  participants: UtilityBillParticipant[]
  /** Optional: a bill may be recorded before it is split. */
  allocation?: AllocationResult
}

export type UpdateUtilityBillInput = Partial<Omit<CreateUtilityBillInput, 'householdId'>> & {
  status?: UtilityBillStatus
}

export type UtilityBillIssueCode =
  | 'INVALID_HOUSEHOLD_ID'
  | 'INVALID_UTILITY_TYPE'
  | 'INVALID_DESCRIPTION'
  | 'INVALID_TOTAL'
  | 'INVALID_PERIOD'
  | 'INVALID_ISSUE_DATE'
  | 'INVALID_DUE_DATE'
  | 'DUE_BEFORE_ISSUE'
  | 'INVALID_PAYER'
  | 'EMPTY_PARTICIPANTS'
  | 'INVALID_PARTICIPANT'
  | 'DUPLICATE_PARTICIPANT'
  | 'INVALID_ALLOCATION_INPUT'
  | 'ALLOCATION_MISMATCH'
  | 'INVALID_STATUS'
  | 'NO_FIELDS_TO_UPDATE'
  | 'DELETION_BLOCKED'

export interface UtilityBillValidationIssue {
  code: UtilityBillIssueCode
  field?: string
  message: string
}

export interface UtilityBillValidationResult {
  isValid: boolean
  issues: UtilityBillValidationIssue[]
}

const DESCRIPTION_MAX_LENGTH = 120

/**
 * Builds the F1 allocation input from a bill's participants for the given
 * method. Method-specific fields (percentage, weight, occupancyDays,
 * amountSen, variableWeight) are taken from each participant. Throws the
 * F1 engine's AllocationError for invalid method inputs.
 */
export function buildAllocationInput(
  method: AllocationInput['method'],
  totalSen: number,
  participants: UtilityBillParticipant[],
  fixedPortionSen?: number,
): AllocationInput {
  switch (method) {
    case 'equal':
      return { method: 'equal', totalSen, participants: participants.map((p) => ({ userId: p.userId })) }
    case 'custom':
      return {
        method: 'custom',
        totalSen,
        participants: participants.map((p) => ({ userId: p.userId, amountSen: p.amountSen ?? -1 })),
      }
    case 'percentage':
      return {
        method: 'percentage',
        totalSen,
        participants: participants.map((p) => ({ userId: p.userId, percentage: p.percentage ?? -1 })),
      }
    case 'weighted':
      return {
        method: 'weighted',
        totalSen,
        participants: participants.map((p) => ({ userId: p.userId, weight: p.weight ?? 0 })),
      }
    case 'occupancy':
      return {
        method: 'occupancy',
        totalSen,
        participants: participants.map((p) => ({ userId: p.userId, occupancyDays: p.occupancyDays ?? 0 })),
      }
    case 'hybrid':
      return {
        method: 'hybrid',
        totalSen,
        participants: participants.map((p) => ({ userId: p.userId, variableWeight: p.variableWeight })),
        fixedPortionSen: fixedPortionSen ?? 0,
      }
  }
}

/** Runs the F1 engine for a bill; errors surface as AllocationError. */
export function calculateBillAllocation(
  method: AllocationInput['method'],
  totalSen: number,
  participants: UtilityBillParticipant[],
  fixedPortionSen?: number,
): AllocationResult {
  return allocateExpense(buildAllocationInput(method, totalSen, participants, fixedPortionSen))
}

function validateParticipants(
  issues: UtilityBillValidationIssue[],
  participants: UtilityBillParticipant[],
): void {
  if (!Array.isArray(participants) || participants.length === 0) {
    issues.push({ code: 'EMPTY_PARTICIPANTS', field: 'participants', message: 'At least one participant is required.' })
    return
  }
  const seen = new Set<string>()
  for (const participant of participants) {
    if (!participant || typeof participant.userId !== 'string' || participant.userId === '') {
      issues.push({ code: 'INVALID_PARTICIPANT', field: 'participants', message: 'Every participant needs a non-empty userId.' })
      continue
    }
    if (seen.has(participant.userId)) {
      issues.push({
        code: 'DUPLICATE_PARTICIPANT',
        field: 'participants',
        message: `Participant ${participant.userId} appears more than once.`,
      })
    }
    seen.add(participant.userId)
  }
}

function validateCoreFields(
  issues: UtilityBillValidationIssue[],
  input: {
    householdId: string
    utilityType: UtilityType
    description: string
    totalSen: number
    periodStart: string
    periodEnd: string
    issueDate: string
    dueDate?: string | null
    paidByUserId: string
    participants: UtilityBillParticipant[]
  },
): void {
  if (typeof input.householdId !== 'string' || input.householdId === '') {
    issues.push({ code: 'INVALID_HOUSEHOLD_ID', field: 'householdId', message: 'A household id is required.' })
  }
  if (!isUtilityType(input.utilityType)) {
    issues.push({ code: 'INVALID_UTILITY_TYPE', field: 'utilityType', message: `Unknown utility type: ${input.utilityType}` })
  }
  const description = typeof input.description === 'string' ? input.description.trim() : ''
  if (description === '' || description.length > DESCRIPTION_MAX_LENGTH) {
    issues.push({
      code: 'INVALID_DESCRIPTION',
      field: 'description',
      message: `Description must be 1–${DESCRIPTION_MAX_LENGTH} characters.`,
    })
  }
  if (!Number.isInteger(input.totalSen) || input.totalSen < 0 || input.totalSen > Number.MAX_SAFE_INTEGER) {
    issues.push({
      code: 'INVALID_TOTAL',
      field: 'totalSen',
      message: `Total must be a non-negative integer of sen, received: ${input.totalSen}`,
    })
  }
  if (!isValidDateOnly(input.periodStart) || !isValidDateOnly(input.periodEnd)) {
    issues.push({
      code: 'INVALID_PERIOD',
      field: 'periodStart',
      message: 'Billing period must be two valid YYYY-MM-DD dates.',
    })
  } else if (input.periodEnd < input.periodStart) {
    issues.push({
      code: 'INVALID_PERIOD',
      field: 'periodEnd',
      message: 'The billing period cannot end before it starts.',
    })
  }
  if (!isValidDateOnly(input.issueDate)) {
    issues.push({ code: 'INVALID_ISSUE_DATE', field: 'issueDate', message: 'Issue date must be a valid YYYY-MM-DD date.' })
  }
  if (input.dueDate != null) {
    if (!isValidDateOnly(input.dueDate)) {
      issues.push({ code: 'INVALID_DUE_DATE', field: 'dueDate', message: 'Due date must be a valid YYYY-MM-DD date.' })
    } else if (isValidDateOnly(input.issueDate) && input.dueDate < input.issueDate) {
      issues.push({ code: 'DUE_BEFORE_ISSUE', field: 'dueDate', message: 'Due date cannot precede the issue date.' })
    }
  }
  if (typeof input.paidByUserId !== 'string' || input.paidByUserId === '') {
    issues.push({ code: 'INVALID_PAYER', field: 'paidByUserId', message: 'The paying member (userId) is required.' })
  }
  validateParticipants(issues, input.participants)
}

/** Same participant-set + reconciliation check as F2 expenses, bill-typed. */
function validateAllocationLink(
  issues: UtilityBillValidationIssue[],
  totalSen: number,
  participantUserIds: Set<string>,
  allocation: AllocationResult,
): void {
  if (allocation.totalSen !== totalSen) {
    issues.push({
      code: 'ALLOCATION_MISMATCH',
      field: 'allocation',
      message: `Allocation total ${allocation.totalSen} sen does not match the bill total ${totalSen} sen.`,
    })
  }
  const allocationIds = new Set(allocation.allocations.map((a) => a.userId))
  for (const userId of participantUserIds) {
    if (!allocationIds.has(userId)) {
      issues.push({ code: 'ALLOCATION_MISMATCH', field: 'allocation', message: `Participant ${userId} has no allocation entry.` })
    }
  }
  for (const userId of allocationIds) {
    if (!participantUserIds.has(userId)) {
      issues.push({ code: 'ALLOCATION_MISMATCH', field: 'allocation', message: `Allocation includes ${userId} who is not a bill participant.` })
    }
  }
  const reconciliation = validateAllocations(totalSen, allocation.allocations)
  for (const issue of reconciliation.issues) {
    issues.push({ code: 'ALLOCATION_MISMATCH', field: 'allocation', message: `${issue.code}: ${issue.message}` })
  }
}

/** Pure validation for a new utility bill. Never throws. */
export function validateCreateUtilityBillInput(input: CreateUtilityBillInput): UtilityBillValidationResult {
  const issues: UtilityBillValidationIssue[] = []
  validateCoreFields(issues, input)
  if (input.allocation) {
    const participantIds = new Set(
      input.participants.filter((p) => p && typeof p.userId === 'string').map((p) => p.userId),
    )
    validateAllocationLink(issues, input.totalSen, participantIds, input.allocation)
  }
  return { isValid: issues.length === 0, issues }
}

/**
 * Pure validation for a bill update. Patch-specific and merged allocation
 * issues are collected separately — no issue is discarded (F2 audit rule).
 */
export function validateUpdateUtilityBillInput(
  current: Pick<UtilityBill, 'totalSen' | 'participants' | 'allocation' | 'issueDate' | 'periodStart'>,
  patch: UpdateUtilityBillInput,
): UtilityBillValidationResult {
  const issues: UtilityBillValidationIssue[] = []
  const patchIssues: UtilityBillValidationIssue[] = []
  const definedKeys = (Object.keys(patch) as (keyof UpdateUtilityBillInput)[]).filter(
    (key) => patch[key] !== undefined,
  )
  if (definedKeys.length === 0) {
    issues.push({ code: 'NO_FIELDS_TO_UPDATE', message: 'The update contains no fields.' })
    return { isValid: false, issues }
  }

  if (patch.utilityType !== undefined && !isUtilityType(patch.utilityType)) {
    patchIssues.push({ code: 'INVALID_UTILITY_TYPE', field: 'utilityType', message: `Unknown utility type: ${patch.utilityType}` })
  }
  if (patch.status !== undefined && !['pending', 'partially_settled', 'settled'].includes(patch.status)) {
    patchIssues.push({ code: 'INVALID_STATUS', field: 'status', message: `Unknown status: ${patch.status}` })
  }
  if (patch.description !== undefined) {
    const description = patch.description.trim()
    if (description === '' || description.length > DESCRIPTION_MAX_LENGTH) {
      patchIssues.push({
        code: 'INVALID_DESCRIPTION',
        field: 'description',
        message: `Description must be 1–${DESCRIPTION_MAX_LENGTH} characters.`,
      })
    }
  }
  if (patch.paidByUserId !== undefined && (typeof patch.paidByUserId !== 'string' || patch.paidByUserId === '')) {
    patchIssues.push({ code: 'INVALID_PAYER', field: 'paidByUserId', message: 'The paying member (userId) must be a non-empty identifier.' })
  }

  const mergedStart = patch.periodStart ?? current.periodStart
  const mergedEnd = patch.periodEnd ?? ''
  if (patch.periodStart !== undefined && !isValidDateOnly(patch.periodStart)) {
    patchIssues.push({ code: 'INVALID_PERIOD', field: 'periodStart', message: 'Period start must be a valid YYYY-MM-DD date.' })
  }
  if (patch.periodEnd !== undefined && !isValidDateOnly(patch.periodEnd)) {
    patchIssues.push({ code: 'INVALID_PERIOD', field: 'periodEnd', message: 'Period end must be a valid YYYY-MM-DD date.' })
  }
  if (
    isValidDateOnly(mergedStart) &&
    isValidDateOnly(mergedEnd) &&
    mergedEnd < mergedStart
  ) {
    patchIssues.push({ code: 'INVALID_PERIOD', field: 'periodEnd', message: 'The billing period cannot end before it starts.' })
  }
  if (patch.issueDate !== undefined && !isValidDateOnly(patch.issueDate)) {
    patchIssues.push({ code: 'INVALID_ISSUE_DATE', field: 'issueDate', message: 'Issue date must be a valid YYYY-MM-DD date.' })
  }
  if (patch.dueDate !== undefined && patch.dueDate !== null) {
    if (!isValidDateOnly(patch.dueDate)) {
      patchIssues.push({ code: 'INVALID_DUE_DATE', field: 'dueDate', message: 'Due date must be a valid YYYY-MM-DD date.' })
    } else {
      const effectiveIssueDate = patch.issueDate ?? current.issueDate
      if (isValidDateOnly(effectiveIssueDate) && patch.dueDate < effectiveIssueDate) {
        patchIssues.push({ code: 'DUE_BEFORE_ISSUE', field: 'dueDate', message: 'Due date cannot precede the issue date.' })
      }
    }
  }

  const mergedTotal = patch.totalSen ?? current.totalSen
  const mergedParticipants = patch.participants ?? current.participants
  if (patch.totalSen !== undefined && (!Number.isInteger(mergedTotal) || mergedTotal < 0 || mergedTotal > Number.MAX_SAFE_INTEGER)) {
    patchIssues.push({
      code: 'INVALID_TOTAL',
      field: 'totalSen',
      message: `Total must be a non-negative integer of sen, received: ${mergedTotal}`,
    })
  }
  if (patch.participants !== undefined) {
    validateParticipants(patchIssues, mergedParticipants)
  }

  const allocation = patch.allocation ?? current.allocation
  const totalChanged = patch.totalSen !== undefined
  const participantsChanged = patch.participants !== undefined
  if (allocation && (totalChanged || participantsChanged || patch.allocation !== undefined)) {
    const participantIds = new Set(
      mergedParticipants.filter((p) => p && typeof p.userId === 'string').map((p) => p.userId),
    )
    const linkIssues: UtilityBillValidationIssue[] = []
    validateAllocationLink(linkIssues, mergedTotal, participantIds, allocation)
    issues.push(...linkIssues)
  }

  issues.push(...patchIssues)
  return { isValid: issues.length === 0, issues }
}

/**
 * Deletion gate. A bill without any recorded settlement history may be
 * deleted freely; the payments feature (not yet implemented) must supply
 * settled history. Until that contract exists, bills marked partially or
 * fully settled are blocked so financial records cannot be silently lost —
 * the missing "delete with settlement history" rule is documented, not invented.
 */
export function validateUtilityBillDeletion(
  bill: Pick<UtilityBill, 'status'>,
  options?: { hasSettlementHistory?: boolean },
): UtilityBillValidationResult {
  const hasHistory = options?.hasSettlementHistory ?? bill.status !== 'pending'
  if (hasHistory) {
    return {
      isValid: false,
      issues: [
        {
          code: 'DELETION_BLOCKED',
          message:
            'This bill has settlement history. Deleting financial records is not permitted until the deletion rule for settled records is defined with the payments feature.',
        },
      ],
    }
  }
  return { isValid: true, issues: [] }
}

/**
 * Derives the display status from stored status and settled sen. Same
 * convention as the F2 expense derivation: invalid monetary input throws.
 */
export function deriveUtilityBillStatus(
  bill: Pick<UtilityBill, 'status' | 'totalSen'>,
  settledSen: number,
): UtilityBillStatus {
  if (!Number.isInteger(settledSen) || settledSen < 0) {
    throw new TypeError(`Settled amount must be a non-negative integer of sen, received: ${settledSen}`)
  }
  if (bill.status === 'settled') return 'settled'
  if (bill.totalSen === 0) return 'settled'
  if (settledSen === 0) return 'pending'
  return settledSen >= bill.totalSen ? 'settled' : 'partially_settled'
}
