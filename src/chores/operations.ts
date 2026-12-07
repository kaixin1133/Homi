import type {
  AllocationResult,
  Chore,
  ChoreAssignment,
  ChoreExchange,
  ChoreMemberInput,
  ChoreStatus,
  ContributionSummary,
  LifestyleMode,
} from '../types/chores'
import type { DemoAvailability, DemoMember } from '../types/chores-ui'
import {
  allocateChore,
  buildContributionSummaries,
  getAssignmentPoints,
  getAssignmentStatus,
} from '../utils/chores'
import { getOccurrences } from '../utils/chores/recurrence'
import { addDays, compareChoreDates, isValidChoreDate } from '../utils/chores/dates'
import { getPointValueError } from '../utils/chores/contribution'
import { getLifestyleModeInfo, isExcludedOn, isLifestyleMode } from '../utils/chores/lifestyle'
import { validateRecurrence } from '../utils/chores/recurrence'
import { isAssignmentOpen, isChoreArchived } from '../types/chores'
import type { ChoresMemberView, ChoresScope, ChoresSnapshot } from './repository-types'

/**
 * Pure Chores state operations (Stage 3) — the SINGLE source of the state
 * transformations and derivations previously duplicated between the demo
 * hook and the production adapter. All core mathematics (allocation, status,
 * points, recurrence, dates) stays in src/utils/chores/ and is only CALLED
 * here, never re-implemented.
 *
 * Every function is pure: (state, args) -> result/new state, no side effects,
 * no clocks (the observing date arrives via scope.currentDate), no ids
 * minted here (the caller supplies an id generator so the demo and future
 * Supabase adapters can source ids differently).
 */

/** The full in-memory chores state for one household scope. */
export interface ChoresState {
  members: DemoMember[]
  chores: Chore[]
  assignments: ChoreAssignment[]
  availability: DemoAvailability[]
  /** Chore exchange requests (Module 09, Phase 5 — local/session state only). */
  exchanges: ChoreExchange[]
  /** MYT calendar date the state is observed at (scope.currentDate). */
  currentDate: string
  /** AUTH user id of the observing member (scope.currentUserId). */
  currentUserId: string
  /** Production archive authority; omitted demo state intentionally permits demo actions. */
  canManageChores?: boolean
  /** Production enables this; the fictional preview deliberately remains multi-member. */
  enforceCompletionOwnership?: boolean
}

/** Creates the empty state for a scope (no fabricated data). */
export function emptyChoresState(scope: ChoresScope): ChoresState {
  return {
    members: [],
    chores: [],
    assignments: [],
    availability: [],
    exchanges: [],
    currentDate: scope.currentDate,
    currentUserId: scope.currentUserId,
  }
}

/** Builds a state from a repository snapshot plus the member display views. */
export function stateFromSnapshot(
  scope: ChoresScope,
  snapshot: ChoresSnapshot,
  members: ReadonlyArray<ChoresMemberView>,
): ChoresState {
  return {
    members: members.map((m) => ({ id: m.userId, name: m.fullName })),
    chores: snapshot.chores,
    assignments: snapshot.assignments,
    availability: snapshot.availability,
    exchanges: snapshot.exchanges,
    currentDate: scope.currentDate,
    currentUserId: scope.currentUserId,
  }
}

/** Returns the state's snapshot (data only, no display members). */
export function snapshotOf(state: ChoresState): ChoresSnapshot {
  return {
    chores: state.chores,
    assignments: state.assignments,
    availability: state.availability,
    exchanges: state.exchanges,
  }
}

// --- Pure derivations --------------------------------------------------------

/** Display name for a member id; "Unassigned" for null, placeholder when unknown. */
export function memberName(state: ChoresState, memberId: string | null): string {
  if (memberId === null) return 'Unassigned'
  return state.members.find((m) => m.id === memberId)?.name ?? 'homi. member'
}

/** Approved and pending availability periods of one member (display). */
export function availabilityFor(state: ChoresState, memberId: string): DemoAvailability[] {
  return state.availability.filter((av) => av.memberId === memberId)
}

/**
 * Assignments joined with their chore and derived status, incomplete first
 * (earliest due date first), completed last. Assignments whose status cannot
 * be derived (invalid dates) are skipped, never guessed. Assignments of
 * ARCHIVED chores are retained only when they carry completion history —
 * an archived chore's open assignments are retired with the chore.
 */
export function choreCards(state: ChoresState): Array<{ assignment: ChoreAssignment; chore: Chore; status: ChoreStatus }> {
  const cards: Array<{ assignment: ChoreAssignment; chore: Chore; status: ChoreStatus }> = []
  for (const assignment of state.assignments) {
    const chore = state.chores.find((c) => c.id === assignment.choreId)
    if (chore === undefined) continue
    const outcome = getAssignmentStatus(assignment, state.currentDate)
    if (!outcome.valid) continue
    if (isChoreArchived(chore) && outcome.status !== 'completed') continue
    cards.push({ assignment, chore, status: outcome.status })
  }
  // Incomplete by earliest due date, completed at the end.
  return cards.sort((a, b) => {
    const rank = (s: ChoreStatus): number => (s === 'completed' ? 1 : 0)
    if (rank(a.status) !== rank(b.status)) return rank(a.status) - rank(b.status)
    return compareChoreDates(a.assignment.dueDate, b.assignment.dueDate)
  })
}

/** Per-member contribution summaries (core buildContributionSummaries). */
export function contributions(state: ChoresState): ContributionSummary[] {
  const attributed = state.assignments.map((a) => a.completedDate !== null && a.creditedMemberId
    ? { ...a, assigneeId: a.creditedMemberId }
    : a)
  return buildContributionSummaries(state.members.map((m) => ({ memberId: m.id })), attributed)
}

