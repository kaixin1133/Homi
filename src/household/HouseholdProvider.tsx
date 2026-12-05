import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useAuth } from '../auth/useAuth'
import { HouseholdContext } from './HouseholdContext'
import type { ActiveHousehold, HouseholdContextValue, HouseholdStatus } from './household-context.types'
import { householdError, isHouseholdServiceError } from './household.errors'
import {
  fetchMyMemberships,
  fetchHousehold,
  fetchHouseholdMembers,
  readPreferredHouseholdId,
  writePreferredHouseholdId,
  clearPreferredHouseholdId,
} from './household.service'
import type { MembershipWithHousehold } from './household.types'
import type { SharedHouseholdMember } from '../types/database'

/**
 * Single authoritative household context. Mounted below AuthProvider.
 *
 * State model: see HouseholdStatus in household-context.types.ts.
 *
 * Isolation: a monotonic generation token guards every async result. The
 * generation is bumped on identity change, household switch, sign-out and
 * refresh — a late response for a previous identity or household can never
 * populate the current state. The active household id is React state (not a
 * ref read during render); the ref mirrors it purely for async guards.
 *
 * Active-household selection order:
 *   1. A still-valid explicitly selected household (switch or refresh).
 *   2. The stored preferred household UUID for this user (untrusted hint,
 *      revalidated against fresh memberships).
 *   3. Deterministic fallback: the membership with the smallest household id
 *      (stable across loads; documented rule, not a guess about content).
 */
