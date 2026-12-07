import { nextDemoId } from '../utils/chores/demo-data'
import type { Chore, ChoreAssignment } from '../types/chores'
import type {
  ChoresCompletionResult,
  ChoresMutationResult,
  ChoresRepository,
  ChoresScope,
  ChoresSnapshot,
} from './repository-types'
import {
  acceptExchange as acceptExchangeInState,
  applyAllocationToState,
  applyAssignmentToState,
  archiveChore as archiveChoreInState,
  cancelExchange as cancelExchangeInState,
  completeChoreInState,
  createChore,
  decideAvailability as decideAvailabilityInState,
  rejectExchange as rejectExchangeInState,
  requestExchange as requestExchangeInState,
  revokeAvailability as revokeAvailabilityInState,
  withdrawAvailability as withdrawAvailabilityInState,
  submitAvailability as submitAvailabilityInState,
  updateChore,
  type AvailabilityDraft,
  type ChoresState,
} from './operations'

/**
 * SESSION-LOCAL ChoresRepository (Stage 3). NOT a persistence layer: the
 * Chores migrations (00020–00023) exist but are not deployed, and Supabase
 * persistence is not authorised, so writes live only in this instance's memory for the current browser
 * session. It exists to give the production adapter a real data-access seam
 * that a future Supabase-backed repository can replace 1:1.
 *
 * Concurrency contract (application-interface level, mirrors what the future
 * server repository must enforce):
 * - Every write re-validates the caller's scope against the loaded scope:
 *   same household AND same observing user, else the write is rejected.
 * - Writes are atomic snapshots: readers never observe a half-applied
 *   mutation (the whole ChoresState is replaced).
 * - Duplicate completion is prevented by completeChoreInState's check; the
 *   repository additionally re-checks after the await, so a completion fired
 *   twice in overlapping fashion cannot double-award.
 */