/** Contribution rows joined with member display records. */
export function contributionRows(state: ChoresState): Array<{ member: DemoMember; summary: ContributionSummary }> {
  return contributions(state)
    .map((summary) => {
      const member = state.members.find((m) => m.id === summary.memberId)
      return member === undefined ? null : { member, summary }
    })
    .filter((r): r is { member: DemoMember; summary: ContributionSummary } => r !== null)
}

/** Completion history, most recent completion first. */
export function history(state: ChoresState): Array<{ assignment: ChoreAssignment; chore: Chore; member: DemoMember }> {
  const entries = state.assignments
    .filter((a) => a.completedDate !== null)
    .map((assignment) => {
      const chore = state.chores.find((c) => c.id === assignment.choreId)
      const member = state.members.find((m) => m.id === (assignment.creditedMemberId ?? assignment.assigneeId))
      return chore !== undefined && member !== undefined ? { assignment, chore, member } : null
    })
    .filter((e): e is { assignment: ChoreAssignment; chore: Chore; member: DemoMember } => e !== null)
  return entries.sort((a, b) => compareChoreDates(b.assignment.completedDate!, a.assignment.completedDate!))
}

/** The observing member's contribution summary (zeros when none). */
export function currentUserSummary(state: ChoresState): ContributionSummary {
  const own = contributions(state).find((s) => s.memberId === state.currentUserId)
  return (
    own ?? {
      memberId: state.currentUserId,
      completedPoints: 0,
      outstandingPoints: 0,
      totalAssignedPoints: 0,
    }
  )
}

/**
 * Live member inputs for the allocation engine: each member's completed and
 * outstanding points plus their latest assignment date per chore.
 */
export function memberInputs(state: ChoresState): ChoreMemberInput[] {
  const summaries = buildContributionSummaries(state.members.map((m) => ({ memberId: m.id })), state.assignments)
  return state.members.map((member) => {
    const summary = summaries.find((s) => s.memberId === member.id)
    // Latest due date this member was assigned each chore.
    const lastAssignedByChore: Record<string, string> = {}
    for (const a of state.assignments) {
      if (a.assigneeId !== member.id) continue
      const existing = lastAssignedByChore[a.choreId]
      if (existing === undefined || compareChoreDates(a.dueDate, existing) > 0) {
        lastAssignedByChore[a.choreId] = a.dueDate
      }
    }
    return {
      memberId: member.id,
      completedPoints: summary?.completedPoints ?? 0,
      outstandingPoints: summary?.outstandingPoints ?? 0,
      availability: state.availability.filter((av) => av.memberId === member.id),
      lastAssignedByChore,
    }
  })
}

/**
 * Runs the fair allocation engine for one chore+due date WITHOUT applying
 * anything — the suggestion is derived from current state only. Archived
 * chores are never allocatable.
 */
export function suggestAllocation(state: ChoresState, choreId: string, dueDate: string): AllocationResult {
  const chore = state.chores.find((c) => c.id === choreId)
  if (chore === undefined) {
    return {
      choreId,
      assignedMemberId: null,
      outcome: 'no-eligible-members',
      explanation: null,
      reason: 'That chore no longer exists.',
    }
  }
  if (isChoreArchived(chore)) {
    return {
      choreId,
      assignedMemberId: null,
      outcome: 'no-eligible-members',
      explanation: null,
      reason: 'That chore is archived.',
    }
  }
  return allocateChore({
    choreId,
    workloadPoints: chore.workloadPoints,
    dueDate,
    allocationDate: state.currentDate,
    members: memberInputs(state),
  })
}

/**
 * An occurrence of an active chore on a due date that has NO open assignment
 * — presented as "up for grabs" (unassigned). Recurring occurrence identity
 * is (choreId, dueDate); a completed row for the same pair is history, so
 * the occurrence is open for a new assignment only when no open row exists.
 */
export interface OpenOccurrence {
  chore: Chore
  dueDate: string
  /** True when the occurrence's due date is before the observing date. */
  missed: boolean
}

/**
 * Derives the open (unassigned) occurrences of ACTIVE chores within an
 * inclusive window, using the recurrence engine. Archived chores are
 * excluded. An occurrence with ANY assignment record for the same
 * (choreId, dueDate) is not open — an open record means it is assigned, a
 * completed record means it was done (this matches the Week View's
 * occurrence matching). Nothing is mutated — turning an occurrence into an
 * assignment requires the explicit applyAssignmentToState action.
 */
export function openOccurrences(state: ChoresState, windowStart: string, windowEnd: string): OpenOccurrence[] {
  const result: OpenOccurrence[] = []
  if (!isValidChoreDate(windowStart) || !isValidChoreDate(windowEnd)) return result
  if (compareChoreDates(windowStart, windowEnd) > 0) return result
  for (const chore of state.chores) {
    if (isChoreArchived(chore)) continue
    const outcome = getOccurrences(chore, windowStart, windowEnd)
    if (!outcome.valid) continue
    for (const dueDate of outcome.occurrences) {
      const recorded = state.assignments.some((a) => a.choreId === chore.id && a.dueDate === dueDate)
      if (recorded) continue
      result.push({ chore, dueDate, missed: compareChoreDates(dueDate, state.currentDate) < 0 })
    }
  }
  return result.sort((a, b) => compareChoreDates(a.dueDate, b.dueDate))
}

