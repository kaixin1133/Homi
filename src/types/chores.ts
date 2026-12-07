/**
 * Chores module types (Developer 03).
 *
 * Conventions:
 * - Date-only values are "YYYY-MM-DD" strings representing calendar dates in
 *   Asia/Kuala_Lumpur (MYT, fixed UTC+8). All comparisons use calendar dates.
 * - Workload and contribution points are integers; no floating-point math.
 * - These types are deliberately Chores-specific. They intentionally do not
 *   import shared household or authentication types, which are not implemented
 *   yet (see AGENTS.md — use clearly defined Chores-specific inputs instead).
 */

/** Calendar date in Asia/Kuala_Lumpur, formatted "YYYY-MM-DD". */
export type ChoreDateOnly = string

/** Assignment status, derived from completion state and the MYT calendar date. */
export type ChoreStatus = 'pending' | 'completed' | 'overdue'

/**
 * Recurrence patterns defined by PROJECT_CONTEXT.md (Module 07): one-time,
 * daily, weekly and monthly. "custom" is reserved for a future approved
 * specification; recurrence utilities reject it with a clear reason until then.
 */
export type ChoreRecurrencePattern = 'one-time' | 'daily' | 'weekly' | 'monthly' | 'custom'

/**
 * Recurrence configuration.
 *
 * Derivation rules (anchored to the chore's start date):
 * - weekly: occurrences fall on the start date's weekday.
 * - monthly: occurrences fall on the start date's day-of-month, clamped to
 *   shorter months (a Jan 31 chore occurs on Feb 28/29 and Mar 31).
 */
export interface ChoreRecurrence {
  pattern: ChoreRecurrencePattern
}

/** A household task definition (no assignment or completion state). */
export interface Chore {
  id: string
  title: string
  /** Integer workload points; also the points awarded on valid completion. */
  workloadPoints: number
  /** Date of the first occurrence, or the one-time due date. */
  startDate: ChoreDateOnly
  recurrence: ChoreRecurrence
  /**
   * Optional free-text notes shown in chore details. Optional by contract:
   * chores created before this field or without one are fully supported.
   */
  description?: string
  /**
   * Archival state: null while active. Once archived, a chore is hidden from
   * active lists, occurrence generation and allocation, and can no longer be
   * edited, completed or allocated. Completed assignment history and its
   * contribution points are always preserved (archival only retires the
   * chore, it never deletes history). MYT calendar date the archive happened.
   */
  archivedAt?: ChoreDateOnly | null
  /**
   * Server row version (updated_at, ISO instant) as LAST OBSERVED BY THE
   * USER — the optimistic-concurrency token an edit compares against
   * server-side (update_chore's p_expected_updated_at). Undefined in
   * session-local state; a Supabase-backed snapshot always fills it. It is
   * never reread before mutating: the version the user based their edit on
   * is the one that must be compared, so a mid-flight change by another
   * member surfaces as a stale-write rejection instead of being silently
   * accepted.
   */
  expectedUpdatedAt?: string
}

/** True when the chore is retired and excluded from active views and mutations. */
export function isChoreArchived(chore: Chore): boolean {
  return chore.archivedAt != null
}

/** How an assignment came to exist — supports future manual override approval. */
export type ChoreAssignmentSource = 'automatic' | 'manual'

/**
 * A member's assigned instance of a chore for a specific due date.
 * Completion is a recorded fact (completedDate); pending vs overdue is always
 * derived from the due date via getAssignmentStatus, never stored.
 */
export interface ChoreAssignment {
  id: string
  choreId: string
  /** Assignee AUTH user id; null while the occurrence is up for grabs. */
  assigneeId: string | null
  dueDate: ChoreDateOnly
  /** Integer workload points copied from the chore at assignment time. */
  workloadPoints: number
  /** Calendar date the assignment was completed, or null while incomplete. */
  completedDate: ChoreDateOnly | null
  /** Immutable contribution beneficiary captured when completion is recorded. */
  creditedMemberId?: string | null
  /** How the assignment was made (manual assign vs allocation engine). */
  source?: ChoreAssignmentSource
  /**
   * MYT date the OPEN assignment was retired because its chore was archived;
   * null/absent while active. A retired record is kept (one permanent record
   * per occurrence) but carries no outstanding workload and cannot be
   * reassigned, completed or exchanged. Completed records are never retired.
   */
  retiredDate?: ChoreDateOnly | null
}

/** True while the assignment is neither completed nor retired. */
export function isAssignmentOpen(assignment: Pick<ChoreAssignment, 'completedDate' | 'retiredDate'>): boolean {
  return assignment.completedDate === null && assignment.retiredDate == null
}

/**
 * Student lifestyle modes (Module 10). "Normal" is the absence of a request.
 * Effects are defined in src/utils/chores/lifestyle.ts.
 */
export type LifestyleMode = 'exam' | 'assignment' | 'semester-break' | 'away' | 'other'

/**
 * A member availability period (e.g. exam week or away period,
 * PROJECT_CONTEXT.md Modules 08/10). Only APPROVED periods affect allocation;
 * pending and rejected periods never do. The mode decides the effect: reduced
 * load (still eligible, lower priority) or excluded. A period without a mode
 * is a legacy exclusion.
 */
export interface ChoreAvailability {
  id: string
  startDate: ChoreDateOnly
  endDate: ChoreDateOnly
  approved: boolean
  /** Student lifestyle mode (Module 10); absent on legacy periods (= excluded). */
  mode?: LifestyleMode
  /** Free text: an optional note, or the required reason when mode is 'other'. */
  reason?: string
  /**
   * Workflow state: pending until an admin/owner decides (approved/rejected);
   * `withdrawn` = the owning member withdrew it (pending or approved);
   * `revoked` = an admin/owner revoked an approved period. `approved` mirrors
   * the state for the engine: true only while status is 'approved'.
   */
  status?: 'pending' | 'approved' | 'rejected' | 'withdrawn' | 'revoked'
}