export function createSessionLocalChoresRepository(): ChoresRepository & {
  /** Direct state access for tests/inspection only. */
  readonly __state: () => ChoresState | null
} {
  let state: ChoresState | null = null
  let loadedScope: ChoresScope | null = null
  // Member views of the loaded household's members (assignee validation).
  let memberViews: ReadonlyArray<{ userId: string; fullName: string }> = []

  function requireScope(scope: ChoresScope): string | null {
    if (loadedScope === null) return 'Your household is not ready yet.'
    if (loadedScope.householdId !== scope.householdId || loadedScope.currentUserId !== scope.currentUserId) {
      return 'Your household changed — this view is no longer active.'
    }
    return null
  }

  /** The mutation context: internal state WITH the household member views and caller authority. */
  function stateWithMembers(scope?: ChoresScope): ChoresState {
    const base =
      state ?? {
        members: [],
        chores: [] as Chore[],
        assignments: [] as ChoreAssignment[],
        availability: [],
        exchanges: [],
        currentDate: loadedScope?.currentDate ?? '',
        currentUserId: loadedScope?.currentUserId ?? '',
      }
    return {
      ...base,
      enforceCompletionOwnership: true,
      canManageChores: scope?.canManage === true,
      members: memberViews.map((m) => ({ id: m.userId, name: m.fullName })),
    }
  }

  return {
    kind: 'session-local',

    async load(scope: ChoresScope, members): Promise<ChoresSnapshot> {
      // A scope switch resets everything: data never crosses households or
      // users, even in this non-persistent implementation.
      if (
        loadedScope === null ||
        loadedScope.householdId !== scope.householdId ||
        loadedScope.currentUserId !== scope.currentUserId
      ) {
        loadedScope = scope
        state = {
          members: [],
          chores: [],
          assignments: [],
          availability: [],
          exchanges: [],
          currentDate: scope.currentDate,
          currentUserId: scope.currentUserId,
        }
      }
      if (members !== undefined) memberViews = members
      // Reuse the existing demo id generator for locally created entities;
      // clearly ephemeral (a server repository would mint real ids).
      const current = state ?? {
        members: [],
        chores: [] as Chore[],
        assignments: [] as ChoreAssignment[],
        availability: [],
        exchanges: [],
        currentDate: scope.currentDate,
        currentUserId: scope.currentUserId,
      }
      return {
        chores: current.chores,
        assignments: current.assignments,
        availability: current.availability,
        exchanges: current.exchanges,
      }
    },

    matchesScope(scope: ChoresScope): boolean {
      return (
        loadedScope !== null &&
        loadedScope.householdId === scope.householdId &&
        loadedScope.currentUserId === scope.currentUserId
      )
    },

    async createChore(scope, draft, members, ids): Promise<ChoresMutationResult> {
      const error = requireScope(scope)
      if (error !== null) return { ok: false, message: error }
      memberViews = members
      const outcome = createChore(stateWithMembers(), draft, {
        choreId: ids?.choreId ?? nextDemoId('chore'),
        assignmentId: ids?.assignmentId ?? nextDemoId('asgn'),
      })
      if (!outcome.ok) return outcome
      state = outcome.next
      return { ok: true }
    },

    async updateChore(scope, choreId, draft, members, expectedUpdatedAt): Promise<ChoresMutationResult> {
      const error = requireScope(scope)
      if (error !== null) return { ok: false, message: error }
      memberViews = members
      // Session-local rows carry no server version: the observed-version
      // token exists only for the Supabase repository's stale-write guard.
      void expectedUpdatedAt
      const outcome = updateChore(stateWithMembers(scope), choreId, draft)
      if (!outcome.ok) return outcome
      state = outcome.next
      return { ok: true }
    },

    async archiveChore(scope, choreId, canManage): Promise<ChoresMutationResult> {
      const error = requireScope(scope)
      if (error !== null) return { ok: false, message: error }
      const outcome = archiveChoreInState({ ...stateWithMembers(scope), canManageChores: canManage ?? scope.canManage === true }, choreId)
      if (!outcome.ok) return outcome
      state = outcome.next
      return { ok: true }
    },

    async assignOccurrence(scope, choreId, assigneeId, dueDate, members, assignmentId, expectedAssigneeId): Promise<ChoresMutationResult> {
      const error = requireScope(scope)
      if (error !== null) return { ok: false, message: error }
      memberViews = members
      const outcome = applyAssignmentToState(stateWithMembers(scope), choreId, assigneeId, dueDate, assignmentId ?? nextDemoId('asgn'), expectedAssigneeId)
      if (!outcome.ok) return outcome
      state = outcome.next
      return { ok: true }
    },

    async applyAllocation(scope, result, dueDate, members, assignmentId, expectedAssigneeId): Promise<ChoresMutationResult> {
      const error = requireScope(scope)
      if (error !== null) return { ok: false, message: error }
      memberViews = members
      const outcome = applyAllocationToState(stateWithMembers(scope), result, dueDate, assignmentId ?? nextDemoId('asgn'), expectedAssigneeId)
      if (!outcome.ok) return outcome
      state = outcome.next
      return { ok: true }
    },

    async completeChore(scope, assignmentId): Promise<ChoresCompletionResult> {
      const error = requireScope(scope)
      if (error !== null) return { ok: false, message: error }
      const outcome = completeChoreInState(stateWithMembers(), assignmentId)
      if (!outcome.ok) return outcome
      // Re-check the scope AFTER the await: a concurrent scope change during
      // the in-flight completion discards the result instead of writing it.
      const stillValid = requireScope(scope)
      if (stillValid !== null) return { ok: false, message: stillValid }
      state = outcome.next
      return { ok: true, awardedPoints: outcome.awardedPoints }
    },

    async submitAvailability(scope, memberId, draft: AvailabilityDraft, newId, members): Promise<ChoresMutationResult> {
      const error = requireScope(scope)
      if (error !== null) return { ok: false, message: error }
      if (members !== undefined) memberViews = members
      const outcome = submitAvailabilityInState(stateWithMembers(), memberId, draft, newId)
      if (!outcome.ok) return outcome
      state = outcome.next
      return { ok: true }
    },

    async decideAvailability(scope, availabilityId, approved): Promise<ChoresMutationResult> {
      const error = requireScope(scope)
      if (error !== null) return { ok: false, message: error }
      const outcome = decideAvailabilityInState(stateWithMembers(), availabilityId, approved)
      if (!outcome.ok) return outcome
      state = outcome.next
      return { ok: true }
    },

    async withdrawAvailability(scope, availabilityId, actingMemberId): Promise<ChoresMutationResult> {
      const error = requireScope(scope)
      if (error !== null) return { ok: false, message: error }
      const outcome = withdrawAvailabilityInState(stateWithMembers(scope), availabilityId, actingMemberId)
      if (!outcome.ok) return outcome
      state = outcome.next
      return { ok: true }
    },

    async revokeAvailability(scope, availabilityId): Promise<ChoresMutationResult> {
      const error = requireScope(scope)
      if (error !== null) return { ok: false, message: error }
      const outcome = revokeAvailabilityInState(stateWithMembers(scope), availabilityId)
      if (!outcome.ok) return outcome
      state = outcome.next
      return { ok: true }
    },

    async requestExchange(scope, requesterAssignmentId, targetMemberId, exchangeId, targetAssignmentId): Promise<ChoresMutationResult> {
      const error = requireScope(scope)
      if (error !== null) return { ok: false, message: error }
      const outcome = requestExchangeInState(stateWithMembers(), requesterAssignmentId, targetMemberId, exchangeId, targetAssignmentId)
      if (!outcome.ok) return outcome
      state = outcome.next
      return { ok: true }
    },

    async acceptExchange(scope, exchangeId): Promise<ChoresMutationResult> {
      const error = requireScope(scope)
      if (error !== null) return { ok: false, message: error }
      const outcome = acceptExchangeInState(stateWithMembers(), exchangeId)
      if (!outcome.ok) return outcome
      state = outcome.next
      return { ok: true }
    },

    async rejectExchange(scope, exchangeId): Promise<ChoresMutationResult> {
      const error = requireScope(scope)
      if (error !== null) return { ok: false, message: error }
      const outcome = rejectExchangeInState(stateWithMembers(), exchangeId)
      if (!outcome.ok) return outcome
      state = outcome.next
      return { ok: true }
    },

    async cancelExchange(scope, exchangeId): Promise<ChoresMutationResult> {
      const error = requireScope(scope)
      if (error !== null) return { ok: false, message: error }
      const outcome = cancelExchangeInState(stateWithMembers(), exchangeId)
      if (!outcome.ok) return outcome
      state = outcome.next
      return { ok: true }
    },

    async contributionTotals(scope): Promise<import('./repository-types').ChoresTotalsResult> {
      const error = requireScope(scope)
      if (error !== null) return { error }
      // Mirrors get_chore_contribution_totals: completed rows attributed to
      // creditedMemberId (former members included), open rows to assignee.
      const current = state ?? {
        members: [], chores: [], assignments: [], availability: [], exchanges: [],
        currentDate: scope.currentDate, currentUserId: scope.currentUserId,
      }
      const byMember = new Map<string, { memberId: string; completedCount: number; completedPoints: number; outstandingPoints: number }>()
      const row = (memberId: string) => {
        let entry = byMember.get(memberId)
        if (entry === undefined) {
          entry = { memberId, completedCount: 0, completedPoints: 0, outstandingPoints: 0 }
          byMember.set(memberId, entry)
        }
        return entry
      }
      for (const a of current.assignments) {
        if (a.completedDate !== null) {
          const credit = a.creditedMemberId ?? a.assigneeId
          if (credit !== null) {
            const entry = row(credit)
            entry.completedCount += 1
            entry.completedPoints += a.workloadPoints
          }
        } else if (a.retiredDate == null && a.assigneeId !== null) {
          row(a.assigneeId).outstandingPoints += a.workloadPoints
        }
      }
      return [...byMember.values()].sort((x, y) => x.memberId.localeCompare(y.memberId))
    },

    __state: () => state,
  }
}