/** The lookback window start for missed-occurrence derivation (14 days). */
export const MISSED_OCCURRENCE_LOOKBACK_DAYS = 14

// --- Availability workflow (Phase 4) -----------------------------------------

/**
 * Draft for submitting an availability request. Dates are inclusive MYT
 * calendar dates; end must not be before start. `mode` is the Module 10
 * student lifestyle mode; omitted means a plain time-away (excluded) period.
 * `reason` is an optional note, required when the mode is 'other'.
 */
export interface AvailabilityDraft {
  startDate: string
  endDate: string
  reason: string
  mode?: LifestyleMode
}

/** Validates an availability draft; returns an error message or null. */
export function getAvailabilityDraftError(draft: AvailabilityDraft): string | null {
  if (!isValidChoreDate(draft.startDate)) return 'Enter a valid start date (YYYY-MM-DD).'
  if (!isValidChoreDate(draft.endDate)) return 'Enter a valid end date (YYYY-MM-DD).'
  if (compareChoreDates(draft.endDate, draft.startDate) < 0) {
    return 'The end date cannot be before the start date.'
  }
  if (draft.reason.length > 120) return 'Keep the reason under 120 characters.'
  if (draft.mode !== undefined) {
    if (!isLifestyleMode(draft.mode)) return 'Choose a valid mode.'
    if (getLifestyleModeInfo(draft.mode).requiresReason && draft.reason.trim() === '') {
      return 'Add a reason so the approver knows why.'
    }
  }
  return null
}

/**
 * A member submits their OWN availability request: stored pending, never
 * affecting allocation until an admin/owner approves it.
 */
export function submitAvailability(
  state: ChoresState,
  memberId: string,
  draft: AvailabilityDraft,
  availabilityId: string,
): ChoresMutationOutcome {
  const error = getAvailabilityDraftError(draft)
  if (error !== null) return { ok: false, message: error }
  if (!state.members.some((m) => m.id === memberId)) {
    return { ok: false, message: 'That member is no longer in this household.' }
  }
  const period: DemoAvailability = {
    id: availabilityId,
    memberId,
    startDate: draft.startDate,
    endDate: draft.endDate,
    approved: false,
    status: 'pending',
    reason: draft.reason === '' ? undefined : draft.reason,
    ...(draft.mode === undefined ? {} : { mode: draft.mode }),
  }
  return { ok: true, next: { ...state, availability: [...state.availability, period] } }
}

/**
 * An admin/owner decision on a pending request. `approved=true` marks the
 * period approved (it then excludes the member from allocation); false
 * rejects it. Only pending requests can be decided.
 */
export function decideAvailability(
  state: ChoresState,
  availabilityId: string,
  approved: boolean,
): ChoresMutationOutcome {
  const period = state.availability.find((a) => a.id === availabilityId)
  if (period === undefined) return { ok: false, message: 'That request no longer exists.' }
  if (period.status !== undefined && period.status !== 'pending') {
    return { ok: false, message: 'This request was already decided.' }
  }
  const availability = state.availability.map((a) =>
    a.id === availabilityId ? { ...a, approved, status: approved ? ('approved' as const) : ('rejected' as const) } : a,
  )
  return { ok: true, next: { ...state, availability } }
}

/**
 * The OWNING member withdraws their own request (pending or approved). A
 * withdrawn period immediately stops affecting allocation (approved=false).
 * Only the owner may withdraw; withdrawing twice is a no-op.
 */
export function withdrawAvailability(
  state: ChoresState,
  availabilityId: string,
  actingMemberId: string,
): ChoresMutationOutcome {
  const period = state.availability.find((a) => a.id === availabilityId)
  if (period === undefined) return { ok: false, message: 'That request no longer exists.' }
  if (period.memberId !== actingMemberId) {
    return { ok: false, message: 'Only the member who submitted this request can withdraw it.' }
  }
  if (period.status === 'withdrawn') return { ok: true, next: state } // idempotent no-op
  if (period.status === 'rejected' || period.status === 'revoked') {
    return { ok: false, message: 'This request is no longer active.' }
  }
  const availability = state.availability.map((a) =>
    a.id === availabilityId ? { ...a, approved: false, status: 'withdrawn' as const } : a,
  )
  return { ok: true, next: { ...state, availability } }
}

/**
 * An owner/admin revokes an APPROVED period (e.g. plans changed). The period
 * immediately stops affecting allocation. Requires `canManageChores === true`
 * (fail-closed when omitted); revoking twice is a no-op.
 */
export function revokeAvailability(state: ChoresState, availabilityId: string): ChoresMutationOutcome {
  if (state.canManageChores !== true) {
    return { ok: false, message: 'Only a household owner or admin can revoke an approved request.' }
  }
  const period = state.availability.find((a) => a.id === availabilityId)
  if (period === undefined) return { ok: false, message: 'That request no longer exists.' }
  if (period.status === 'revoked') return { ok: true, next: state } // idempotent no-op
  if (period.status !== 'approved') return { ok: false, message: 'Only approved requests can be revoked.' }
  const availability = state.availability.map((a) =>
    a.id === availabilityId ? { ...a, approved: false, status: 'revoked' as const } : a,
  )
  return { ok: true, next: { ...state, availability } }
}

/**
 * Availability requests relevant for display: the member's own requests
 * plus (for admins) everyone's pending requests. Pure derivation.
 */
export function availabilityRequests(
  state: ChoresState,
  currentUserId: string,
  isAdmin: boolean,
): Array<DemoAvailability> {
  return state.availability.filter((a) => a.memberId === currentUserId || (isAdmin && a.status === 'pending'))
}

