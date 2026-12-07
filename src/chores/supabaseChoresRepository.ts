import { getChoresSupabase } from './choresClient'
import { classifyChoresError, choresError, isChoresServiceError } from './chores.errors'
import type {
  ChoresCompletionResult,
  ChoresMutationResult,
  ChoresRepository,
  ChoresScope,
  ChoresSnapshot,
  ChoresTotalsResult,
} from './repository-types'
import type { AvailabilityDraft } from './operations'
import type { Chore, ChoreAssignment, ChoreExchange, LifestyleMode } from '../types/chores'
import type { DemoAvailability } from '../types/chores-ui'
import type { AllocationResult } from '../types/chores'
import { todayMYT } from './today'

/**
 * SUPABASE-BACKED ChoresRepository over migrations 00020–00024 (prepared for
 * gate 4; NOT usable until those migrations are deployed and deployment is
 * verified in the dashboard — the RPCs do not exist on the hosted project
 * yet). Reads use the RLS-gated surfaces (chores, chore_assignments,
 * chore_availability_visible, chore_exchanges); every write runs through the
 * SECURITY DEFINER RPCs. No client write ever targets a Chores table directly.
 *
 * Scope rules (identical to the session-local implementation):
 * - every read is filtered by household_id = scope.householdId;
 * - every write re-validates matchesScope first, mirroring the application-
 *   interface guard, and the RPCs re-enforce membership server-side;
 * - the observing date (scope.currentDate) is client-supplied; the server
 *   derives its own MYT dates (chores_today_myt) for completed/decided dates.
 *
 * Optimistic concurrency (Developer 01 direction, 2026-12-07): the expected
 * versions the RPCs compare against are the ones the USER OBSERVED, never a
 * fresh reread. update_chore uses the snapshot's chore row version (or the
 * caller-supplied expectedUpdatedAt); assign_chore_occurrence uses the
 * snapshot's open assignee for that (chore, dueDate). A concurrent change by
 * another member therefore surfaces as a stale-write rejection the user can
 * act on, instead of being silently accepted.
 *
 * Identity mapping: assignee/target/requester ids are AUTH user ids both in
 * the UI and in the schema's person columns (D3) — 1:1, no translation.
 */

// --- Row shapes ----------------------------------------------------------------

/** Row of public.chores exactly as selected below. */
interface ChoreRow {
  id: string
  household_id: string
  title: string
  description: string | null
  workload_points: number
  start_date: string
  recurrence_pattern: Chore['recurrence']['pattern']
  archived_at: string | null
  updated_at: string
}

/** Row of public.chore_assignments exactly as selected below. */
interface AssignmentRow {
  id: string
  household_id: string
  chore_id: string
  due_date: string
  assignee_id: string | null
  workload_points: number
  source: ChoreAssignment['source']
  completed_date: string | null
  credited_member_id: string | null
  retired_date: string | null
}

/**
 * Row of public.chore_availability_visible (the only client read surface for
 * availability — the base table is not client-readable). `reason` is null for
 * non-requester/non-admin readers, by design.
 */
interface AvailabilityRow {
  id: string
  household_id: string
  member_id: string
  start_date: string
  end_date: string
  mode: string | null
  reason: string | null
  status: string
}

/**
 * Row of public.chore_exchanges (RLS: participants only — the household's
 * other members never see other pairs' requests).
 */
interface ExchangeRow {
  id: string
  household_id: string
  requester_id: string
  target_member_id: string
  offered_assignment_id: string
  wanted_assignment_id: string | null
  status: string
  offered_due_date: string
  offered_workload_points: number
  wanted_due_date: string | null
  wanted_workload_points: number | null
  requested_date: string
  decided_date: string | null
}

// --- Row -> domain mappers (pure, no invented fields) --------------------------

function toChore(row: ChoreRow): Chore {
  return {
    id: row.id,
    title: row.title,
    description: row.description ?? undefined,
    workloadPoints: row.workload_points,
    startDate: row.start_date,
    recurrence: { pattern: row.recurrence_pattern },
    archivedAt: row.archived_at === null ? null : mytDateOnly(row.archived_at),
    // The observed row version — the optimistic-concurrency token for edits.
    expectedUpdatedAt: row.updated_at,
  }
}

