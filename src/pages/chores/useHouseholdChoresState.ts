import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '../../auth'
import { useActiveHousehold } from '../../household'
import type { SharedHouseholdMember } from '../../types/database'
import type { AllocationResult, Chore, ChoreAssignment, ChoreExchange, ChoreMemberInput } from '../../types/chores'
import type { ChoreCardData, ChoreHistoryEntry, DemoAvailability, DemoMember } from '../../types/chores-ui'
import type { ChoreDraft, CompleteChoreResult, MutationResult, UseChoresDemoStateReturn } from '../../hooks/useChoresDemoState'
import { createChoresRepositoryForEnvironment } from '../../chores/repositorySelection'
import { runRepositoryMutation, type ChoresMemberView, type ChoresRepository, type ChoresScope } from '../../chores/repository-types'
import * as ops from '../../chores/operations'
import { todayMYT } from '../../chores/today'
import { nextDemoId } from '../../utils/chores/demo-data'

/**
 * Production /chores state adapter (Stage 2 + Stage 3).
 *
 * Bridges the shared household context to the existing Chores view through
 * the ChoresRepository data-access interface (src/chores/repository-types.ts):
 * members come from useActiveHousehold().members (assignee ids are AUTH user
 * ids — member.userId, never membershipId), the current user is
 * useAuth().currentUser.id, and every operation runs inside the scope
 * (currentUserId, activeHouseholdId, today-MYT).
 *
 * Production selects the SESSION-LOCAL repository until migrations
 * 00020–00024 are deployed and activation is separately approved. A
 * development-only opt-in can select the Supabase-backed repository for
 * controlled integration testing. Both implementations use this adapter,
 * the same business operations and the same UI.
 *
 * Isolation: a scope key (user+household) synchronously resets the view state
 * when the household or identity changes, and every mutation is re-validated
 * against the repository's loaded scope — data from one household can never
 * appear in another, and stale in-flight responses are discarded.
 */

function toMemberView(member: SharedHouseholdMember): ChoresMemberView {
  return { userId: member.userId, fullName: member.fullName }
}

/** The React-side state the adapter renders from. */
type AdapterState = {
  members: DemoMember[]
  chores: Chore[]
  assignments: ChoreAssignment[]
  availability: DemoAvailability[]
  exchanges: ChoreExchange[]
  currentDate: string
  currentUserId: string
}