/**
 * The missed occurrences of the household: open occurrences whose due date
 * has passed, derived over a 14-day lookback (window end = observing date).
 * Presentation-only derivation; no records are created.
 */
export function missedOccurrences(state: ChoresState): OpenOccurrence[] {
  const windowStart = addDays(state.currentDate, -MISSED_OCCURRENCE_LOOKBACK_DAYS)
  return openOccurrences(state, windowStart, state.currentDate).filter((o) => o.missed)
}

// --- Pure mutations ----------------------------------------------------------
// Each returns { ok, message?, next?, awardedPoints? }; the caller (demo hook
// or production adapter) decides how to commit `next` to React state. All
// validations run BEFORE any state is produced, so a rejected mutation never
// partially applies.

export type ChoresMutationOutcome =
  | { ok: true; next: ChoresState }
  | { ok: false; message: string }

export type ChoresCompletionOutcome =
  | { ok: true; next: ChoresState; awardedPoints: number }
  | { ok: false; message: string }

/** Draft shape shared by create/update (description included from Phase 2). */
export interface ChoresDraftInput {
  title: string
  description: string
  /** AUTH user id of the assignee, or null to leave the chore up for grabs. */
  assigneeId: string | null
  dueDate: string
  workloadPoints: number
  recurrencePattern: Chore['recurrence']['pattern']
}

/** Validates chore invariants at the shared operation boundary, not only in the form. */
function getChoreDraftError(draft: ChoresDraftInput): string | null {
  const title = draft.title.trim()
  if (title.length === 0) return 'Give the chore a title.'
  if (title.length > 80) return 'Keep the title under 80 characters.'
  if (draft.description.trim().length > 500) return 'Keep the description under 500 characters.'
  if (!isValidChoreDate(draft.dueDate)) return 'Enter a valid date (YYYY-MM-DD).'
  const pointsError = getPointValueError(draft.workloadPoints, 'Workload points')
  if (pointsError !== null) return 'Workload points must be a whole number of 0 or more.'
  const recurrenceError = validateRecurrence(draft.dueDate, { pattern: draft.recurrencePattern })
  if (recurrenceError !== null) return recurrenceError.message
  return null
}

/**
 * Reallocation rule (Developer 01 review): any member may assign an
 * unassigned occurrence or change their OWN open assignment; changing
 * ANOTHER member's existing open assignment requires owner/admin authority
 * (`canManageChores === true`, fail-closed when omitted).
 */
function getReallocationError(state: ChoresState, currentAssigneeId: string | null, nextAssigneeId: string | null): string | null {
  if (currentAssigneeId === null || currentAssigneeId === nextAssigneeId) return null
  if (currentAssigneeId === state.currentUserId) return null
  if (state.canManageChores === true) return null
  return "Only a household owner or admin can reassign another member's chore."
}

/**
 * Stale-write guard: when the caller passes the assignee it saw
 * (`expectedAssigneeId`, null = it saw no open assignment), the current open
 * assignee must still match, so an older request cannot overwrite a newer
 * assignment. `undefined` skips the check (no snapshot to compare).
 */
function getStaleAssignmentError(currentAssigneeId: string | null, expectedAssigneeId: string | null | undefined): string | null {
  if (expectedAssigneeId === undefined || expectedAssigneeId === currentAssigneeId) return null
  return 'This chore was changed by someone else. Refresh and try again.'
}

/**
 * Creates a chore and its first assignment. When `assigneeId` is null the
 * chore is created "up for grabs" with NO assignment row — unassigned is
 * represented by the absence of an assignment, never a fake member id.
 */
export function createChore(
  state: ChoresState,
  draft: ChoresDraftInput,
  newIds: { choreId: string; assignmentId: string },
): ChoresMutationOutcome {
  const draftError = getChoreDraftError(draft)
  if (draftError !== null) return { ok: false, message: draftError }
  if (draft.assigneeId !== null && !state.members.some((m) => m.id === draft.assigneeId)) {
    return { ok: false, message: 'That member is no longer in this household.' }
  }
  // C2 guard. Only excluded lifestyle modes block; reduced-load modes keep
  // the member eligible, matching manual assignment and allocation.
  if (draft.assigneeId !== null && isExcludedOn(
    state.availability.filter((a) => a.memberId === draft.assigneeId), draft.dueDate,
  )) return { ok: false, message: 'That member is unavailable on this date.' }
  const chore: Chore = {
    id: newIds.choreId,
    title: draft.title.trim(),
    workloadPoints: draft.workloadPoints,
    startDate: draft.dueDate,
    recurrence: { pattern: draft.recurrencePattern },
    description: draft.description.trim() === '' ? undefined : draft.description.trim(),
    archivedAt: null,
  }
  if (draft.assigneeId === null) {
    // Unassigned: the chore definition exists, no assignment is recorded.
    // Later assignment happens through applyAssignmentToState.
    return {
      ok: true,
      next: { ...state, chores: [...state.chores, chore] },
    }
  }
  const assignment: ChoreAssignment = {
    id: newIds.assignmentId,
    choreId: newIds.choreId,
    assigneeId: draft.assigneeId,
    dueDate: draft.dueDate,
    workloadPoints: draft.workloadPoints,
    completedDate: null,
    source: 'manual',
  }
  return {
    ok: true,
    next: {
      ...state,
      chores: [...state.chores, chore],
      assignments: [...state.assignments, assignment],
    },
  }
}