function toAssignment(row: AssignmentRow): ChoreAssignment {
  return {
    id: row.id,
    choreId: row.chore_id,
    assigneeId: row.assignee_id,
    dueDate: row.due_date,
    workloadPoints: row.workload_points,
    completedDate: row.completed_date,
    creditedMemberId: row.credited_member_id,
    retiredDate: row.retired_date,
    source: row.source,
  }
}

function toAvailability(row: AvailabilityRow): DemoAvailability {
  const status =
    row.status === 'pending' ||
    row.status === 'approved' ||
    row.status === 'rejected' ||
    row.status === 'withdrawn' ||
    row.status === 'revoked'
      ? row.status
      : 'pending'
  const mode: LifestyleMode | undefined =
    row.mode === 'exam' ||
    row.mode === 'assignment' ||
    row.mode === 'semester-break' ||
    row.mode === 'away' ||
    row.mode === 'other'
      ? row.mode
      : undefined
  return {
    id: row.id,
    memberId: row.member_id,
    startDate: row.start_date,
    endDate: row.end_date,
    approved: status === 'approved',
    status,
    mode,
    reason: row.reason ?? undefined,
  }
}

/**
 * Maps a chore_exchanges row. The session-local ChoreExchange models a
 * HAND-OVER (requesterAssignmentId, no wanted side); migration 00024 also
 * stores two-way swaps. The wanted-side fields are carried on the captured
 * facts so the UI can display them once swap support is added — nothing is
 * fabricated for rows that have no wanted side.
 */
function toExchange(row: ExchangeRow): ChoreExchange {
  return {
    id: row.id,
    requesterId: row.requester_id,
    requesterAssignmentId: row.offered_assignment_id,
    targetMemberId: row.target_member_id,
    status: mapExchangeStatus(row.status),
    requestedDate: row.requested_date,
    decidedDate: row.decided_date,
    requestedAssigneeId: row.requester_id,
    requestedDueDate: row.offered_due_date,
    requestedWorkloadPoints: row.offered_workload_points,
    ...(row.wanted_assignment_id === null
      ? {}
      : {
          targetAssignmentId: row.wanted_assignment_id,
          requestedTargetDueDate: row.wanted_due_date ?? undefined,
          requestedTargetWorkloadPoints: row.wanted_workload_points ?? undefined,
        }),
  }
}

function mapExchangeStatus(status: string): ChoreExchange['status'] {
  if (status === 'pending' || status === 'accepted' || status === 'rejected' || status === 'cancelled' || status === 'expired') return status
  // 'expired' (E3 stale-offer expiry) is displayed as rejected-without-a-
  // decision; the pending check in the UI treats it as decided.
  return 'rejected'
}

/** Converts a timestamptz to its MYT calendar date (fixed UTC+8). */
function mytDateOnly(timestamp: string): string {
  const myt = new Date(new Date(timestamp).getTime() + 8 * 3_600_000)
  return `${myt.getUTCFullYear()}-${String(myt.getUTCMonth() + 1).padStart(2, '0')}-${String(myt.getUTCDate()).padStart(2, '0')}`
}

const CHORE_FIELDS =
  'id, household_id, title, description, workload_points, start_date, recurrence_pattern, archived_at, updated_at' as const
const ASSIGNMENT_FIELDS =
  'id, household_id, chore_id, due_date, assignee_id, workload_points, source, completed_date, credited_member_id, retired_date' as const
const AVAILABILITY_FIELDS = 'id, household_id, member_id, start_date, end_date, mode, reason, status' as const
const EXCHANGE_FIELDS =
  'id, household_id, requester_id, target_member_id, offered_assignment_id, wanted_assignment_id, status, offered_due_date, offered_workload_points, wanted_due_date, wanted_workload_points, requested_date, decided_date' as const

function requireClient() {
  return getChoresSupabase()
}

/**
 * Calls an RPC and throws a classified ChoresError on failure. PostgREST
 * returns the raised SQL exception message in error.message.
 */
async function callRpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const supabase = requireClient()
  const { data, error } = await (
    supabase.rpc as unknown as (f: string, a?: Record<string, unknown>) => Promise<{
      data: T
      error: { message: string } | null
    }>
  )(fn, args)
  if (error) throw classifyChoresError(error)
  return data
}

// --- The repository ------------------------------------------------------------

