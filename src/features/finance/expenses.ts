/**
 * Expense Management domain model (PROJECT_CONTEXT.md Module 03).
 * Pure types and validation only: no Supabase, React or auth dependencies.
 * All monetary values are integer sen; dates are "YYYY-MM-DD" calendar
 * strings displayed in Asia/Kuala_Lumpur (see src/utils/datetime.ts).
 *
 * Identifier conventions (docs/SHARED_CONTRACTS.md):
 * - userId = auth.users.id = profiles.id = household_members.user_id
 * - membershipId = household_members.id (a different UUID — never interchanged)
 * - householdId = households.id
 * No foreign-key relationships are assumed here; persistence wiring is a
 * later task pending Developer 01's schema approval.
 */
import { validateAllocations } from './allocations'
import type { AllocationResult } from './types'

/** Provisional expense category set (PROJECT_CONTEXT.md requires
 * categorisation but does not enumerate categories). */
export const EXPENSE_CATEGORIES = [
  'rent',
  'utilities',
  'internet',
  'groceries',
  'household_supplies',
  'cleaning',
  'maintenance',
  'other',
] as const

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number]

/**
 * Everyday household-purchase categories shown in the ordinary Expense form
 * (UX refinement): recurring electricity/water/internet obligations belong
 * exclusively to Utility Bills, so utility-flavoured categories are excluded
 * from expense creation even though legacy records (and the DB CHECK) may
 * still carry them.
 */
export const HOUSEHOLD_PURCHASE_CATEGORIES = [
  'groceries',
  'household_supplies',
  'cleaning',
  'maintenance',
  'other',
] as const

export type HouseholdPurchaseCategory = (typeof HOUSEHOLD_PURCHASE_CATEGORIES)[number]

export function isHouseholdPurchaseCategory(value: string): value is HouseholdPurchaseCategory {
  return (HOUSEHOLD_PURCHASE_CATEGORIES as readonly string[]).includes(value)
}

export function isExpenseCategory(value: string): value is ExpenseCategory {
  return (EXPENSE_CATEGORIES as readonly string[]).includes(value)
}

/**
 * Payment tracking statuses. 'overdue' is deliberately excluded: lateness is
 * derived from dueDate at read time (see daysUntil), never stored, so it can
 * never fall out of sync with the clock.
 */
export const EXPENSE_STATUSES = ['pending', 'partially_settled', 'settled'] as const

export type ExpenseStatus = (typeof EXPENSE_STATUSES)[number]

export function isExpenseStatus(value: string): value is ExpenseStatus {
  return (EXPENSE_STATUSES as readonly string[]).includes(value)
}

/** A household member involved in an expense. */
export interface ExpenseParticipant {
  userId: string
  /** Optional for now: persistence may key allocations on membershipId. */
  membershipId?: string
}

/** A stored expense. Allocations come from the F1 engine (see AllocationResult). */
export interface Expense {
  id: string
  householdId: string
  description: string
  category: ExpenseCategory
  totalSen: number
  /** Calendar date "YYYY-MM-DD" the expense was incurred. */
  expenseDate: string
  /** Optional payment deadline, "YYYY-MM-DD". */
  dueDate: string | null
  /** The member who paid (userId, never a membershipId). */
  paidByUserId: string | null
  participants: ExpenseParticipant[]
  status: ExpenseStatus
  /** Allocation breakdown produced by the F1 engine, if already split. */
  allocation: AllocationResult | null
  createdAt: string
  updatedAt: string
}

export interface CreateExpenseInput {
  householdId: string
  description: string
  category: ExpenseCategory
  totalSen: number
  expenseDate: string
  dueDate?: string | null
  paidByUserId: string
  participants: ExpenseParticipant[]
  /** Optional at creation: an expense may be recorded before it is split. */
  allocation?: AllocationResult
}

export type UpdateExpenseInput = Partial<Omit<CreateExpenseInput, 'householdId'>> & {
  status?: ExpenseStatus
}

export type ExpenseIssueCode =
  | 'INVALID_HOUSEHOLD_ID'
  | 'INVALID_DESCRIPTION'
  | 'INVALID_CATEGORY'
  | 'INVALID_TOTAL'
  | 'INVALID_EXPENSE_DATE'
  | 'INVALID_DUE_DATE'
  | 'DUE_BEFORE_EXPENSE'
  | 'INVALID_PAYER'
  | 'EMPTY_PARTICIPANTS'
  | 'INVALID_PARTICIPANT'
  | 'DUPLICATE_PARTICIPANT'
  | 'ALLOCATION_MISMATCH'
  | 'INVALID_STATUS'
  | 'NO_FIELDS_TO_UPDATE'

export interface ExpenseValidationIssue {
  code: ExpenseIssueCode
  field?: string
  message: string
}

export interface ExpenseValidationResult {
  isValid: boolean
  issues: ExpenseValidationIssue[]
}

const DESCRIPTION_MAX_LENGTH = 120