/**
 * Edit policy (documented, single rule for all chore kinds):
 * - Archived chores cannot be edited.
 * - The chore definition (title, description, points, recurrence, start date)
 *   is updated.
 * - OPEN assignments follow the new assignee and points. A one-time chore's
 *   open assignment follows its edited date; recurring assignments keep their
 *   explicit dates so existing commitments are not silently rescheduled.
 *   Completed assignments are never touched (history preservation).
 * - Recurrence changes take effect for occurrence GENERATION only (the engine
 *   derives occurrences from the new definition); no duplicate occurrences
 *   can be created because occurrence identity is (choreId, dueDate) and open
 *   assignments keep their due dates.
 */
export function updateChore(
  state: ChoresState,
  choreId: string,
  draft: ChoresDraftInput,
): ChoresMutationOutcome {
  const chore = state.chores.find((c) => c.id === choreId)
  if (chore === undefined) {
    return { ok: false, message: 'That chore no longer exists.' }
  }
  if (isChoreArchived(chore)) {
    return { ok: false, message: 'This chore is archived and can no longer be edited.' }
  }
  const draftError = getChoreDraftError(draft)
  if (draftError !== null) return { ok: false, message: draftError }
  if (draft.assigneeId !== null && !state.members.some((m) => m.id === draft.assigneeId)) {
    return { ok: false, message: 'That member is no longer in this household.' }
  }
  for (const open of state.assignments.filter((a) => a.choreId === choreId && isAssignmentOpen(a))) {
    const permissionError = getReallocationError(state, open.assigneeId, draft.assigneeId)
    if (permissionError !== null) return { ok: false, message: permissionError }
  }
  const chores = state.chores.map((c) =>
    c.id === choreId
      ? {
          ...c,
          title: draft.title.trim(),
          workloadPoints: draft.workloadPoints,
          startDate: draft.dueDate,
          recurrence: { pattern: draft.recurrencePattern },
          description: draft.description.trim() === '' ? undefined : draft.description.trim(),
        }
      : c,
  )
  // Existing recurring assignments keep their dates as explicit commitments.
  // A one-time task has only one occurrence, so changing its date moves its
  // open assignment with it. Completed history is immutable.
  const rescheduleOneTime = chore.recurrence.pattern === 'one-time' && draft.recurrencePattern === 'one-time'
  // Editing is also an assignment operation. Validate every retained open
  // occurrence, including dates that differ from the definition's start.
  // Only excluded lifestyle modes block (see createChore).
  const assigneePeriods = draft.assigneeId === null
    ? []
    : state.availability.filter((a) => a.memberId === draft.assigneeId)
  if (draft.assigneeId !== null && state.assignments.some((assignment) =>
    assignment.choreId === choreId && isAssignmentOpen(assignment) &&
    isExcludedOn(assigneePeriods, rescheduleOneTime ? draft.dueDate : assignment.dueDate),
  )) {
    return { ok: false, message: 'That member is unavailable on an assignment date.' }
  }
  const assignments = state.assignments.map((a) =>
    a.choreId === choreId && isAssignmentOpen(a)
      ? {
          ...a,
          assigneeId: draft.assigneeId,
          workloadPoints: draft.workloadPoints,
          ...(rescheduleOneTime ? { dueDate: draft.dueDate } : {}),
        }
      : a,
  )
  return { ok: true, next: { ...state, chores, assignments } }
}

/**
 * Archives a chore (soft archive — no history is deleted):
 * - The chore gets `archivedAt` set to the observing date.
 * - Its OPEN assignments are kept but marked retired (`retiredDate`), so
 *   they contribute no outstanding workload and stay as records of their
 *   occurrence (one permanent record per occurrence).
 * - Completed assignments and contribution totals are fully preserved.
 * - Idempotent: archiving an already-archived chore is a no-op success.
 */
export function archiveChore(state: ChoresState, choreId: string): ChoresMutationOutcome {
  if (state.canManageChores !== true) return { ok: false, message: 'Only a household owner or admin can archive chores.' }
  const chore = state.chores.find((c) => c.id === choreId)
  if (chore === undefined) {
    return { ok: false, message: 'That chore no longer exists.' }
  }
  if (isChoreArchived(chore)) {
    // Repeated archive request: nothing to corrupt, stay a quiet no-op.
    return { ok: true, next: state }
  }
  const chores = state.chores.map((c) =>
    c.id === choreId ? { ...c, archivedAt: state.currentDate } : c,
  )
  // Retire the open assignments; completed history stays untouched.
  const assignments = state.assignments.map((a) =>
    a.choreId === choreId && isAssignmentOpen(a) ? { ...a, retiredDate: state.currentDate } : a,
  )
  return { ok: true, next: { ...state, chores, assignments } }
}

/**
 * Assigns (or reassigns) the open assignment for a chore occurrence, or
 * creates it when the occurrence is up for grabs. Used by the "assign"
 * action for unassigned chores and missed occurrences (Phase 3) and by
 * chore exchange acceptance (Phase 5). Guards: the chore must exist and be
 * active; the member must belong to the household; an existing completed
 * row for the same (chore, dueDate) is history and must not be duplicated.
 */
