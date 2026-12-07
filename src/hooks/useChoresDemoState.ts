/**
 * useChoresDemoState — container for the local Chores demo state (DEV preview).
 *
 * Holds the demo household in React state and performs every derivation and
 * mutation through the shared pure operations in src/chores/operations.ts,
 * which call the Prompt 03 core utilities. The UI never re-implements status,
 * points, recurrence or allocation logic. Statuses are always derived (never
 * stored); points are awarded exactly once, at completion time, from the
 * recorded completion fact (getAssignmentPoints).
 *
 * Demo only: nothing is persisted. The demo id generator mints ids for
 * locally created entities.
 */
import { useCallback, useMemo, useState } from 'react'
import type { AllocationResult, Chore, ChoreAssignment, ChoreExchange, ChoreMemberInput, ContributionSummary } from '../types/chores'
import type { ChoreCardData, ChoreHistoryEntry, ContributionRow, DemoAvailability, DemoChoresState } from '../types/chores-ui'
import { DEMO_STATE, nextDemoId } from '../utils/chores/demo-data'
import * as ops from '../chores/operations'

export interface ChoreDraft {
  title: string
  description: string
  /** Assignee member id, or null for an unassigned chore. */
  assigneeId: string | null
  dueDate: string
  workloadPoints: number
  recurrencePattern: Chore['recurrence']['pattern']
}

export type CompleteChoreResult =
  | { ok: true; awardedPoints: number }
  | { ok: false; message: string }

export type MutationResult = { ok: true } | { ok: false; message: string }
export type MaybePromise<T> = T | Promise<T>

export interface UseChoresDemoStateReturn {
  state: DemoChoresState
  choreCards: ChoreCardData[]
  contributions: ContributionSummary[]
  contributionRows: ContributionRow[]
  history: ChoreHistoryEntry[]
  currentUserSummary: ContributionSummary
  memberName: (memberId: string | null) => string
  availabilityFor: (memberId: string) => DemoAvailability[]
  completeChore: (assignmentId: string) => CompleteChoreResult | Promise<CompleteChoreResult>
  addChore: (draft: ChoreDraft) => MutationResult | Promise<MutationResult>
  /**
   * Edits a chore. `observedVersion` is the chore row version captured when
   * the edit form OPENED — the optimistic-concurrency token the server
   * compares against (undefined for session-local state).
   */
  editChore: (choreId: string, draft: ChoreDraft, observedVersion?: string) => MutationResult | Promise<MutationResult>
  /** Archives a chore: retires open assignments, preserves completed history. */
  archiveChore: (choreId: string) => MutationResult | Promise<MutationResult>
  /**
   * Assigns an occurrence (chore + due date) to a member. `expectedAssigneeId`
   * is the open assignee the caller saw (null = none); stale calls are refused.
   */
  assignOccurrence: (choreId: string, assigneeId: string, dueDate: string, expectedAssigneeId?: string | null) => MaybePromise<MutationResult>
  /** Submits the current user's own availability request (pending). */
  submitAvailability: (draft: ops.AvailabilityDraft) => MaybePromise<MutationResult>
  /** Admin decision on a pending availability request. */
  decideAvailability: (availabilityId: string, approved: boolean) => MaybePromise<MutationResult>
  /** The current user withdraws their own availability request. */
  withdrawAvailability: (availabilityId: string) => MaybePromise<MutationResult>
  /** Owner/admin revokes an approved availability request. */
  revokeAvailability: (availabilityId: string) => MaybePromise<MutationResult>
  /** True when the observing member may decide availability requests (owner/admin). */
  canDecideAvailability: () => boolean
  /**
   * Offers one of the user's OWN open assignments to another member — a
   * hand-over, or a swap when `targetAssignmentId` is one of their chores.
   */
  requestExchange: (assignmentId: string, targetMemberId: string, targetAssignmentId?: string | null) => MaybePromise<MutationResult>
  /** The target member's open chores that can be requested back in a swap. */
  swapCandidates: (targetMemberId: string) => ChoreAssignment[]
  /** Accepts an incoming exchange request (target only; reassigns on accept). */
  acceptExchange: (exchangeId: string) => MaybePromise<MutationResult>
  /** Rejects an incoming exchange request (target only). */
  rejectExchange: (exchangeId: string) => MaybePromise<MutationResult>
  /** Cancels the user's own outgoing pending request. */
  cancelExchange: (exchangeId: string) => MaybePromise<MutationResult>
  /** Exchange requests visible to the user (incoming + own outgoing). */
  visibleExchanges: () => ChoreExchange[]
  getChoreById: (choreId: string) => Chore | undefined
  getAssignmentById: (assignmentId: string) => ChoreAssignment | undefined
  /** Live member inputs for the allocation engine. */
  buildMemberInputs: () => ChoreMemberInput[]
  suggestAllocation: (choreId: string, dueDate: string) => AllocationResult
  applyAllocation: (result: AllocationResult, dueDate: string, expectedAssigneeId?: string | null) => MaybePromise<MutationResult>
  /**
   * Repository-authoritative all-time contribution totals, including FORMER
   * members' completed history (supabaseChoresRepository: the
   * get_chore_contribution_totals RPC; session-local: derived from state).
   * Undefined while not loaded or when the repository reports an error; the
   * derived per-member summaries above remain the fallback view.
   */
  authoritativeTotals?: Array<{
    memberId: string
    completedCount: number
    completedPoints: number
    outstandingPoints: number
  }>
  /**
   * Display names for authoritativeTotals member ids that are no longer in
   * the household (former members) — undefined when totals are unavailable.
   */
  formerMemberNames?: Record<string, string>
  /**
   * Visible repository-load phase for the production adapter's
   * loading/error/retry UI ('loading' until the first snapshot lands,
   * 'ready' after, 'error' after a failed load). The demo hook reports
   * 'ready' (its state is local and synchronous).
   */
  loadPhase?: 'loading' | 'ready' | 'error'
  /** Retries a failed repository load for the current scope. */
  retryLoad?: () => void
}

