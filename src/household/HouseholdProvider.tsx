import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useAuth } from '../auth/useAuth'
import { HouseholdContext } from './HouseholdContext'
import type { ActiveHousehold, HouseholdContextValue, HouseholdStatus } from './household-context.types'
import { classifyHouseholdError, householdError, isHouseholdServiceError } from './household.errors'
import {
  fetchMyMemberships, fetchHousehold, fetchHouseholdMembers,
  readPreferredHouseholdId, writePreferredHouseholdId, clearPreferredHouseholdId,
} from './household.service'
import type { HouseholdRefreshResult, MembershipWithHousehold } from './household.types'
import type { SharedHouseholdMember } from '../types/database'

interface HouseholdData {
  ownerId: string | null
  memberships: MembershipWithHousehold[]
  activeHousehold: ActiveHousehold | null
  members: SharedHouseholdMember[] | null
  status: HouseholdStatus
  error: ReturnType<typeof householdError> | null
}
interface HouseholdState extends HouseholdData { scopeGeneration: number; identityEpoch: number }

function emptyState(ownerId: string | null, status: HouseholdStatus): HouseholdData {
  return { ownerId, status, memberships: [], activeHousehold: null, members: null, error: null }
}

const superseded = (): HouseholdRefreshResult => ({ ok: false, reason: 'superseded' })