export function applyAssignmentToState(
  state: ChoresState,
  choreId: string,
  assigneeId: string,
  dueDate: string,
  newAssignmentId: string,
  expectedAssigneeId?: string | null,
): ChoresMutationOutcome {
  const chore = state.chores.find((c) => c.id === choreId)
  if (chore === undefined) return { ok: false, message: 'That chore no longer exists.' }
  if (isChoreArchived(chore)) {
    return { ok: false, message: 'That chore is archived and cannot be assigned.' }
  }
  if (!isValidChoreDate(dueDate)) return { ok: false, message: 'Enter a valid occurrence date.' }
  const occurrence = getOccurrences(chore, dueDate, dueDate)
  if (!occurrence.valid || occurrence.occurrences[0] !== dueDate) return { ok: false, message: 'That date is not an occurrence of this chore.' }
  if (!state.members.some((m) => m.id === assigneeId)) {
    return { ok: false, message: 'That member is no longer in this household.' }
  }
  // Reduced-load lifestyle modes keep the member assignable; only excluded ones block.
  if (isExcludedOn(state.availability.filter((a) => a.memberId === assigneeId), dueDate)) {
    return { ok: false, message: 'That member is unavailable on this date.' }
  }
  return upsertOccurrenceAssignment(state, chore, assigneeId, dueDate, newAssignmentId, 'manual', expectedAssigneeId)
}

/**
 * One permanent record per occurrence (chore, dueDate): an existing OPEN
 * record is updated in place (same id); a completed or retired record is
 * never recreated or overwritten; otherwise a new record is created. Applies
 * the reallocation permission and stale-write guards.
 */
function upsertOccurrenceAssignment(
  state: ChoresState,
  chore: Chore,
  assigneeId: string,
  dueDate: string,
  newAssignmentId: string,
  source: 'manual' | 'automatic',
  expectedAssigneeId: string | null | undefined,
): ChoresMutationOutcome {
  const existing = state.assignments.find((a) => a.choreId === chore.id && a.dueDate === dueDate)
  if (existing !== undefined && existing.completedDate !== null) {
    return { ok: false, message: 'This occurrence was already completed.' }
  }
  if (existing !== undefined && existing.retiredDate != null) {
    return { ok: false, message: 'This occurrence was retired when its chore was archived.' }
  }
  const currentAssigneeId = existing?.assigneeId ?? null
  const staleError = getStaleAssignmentError(currentAssigneeId, expectedAssigneeId)
  if (staleError !== null) return { ok: false, message: staleError }
  const permissionError = getReallocationError(state, currentAssigneeId, assigneeId)
  if (permissionError !== null) return { ok: false, message: permissionError }
  if (existing !== undefined) {
    const assignments = state.assignments.map((a) =>
      a.id === existing.id ? { ...a, assigneeId, workloadPoints: chore.workloadPoints, source } : a,
    )
    return { ok: true, next: { ...state, assignments } }
  }
  const created: ChoreAssignment = {
    id: newAssignmentId,
    choreId: chore.id,
    assigneeId,
    dueDate,
    workloadPoints: chore.workloadPoints,
    completedDate: null,
    source,
  }
  return { ok: true, next: { ...state, assignments: [...state.assignments, created] } }
}

/**
 * Applies an allocation result: replaces the OPEN assignment for that
 * chore+due date (if any) with the engine's assignment. Completed history is
 * never touched. Archived chores cannot be allocated.
 */
export function applyAllocationToState(
  state: ChoresState,
  result: AllocationResult,
  dueDate: string,
  newAssignmentId: string,
  expectedAssigneeId?: string | null,
): ChoresMutationOutcome {
  if (result.outcome !== 'assigned' || result.assignedMemberId === null) {
    return { ok: false, message: 'No member was assigned — nothing to apply.' }
  }
  const chore = state.chores.find((c) => c.id === result.choreId)
  if (chore === undefined) return { ok: false, message: 'That chore no longer exists.' }
  if (isChoreArchived(chore)) {
    return { ok: false, message: 'That chore is archived and cannot be allocated.' }
  }
  if (!isValidChoreDate(dueDate)) return { ok: false, message: 'Enter a valid occurrence date.' }
  const occurrences = getOccurrences(chore, dueDate, dueDate)
  if (!occurrences.valid || occurrences.occurrences[0] !== dueDate) return { ok: false, message: 'That date is not an occurrence of this chore.' }
  if (!state.members.some((m) => m.id === result.assignedMemberId)) {
    return { ok: false, message: 'That member is no longer in this household.' }
  }
  if (isExcludedOn(state.availability.filter((a) => a.memberId === result.assignedMemberId), dueDate)) return { ok: false, message: 'That member is unavailable on this date.' }
  return upsertOccurrenceAssignment(state, chore, result.assignedMemberId, dueDate, newAssignmentId, 'automatic', expectedAssigneeId)
}

/**
 * Records a completion: validates the assignment exists and is open, derives
 * the awarded points from the recorded fact (awarded exactly once), and sets
 * the completion date to the observing date. Completions of ARCHIVED-chore
 * assignments are refused (an archived chore is retired, not completable);
 * historical completions recorded before archival are preserved untouched.
 */
export function completeChoreInState(state: ChoresState, assignmentId: string): ChoresCompletionOutcome {
  const assignment = state.assignments.find((a) => a.id === assignmentId)
  if (assignment === undefined) return { ok: false, message: 'That chore no longer exists.' }
  if (assignment.completedDate !== null) {
    return { ok: false, message: 'This chore is already completed — points were already awarded.' }
  }
  if (state.enforceCompletionOwnership && (assignment.assigneeId === null || assignment.assigneeId !== state.currentUserId)) return { ok: false, message: 'Only the assigned member can complete this chore.' }
  const chore = state.chores.find((c) => c.id === assignment.choreId)
  if (chore !== undefined && isChoreArchived(chore)) {
    return { ok: false, message: 'This chore is archived and can no longer be completed.' }
  }
  // Points come from the recorded completion fact, awarded exactly once.
  const points = getAssignmentPoints(
    { ...assignment, completedDate: state.currentDate },
    state.currentDate,
  )
  if (!points.valid) return { ok: false, message: points.message }
  return {
    ok: true,
    awardedPoints: points.points,
    next: {
      ...state,
      assignments: state.assignments.map((a) =>
        a.id === assignmentId ? { ...a, completedDate: state.currentDate, creditedMemberId: a.assigneeId } : a,
      ),
    },
  }
}