export function useHouseholdChoresState(): UseChoresDemoStateReturn {
  const { currentUser } = useAuth()
  const { status, activeHouseholdId, members, role } = useActiveHousehold()

  const currentUserId = currentUser?.id ?? ''
  const memberViews = useMemo(() => (members ?? []).map(toMemberView), [members])
  const scopedMembers = useMemo(() => memberViews.map((m) => ({ id: m.userId, name: m.fullName })), [memberViews])

  // Scope key: null while the household context is not ready — no chore data
  // is loaded or queried before a validated active household exists.
  const scopeKey =
    status === 'ready' && activeHouseholdId !== null && currentUser !== null
      ? `${currentUser.id}|${activeHouseholdId}`
      : null

  // One repository per adapter instance. It enforces scope validation on
  // every write; the adapter additionally guards its own React state.
  //
  // PRODUCTION stays on the SESSION-LOCAL repository (the database deployment
  // gate for migrations 00020–00024 is not cleared). The Supabase repository
  // can be exercised in development ONLY by setting
  // VITE_CHORES_SUPABASE_ADAPTER=1 in the local .env (git-ignored); it then
  // requires the same configured Supabase client as the rest of the app.
  // The gate flip itself (defaulting to Supabase) is a separate, explicitly
  // approved change.
  const repositoryRef = useRef<ChoresRepository | null>(null)
  if (repositoryRef.current === null) {
    repositoryRef.current = createChoresRepositoryForEnvironment()
  }
  const repository = repositoryRef.current

  const [state, setState] = useState<AdapterState>(() => ops.emptyChoresState({
    householdId: '',
    currentUserId: '',
    currentDate: '',
  }))
  /** Visible repository-load phase: loading, ready, or failed with retry. */
  const [loadPhase, setLoadPhase] = useState<'loading' | 'ready' | 'error'>('loading')
  /** Authoritative all-time totals (former members included); null until loaded. */
  const [totals, setTotals] = useState<UseChoresDemoStateReturn['authoritativeTotals']>(undefined)
  /** Retry counter: incrementing re-runs the scope-load effect for the CURRENT scope. */
  const [retryTick, setRetryTick] = useState(0)

  // Generation guard: bumped on every scope change so a late async response
  // from a previous household/user can never update the new view.
  const generation = useRef(0)
  // Latest scope key, mirrored for guards (never read during render).
  const scopeKeyRef = useRef<string | null>(null)
  // Monotonic revision of LOCAL mutations. A repository load response may
  // resolve AFTER an optimistic mutation (its snapshot predates the write);
  // applying it would clobber the newer local state, so the load is applied
  // only while no mutation has landed since it was issued.
  const localRevision = useRef(0)

  /**
   * Loads the repository-authoritative contribution totals (former members
   * included). Totals are BESIDE the snapshot, never blocking it: a totals
   * failure leaves the derived per-member view intact and only drops the
   * authoritative overlay.
   */
  const refreshTotalsIfCurrent = useCallback(async (scope: ChoresScope, generationAtSwitch: number): Promise<void> => {
    if (repository.contributionTotals === undefined) return
    try {
      const result = await repository.contributionTotals(scope)
      if (generation.current !== generationAtSwitch) return // superseded scope
      if (!Array.isArray(result)) return // keep the last good totals on error
      setTotals(result)
    } catch {
      // Totals stay at their previous value; the derived view remains shown.
    }
  }, [repository])

  // Reset + enter a new scope when the validated household or the identity
  // changes. Members are merged synchronously with the scope switch so one
  // view can never show household A's members with household B's data.
  useEffect(() => {
    if (scopeKey === null) {
      scopeKeyRef.current = null
      generation.current += 1
      // Synchronous reset is required for household data isolation (see
      // HouseholdProvider's identity lifecycle for the same pattern): a
      // deferred reset could transiently render a previous household's data.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setState(ops.emptyChoresState({ householdId: '', currentUserId, currentDate: '' }))
      setLoadPhase('loading')
      setTotals(undefined)
      return
    }
    if (scopeKeyRef.current === scopeKey && retryTick === 0) return
    if (scopeKeyRef.current !== scopeKey) scopeKeyRef.current = scopeKey
    const generationAtSwitch = generation.current + 1
    generation.current = generationAtSwitch
    const revisionAtLoad = localRevision.current
    const [userId, householdId] = scopeKey.split('|')
    const scope: ChoresScope = {
      householdId: householdId!,
      currentUserId: userId!,
      currentDate: opsScopeCurrentDate(),
    }
    // Reset first (isolation), then load through the repository for the new
    // scope; a late response for the previous scope is discarded, and a
    // response superseded by a local mutation does not clobber it.
    setState({ ...ops.emptyChoresState(scope), members: scopedMembers })
    setLoadPhase('loading')
    setTotals(undefined)
    void (async () => {
      try {
        const snapshot = await repository.load(scope, memberViews)
        if (generation.current !== generationAtSwitch) return // superseded scope
        if (localRevision.current !== revisionAtLoad) return // superseded by a local mutation
        setState((prev) => ({ ...prev, ...snapshot }))
        setLoadPhase('ready')
        await refreshTotalsIfCurrent(scope, generationAtSwitch)
      } catch {
        // Fail closed; a failed initial load must not produce an unhandled rejection.
        if (generation.current !== generationAtSwitch) return
        if (localRevision.current !== revisionAtLoad) return
        setState({ ...ops.emptyChoresState(scope), members: scopedMembers })
        setLoadPhase('error')
      }
    })()
    // scopedMembers intentionally not a dependency: this effect must re-run
    // only on identity/household change; member list refreshes are handled
    // by the separate effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopeKey, currentUserId, retryTick])

  // Keep the member list in sync with the provider while the scope is stable
  // (e.g. refreshMembers or a role change). Never during a scope switch.
  useEffect(() => {
    if (scopeKeyRef.current === null) return
    setState((prev) => {
      const sameIds =
        prev.members.length === scopedMembers.length &&
        prev.members.every((m, i) => m.id === scopedMembers[i]!.id)
      if (sameIds) return prev
      return { ...prev, members: scopedMembers }
    })
  }, [scopedMembers])

  const memberName = useCallback(
    (memberId: string | null): string => ops.memberName(state, memberId),
    [state],
  )

  const availabilityFor = useCallback(
    (memberId: string): DemoAvailability[] => ops.availabilityFor(state, memberId),
    [state],
  )

  const choreCards = useMemo(() => ops.choreCards(state) as ChoreCardData[], [state])

  const contributions = useMemo(() => ops.contributions(state), [state])

  const contributionRows = useMemo(() => ops.contributionRows(state), [state])

  const history = useMemo(() => ops.history(state) as unknown as ChoreHistoryEntry[], [state])

  const currentUserSummary = useMemo(() => ops.currentUserSummary(state), [state])

  // --- Mutations ------------------------------------------------------------
  // Mutations validate locally, await the repository, and only update rendered
  // state from a fresh repository snapshot after the write succeeds.

  const currentScope = useCallback((): ChoresScope | null => {
    // Read the REF (not the render-time scopeKey closure): a stale callback
    // captured before a scope change must see the CURRENT scope, so its
    // mutation is rejected instead of writing into a new household's view.
    if (scopeKey === null || scopeKeyRef.current !== scopeKey) return null
    const [userId, householdId] = scopeKeyRef.current.split('|')
    return { householdId: householdId!, currentUserId: userId!, currentDate: state.currentDate, canManage: role === 'owner' || role === 'admin' }
  }, [scopeKey, state.currentDate, role])

  /** User-facing retry of a failed repository load. */
  const retryLoad = useCallback((): void => {
    // Bumping retryTick re-runs the scope-load effect for the CURRENT scope
    // (its guard allows a re-run when retryTick changes) without waiting for
    // an identity/household change.
    setRetryTick((t) => t + 1)
  }, [])

  const reconcileIfCurrent = useCallback(async (scope: ChoresScope): Promise<boolean> => {
    let snapshot
    try {
      snapshot = await repository.load(scope, memberViews)
    } catch {
      return false
    }
    if (scopeKeyRef.current !== scopeKey || !repository.matchesScope(scope)) return false
    localRevision.current += 1
    setState(ops.stateFromSnapshot(scope, snapshot, memberViews))
    void refreshTotalsIfCurrent(scope, generation.current)
    return true
  }, [repository, memberViews, scopeKey, refreshTotalsIfCurrent])

  const persistMutation = useCallback(async <Result extends { ok: true } | { ok: false; message: string }>(
    scope: ChoresScope,
    operation: () => Promise<Result>,
    failureMessage: string,
  ): Promise<Result | { ok: false; message: string }> => {
    const result = await runRepositoryMutation(operation, failureMessage)
    if (!result.ok) return result
    if (!await reconcileIfCurrent(scope)) {
      // The MUTATION ITSELF SUCCEEDED (the repository returned ok); only the
      // confirming refresh failed. The honest message says the change was
      // saved but this view could not confirm it — never "failed", which
      // would invite a duplicate retry of an already-applied write.
      return {
        ok: false,
        message: 'Your change was saved, but this view could not refresh to show it. Reload the page to see the current state.',
      }
    }
    return result
  }, [reconcileIfCurrent])

  const completeChore = useCallback(
    async (assignmentId: string): Promise<CompleteChoreResult> => {
      const scope = currentScope()
      if (scope === null) return { ok: false, message: 'Your household is not ready yet.' }
      const outcome = ops.completeChoreInState({ ...state, enforceCompletionOwnership: true }, assignmentId)
      if (!outcome.ok) return outcome
      const result = await runRepositoryMutation(
        () => repository.completeChore(scope, assignmentId),
        'Could not save chore completion. Please try again.',
      )
      if (!result.ok) return result
      if (!await reconcileIfCurrent(scope)) return { ok: false, message: 'Your change was saved, but this view could not refresh to show it. Reload the page to see the current state.' }
      return { ok: true, awardedPoints: result.awardedPoints }
    },
    [state, currentScope, repository, reconcileIfCurrent],
  )

  const addChore = useCallback(
    async (draft: ChoreDraft): Promise<MutationResult> => {
      const scope = currentScope()
      if (scope === null) return { ok: false, message: 'Your household is not ready yet.' }
      const ids = newLocalIds()
      const outcome = ops.createChore(state, draft, ids)
      if (!outcome.ok) return outcome
      const result = await runRepositoryMutation(
        () => repository.createChore(scope, draft, memberViews, ids),
        'Could not create chore. Please try again.',
      )
      if (!result.ok) return result
      if (!await reconcileIfCurrent(scope)) return { ok: false, message: 'Your change was saved, but this view could not refresh to show it. Reload the page to see the current state.' }
      return { ok: true }
    },
    [state, currentScope, repository, memberViews, reconcileIfCurrent],
  )

  const editChore = useCallback(
    async (choreId: string, draft: ChoreDraft, observedVersion?: string): Promise<MutationResult> => {
      const scope = currentScope()
      if (scope === null) return { ok: false, message: 'Your household is not ready yet.' }
      const outcome = ops.updateChore({ ...state, canManageChores: scope.canManage === true }, choreId, draft)
      if (!outcome.ok) return outcome
      // The optimistic-concurrency token: the version captured when the edit
      // form OPENED (preferred — exactly what the user based their edit on),
      // else the loaded snapshot's version. Never a fresh reread: a
      // concurrent edit by another member must surface as a stale-write
      // rejection instead of being silently accepted.
      const version = observedVersion ?? state.chores.find((c) => c.id === choreId)?.expectedUpdatedAt
      const result = await runRepositoryMutation(
        () => repository.updateChore(scope, choreId, draft, memberViews, version),
        'Could not update chore. Please try again.',
      )
      if (!result.ok) return result
      if (!await reconcileIfCurrent(scope)) return { ok: false, message: 'Your change was saved, but this view could not refresh to show it. Reload the page to see the current state.' }
      return { ok: true }
    },
    [state, currentScope, repository, memberViews, reconcileIfCurrent],
  )

  const archiveChore = useCallback(
    async (choreId: string): Promise<MutationResult> => {
      const scope = currentScope()
      if (scope === null) return { ok: false, message: 'Your household is not ready yet.' }
      const canManage = role === 'owner' || role === 'admin'
      const outcome = ops.archiveChore({ ...state, canManageChores: canManage }, choreId)
      if (!outcome.ok) return outcome
      const result = await runRepositoryMutation(
        () => repository.archiveChore(scope, choreId, canManage),
        'Could not archive chore. Please try again.',
      )
      if (!result.ok) return result
      if (!await reconcileIfCurrent(scope)) return { ok: false, message: 'Your change was saved, but this view could not refresh to show it. Reload the page to see the current state.' }
      return { ok: true }
    },
    [state, currentScope, repository, role, reconcileIfCurrent],
  )

  const assignOccurrence = useCallback(
    async (choreId: string, assigneeId: string, dueDate: string, expectedAssigneeId?: string | null): Promise<MutationResult> => {
      const scope = currentScope()
      if (scope === null) return { ok: false, message: 'Your household is not ready yet.' }
      const assignmentId = newLocalIds().assignmentId
      const outcome = ops.applyAssignmentToState({ ...state, canManageChores: scope.canManage === true }, choreId, assigneeId, dueDate, assignmentId, expectedAssigneeId)
      if (!outcome.ok) return outcome
      return persistMutation(scope, () => repository.assignOccurrence(scope, choreId, assigneeId, dueDate, memberViews, assignmentId, expectedAssigneeId), 'Could not assign chore. Please try again.')
    },
    [state, currentScope, repository, memberViews, persistMutation],
  )

  // Availability decisions require the shared household context's role:
  // only the owner or an admin may approve/reject (plain members cannot).
  const canDecideAvailability = useCallback(
    (): boolean => role === 'owner' || role === 'admin',
    [role],
  )

  const submitAvailability = useCallback(
    async (draft: ops.AvailabilityDraft): Promise<MutationResult> => {
      const scope = currentScope()
      if (scope === null) return { ok: false, message: 'Your household is not ready yet.' }
      const availabilityId = nextDemoId('avail')
      const outcome = ops.submitAvailability(state, currentUserId, draft, availabilityId)
      if (!outcome.ok) return outcome
      return persistMutation(scope, () => repository.submitAvailability(scope, currentUserId, draft, availabilityId, memberViews), 'Could not submit availability. Please try again.')
    },
    [state, currentUserId, currentScope, repository, memberViews, persistMutation],
  )

  const decideAvailability = useCallback(
    async (availabilityId: string, approved: boolean): Promise<MutationResult> => {
      const scope = currentScope()
      if (scope === null) return { ok: false, message: 'Your household is not ready yet.' }
      if (!canDecideAvailability()) {
        return { ok: false, message: 'Only the household owner or an admin can decide requests.' }
      }
      const outcome = ops.decideAvailability(state, availabilityId, approved)
      if (!outcome.ok) return outcome
      return persistMutation(scope, () => repository.decideAvailability(scope, availabilityId, approved), 'Could not update availability request. Please try again.')
    },
    [state, currentScope, repository, canDecideAvailability, persistMutation],
  )

  const requestExchange = useCallback(
    async (assignmentId: string, targetMemberId: string, targetAssignmentId?: string | null): Promise<MutationResult> => {
      const scope = currentScope()
      if (scope === null) return { ok: false, message: 'Your household is not ready yet.' }
      const exchangeId = nextDemoId('exch')
      const outcome = ops.requestExchange(state, assignmentId, targetMemberId, exchangeId, targetAssignmentId)
      if (!outcome.ok) return outcome
      return persistMutation(scope, () => repository.requestExchange(scope, assignmentId, targetMemberId, exchangeId, targetAssignmentId), 'Could not request chore exchange. Please try again.')
    },
    [state, currentScope, repository, persistMutation],
  )

  const acceptExchange = useCallback(
    async (exchangeId: string): Promise<MutationResult> => {
      const scope = currentScope()
      if (scope === null) return { ok: false, message: 'Your household is not ready yet.' }
      const outcome = ops.acceptExchange(state, exchangeId)
      if (!outcome.ok) return outcome
      // Expiry feedback (E3): accept_chore_exchange returns 'expired' when a
      // captured fact changed — nothing moved and the offer was closed. The
      // user must hear the offer expired, not that acceptance succeeded.
      const result = await runRepositoryMutation(
        () => repository.acceptExchange(scope, exchangeId),
        'Could not accept chore exchange. Please try again.',
      )
      if (!result.ok) return result
      const rpcOutcome = (result as { outcome?: string }).outcome
      const reconciled = await reconcileIfCurrent(scope)
      if (rpcOutcome === 'expired') {
        return reconciled
          ? { ok: false, message: 'This exchange offer expired — a chore changed before it was accepted, so nothing moved.' }
          : { ok: false, message: 'Your change was saved, but this view could not refresh to show it. Reload the page to see the current state.' }
      }
      if (!reconciled) return { ok: false, message: 'Your change was saved, but this view could not refresh to show it. Reload the page to see the current state.' }
      return { ok: true }
    },
    [state, currentScope, repository, reconcileIfCurrent],
  )

  const rejectExchange = useCallback(
    async (exchangeId: string): Promise<MutationResult> => {
      const scope = currentScope()
      if (scope === null) return { ok: false, message: 'Your household is not ready yet.' }
      const outcome = ops.rejectExchange(state, exchangeId)
      if (!outcome.ok) return outcome
      return persistMutation(scope, () => repository.rejectExchange(scope, exchangeId), 'Could not reject chore exchange. Please try again.')
    },
    [state, currentScope, repository, persistMutation],
  )

  const cancelExchange = useCallback(
    async (exchangeId: string): Promise<MutationResult> => {
      const scope = currentScope()
      if (scope === null) return { ok: false, message: 'Your household is not ready yet.' }
      const outcome = ops.cancelExchange(state, exchangeId)
      if (!outcome.ok) return outcome
      return persistMutation(scope, () => repository.cancelExchange(scope, exchangeId), 'Could not cancel chore exchange. Please try again.')
    },
    [state, currentScope, repository, persistMutation],
  )

  const visibleExchanges = useCallback(
    (): ChoreExchange[] => ops.visibleExchanges(state),
    [state],
  )

  const swapCandidates = useCallback(
    (targetMemberId: string): ChoreAssignment[] => ops.swapCandidates(state, targetMemberId),
    [state],
  )

  const withdrawAvailability = useCallback(
    async (availabilityId: string): Promise<MutationResult> => {
      const scope = currentScope()
      if (scope === null) return { ok: false, message: 'Your household is not ready yet.' }
      const outcome = ops.withdrawAvailability(state, availabilityId, currentUserId)
      if (!outcome.ok) return outcome
      return persistMutation(scope, () => repository.withdrawAvailability(scope, availabilityId, currentUserId), 'Could not withdraw availability. Please try again.')
    },
    [state, currentUserId, currentScope, repository, persistMutation],
  )

  const revokeAvailability = useCallback(
    async (availabilityId: string): Promise<MutationResult> => {
      const scope = currentScope()
      if (scope === null) return { ok: false, message: 'Your household is not ready yet.' }
      const outcome = ops.revokeAvailability({ ...state, canManageChores: scope.canManage === true }, availabilityId)
      if (!outcome.ok) return outcome
      return persistMutation(scope, () => repository.revokeAvailability(scope, availabilityId), 'Could not revoke availability. Please try again.')
    },
    [state, currentScope, repository, persistMutation],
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
    async (result: AllocationResult, dueDate: string, expectedAssigneeId?: string | null): Promise<MutationResult> => {
      const scope = currentScope()
      if (scope === null) return { ok: false, message: 'Your household is not ready yet.' }
      const assignmentId = newLocalIds().assignmentId
      const outcome = ops.applyAllocationToState({ ...state, canManageChores: scope.canManage === true }, result, dueDate, assignmentId, expectedAssigneeId)
      if (!outcome.ok) return outcome
      return persistMutation(scope, () => repository.applyAllocation(scope, result, dueDate, memberViews, assignmentId, expectedAssigneeId), 'Could not apply chore assignment. Please try again.')
    },
    [state, currentScope, repository, memberViews, persistMutation],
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
    // --- Integration surface (gate 4 preparation) ---------------------------
    /** Visible repository-load phase for loading/error/retry UI. */
    loadPhase,
    /** Retries a failed repository load for the current scope. */
    retryLoad,
    /** Repository-authoritative totals; undefined while unavailable. */
    authoritativeTotals: totals,
    /**
     * Display names for former members appearing in the authoritative totals
     * but absent from the household (Core RLS hides their profiles, so no
     * name is fabricatable — they are labelled generically).
     */
    formerMemberNames: undefined as Record<string, string> | undefined,
  }
}

/** Today's MYT date for scope construction (pure date helper, no React). */
function opsScopeCurrentDate(): string {
  return todayMYT()
}

/**
 * Ephemeral local ids for optimistic updates (demo id generator, clearly
 * labelled; a server repository mints the authoritative ids and a later
 * stage reconciles them).
 */
function newLocalIds(): { choreId: string; assignmentId: string } {
  return { choreId: nextDemoId('chore'), assignmentId: nextDemoId('asgn') }
}