/** Identity-owned state; only the newest request may publish. */
export function HouseholdProvider({ children }: { children: ReactNode }) {
  const { currentUser, authLoading } = useAuth()
  const userId = currentUser?.id ?? null
  // React-owned identity epoch masks obsolete publications during render,
  // including A -> B -> A before layout's deferred clearing can publish.
  const [renderOwner, setRenderOwner] = useState({ userId, authLoading, epoch: 0 })
  const identityChanged = renderOwner.userId !== userId || renderOwner.authLoading !== authLoading
  if (identityChanged) setRenderOwner({ userId, authLoading, epoch: renderOwner.epoch + 1 })
  const ownerEpoch = renderOwner.epoch
  const [state, setState] = useState<HouseholdState>(() => ({ ...emptyState(null, 'auth-loading'), scopeGeneration: 0, identityEpoch: 0 }))
  const stateRef = useRef(state)
  const identity = useRef<string | null>(null)
  const authReady = useRef(false)
  const revision = useRef(0)
  const mounted = useRef(false)
  const identityEpoch = useRef(0)
  const scopeRevision = useRef(0)
  const selectionRevision = useRef(0)
  const validated = useRef<{ signature: string; data: HouseholdData } | null>(null)

  const publish = useCallback((next: HouseholdData) => {
    const owned = { ...next, scopeGeneration: scopeRevision.current, identityEpoch: identityEpoch.current }
    stateRef.current = owned
    setState(owned)
  }, [])

  const isCurrent = useCallback((uid: string, request: number) => (
    mounted.current && authReady.current && identity.current === uid && revision.current === request
  ), [])

  const fail = useCallback((uid: string, request: number, cause: unknown): HouseholdRefreshResult => {
    if (!isCurrent(uid, request)) return superseded()
    const error = isHouseholdServiceError(cause) ? cause : classifyHouseholdError(cause)
    scopeRevision.current += 1
    validated.current = null
    publish({ ...emptyState(uid, error.code === 'NOT_AUTHORISED' ? 'invalidated' : 'error'), error })
    return { ok: false, reason: 'failed', error }
  }, [isCurrent, publish])

  const activate = useCallback(async (
    uid: string, request: number, householdId: string, memberships: MembershipWithHousehold[],
  ): Promise<HouseholdRefreshResult> => {
    try {
      const [household, members] = await Promise.all([
        fetchHousehold(householdId), fetchHouseholdMembers(householdId),
      ])
      if (!isCurrent(uid, request)) return superseded()
      if (!memberships.some(m => m.householdId === householdId && m.userId === uid)
        || !members.some(m => m.userId === uid && m.householdId === householdId)) {
        return fail(uid, request, householdError('NOT_AUTHORISED'))
      }
      // Reconcile roles against the fresh list after membership changes.
      const freshMemberships = memberships.map(m => {
        const fresh = members.find(member => member.membershipId === m.membershipId)
        return fresh ? { ...m, role: fresh.role } : m
      })
      const signature = JSON.stringify([householdId, members.map(m => [m.membershipId, m.userId, m.role]).sort()])
      if (validated.current?.signature !== signature) scopeRevision.current += 1
      const next: HouseholdData = { ownerId: uid, memberships: freshMemberships, activeHousehold: household,
        members, status: 'ready', error: null }
      validated.current = { signature, data: next }
      publish(next)
      writePreferredHouseholdId(uid, householdId)
      return { ok: true }
    } catch (cause) {
      return fail(uid, request, cause)
    }
  }, [fail, isCurrent, publish])

  const selectFresh = useCallback(async (
    uid: string, request: number, memberships: MembershipWithHousehold[], preferredId?: string,
  ): Promise<HouseholdRefreshResult> => {
      if (!isCurrent(uid, request)) return superseded()
      if (memberships.some(m => m.userId !== uid)) return fail(uid, request, householdError('NOT_AUTHORISED'))
      if (memberships.length === 0) {
        scopeRevision.current += 1
        validated.current = null
        publish(emptyState(uid, 'empty'))
        clearPreferredHouseholdId(uid)
        return { ok: true }
      }
      const preferred = preferredId ?? readPreferredHouseholdId(uid)
      const selected = memberships.some(m => m.householdId === preferred)
        ? preferred! : memberships.map(m => m.householdId).sort()[0]!
      return activate(uid, request, selected, memberships)
  }, [activate, fail, isCurrent, publish])

  const load = useCallback(async (
    uid: string, request: number, preferredId?: string,
  ): Promise<HouseholdRefreshResult> => {
    try {
      return await selectFresh(uid, request, await fetchMyMemberships(uid), preferredId)
    } catch (cause) {
      return fail(uid, request, cause)
    }
  }, [selectFresh, fail])

  useLayoutEffect(() => {
    mounted.current = true
    const previous = identity.current
    const epoch = ownerEpoch
    identityEpoch.current = epoch
    scopeRevision.current += 1
    selectionRevision.current += 1
    validated.current = null
    identity.current = userId
    authReady.current = !authLoading
    const request = ++revision.current
    if (previous && previous !== userId && !userId) clearPreferredHouseholdId(previous)
    // Render masking hides old identity immediately; refs invalidate requests
    // in layout. Publish asynchronously without a set-state-in-effect exemption.
    void Promise.resolve().then(() => {
      if (!mounted.current || identityEpoch.current !== epoch || revision.current !== request) return
      publish(emptyState(userId, authLoading ? 'auth-loading' : userId ? 'loading' : 'unauthenticated'))
      if (userId && !authLoading) void load(userId, request)
    })
    return () => {
      mounted.current = false
      revision.current += 1
    }
  }, [userId, authLoading, ownerEpoch, load, publish])

  const switchHousehold = useCallback(async (householdId: string): Promise<boolean> => {
    const uid = userId
    if (!uid || identity.current !== uid || identityEpoch.current !== ownerEpoch
      || stateRef.current.identityEpoch !== ownerEpoch || !authReady.current || !mounted.current) return false
    const previous = stateRef.current
    const request = ++revision.current
    scopeRevision.current += 1
    selectionRevision.current += 1
    // Even a current-household selection cancels older discovery/activation.
    if (previous.status === 'ready' && previous.activeHousehold?.id === householdId) {
      publish(previous)
      return true
    }
    // Discovery and known switches share the same revision. Unknown targets
    // are validated before clearing the old view; an unauthorized id is
    // never exposed. Once activation begins, failure clears active scope.
    const known = (validated.current?.data.memberships ?? previous.memberships).some(m => m.householdId === householdId)
    if (known) publish(emptyState(uid, 'household-loading'))
    else publish(previous)
    try {
      const memberships = await fetchMyMemberships(uid)
      if (!isCurrent(uid, request)) return false
      if (!memberships.some(m => m.householdId === householdId)) {
        if (known || (previous.activeHousehold && !memberships.some(m => m.householdId === previous.activeHousehold!.id))) {
          fail(uid, request, householdError('NOT_AUTHORISED'))
        } else {
          // Latest rejected discovery must still settle an interrupted load.
          // Revalidate recovery from fresh rows; never restore a cached snapshot.
          const preferred = previous.activeHousehold?.id ?? validated.current?.data.activeHousehold?.id
          publish(emptyState(uid, 'household-loading'))
          await selectFresh(uid, request, memberships, preferred)
        }
        return false
      }
      publish(emptyState(uid, 'household-loading'))
      return (await activate(uid, request, householdId, memberships)).ok
    } catch (cause) {
      fail(uid, request, cause)
      return false
    }
  }, [userId, ownerEpoch, activate, selectFresh, fail, isCurrent, publish])

  const refreshMemberships = useCallback(async (): Promise<HouseholdRefreshResult> => {
    const uid = userId
    if (!uid || identity.current !== uid || identityEpoch.current !== ownerEpoch
      || stateRef.current.identityEpoch !== ownerEpoch || scopeRevision.current !== state.scopeGeneration
      || !authReady.current || !mounted.current) return superseded()
    const preferred = stateRef.current.activeHousehold?.id ?? readPreferredHouseholdId(uid) ?? undefined
    const request = ++revision.current
    publish(emptyState(uid, 'loading'))
    return load(uid, request, preferred)
  }, [userId, ownerEpoch, state.scopeGeneration, load, publish])

  const captureScope = useCallback((householdId?: string) => {
    const uid = userId
    const selection = selectionRevision.current
    const scope = scopeRevision.current
    const validAtCapture = mounted.current && authReady.current && identity.current === uid
      && identityEpoch.current === ownerEpoch && stateRef.current.identityEpoch === ownerEpoch && uid !== null
      && (householdId === undefined || (stateRef.current.status === 'ready'
        && stateRef.current.activeHousehold?.id === householdId))
    return (activeHouseholdId?: string): boolean => {
      if (!validAtCapture || !mounted.current || !authReady.current || identity.current !== uid
        || identityEpoch.current !== ownerEpoch || selectionRevision.current !== selection) return false
      const current = stateRef.current
      if (current.identityEpoch !== ownerEpoch) return false
      if (householdId !== undefined && (scopeRevision.current !== scope || current.status !== 'ready'
        || current.activeHousehold?.id !== householdId)) return false
      return activeHouseholdId === undefined || (current.status === 'ready' && current.activeHousehold?.id === activeHouseholdId)
    }
  }, [userId, ownerEpoch])

  // Revalidate own membership/role too, using one shared request lifecycle.
  const refreshMembers: () => Promise<HouseholdRefreshResult> = refreshMemberships

  const ownsState = !identityChanged && state.identityEpoch === ownerEpoch
    && state.ownerId === userId && !authLoading && userId !== null
  const status: HouseholdStatus = authLoading ? 'auth-loading'
    : !userId ? 'unauthenticated' : ownsState ? state.status : 'loading'
  const ready = ownsState && status === 'ready'
  const activeHousehold = ready ? state.activeHousehold : null
  const memberships = ready ? state.memberships : []
  const currentMembership = memberships.find(m => m.householdId === activeHousehold?.id) ?? null

  const value: HouseholdContextValue = {
    memberships, activeHousehold, activeHouseholdId: activeHousehold?.id ?? null,
    currentMembership, members: ready ? state.members : null,
    role: ready ? state.members?.find(m => m.userId === userId)?.role ?? null : null,
    status, loading: status === 'auth-loading' || status === 'loading' || status === 'household-loading',
    error: ownsState ? state.error : null,
    scopeGeneration: state.scopeGeneration, captureScope,
    switchHousehold, refreshMemberships, refreshMembers,
  }
  return <HouseholdContext.Provider value={value}>{children}</HouseholdContext.Provider>
}
