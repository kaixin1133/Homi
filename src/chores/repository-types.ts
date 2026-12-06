import type {
  AllocationResult,
  Chore,
  ChoreAssignment,
  ChoreExchange,
  ChoreMemberInput,
  ChoreStatus,
  ContributionSummary,
} from '../types/chores'
import type { DemoAvailability, DemoMember } from '../types/chores-ui'
import type { AvailabilityDraft } from './operations'

/**
 * Data-access contracts for the Chores module (Stage 3).
 *
 * The repository interface describes the ACTUAL business operations of the
 * Chores module — creation, updates, assignment, completion, availability and
 * contribution history — so a future Supabase-backed implementation can swap
 * in without touching business logic, state management or UI.
 *
 * Identity rules (Stage 2, SHARED_CONTRACTS.md):
 * - `scope.householdId` is the validated active household id
 *   (useActiveHousehold().activeHouseholdId) — every record is scoped to it.
 * - `assigneeId` values are AUTH user ids (household members[].userId),
 *   NEVER membership ids.
 * - `scope.currentUserId` is useAuth().currentUser.id.
 *
 * No implementation persists data yet; the session-local implementation
 * (sessionLocalChoresRepository.ts) is clearly labelled as such.
 */

/** Snapshot of a member's display identity for assignee labels. */
export interface ChoresMemberView {
  /** AUTH user id — the assignee identifier. */
  userId: string
  fullName: string
}

/**
 * The household scope every operation runs in. A repository MUST reject
 * operations whose scope is stale relative to its own loaded scope (see
 * `matchesScope`) — this is the application-interface-level guard against
 * cross-household writes and stale responses.
 */
export interface ChoresScope {
  householdId: string
  currentUserId: string
  /** MYT calendar date ("YYYY-MM-DD") the state is observed at. */
  currentDate: string
}

/** Full chores data for one household scope. */
export interface ChoresSnapshot {
  chores: Chore[]
  assignments: ChoreAssignment[]
  availability: DemoAvailability[]
  /** Chore exchange requests (Module 09, Phase 5 — session-local only). */
  exchanges: ChoreExchange[]
}

/** Draft for creating or editing a chore (form-validated upstream). */
export interface ChoresChoreDraft {
  title: string
  description: string
  /** AUTH user id of the assignee, or null to create the chore unassigned. */
  assigneeId: string | null
  dueDate: string
  workloadPoints: number
  recurrencePattern: Chore['recurrence']['pattern']
}

export type ChoresMutationResult = { ok: true } | { ok: false; message: string }

export type ChoresCompletionResult =
  | { ok: true; awardedPoints: number }
  | { ok: false; message: string }

/** Convert repository throws into a normal, user-reportable mutation failure. */
export async function runRepositoryMutation<Result extends ChoresMutationResult | ChoresCompletionResult>(
  operation: () => Promise<Result>,
  failureMessage: string,
): Promise<Result | { ok: false; message: string }> {
  try {
    return await operation()
  } catch {
    return { ok: false, message: failureMessage }
  }
}

/**
 * Read + write data access for the Chores module. All reads are scoped to a
 * household; all writes re-validate the scope before applying.
 */
export interface ChoresRepository {
  /** Human-readable label for docs/tests (e.g. "demo", "session-local"). */
  readonly kind: string

  /** Loads the chores snapshot for a scope (reads always scope by household). */
  load(scope: ChoresScope, members?: ReadonlyArray<ChoresMemberView>): Promise<ChoresSnapshot>

  /**
   * True when the given scope is the repository's currently loaded scope —
   * same household AND same observing user. Used to reject stale mutations.
   */
  matchesScope(scope: ChoresScope): boolean

  createChore(
    scope: ChoresScope,
    draft: ChoresChoreDraft,
    members: ReadonlyArray<ChoresMemberView>,
    ids?: { choreId: string; assignmentId: string },
  ): Promise<ChoresMutationResult>

  updateChore(scope: ChoresScope, choreId: string, draft: ChoresChoreDraft, members: ReadonlyArray<ChoresMemberView>): Promise<ChoresMutationResult>

  /** Archives a chore (retires open assignments, preserves completed history). */
  archiveChore(scope: ChoresScope, choreId: string, canManage?: boolean): Promise<ChoresMutationResult>

  applyAllocation(
    scope: ChoresScope,
    result: AllocationResult,
    dueDate: string,
    members: ReadonlyArray<ChoresMemberView>,
    assignmentId?: string,
  ): Promise<ChoresMutationResult>

  /**
   * Assigns an open occurrence (chore + due date) to a member — the explicit
   * user action that turns an unassigned/missed occurrence into a real
   * assignment without duplicates.
   */
  assignOccurrence(
    scope: ChoresScope,
    choreId: string,
    assigneeId: string,
    dueDate: string,
    members: ReadonlyArray<ChoresMemberView>,
    assignmentId?: string,
  ): Promise<ChoresMutationResult>

  completeChore(scope: ChoresScope, assignmentId: string): Promise<ChoresCompletionResult>

  /** A member submits their own availability request (stored pending). */
  submitAvailability(scope: ChoresScope, memberId: string, draft: AvailabilityDraft, newId: string, members?: ReadonlyArray<ChoresMemberView>): Promise<ChoresMutationResult>

  /** Admin/owner decision on a pending availability request. */
  decideAvailability(scope: ChoresScope, availabilityId: string, approved: boolean): Promise<ChoresMutationResult>

  /** The owning member revokes their own request. */
  revokeAvailability(scope: ChoresScope, availabilityId: string, actingMemberId: string): Promise<ChoresMutationResult>

  /**
   * The assignee offers an open assignment to another member (Module 09):
   * a hand-over, or a swap when `targetAssignmentId` (one of the target's
   * open chores) is given.
   */
  requestExchange(scope: ChoresScope, requesterAssignmentId: string, targetMemberId: string, exchangeId: string, targetAssignmentId?: string | null): Promise<ChoresMutationResult>

  /** The target accepts — the assignment's assignee becomes the target. */
  acceptExchange(scope: ChoresScope, exchangeId: string): Promise<ChoresMutationResult>

  /** The target rejects — the assignment stays unchanged. */
  rejectExchange(scope: ChoresScope, exchangeId: string): Promise<ChoresMutationResult>

  /** The requester withdraws a pending request. */
  cancelExchange(scope: ChoresScope, exchangeId: string): Promise<ChoresMutationResult>
}

/**
 * Derived view state computed from a snapshot — pure, shared by demo and
 * production adapters, and independent of where the snapshot came from.
 */
export interface ChoresDerivedState {
  choreCards: Array<{ assignment: ChoreAssignment; chore: Chore; status: ChoreStatus }>
  contributions: ContributionSummary[]
  contributionRows: Array<{ member: DemoMember; summary: ContributionSummary }>
  history: Array<{ assignment: ChoreAssignment; chore: Chore; member: DemoMember }>
  currentUserSummary: ContributionSummary
  memberInputs: ChoreMemberInput[]
}

/** Placeholder-name shown when a member's display name is unknown. */
export const CHORES_UNKNOWN_MEMBER_NAME = 'homi. member'