// --- Chore Exchange (Module 09, Phase 5) -------------------------------------

/** True when the assignment is part of a still-pending exchange (either side). */
function isInPendingExchange(state: ChoresState, assignmentId: string): boolean {
  return state.exchanges.some(
    (e) => e.status === 'pending' && (e.requesterAssignmentId === assignmentId || e.targetAssignmentId === assignmentId),
  )
}

/** Open assignment of an active chore, or a user-facing reason why not. */
function getExchangeableAssignment(
  state: ChoresState,
  assignmentId: string,
): { ok: true; assignment: ChoreAssignment } | { ok: false; message: string } {
  const assignment = state.assignments.find((a) => a.id === assignmentId)
  if (assignment === undefined) return { ok: false, message: 'That chore no longer exists.' }
  if (assignment.completedDate !== null) return { ok: false, message: 'Completed chores cannot be exchanged.' }
  // Retired occurrences (from archiving) stay closed even if the chore
  // becomes active again, so they can never be exchanged.
  if (!isAssignmentOpen(assignment)) return { ok: false, message: 'This chore occurrence is no longer active.' }
  const chore = state.chores.find((c) => c.id === assignment.choreId)
  if (chore === undefined) return { ok: false, message: 'That chore no longer exists.' }
  if (isChoreArchived(chore)) return { ok: false, message: 'Archived chores cannot be exchanged.' }
  return { ok: true, assignment }
}

/**
 * Chores the requester could ask for in return when swapping with
 * `targetMemberId`: the target's open assignments of active chores that are
 * not already part of a pending exchange. Pure derivation for the offer form.
 */
export function swapCandidates(state: ChoresState, targetMemberId: string): ChoreAssignment[] {
  return state.assignments
    .filter((a) => a.assigneeId === targetMemberId && !isInPendingExchange(state, a.id))
    .filter((a) => getExchangeableAssignment(state, a.id).ok)
    .sort((a, b) => compareChoreDates(a.dueDate, b.dueDate))
}

/**
 * The assignee of an OPEN assignment offers it to another member, either as
 * a HAND-OVER (no `targetAssignmentId`: the target simply takes it) or as a
 * SWAP (`targetAssignmentId`: one of the target's own open chores comes back
 * to the requester). Nothing changes until the target accepts. Facts of both
 * assignments are captured so acceptance can detect stale offers. An
 * assignment can be part of at most one pending exchange, on either side.
 */
export function requestExchange(
  state: ChoresState,
  requesterAssignmentId: string,
  targetMemberId: string,
  exchangeId: string,
  targetAssignmentId?: string | null,
): ChoresMutationOutcome {
  const offered = getExchangeableAssignment(state, requesterAssignmentId)
  if (!offered.ok) return offered
  const assignment = offered.assignment
  if (assignment.assigneeId === null) {
    return { ok: false, message: 'This chore is up for grabs — assign it instead.' }
  }
  if (assignment.assigneeId !== state.currentUserId) {
    return { ok: false, message: 'Only the member assigned this chore can offer it.' }
  }
  if (targetMemberId === state.currentUserId) {
    return { ok: false, message: 'You cannot exchange a chore with yourself.' }
  }
  if (!state.members.some((m) => m.id === targetMemberId)) {
    return { ok: false, message: 'That member is no longer in this household.' }
  }
  if (isInPendingExchange(state, requesterAssignmentId)) {
    return { ok: false, message: 'There is already an open exchange request for this chore.' }
  }
  let wanted: ChoreAssignment | null = null
  if (targetAssignmentId != null && targetAssignmentId !== '') {
    const requested = getExchangeableAssignment(state, targetAssignmentId)
    if (!requested.ok) return requested
    if (requested.assignment.assigneeId !== targetMemberId) {
      return { ok: false, message: 'You can only ask for a chore that belongs to that housemate.' }
    }
    if (isInPendingExchange(state, targetAssignmentId)) {
      return { ok: false, message: 'That chore is already part of another open swap.' }
    }
    wanted = requested.assignment
  }
  const exclusionError = getExchangeExclusionError(state, targetMemberId, assignment, state.currentUserId, wanted)
  if (exclusionError !== null) return { ok: false, message: exclusionError }
  const exchange: ChoreExchange = {
    id: exchangeId,
    requesterId: state.currentUserId,
    requesterAssignmentId,
    targetMemberId,
    status: 'pending',
    requestedDate: state.currentDate,
    decidedDate: null,
    requestedAssigneeId: assignment.assigneeId,
    requestedDueDate: assignment.dueDate,
    requestedWorkloadPoints: assignment.workloadPoints,
    ...(wanted === null
      ? {}
      : {
          targetAssignmentId: wanted.id,
          requestedTargetDueDate: wanted.dueDate,
          requestedTargetWorkloadPoints: wanted.workloadPoints,
        }),
  }
  return { ok: true, next: { ...state, exchanges: [...state.exchanges, exchange] } }
}

/**
 * The TARGET accepts. All guards re-run at decision time. If either chore is
 * no longer as it was when offered (completed, archived, reassigned, re-dated,
 * re-pointed or gone), the offer is recorded as `expired` and nothing moves.
 * Otherwise the offered chore goes to the target and, for a swap, the
 * requested chore goes to the requester — both in one state transition. The
 * assignment rows (id, due date, points) are preserved; only owners change.
 */