export function useChoresDemoState(): UseChoresDemoStateReturn {
  const [state, setState] = useState<DemoChoresState>(DEMO_STATE)

  const memberName = useCallback(
    (memberId: string | null): string =>
      memberId === null
        ? 'Unassigned'
        : state.members.find((m) => m.id === memberId)?.name ?? 'Unassigned',
    [state.members],
  )

  const availabilityFor = useCallback(
    (memberId: string): DemoAvailability[] => state.availability.filter((av) => av.memberId === memberId),
    [state.availability],
  )

  const choreCards = useMemo(() => ops.choreCards(state), [state])

  const contributions = useMemo(() => ops.contributions(state), [state])

  const contributionRows = useMemo(() => ops.contributionRows(state), [state])

  const history = useMemo(() => ops.history(state), [state])

  const currentUserSummary = useMemo(() => ops.currentUserSummary(state), [state])

  const completeChore = useCallback(
    (assignmentId: string): CompleteChoreResult => {
      const outcome = ops.completeChoreInState(state, assignmentId)
      if (!outcome.ok) return outcome
      setState(outcome.next)
      return { ok: true, awardedPoints: outcome.awardedPoints }
    },
    [state],
  )

  const addChore = useCallback(
    (draft: ChoreDraft): MutationResult => {
      const outcome = ops.createChore(state, draft, {
        choreId: nextDemoId('chore'),
        assignmentId: nextDemoId('asgn'),
      })
      if (!outcome.ok) return outcome
      setState(outcome.next)
      return { ok: true }
    },
    [state],
  )

  const editChore = useCallback(
    (choreId: string, draft: ChoreDraft, _observedVersion?: string): MutationResult => {
      // DEMO: no real roles, every member has owner/admin authority (labelled
      // demo); no server rows, so the observed-version token is unused here.
      void _observedVersion
      const outcome = ops.updateChore({ ...state, canManageChores: true }, choreId, draft)
      if (!outcome.ok) return outcome
      setState(outcome.next)
      return { ok: true }
    },
    [state],
  )

  const archiveChore = useCallback(
    (choreId: string): MutationResult => {
      const outcome = ops.archiveChore({ ...state, canManageChores: true }, choreId)
      if (!outcome.ok) return outcome
      setState(outcome.next)
      return { ok: true }
    },
    [state],
  )

  const assignOccurrence = useCallback(
    (choreId: string, assigneeId: string, dueDate: string, expectedAssigneeId?: string | null): MutationResult => {
      const outcome = ops.applyAssignmentToState({ ...state, canManageChores: true }, choreId, assigneeId, dueDate, nextDemoId('asgn'), expectedAssigneeId)
      if (!outcome.ok) return outcome
      setState(outcome.next)
      return { ok: true }
    },
    [state],
  )

  // DEMO BEHAVIOUR (clearly labelled): the demo household has no real roles,
  // so every member may decide requests. The production adapter derives this
  // from the shared household context's role (owner/admin) instead.
  const submitAvailability = useCallback(
    (draft: ops.AvailabilityDraft): MutationResult => {
      const outcome = ops.submitAvailability(state, state.currentUserId, draft, nextDemoId('avail'))
      if (!outcome.ok) return outcome
      setState(outcome.next)
      return { ok: true }
    },
    [state],
  )

  const decideAvailability = useCallback(
    (availabilityId: string, approved: boolean): MutationResult => {
      const outcome = ops.decideAvailability(state, availabilityId, approved)
      if (!outcome.ok) return outcome
      setState(outcome.next)
      return { ok: true }
    },
    [state],
  )

  const withdrawAvailability = useCallback(
    (availabilityId: string): MutationResult => {
      const outcome = ops.withdrawAvailability(state, availabilityId, state.currentUserId)
      if (!outcome.ok) return outcome
      setState(outcome.next)
      return { ok: true }
    },
    [state],
  )

  const revokeAvailability = useCallback(
    (availabilityId: string): MutationResult => {
      const outcome = ops.revokeAvailability({ ...state, canManageChores: true }, availabilityId)
      if (!outcome.ok) return outcome
      setState(outcome.next)
      return { ok: true }
    },
    [state],
  )

  const canDecideAvailability = useCallback((): boolean => true, [])

  const requestExchange = useCallback(
    (assignmentId: string, targetMemberId: string, targetAssignmentId?: string | null): MutationResult => {
      const outcome = ops.requestExchange(state, assignmentId, targetMemberId, nextDemoId('exch'), targetAssignmentId)
      if (!outcome.ok) return outcome
      setState(outcome.next)
      return { ok: true }
    },
    [state],
  )

  const acceptExchange = useCallback(
    (exchangeId: string): MutationResult => {
      const outcome = ops.acceptExchange(state, exchangeId)
      if (!outcome.ok) return outcome
      setState(outcome.next)
      return { ok: true }
    },
    [state],
  )

  const rejectExchange = useCallback(
    (exchangeId: string): MutationResult => {
      const outcome = ops.rejectExchange(state, exchangeId)
      if (!outcome.ok) return outcome
      setState(outcome.next)
      return { ok: true }
    },
    [state],
  )

  const cancelExchange = useCallback(
    (exchangeId: string): MutationResult => {
      const outcome = ops.cancelExchange(state, exchangeId)
      if (!outcome.ok) return outcome
      setState(outcome.next)
      return { ok: true }
    },
    [state],
  )

  const visibleExchanges = useCallback((): ChoreExchange[] => ops.visibleExchanges(state), [state])

  const swapCandidates = useCallback(
    (targetMemberId: string): ChoreAssignment[] => ops.swapCandidates(state, targetMemberId),
    [state],
  )

  const getChoreById = useCallback(
    (choreId: string): Chore | undefined => state.chores.find((c) => c.id === choreId),
    [state.chores],
  )

  const getAssignmentById = useCallback(
    (assignmentId: string): ChoreAssignment | undefined => state.assignments.find((a) => a.id === assignmentId),
    [state.assignments],
  )

  const buildMemberInputs = useCallback((): ChoreMemberInput[] => ops.memberInputs(state), [state])

  const suggestAllocation = useCallback(
    (choreId: string, dueDate: string): AllocationResult => ops.suggestAllocation(state, choreId, dueDate),
    [state],
  )

  const applyAllocation = useCallback(
    (result: AllocationResult, dueDate: string, expectedAssigneeId?: string | null): MutationResult => {
      const outcome = ops.applyAllocationToState({ ...state, canManageChores: true }, result, dueDate, nextDemoId('asgn'), expectedAssigneeId)
      if (!outcome.ok) return outcome
      setState(outcome.next)
      return { ok: true }
    },
    [state],
  )

  return {
    state,
    choreCards,
    contributions,
    contributionRows,
    history,
    currentUserSummary,
    memberName,
    availabilityFor,
    completeChore,
    addChore,
    editChore,
    archiveChore,
    assignOccurrence,
    submitAvailability,
    decideAvailability,
    withdrawAvailability,
    revokeAvailability,
    canDecideAvailability,
    requestExchange,
    acceptExchange,
    rejectExchange,
    cancelExchange,
    visibleExchanges,
    swapCandidates,
    getChoreById,
    getAssignmentById,
    buildMemberInputs,
    suggestAllocation,
    applyAllocation,
  }
}