/**
 * Chore exchange request state (Module 09, Phase 5). `pending` while the
 * target decides; `accepted`/`rejected` are the target's decisions;
 * `cancelled` is the requester withdrawing before a decision; `expired` is
 * recorded when the target tries to accept but either chore changed since
 * the offer (nothing moves).
 */
export type ChoreExchangeStatus = 'pending' | 'accepted' | 'rejected' | 'cancelled' | 'expired'

/**
 * A task exchange request from the CURRENT ASSIGNEE of an open assignment to
 * another household member. Two kinds:
 * - hand-over (no `targetAssignmentId`): the target takes the chore;
 * - swap (`targetAssignmentId` set): the target takes the chore AND one of
 *   the target's own open chores goes to the requester.
 * Owners change ONLY when the target accepts; nothing moves on
 * request/reject/cancel/expiry.
 */
export interface ChoreExchange {
  id: string
  /** AUTH user id of the member offering the chore (assignee at request time). */
  requesterId: string
  /** The assignment being offered (must be open at request and acceptance). */
  requesterAssignmentId: string
  /** AUTH user id of the member asked to take the chore (never the requester). */
  targetMemberId: string
  status: ChoreExchangeStatus
  /** MYT calendar date the request was submitted. */
  requestedDate: ChoreDateOnly
  /** MYT calendar date the request was decided, or null while pending. */
  decidedDate: ChoreDateOnly | null
  /** Assignment facts captured at request time; acceptance rejects stale offers. */
  requestedAssigneeId?: string
  requestedDueDate?: ChoreDateOnly
  requestedWorkloadPoints?: number
  /** Swap only: the target's assignment the requester takes in return. */
  targetAssignmentId?: string
  /** Swap only: facts of the requested assignment captured at request time. */
  requestedTargetDueDate?: ChoreDateOnly
  requestedTargetWorkloadPoints?: number
}

/**
 * Tunable knobs of the fair allocation algorithm. See DEFAULT_ALLOCATION_CONFIG
 * in src/utils/chores/allocation.ts for the documented defaults.
 */
export interface AllocationConfig {
  /**
   * Flat points added to a member's load score when they were assigned the
   * same chore within sameChoreRecencyWindowDays of the allocation date.
   */
  sameChoreRecencyPenaltyPoints: number
  /** Days after an assignment of the same chore during which the penalty applies. */
  sameChoreRecencyWindowDays: number
  /**
   * Flat points added to a member's load score when an approved reduced-load
   * lifestyle mode (Module 10, e.g. Exam) covers the due date.
   */
  reducedLoadPenaltyPoints: number
}

/**
 * A household member's allocation context, supplied by the caller.
 * Deliberately Chores-specific: no dependency on household accounts.
 */
export interface ChoreMemberInput {
  memberId: string
  /** Completed contribution points within the fairness period. */
  completedPoints: number
  /** Outstanding workload points from incomplete assignments. */
  outstandingPoints: number
  /** Approved and pending availability periods affecting eligibility. */
  availability: ChoreAvailability[]
  /** Most recent date this member was assigned each chore, by chore id. */
  lastAssignedByChore: Record<string, ChoreDateOnly>
}

/** A chore to allocate (no member context). */
export interface AllocationChore {
  choreId: string
  workloadPoints: number
  dueDate: ChoreDateOnly
}

/** Input for allocating a single chore. */
export interface AllocationInput extends AllocationChore {
  /** Calendar date the allocation decision is made (drives recency). */
  allocationDate: ChoreDateOnly
  members: ChoreMemberInput[]
  config?: Partial<AllocationConfig>
}

/** Input for allocating several chores in one deterministic batch. */
export interface MultiChoreAllocationInput {
  chores: AllocationChore[]
  members: ChoreMemberInput[]
  allocationDate: ChoreDateOnly
  config?: Partial<AllocationConfig>
}

export type AllocationOutcome = 'assigned' | 'no-members' | 'no-eligible-members'

/** Explainable allocation outcome for one chore. */
export interface AllocationResult {
  choreId: string
  assignedMemberId: string | null
  outcome: AllocationOutcome
  explanation: AllocationExplanation | null
  /** Human-readable reason when no assignment could be made. */
  reason: string | null
}

/** Computed values behind one allocation decision — no invented statistics. */
export interface AllocationExplanation {
  selectedMemberId: string
  loadScore: number
  completedPoints: number
  outstandingPoints: number
  recencyPenalty: number
  /** Reduced-load lifestyle penalty included in loadScore (0 when none applies). */
  lifestylePenalty: number
  /** The next-best eligible member and its score, when one exists. */
  runnerUpMemberId: string | null
  runnerUpLoadScore: number | null
  eligibleMemberCount: number
  /** Human-readable summary built from the values above. */
  message: string
}

/** Per-member workload summary used for contribution tracking and allocation. */
export interface ContributionSummary {
  memberId: string
  completedPoints: number
  outstandingPoints: number
  /** Completed + outstanding — the member's total assigned workload points. */
  totalAssignedPoints: number
}

/** Result of a multi-chore allocation batch. */
export interface MultiChoreAllocationResult {
  results: AllocationResult[]
  /** Projected per-member state after applying every successful allocation. */
  projectedSummaries: ContributionSummary[]
}