export function HouseholdProvider({ children }: { children: ReactNode }) {
  const { currentUser, authLoading } = useAuth()
  const userId = currentUser?.id ?? null

  const [memberships, setMemberships] = useState<MembershipWithHousehold[]>([])
  const [activeHousehold, setActiveHousehold] = useState<ActiveHousehold | null>(null)
  const [activeHouseholdId, setActiveHouseholdId] = useState<string | null>(null)
  const [members, setMembers] = useState<SharedHouseholdMember[] | null>(null)
  const [status, setStatus] = useState<HouseholdStatus>('auth-loading')
  const [error, setError] = useState<ReturnType<typeof householdError> | null>(null)

  // Bumped whenever identity or active household changes; guards async results.
  const generation = useRef(0)
  // Mirror of activeHouseholdId for async guards (never read during render).
  const activeIdRef = useRef<string | null>(null)
  // The last identity this provider loaded for.
  const loadedForUser = useRef<string | null>(null)

  /** Clears ALL household state (isolation on reset points). */
  const resetHouseholdState = useCallback((): void => {
    generation.current += 1
    activeIdRef.current = null
    setMemberships([])
    setActiveHousehold(null)
    setActiveHouseholdId(null)
    setMembers(null)
    setError(null)
  }, [])

  const setErrorState = useCallback((cause?: unknown): void => {
    generation.current += 1
    activeIdRef.current = null
    setActiveHousehold(null)
    setActiveHouseholdId(null)
    setMembers(null)
    setStatus('error')
    setError(cause && isHouseholdServiceError(cause) ? cause : householdError('QUERY_FAILED'))
  }, [])

  /**
   * Loads and activates a household: details + member list. Generation-
   * guarded; resolves false on failure. Only called with a household id
   * already validated against fresh memberships.
   */
  const activateHousehold = useCallback(async (householdId: string, myMemberships: MembershipWithHousehold[]): Promise<boolean> => {
    const gen = generation.current
    activeIdRef.current = householdId
    setStatus((prev) => (prev === 'ready' || prev === 'household-loading' ? 'household-loading' : prev))
    try {
      const [household, memberList] = await Promise.all([
        fetchHousehold(householdId),
        fetchHouseholdMembers(householdId),
      ])
      if (generation.current !== gen) return false // superseded
      // Membership consistency check: the caller's membership must still be
      // in BOTH the membership snapshot AND the FRESH member list just
      // loaded. A membership revoked between reads yields no rows for the
      // caller (RLS) — that must not produce a contradictory ready state
      // (e.g. ready with an empty member list and null role).
      const currentMembership = myMemberships.find((m) => m.householdId === householdId) ?? null
      const ownRowInFreshList = memberList.some((m) => m.userId === userId)
      if (!currentMembership || !ownRowInFreshList) {
        // Inconsistent: membership vanished between reads. Fail safely —
        // never restore previously validated household data after access loss.
        setStatus('invalidated')
        setError(householdError('NOT_AUTHORISED'))
        return false
      }
      setActiveHousehold({ id: household.id, name: household.name })
      setActiveHouseholdId(householdId)
      setMembers(memberList)
      setMemberships(myMemberships)
      setStatus('ready')
      setError(null)
      writePreferredHouseholdId(currentMembership.userId, householdId)
      return true
    } catch (cause) {
      if (generation.current !== gen) return false // superseded
      setErrorState(cause)
      return false
    }
  }, [userId, setErrorState])

  /**
   * Full load cycle for a user: memberships -> selection -> activation.
   * Generation-guarded end-to-end.
   */
  const loadForUser = useCallback(async (uid: string, requestedHouseholdId?: string): Promise<void> => {
    const gen = generation.current
    setStatus('loading')
    setError(null)
    try {
      const rows = await fetchMyMemberships(uid)
      if (generation.current !== gen) return
      if (rows.length === 0) {
        resetHouseholdState()
        setStatus('empty')
        return
      }
      // Selection: explicit -> stored preference -> deterministic fallback.
      let selected: string | null = null
      if (requestedHouseholdId && rows.some((m) => m.householdId === requestedHouseholdId)) {
        selected = requestedHouseholdId
      }
      if (!selected) {
        const preferred = readPreferredHouseholdId(uid)
        if (preferred && rows.some((m) => m.householdId === preferred)) {
          selected = preferred
        }
      }
      if (!selected) {
        // Deterministic fallback: smallest household id (stable order).
        selected = rows.map((m) => m.householdId).sort()[0]!
      }
      await activateHousehold(selected, rows)
    } catch (cause) {
      if (generation.current !== gen) return
      setErrorState(cause)
    }
  }, [activateHousehold, setErrorState, resetHouseholdState])

  // ---- Identity lifecycle -------------------------------------------------
  useEffect(() => {
    if (authLoading) return
    if (!userId) {
      // Unauthenticated: clear immediately — a previous user's household
      // data must not survive even a transient render. The synchronous
      // invalidation is the security-critical path; deferring it would
      // render another user's data. The lint rule flags the synchronous
      // setState, but here correctness requires it.
      const previous = loadedForUser.current
      loadedForUser.current = null
      if (previous) clearPreferredHouseholdId(previous)
      // eslint-disable-next-line react-hooks/set-state-in-effect -- synchronous reset is required for identity/household state isolation (see comment above)
      resetHouseholdState()
      setStatus('unauthenticated')
      return
    }
    if (loadedForUser.current === userId) return
    loadedForUser.current = userId
    resetHouseholdState() // identity change: immediate invalidation
    void loadForUser(userId)
  }, [userId, authLoading, resetHouseholdState, loadForUser])

  // ---- Public actions ------------------------------------------------------
  const switchHousehold = useCallback(async (householdId: string): Promise<boolean> => {
    if (!userId || loadedForUser.current !== userId) return false
    const gen = generation.current
    // Validate against CURRENT known memberships first (cheap UI guidance);
    // the database revalidates via RLS on the subsequent loads.
    const known = memberships.some((m) => m.householdId === householdId)
    if (!known) {
      // Unknown to current state: refresh memberships and re-check before
      // rejecting — a newly joined household may not be loaded yet.
      try {
        const rows = await fetchMyMemberships(userId)
        if (generation.current !== gen) return false
        if (!rows.some((m) => m.householdId === householdId)) return false
        // New membership discovered: activate through the normal path.
        return activateHousehold(householdId, rows)
      } catch {
        return false
      }
    }
    if (activeIdRef.current === householdId && status === 'ready') return true
    // Invalidate the previous household before loading the new one — no
    // stale member list can render during the switch.
    generation.current += 1
    setActiveHousehold(null)
    setActiveHouseholdId(null)
    setMembers(null)
    setStatus('household-loading')
    setError(null)
    return activateHousehold(householdId, memberships)
  }, [userId, memberships, status, activateHousehold])

  const refreshMemberships = useCallback(async (): Promise<void> => {
    if (!userId || loadedForUser.current !== userId) return
    const gen = generation.current
    setStatus((prev) => (prev === 'ready' ? 'invalidated' : prev))
    try {
      const rows = await fetchMyMemberships(userId)
      if (generation.current !== gen) return
      if (rows.length === 0) {
        resetHouseholdState()
        setStatus('empty')
        return
      }
      const previous = activeIdRef.current
      if (previous && rows.some((m) => m.householdId === previous)) {
        await activateHousehold(previous, rows)
      } else {
        // Previously active household lost: full reselection.
        resetHouseholdState()
        void loadForUser(userId)
      }
    } catch (cause) {
      if (generation.current !== gen) return
      setErrorState(cause)
    }
  }, [userId, activateHousehold, setErrorState, resetHouseholdState, loadForUser])

  const refreshMembers = useCallback(async (): Promise<void> => {
    const hid = activeIdRef.current
    if (!userId || !hid || loadedForUser.current !== userId) return
    const gen = generation.current
    try {
      const memberList = await fetchHouseholdMembers(hid)
      if (generation.current !== gen) return
      // The current user's membership must still appear; losing it means
      // access was revoked.
      if (!memberList.some((m) => m.userId === userId)) {
        setStatus('invalidated')
        setError(householdError('NOT_AUTHORISED'))
        void refreshMemberships()
        return
      }
      setMembers(memberList)
    } catch (cause) {
      if (generation.current !== gen) return
      setErrorState(cause)
    }
  }, [userId, setErrorState, refreshMemberships])

  const ready = status === 'ready'
  const currentMembership = ready ? memberships.find((m) => m.householdId === activeHouseholdId) ?? null : null

  const value: HouseholdContextValue = {
    memberships,
    activeHousehold,
    activeHouseholdId: ready ? activeHouseholdId : null,
    currentMembership,
    members: ready ? members : null,
    role: ready ? members?.find((m) => m.userId === userId)?.role ?? null : null,
    status,
    loading: status === 'auth-loading' || status === 'loading' || status === 'household-loading',
    error,
    switchHousehold,
    refreshMemberships,
    refreshMembers,
  }

  return <HouseholdContext.Provider value={value}>{children}</HouseholdContext.Provider>
}