export function createSupabaseChoresRepository(): ChoresRepository {
  let loadedScope: ChoresScope | null = null
  let loadGeneration = 0
  /** The last LOADED snapshot — the observed state the expected versions come from. */
  let snapshot: ChoresSnapshot | null = null

  function requireScope(scope: ChoresScope): string | null {
    if (loadedScope === null) return 'Your household is not ready yet.'
    if (loadedScope.householdId !== scope.householdId || loadedScope.currentUserId !== scope.currentUserId) {
      return 'Your household changed — this view is no longer active.'
    }
    return null
  }

  /**
   * The chore row version the user observed: the caller's explicit value, or
   * the version in the last loaded snapshot. NEVER a fresh reread — a
   * concurrent change must surface as STALE_CHORE, not be adopted silently.
   */
  function observedChoreVersion(choreId: string, explicit?: string): string {
    if (explicit !== undefined) return explicit
    const chore = snapshot?.chores.find((c) => c.id === choreId)
    if (chore?.expectedUpdatedAt !== undefined) return chore.expectedUpdatedAt
    // No observed version available (e.g. chore created outside this view's
    // snapshot): refuse rather than guessing the server's current value.
    throw choresError('STALE_CHORE')
  }

  /**
   * The open occurrence's assignee the user observed in the last loaded
   * snapshot; null when no record exists for (choreId, dueDate) in it. When
   * the snapshot has no row AND the caller supplies no explicit value, the
   * honest answer is "not observed" — refuse rather than rereading.
   */
  function observedAssignee(choreId: string, dueDate: string, explicit?: string | null): string | null | undefined {
    if (explicit !== undefined) return explicit
    const row = snapshot?.assignments.find((a) => a.choreId === choreId && a.dueDate === dueDate)
    if (row === undefined) return undefined // not observed in this snapshot
    // Completed/retired rows carry their last assignee; the server refuses
    // them anyway (ALREADY_COMPLETED / OCCURRENCE_RETIRED).
    return row.assigneeId
  }

  return {
    kind: 'supabase',

    async load(scope: ChoresScope): Promise<ChoresSnapshot> {
      const generation = ++loadGeneration
      loadedScope = null
      snapshot = null
      const supabase = requireClient()
      const householdId = scope.householdId

      const [choresRes, assignmentsRes, availabilityRes, exchangesRes] = await Promise.all([
        supabase.from('chores').select(CHORE_FIELDS).eq('household_id', householdId),
        supabase.from('chore_assignments').select(ASSIGNMENT_FIELDS).eq('household_id', householdId),
        supabase.from('chore_availability_visible').select(AVAILABILITY_FIELDS).eq('household_id', householdId),
        supabase.from('chore_exchanges').select(EXCHANGE_FIELDS).eq('household_id', householdId),
      ])
      const failure = choresRes.error ?? assignmentsRes.error ?? availabilityRes.error ?? exchangesRes.error
      if (failure) throw classifyChoresError(failure)

      // A failed or superseded read must not open the mutation gate; the
      // loaded snapshot becomes the OBSERVED state all expected versions
      // come from.
      if (generation !== loadGeneration) throw new Error('Chores load superseded')
      const nextSnapshot = {
        chores: ((choresRes.data ?? []) as unknown as ChoreRow[]).map(toChore),
        assignments: ((assignmentsRes.data ?? []) as unknown as AssignmentRow[]).map(toAssignment),
        availability: ((availabilityRes.data ?? []) as unknown as AvailabilityRow[]).map(toAvailability),
        exchanges: ((exchangesRes.data ?? []) as unknown as ExchangeRow[]).map(toExchange),
      }
      snapshot = nextSnapshot
      loadedScope = scope
      return nextSnapshot
    },

    async contributionTotals(scope): Promise<ChoresTotalsResult> {
      const error = requireScope(scope)
      if (error !== null) return { error }
      try {
        const rows = await callRpc<Array<{ member_id: string; completed_count: number; completed_points: number; outstanding_points: number }>>(
          'get_chore_contribution_totals',
          { p_household_id: scope.householdId },
        )
        return (rows ?? []).map((r) => ({
          memberId: r.member_id,
          completedCount: r.completed_count,
          completedPoints: r.completed_points,
          outstandingPoints: r.outstanding_points,
        }))
      } catch (err) {
        return { error: toUserMessage(err, 'Could not load contribution totals. Please try again.') }
      }
    },

    matchesScope(scope: ChoresScope): boolean {
      return (
        loadedScope !== null &&
        loadedScope.householdId === scope.householdId &&
        loadedScope.currentUserId === scope.currentUserId
      )
    },

    async createChore(scope, draft): Promise<ChoresMutationResult> {
      const error = requireScope(scope)
      if (error !== null) return { ok: false, message: error }
      return wrapMutation(async () => {
        await callRpc<string | null>('create_chore', {
          p_household_id: scope.householdId,
          p_title: draft.title,
          p_description: draft.description.trim() === '' ? null : draft.description,
          p_workload_points: draft.workloadPoints,
          p_start_date: draft.dueDate,
          p_recurrence_pattern: draft.recurrencePattern,
          p_assignee_id: draft.assigneeId,
        })
        return { ok: true as const }
      }, 'Could not create chore. Please try again.')
    },

    async updateChore(scope, choreId, draft, _members, expectedUpdatedAt): Promise<ChoresMutationResult> {
      const error = requireScope(scope)
      if (error !== null) return { ok: false, message: error }
      return wrapMutation(async () => {
        // The version the user OBSERVED (explicit, else the loaded snapshot);
        // never reread — a concurrent edit must surface as STALE_CHORE.
        const expected = observedChoreVersion(choreId, expectedUpdatedAt)
        await callRpc<null>('update_chore', {
          p_chore_id: choreId,
          p_title: draft.title,
          p_description: draft.description.trim() === '' ? null : draft.description,
          p_workload_points: draft.workloadPoints,
          p_start_date: draft.dueDate,
          p_recurrence_pattern: draft.recurrencePattern,
          p_assignee_id: draft.assigneeId,
          p_expected_updated_at: expected,
        })
        return { ok: true as const }
      }, 'Could not update chore. Please try again.')
    },

    async archiveChore(scope, choreId): Promise<ChoresMutationResult> {
      const error = requireScope(scope)
      if (error !== null) return { ok: false, message: error }
      return wrapMutation(async () => {
        await callRpc<number>('archive_chore', { p_chore_id: choreId })
        return { ok: true as const }
      }, 'Could not archive chore. Please try again.')
    },

    async applyAllocation(scope, result: AllocationResult, dueDate, _members, _assignmentId, expectedAssigneeId): Promise<ChoresMutationResult> {
      const error = requireScope(scope)
      if (error !== null) return { ok: false, message: error }
      return wrapMutation(async () => {
        if (result.outcome !== 'assigned' || result.assignedMemberId === null) {
          throw choresError('UNKNOWN')
        }
        // The open assignee the user OBSERVED (explicit, else the loaded
        // snapshot); when the occurrence is not in the snapshot at all the
        // write is refused rather than guessed.
        const expected = observedAssignee(result.choreId, dueDate, expectedAssigneeId)
        if (expected === undefined) throw choresError('STALE_ASSIGNMENT')
        await callRpc<string>('assign_chore_occurrence', {
          p_chore_id: result.choreId,
          p_due_date: dueDate,
          p_assignee_id: result.assignedMemberId,
          p_expected_assignee_id: expected,
          p_source: 'automatic',
        })
        return { ok: true as const }
      }, 'Could not apply chore assignment. Please try again.')
    },

    async assignOccurrence(scope, choreId, assigneeId, dueDate, _members, _assignmentId, expectedAssigneeId): Promise<ChoresMutationResult> {
      const error = requireScope(scope)
      if (error !== null) return { ok: false, message: error }
      return wrapMutation(async () => {
        const expected = observedAssignee(choreId, dueDate, expectedAssigneeId)
        if (expected === undefined) throw choresError('STALE_ASSIGNMENT')
        await callRpc<string>('assign_chore_occurrence', {
          p_chore_id: choreId,
          p_due_date: dueDate,
          p_assignee_id: assigneeId,
          p_expected_assignee_id: expected,
          p_source: 'manual',
        })
        return { ok: true as const }
      }, 'Could not assign chore. Please try again.')
    },

    async completeChore(scope, assignmentId): Promise<ChoresCompletionResult> {
      const error = requireScope(scope)
      if (error !== null) return { ok: false, message: error }
      try {
        const points = await callRpc<number>('complete_chore_assignment', { p_assignment_id: assignmentId })
        return { ok: true, awardedPoints: points }
      } catch (err) {
        return {
          ok: false,
          message: toUserMessage(err, 'Could not save chore completion. Please try again.'),
        }
      }
    },

    async submitAvailability(scope, _memberId, draft: AvailabilityDraft): Promise<ChoresMutationResult> {
      const error = requireScope(scope)
      if (error !== null) return { ok: false, message: error }
      return wrapMutation(async () => {
        await callRpc<string>('submit_availability', {
          p_household_id: scope.householdId,
          p_start_date: draft.startDate,
          p_end_date: draft.endDate,
          p_mode: draft.mode ?? null,
          p_reason: draft.reason.trim() === '' ? null : draft.reason,
        })
        return { ok: true as const }
      }, 'Could not submit availability. Please try again.')
    },

    async decideAvailability(scope, availabilityId, approved): Promise<ChoresMutationResult> {
      const error = requireScope(scope)
      if (error !== null) return { ok: false, message: error }
      return wrapMutation(async () => {
        await callRpc<null>('decide_availability', {
          p_availability_id: availabilityId,
          p_approve: approved,
        })
        return { ok: true as const }
      }, 'Could not update availability request. Please try again.')
    },

    async withdrawAvailability(scope, availabilityId): Promise<ChoresMutationResult> {
      const error = requireScope(scope)
      if (error !== null) return { ok: false, message: error }
      return wrapMutation(async () => {
        await callRpc<null>('withdraw_availability', { p_availability_id: availabilityId })
        return { ok: true as const }
      }, 'Could not withdraw availability. Please try again.')
    },

    async revokeAvailability(scope, availabilityId): Promise<ChoresMutationResult> {
      const error = requireScope(scope)
      if (error !== null) return { ok: false, message: error }
      return wrapMutation(async () => {
        await callRpc<null>('revoke_availability', { p_availability_id: availabilityId })
        return { ok: true as const }
      }, 'Could not revoke availability. Please try again.')
    },

    async requestExchange(scope, requesterAssignmentId, targetMemberId, _exchangeId, targetAssignmentId): Promise<ChoresMutationResult> {
      const error = requireScope(scope)
      if (error !== null) return { ok: false, message: error }
      return wrapMutation(async () => {
        await callRpc<string>('request_chore_exchange', {
          p_offered_assignment_id: requesterAssignmentId,
          p_target_member_id: targetMemberId,
          p_wanted_assignment_id: targetAssignmentId ?? null,
        })
        return { ok: true as const }
      }, 'Could not request chore exchange. Please try again.')
    },

    async acceptExchange(scope, exchangeId): Promise<ChoresMutationResult> {
      const error = requireScope(scope)
      if (error !== null) return { ok: false, message: error }
      return wrapMutation(async () => {
        const outcome = await callRpc<string>('accept_chore_exchange', { p_exchange_id: exchangeId })
        if (outcome !== 'accepted' && outcome !== 'expired') {
          throw choresError('UNKNOWN')
        }
        // The RPC's own verdict travels with the success so the UI can give
        // the distinct expiry feedback ('expired': committed, nothing moved).
        return { ok: true as const, outcome }
      }, 'Could not accept chore exchange. Please try again.')
    },

    async rejectExchange(scope, exchangeId): Promise<ChoresMutationResult> {
      const error = requireScope(scope)
      if (error !== null) return { ok: false, message: error }
      return wrapMutation(async () => {
        await callRpc<null>('reject_chore_exchange', { p_exchange_id: exchangeId })
        return { ok: true as const }
      }, 'Could not reject chore exchange. Please try again.')
    },

    async cancelExchange(scope, exchangeId): Promise<ChoresMutationResult> {
      const error = requireScope(scope)
      if (error !== null) return { ok: false, message: error }
      return wrapMutation(async () => {
        await callRpc<null>('cancel_chore_exchange', { p_exchange_id: exchangeId })
        return { ok: true as const }
      }, 'Could not cancel chore exchange. Please try again.')
    },
  }
}

/**
 * Runs a mutation, converting classified ChoresErrors into the repository's
 * { ok, message } contract. Recognised RPC contract codes carry their
 * specific user guidance; anything unrecognised (UNKNOWN, or a non-service
 * throw) falls back to the operation's failure message.
 */
async function wrapMutation(
  operation: () => Promise<Extract<ChoresMutationResult, { ok: true }>>,
  failureMessage: string,
): Promise<ChoresMutationResult> {
  try {
    return await operation()
  } catch (err) {
    return { ok: false, message: toUserMessage(err, failureMessage) }
  }
}

function toUserMessage(err: unknown, fallback: string): string {
  if (isChoresServiceError(err) && err.code !== 'UNKNOWN') return err.message
  return fallback
}

/** Re-exported for the adapter: the client's own observing date. */
export { todayMYT }
