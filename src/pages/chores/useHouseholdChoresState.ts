import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '../../auth'
import { useActiveHousehold } from '../../household'
import type { SharedHouseholdMember } from '../../types/database'
import type { AllocationResult, Chore, ChoreAssignment, ChoreExchange, ChoreMemberInput } from '../../types/chores'
import type { ChoreCardData, ChoreHistoryEntry, DemoAvailability, DemoMember } from '../../types/chores-ui'
import type { ChoreDraft, CompleteChoreResult, MutationResult, UseChoresDemoStateReturn } from '../../hooks/useChoresDemoState'
import { createSessionLocalChoresRepository } from '../../chores/sessionLocalChoresRepository'
import type { ChoresMemberView, ChoresScope } from '../../chores/repository-types'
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
 * The repository is currently the SESSION-LOCAL implementation — no approved
 * chores schema exists (00020–00029 reserved), so nothing is persisted; a
 * future Supabase-backed repository replaces createSessionLocal… without
 * touching this adapter, the business operations or the UI.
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
  const repositoryRef = useRef<ReturnType<typeof createSessionLocalChoresRepository> | null>(null)
  if (repositoryRef.current === null) {
    repositoryRef.current = createSessionLocalChoresRepository()
  }
  const repository = repositoryRef.current

  const [state, setState] = useState<AdapterState>(() => ops.emptyChoresState({
    householdId: '',
    currentUserId: '',
    currentDate: '',
  }))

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
      return
    }
    if (scopeKeyRef.current === scopeKey) return
    scopeKeyRef.current = scopeKey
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
    void (async () => {
      const snapshot = await repository.load(scope)
      if (generation.current !== generationAtSwitch) return // superseded scope
      if (localRevision.current !== revisionAtLoad) return // superseded by a local mutation
      setState((prev) => ({ ...prev, ...snapshot }))
    })()
    // scopedMembers intentionally not a dependency: this effect must re-run
    // only on identity/household change; member list refreshes are handled
    // by the separate effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopeKey, currentUserId])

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
  // Every mutation computes the pure outcome first (validation + next state),
  // then commits it optimistically ONLY while the scope is still current, and
  // finally reconciles with the repository (which re-validates the scope
  // server-side-equivalent). A stale mutation is rejected and the React state
  // is NOT updated.

  const currentScope = useCallback((): ChoresScope | null => {
    // Read the REF (not the render-time scopeKey closure): a stale callback
    // captured before a scope change must see the CURRENT scope, so its
    // mutation is rejected instead of writing into a new household's view.
    if (scopeKeyRef.current === null) return null
    const [userId, householdId] = scopeKeyRef.current.split('|')
    return { householdId: householdId!, currentUserId: userId!, currentDate: state.currentDate }
  }, [state.currentDate])

  const commitIfCurrent = useCallback(
    (outcome: { ok: true; next: AdapterState } | { ok: false; message: string }, scope: ChoresScope | null): boolean => {
      if (scope === null || !repository.matchesScope(scope)) return false
      if (!outcome.ok) return false
      localRevision.current += 1 // newer than any in-flight load snapshot
      setState(outcome.next)
      return true
    },
    [repository],
  )

  const completeChore = useCallback(
    (assignmentId: string): CompleteChoreResult => {
      const scope = currentScope()
      if (scope === null) return { ok: false, message: 'Your household is not ready yet.' }
      const outcome = ops.completeChoreInState(state, assignmentId)
      if (!outcome.ok) return outcome
      // Optimistic commit guarded by the current scope...
      if (!commitIfCurrent(outcome, scope)) {
        return { ok: false, message: 'Your household changed — this view is no longer active.' }
      }
      // ...then reconcile with the repository, which re-validates the scope
      // after its await (duplicate completions are rejected there too).
      void repository.completeChore(scope, assignmentId).then((result) => {
        if (!result.ok) {
          // Rejected (stale scope or duplicate): nothing further — the
          // repository is the authority for its own state.
          return
        }
      })
      return { ok: true, awardedPoints: outcome.awardedPoints }
    },
    [state, currentScope, commitIfCurrent, repository],
  )

  const addChore = useCallback(
    (draft: ChoreDraft): MutationResult => {
      const scope = currentScope()
      if (scope === null) return { ok: false, message: 'Your household is not ready yet.' }
      const ids = newLocalIds()
      const outcome = ops.createChore(state, draft, ids)
      if (!outcome.ok) return outcome
      if (!commitIfCurrent(outcome, scope)) {
        return { ok: false, message: 'Your household changed — this view is no longer active.' }
      }
      void repository.createChore(scope, draft, memberViews, ids)
      return { ok: true }
    },
    [state, currentScope, commitIfCurrent, repository, memberViews],
  )

  const editChore = useCallback(
    (choreId: string, draft: ChoreDraft): MutationResult => {
      const scope = currentScope()
      if (scope === null) return { ok: false, message: 'Your household is not ready yet.' }
      const outcome = ops.updateChore(state, choreId, draft)
      if (!outcome.ok) return outcome
      if (!commitIfCurrent(outcome, scope)) {
        return { ok: false, message: 'Your household changed — this view is no longer active.' }
      }
      void repository.updateChore(scope, choreId, draft, memberViews)
      return { ok: true }
    },
    [state, currentScope, commitIfCurrent, repository, memberViews],
  )

  const archiveChore = useCallback(
    (choreId: string): MutationResult => {
      const scope = currentScope()
      if (scope === null) return { ok: false, message: 'Your household is not ready yet.' }
      const outcome = ops.archiveChore(state, choreId)
      if (!outcome.ok) return outcome
      if (!commitIfCurrent(outcome, scope)) {
        return { ok: false, message: 'Your household changed — this view is no longer active.' }
      }
      void repository.archiveChore(scope, choreId)
      return { ok: true }
    },
    [state, currentScope, commitIfCurrent, repository],
  )

  const assignOccurrence = useCallback(
    (choreId: string, assigneeId: string, dueDate: string): MutationResult => {
      const scope = currentScope()
      if (scope === null) return { ok: false, message: 'Your household is not ready yet.' }
      const assignmentId = newLocalIds().assignmentId
      const outcome = ops.applyAssignmentToState(state, choreId, assigneeId, dueDate, assignmentId)
      if (!outcome.ok) return outcome
      if (!commitIfCurrent(outcome, scope)) {
        return { ok: false, message: 'Your household changed — this view is no longer active.' }
      }
      void repository.assignOccurrence(scope, choreId, assigneeId, dueDate, memberViews, assignmentId)
      return { ok: true }
    },
    [state, currentScope, commitIfCurrent, repository, memberViews],
  )

  // Availability decisions require the shared household context's role:
  // only the owner or an admin may approve/reject (plain members cannot).
  const canDecideAvailability = useCallback(
    (): boolean => role === 'owner' || role === 'admin',
    [role],
  )

  const submitAvailability = useCallback(
    (draft: ops.AvailabilityDraft): MutationResult => {
      const scope = currentScope()
      if (scope === null) return { ok: false, message: 'Your household is not ready yet.' }
      const availabilityId = nextDemoId('avail')
      const outcome = ops.submitAvailability(state, currentUserId, draft, availabilityId)
      if (!outcome.ok) return outcome
      if (!commitIfCurrent(outcome, scope)) {
        return { ok: false, message: 'Your household changed — this view is no longer active.' }
      }
      void repository.submitAvailability(scope, currentUserId, draft, availabilityId)
      return { ok: true }
    },
    [state, currentUserId, currentScope, commitIfCurrent, repository],
  )

  const decideAvailability = useCallback(
    (availabilityId: string, approved: boolean): MutationResult => {
      const scope = currentScope()
      if (scope === null) return { ok: false, message: 'Your household is not ready yet.' }
      if (!canDecideAvailability()) {
        return { ok: false, message: 'Only the household owner or an admin can decide requests.' }
      }
      const outcome = ops.decideAvailability(state, availabilityId, approved)
      if (!outcome.ok) return outcome
      if (!commitIfCurrent(outcome, scope)) {
        return { ok: false, message: 'Your household changed — this view is no longer active.' }
      }
      void repository.decideAvailability(scope, availabilityId, approved)
      return { ok: true }
    },
    [state, currentScope, commitIfCurrent, repository, canDecideAvailability],
  )

  const requestExchange = useCallback(
    (assignmentId: string, targetMemberId: string): MutationResult => {
      const scope = currentScope()
      if (scope === null) return { ok: false, message: 'Your household is not ready yet.' }
      const exchangeId = nextDemoId('exch')
      const outcome = ops.requestExchange(state, assignmentId, targetMemberId, exchangeId)
      if (!outcome.ok) return outcome
      if (!commitIfCurrent(outcome, scope)) {
        return { ok: false, message: 'Your household changed — this view is no longer active.' }
      }
      void repository.requestExchange(scope, assignmentId, targetMemberId, exchangeId)
      return { ok: true }
    },
    [state, currentScope, commitIfCurrent, repository],
  )

  const acceptExchange = useCallback(
    (exchangeId: string): MutationResult => {
      const scope = currentScope()
      if (scope === null) return { ok: false, message: 'Your household is not ready yet.' }
      const outcome = ops.acceptExchange(state, exchangeId)
      if (!outcome.ok) return outcome
      if (!commitIfCurrent(outcome, scope)) {
        return { ok: false, message: 'Your household changed — this view is no longer active.' }
      }
      void repository.acceptExchange(scope, exchangeId)
      return { ok: true }
    },
    [state, currentScope, commitIfCurrent, repository],
  )

  const rejectExchange = useCallback(
    (exchangeId: string): MutationResult => {
      const scope = currentScope()
      if (scope === null) return { ok: false, message: 'Your household is not ready yet.' }
      const outcome = ops.rejectExchange(state, exchangeId)
      if (!outcome.ok) return outcome
      if (!commitIfCurrent(outcome, scope)) {
        return { ok: false, message: 'Your household changed — this view is no longer active.' }
      }
      void repository.rejectExchange(scope, exchangeId)
      return { ok: true }
    },
    [state, currentScope, commitIfCurrent, repository],
  )

  const cancelExchange = useCallback(
    (exchangeId: string): MutationResult => {
      const scope = currentScope()
      if (scope === null) return { ok: false, message: 'Your household is not ready yet.' }
      const outcome = ops.cancelExchange(state, exchangeId)
      if (!outcome.ok) return outcome
      if (!commitIfCurrent(outcome, scope)) {
        return { ok: false, message: 'Your household changed — this view is no longer active.' }
      }
      void repository.cancelExchange(scope, exchangeId)
      return { ok: true }
    },
    [state, currentScope, commitIfCurrent, repository],
  )

  const visibleExchanges = useCallback(
    (): ChoreExchange[] => ops.visibleExchanges(state),
    [state],
  )

  const revokeAvailability = useCallback(
    (availabilityId: string): MutationResult => {
      const scope = currentScope()
      if (scope === null) return { ok: false, message: 'Your household is not ready yet.' }
      const outcome = ops.revokeAvailability(state, availabilityId, currentUserId)
      if (!outcome.ok) return outcome
      if (!commitIfCurrent(outcome, scope)) {
        return { ok: false, message: 'Your household changed — this view is no longer active.' }
      }
      void repository.revokeAvailability(scope, availabilityId, currentUserId)
      return { ok: true }
    },
    [state, currentUserId, currentScope, commitIfCurrent, repository],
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
    (result: AllocationResult, dueDate: string): MutationResult => {
      const scope = currentScope()
      if (scope === null) return { ok: false, message: 'Your household is not ready yet.' }
      const assignmentId = newLocalIds().assignmentId
      const outcome = ops.applyAllocationToState(state, result, dueDate, assignmentId)
      if (!outcome.ok) return outcome
      if (!commitIfCurrent(outcome, scope)) {
        return { ok: false, message: 'Your household changed — this view is no longer active.' }
      }
      void repository.applyAllocation(scope, result, dueDate, memberViews, assignmentId)
      return { ok: true }
    },
    [state, currentScope, commitIfCurrent, repository, memberViews],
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
    revokeAvailability,
    canDecideAvailability,
    requestExchange,
    acceptExchange,
    rejectExchange,
    cancelExchange,
    visibleExchanges,
    getChoreById,
    getAssignmentById,
    buildMemberInputs,
    suggestAllocation,
    applyAllocation,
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