export function acceptExchange(state: ChoresState, exchangeId: string): ChoresMutationOutcome {
  return decideExchange(state, exchangeId, 'accepted')
}

/** The target passes: nothing moves. Always allowed while pending. */
export function rejectExchange(state: ChoresState, exchangeId: string): ChoresMutationOutcome {
  return decideExchange(state, exchangeId, 'rejected')
}

/** The requester withdraws a still-pending request. */
export function cancelExchange(state: ChoresState, exchangeId: string): ChoresMutationOutcome {
  const exchange = state.exchanges.find((e) => e.id === exchangeId)
  if (exchange === undefined) return { ok: false, message: 'That exchange request no longer exists.' }
  if (exchange.status !== 'pending') {
    return { ok: false, message: 'This exchange request was already decided.' }
  }
  if (exchange.requesterId !== state.currentUserId) {
    return { ok: false, message: 'Only the requester can cancel this exchange.' }
  }
  return { ok: true, next: withExchangeStatus(state, exchangeId, 'cancelled') }
}

/**
 * An exchange moves chores between members, so it follows the same lifestyle
 * rule as assignment: a member in an EXCLUDED period on the due date cannot
 * receive the chore. Reduced-load periods do not block.
 */
function getExchangeExclusionError(
  state: ChoresState,
  targetMemberId: string,
  offered: ChoreAssignment,
  requesterId: string,
  wanted: ChoreAssignment | null,
): string | null {
  const periodsOf = (memberId: string) => state.availability.filter((a) => a.memberId === memberId)
  if (isExcludedOn(periodsOf(targetMemberId), offered.dueDate)) {
    return `${memberName(state, targetMemberId)} is unavailable on that date.`
  }
  if (wanted !== null && isExcludedOn(periodsOf(requesterId), wanted.dueDate)) {
    return `${memberName(state, requesterId)} is unavailable on the date of the requested chore.`
  }
  return null
}

function withExchangeStatus(state: ChoresState, exchangeId: string, status: ChoreExchange['status']): ChoresState {
  return {
    ...state,
    exchanges: state.exchanges.map((e) => (e.id === exchangeId ? { ...e, status, decidedDate: state.currentDate } : e)),
  }
}

/** True when both sides of the exchange still match the facts captured at request time. */
function isExchangeStillValid(state: ChoresState, exchange: ChoreExchange): boolean {
  const offered = getExchangeableAssignment(state, exchange.requesterAssignmentId)
  if (!offered.ok) return false
  const a = offered.assignment
  if (
    a.assigneeId !== exchange.requesterId ||
    a.assigneeId !== exchange.requestedAssigneeId ||
    a.dueDate !== exchange.requestedDueDate ||
    a.workloadPoints !== exchange.requestedWorkloadPoints
  ) {
    return false
  }
  if (exchange.targetAssignmentId === undefined) return true
  const wanted = getExchangeableAssignment(state, exchange.targetAssignmentId)
  if (!wanted.ok) return false
  const b = wanted.assignment
  return (
    b.assigneeId === exchange.targetMemberId &&
    b.dueDate === exchange.requestedTargetDueDate &&
    b.workloadPoints === exchange.requestedTargetWorkloadPoints
  )
}

function decideExchange(
  state: ChoresState,
  exchangeId: string,
  decision: 'accepted' | 'rejected',
): ChoresMutationOutcome {
  const exchange = state.exchanges.find((e) => e.id === exchangeId)
  if (exchange === undefined) return { ok: false, message: 'That exchange request no longer exists.' }
  if (exchange.status !== 'pending') {
    return { ok: false, message: 'This exchange request was already decided.' }
  }
  // Only the target may accept or reject.
  if (state.currentUserId !== exchange.targetMemberId) {
    return { ok: false, message: 'Only the member this chore was offered to can decide.' }
  }
  // Passing never needs the chores to be unchanged.
  if (decision === 'rejected') return { ok: true, next: withExchangeStatus(state, exchangeId, 'rejected') }
  if (!state.members.some((m) => m.id === exchange.requesterId)) {
    return { ok: true, next: withExchangeStatus(state, exchangeId, 'expired') }
  }
  if (!isExchangeStillValid(state, exchange)) {
    return { ok: true, next: withExchangeStatus(state, exchangeId, 'expired') }
  }
  // Availability may have been approved after the offer was made.
  const offered = state.assignments.find((a) => a.id === exchange.requesterAssignmentId)!
  const wanted = exchange.targetAssignmentId === undefined
    ? null
    : state.assignments.find((a) => a.id === exchange.targetAssignmentId)!
  const exclusionError = getExchangeExclusionError(state, exchange.targetMemberId, offered, exchange.requesterId, wanted)
  if (exclusionError !== null) return { ok: false, message: exclusionError }
  const assignments = state.assignments.map((a) => {
    if (a.id === exchange.requesterAssignmentId) return { ...a, assigneeId: exchange.targetMemberId }
    if (a.id === exchange.targetAssignmentId) return { ...a, assigneeId: exchange.requesterId }
    return a
  })
  return { ok: true, next: { ...withExchangeStatus(state, exchangeId, 'accepted'), assignments } }
}

/**
 * Exchange requests visible to the observing member: incoming (targeted at
 * them) plus their own outgoing requests (any status, so the requester sees
 * the outcome). Pure derivation.
 */
export function visibleExchanges(state: ChoresState): ChoreExchange[] {
  return state.exchanges.filter(
    (e) => e.targetMemberId === state.currentUserId || e.requesterId === state.currentUserId,
  )
}