/**
 * Stricter than parseDateOnly: also rejects impossible calendar days such as
 * 2026-02-30 (the shared util only checks digit-range plausibility and is
 * not modifiable from feature code).
 */
export function isValidDateOnly(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  if (month < 1 || month > 12 || day < 1) return false
  const daysInMonth = new Date(Date.UTC(year!, month!, 0)).getUTCDate()
  return day <= daysInMonth
}

function validateCoreFields(
  issues: ExpenseValidationIssue[],
  input: {
    householdId: string
    description: string
    category: ExpenseCategory
    totalSen: number
    expenseDate: string
    dueDate?: string | null
    paidByUserId: string
    participants: ExpenseParticipant[]
  },
): void {
  if (typeof input.householdId !== 'string' || input.householdId === '') {
    issues.push({ code: 'INVALID_HOUSEHOLD_ID', field: 'householdId', message: 'A household id is required.' })
  }
  const description = typeof input.description === 'string' ? input.description.trim() : ''
  if (description === '' || description.length > DESCRIPTION_MAX_LENGTH) {
    issues.push({
      code: 'INVALID_DESCRIPTION',
      field: 'description',
      message: `Description must be 1–${DESCRIPTION_MAX_LENGTH} characters.`,
    })
  }
  if (!isExpenseCategory(input.category)) {
    issues.push({ code: 'INVALID_CATEGORY', field: 'category', message: `Unknown category: ${input.category}` })
  }
  // Zero is permitted (e.g. a fully refunded expense); negatives are not.
  if (!Number.isInteger(input.totalSen) || input.totalSen < 0 || input.totalSen > Number.MAX_SAFE_INTEGER) {
    issues.push({
      code: 'INVALID_TOTAL',
      field: 'totalSen',
      message: `Total must be a non-negative integer of sen, received: ${input.totalSen}`,
    })
  }
  if (!isValidDateOnly(input.expenseDate)) {
    issues.push({ code: 'INVALID_EXPENSE_DATE', field: 'expenseDate', message: 'Expense date must be a valid YYYY-MM-DD date.' })
  }
  if (input.dueDate != null) {
    if (!isValidDateOnly(input.dueDate)) {
      issues.push({ code: 'INVALID_DUE_DATE', field: 'dueDate', message: 'Due date must be a valid YYYY-MM-DD date.' })
    } else if (isValidDateOnly(input.expenseDate) && input.dueDate < input.expenseDate) {
      // Calendar-string comparison is correct for zero-padded YYYY-MM-DD.
      issues.push({ code: 'DUE_BEFORE_EXPENSE', field: 'dueDate', message: 'Due date cannot precede the expense date.' })
    }
  }
  if (typeof input.paidByUserId !== 'string' || input.paidByUserId === '') {
    issues.push({ code: 'INVALID_PAYER', field: 'paidByUserId', message: 'The paying member (userId) is required.' })
  }
  if (!Array.isArray(input.participants) || input.participants.length === 0) {
    issues.push({ code: 'EMPTY_PARTICIPANTS', field: 'participants', message: 'At least one participant is required.' })
    return
  }
  const seen = new Set<string>()
  for (const participant of input.participants) {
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

/**
 * Validates that an attached F1 allocation result matches the expense:
 * same total, same method-typed result, and exactly the expense's
 * participant set. Reuses validateAllocations — no allocation maths here.
 */
function validateAllocationLink(
  issues: ExpenseValidationIssue[],
  totalSen: number,
  participantUserIds: Set<string>,
  allocation: AllocationResult,
): void {
  if (allocation.totalSen !== totalSen) {
    issues.push({
      code: 'ALLOCATION_MISMATCH',
      field: 'allocation',
      message: `Allocation total ${allocation.totalSen} sen does not match the expense total ${totalSen} sen.`,
    })
  }
  const allocationIds = new Set(allocation.allocations.map((a) => a.userId))
  for (const userId of participantUserIds) {
    if (!allocationIds.has(userId)) {
      issues.push({
        code: 'ALLOCATION_MISMATCH',
        field: 'allocation',
        message: `Participant ${userId} has no allocation entry.`,
      })
    }
  }
  for (const userId of allocationIds) {
    if (!participantUserIds.has(userId)) {
      issues.push({
        code: 'ALLOCATION_MISMATCH',
        field: 'allocation',
        message: `Allocation includes ${userId} who is not an expense participant.`,
      })
    }
  }
  const reconciliation = validateAllocations(totalSen, allocation.allocations)
  for (const issue of reconciliation.issues) {
    issues.push({ code: 'ALLOCATION_MISMATCH', field: 'allocation', message: `${issue.code}: ${issue.message}` })
  }
}

/** Pure validation for a new expense. Never throws; returns all issues. */
export function validateCreateExpenseInput(input: CreateExpenseInput): ExpenseValidationResult {
  const issues: ExpenseValidationIssue[] = []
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
 * Pure validation for an expense update. Only the provided fields are
 * checked; an empty patch is rejected so accidental no-op writes surface
 * as errors. Patch-specific issues and merged (total/participants/allocation)
 * issues are collected separately and both are returned — no issue is ever
 * silently discarded.
 */
export function validateUpdateExpenseInput(
  current: Pick<Expense, 'totalSen' | 'participants' | 'allocation' | 'expenseDate'>,
  patch: UpdateExpenseInput,
): ExpenseValidationResult {
  const issues: ExpenseValidationIssue[] = []
  const patchIssues: ExpenseValidationIssue[] = []
  const definedKeys = (Object.keys(patch) as (keyof UpdateExpenseInput)[]).filter(
    (key) => patch[key] !== undefined,
  )
  if (definedKeys.length === 0) {
    issues.push({ code: 'NO_FIELDS_TO_UPDATE', message: 'The update contains no fields.' })
    return { isValid: false, issues }
  }

  // Patch-specific checks against the merged document state.
  if (patch.status !== undefined && !isExpenseStatus(patch.status)) {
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
  if (patch.category !== undefined && !isExpenseCategory(patch.category)) {
    patchIssues.push({ code: 'INVALID_CATEGORY', field: 'category', message: `Unknown category: ${patch.category}` })
  }
  if (patch.paidByUserId !== undefined && (typeof patch.paidByUserId !== 'string' || patch.paidByUserId === '')) {
    patchIssues.push({
      code: 'INVALID_PAYER',
      field: 'paidByUserId',
      message: 'The paying member (userId) must be a non-empty identifier.',
    })
  }
  if (patch.expenseDate !== undefined && !isValidDateOnly(patch.expenseDate)) {
    patchIssues.push({ code: 'INVALID_EXPENSE_DATE', field: 'expenseDate', message: 'Expense date must be a valid YYYY-MM-DD date.' })
  }
  if (patch.dueDate !== undefined && patch.dueDate !== null) {
    if (!isValidDateOnly(patch.dueDate)) {
      patchIssues.push({ code: 'INVALID_DUE_DATE', field: 'dueDate', message: 'Due date must be a valid YYYY-MM-DD date.' })
    } else {
      const effectiveExpenseDate = patch.expenseDate ?? current.expenseDate
      if (isValidDateOnly(effectiveExpenseDate) && patch.dueDate < effectiveExpenseDate) {
        patchIssues.push({ code: 'DUE_BEFORE_EXPENSE', field: 'dueDate', message: 'Due date cannot precede the expense date.' })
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
    if (!Array.isArray(mergedParticipants) || mergedParticipants.length === 0) {
      patchIssues.push({ code: 'EMPTY_PARTICIPANTS', field: 'participants', message: 'At least one participant is required.' })
    } else {
      const seen = new Set<string>()
      for (const participant of mergedParticipants) {
        if (!participant || typeof participant.userId !== 'string' || participant.userId === '') {
          patchIssues.push({ code: 'INVALID_PARTICIPANT', field: 'participants', message: 'Every participant needs a non-empty userId.' })
          continue
        }
        if (seen.has(participant.userId)) {
          patchIssues.push({
            code: 'DUPLICATE_PARTICIPANT',
            field: 'participants',
            message: `Participant ${participant.userId} appears more than once.`,
          })
        }
        seen.add(participant.userId)
      }
    }
  }

  // Allocation staleness: re-check whenever totals, participants or the
  // allocation itself change while an allocation is attached.
  const allocation = patch.allocation ?? current.allocation
  const totalChanged = patch.totalSen !== undefined
  const participantsChanged = patch.participants !== undefined
  if (allocation && (totalChanged || participantsChanged || patch.allocation !== undefined)) {
    const participantIds = new Set(
      mergedParticipants.filter((p) => p && typeof p.userId === 'string').map((p) => p.userId),
    )
    const linkIssues: ExpenseValidationIssue[] = []
    validateAllocationLink(linkIssues, mergedTotal, participantIds, allocation)
    issues.push(...linkIssues)
  }

  issues.push(...patchIssues)
  return { isValid: issues.length === 0, issues }
}

/**
 * Derives the display status from the stored status and the amount settled
 * so far (integer sen). Zero-total expenses count as settled immediately;
 * over-settlement still reads as settled.
 *
 * Invalid monetary input (negative, fractional, NaN, ±Infinity) throws a
 * TypeError instead of silently deriving a plausible-looking status — the
 * same convention as formatMYR for non-integer sen.
 */
export function deriveExpenseStatus(
  expense: Pick<Expense, 'status' | 'totalSen'>,
  settledSen: number,
): ExpenseStatus {
  if (!Number.isInteger(settledSen) || settledSen < 0) {
    throw new TypeError(`Settled amount must be a non-negative integer of sen, received: ${settledSen}`)
  }
  if (expense.status === 'settled') return 'settled'
  if (expense.totalSen === 0) return 'settled'
  if (settledSen === 0) return 'pending'
  return settledSen >= expense.totalSen ? 'settled' : 'partially_settled'
}
