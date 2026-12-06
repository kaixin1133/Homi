import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { AuthError, AuthContextUser, AuthContextValue, SignInInput, SignUpInput, SignUpResult, SignInResult } from './auth.types'
import { AuthContext } from './AuthContext'
import { classifyAuthError, fetchPublicProfile, inspectAuthSession, signInWithPassword, signOutEverywhere, signUpWithPassword, supersededAuthError } from './auth.service'
import { getSupabase, isSupabaseConfigured } from '../services/supabase'
import type { PublicProfile } from '../types/database'
import type { User } from '@supabase/supabase-js'

function toContextUser(user: User): AuthContextUser {
  return {
    id: user.id,
    email: user.email ?? null,
    emailConfirmed: Boolean(user.email_confirmed_at ?? user.confirmed_at ?? (user as { confirmed_sent_at?: string }).confirmed_sent_at),
  }
}

/**
 * Single shared auth provider. Bootstrap: getSession() restores a persisted
 * session (if any), then getUser() verifies the identity server-side before
 * any profile fetch. A single onAuthStateChange subscription keeps state in
 * sync afterwards; profile loads are generation-guarded so a late response
 * for a previous identity can never populate the next one.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [currentUser, setCurrentUser] = useState<AuthContextUser | null>(null)
  const [profile, setProfile] = useState<PublicProfile | null>(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [error, setError] = useState<AuthError | null>(null)
  const [profileLoading, setProfileLoading] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const configMissing = !isSupabaseConfigured

  // Monotonic identity generation: bumped on every identity change so stale
  // profile responses and late async callbacks are discarded.
  const identityGeneration = useRef(0)
  // Identity currently reflected in state; compared in the subscription
  // handler without waiting for React state updates.
  const lastSeenUserId = useRef<string | null>(null)
  // Guards the bootstrap race: the first auth event must not fight the
  // initial getSession/getUser sequence.
  const lifecycleRevision = useRef(0)
  const mounted = useRef(false)
  const profileRevision = useRef(0)
  const actionRevision = useRef(0)
  const mutationIntent = useRef(0)
  const logoutAuthority = useRef(0)
  const mutationQueue = useRef<Promise<void>>(Promise.resolve())
  const activeMutation = useRef<{ intent: number; kind: 'login' | 'logout' } | null>(null)
  const pendingLogout = useRef<{ intent: number; promise: Promise<void> } | null>(null)
  const renderIdentityGeneration = identityGeneration.current

  // SDK auth mutations are ordered, not just their React callbacks. Otherwise
  // a late sign-in/sign-out can change SDK storage after a newer user action.
  const enqueue = useCallback(<T,>(work: () => Promise<T>): Promise<T> => {
    const task = mutationQueue.current.then(work, work)
    mutationQueue.current = task.then(() => undefined, () => undefined)
    return task
  }, [])

  const loadProfile = useCallback(async (userId: string, generation: number): Promise<void> => {
    // Reject retained callbacks before they can start work for an old identity,
    // including an A -> B -> A transition with the same user id again.
    if (!mounted.current || lastSeenUserId.current !== userId || identityGeneration.current !== generation) return
    const request = ++profileRevision.current
    const isCurrent = () => mounted.current && lastSeenUserId.current === userId
      && identityGeneration.current === generation && profileRevision.current === request
    setProfileLoading(true)
    try {
      const nextProfile = await fetchPublicProfile(userId)
      if (!isCurrent()) return
      setProfile(nextProfile?.id === userId ? nextProfile : null)
    } catch {
      if (!isCurrent()) return
      // Missing/unreadable profile is not fatal; the shell still renders.
      setProfile(null)
    } finally {
      if (isCurrent()) setProfileLoading(false)
    }
  }, [])

  const resetUserState = useCallback((): void => {
    identityGeneration.current += 1
    profileRevision.current += 1
    lastSeenUserId.current = null
    setCurrentUser(null)
    setProfile(null)
    setProfileLoading(false)
  }, [])

  // Bootstrap + single subscription. StrictMode double-mounts: the effect
  // cleanup tears the subscription down, and the second mount re-runs it.
  useEffect(() => {
    mounted.current = true
    const supabase = getSupabase()
    if (!supabase) {
      // Defer the state transition out of the synchronous effect body.
      const unconfigured = setTimeout(() => setAuthLoading(false), 0)
      return () => {
        mounted.current = false
        actionRevision.current += 1
        clearTimeout(unconfigured)
      }
    }

    let disposed = false
    const revision = ++lifecycleRevision.current
    const isCurrent = () => !disposed && lifecycleRevision.current === revision
    void (async () => {
      try {
        // 1. Restore any persisted session, then verify identity server-side.
        const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
        if (!isCurrent()) return
        if (sessionError) throw sessionError
        let user: User | null = sessionData.session?.user ?? null
        if (user) {
          const { data: userData, error: userError } = await supabase.auth.getUser()
          if (!isCurrent()) return
          if (userError) throw userError
          user = userData.user
        }
        if (!isCurrent()) return
        if (user) {
          identityGeneration.current += 1
          lastSeenUserId.current = user.id
          setCurrentUser(toContextUser(user))
          void loadProfile(user.id, identityGeneration.current)
        } else {
          resetUserState()
        }
      } catch (cause) {
        if (!isCurrent()) return
        resetUserState()
        setError(classifyAuthError(cause))
      } finally {
        if (isCurrent()) setAuthLoading(false)
      }
    })()

    // 2. Single managed subscription for subsequent auth events.
    const { data: subscription } = supabase.auth.onAuthStateChange((event, session) => {
      if (disposed) return
      // INITIAL_SESSION is only a cached snapshot. The explicit bootstrap
      // verifies it; it must never undo a newer sign-in or sign-out event.
      if (event === 'INITIAL_SESSION') return
      // An older provider-managed login may finish after logout was requested.
      // The queued logout will remove that SDK session; never expose it here.
      if (event !== 'SIGNED_OUT' && activeMutation.current?.kind === 'login'
        && activeMutation.current.intent !== mutationIntent.current) {
        if (event === 'SIGNED_IN' || event === 'PASSWORD_RECOVERY'
          || lastSeenUserId.current !== (session?.user?.id ?? null)) {
          lifecycleRevision.current += 1
          logoutAuthority.current += 1
          resetUserState()
          setAuthLoading(false)
        }
        return
      }
      // Keep the visible user in sync; no blocking client calls in here.
      switch (event) {
        case 'SIGNED_OUT':
          logoutAuthority.current += 1
          actionRevision.current += 1
          lifecycleRevision.current += 1
          resetUserState()
          setAuthLoading(false)
          break
        case 'SIGNED_IN':
        case 'USER_UPDATED':
        case 'TOKEN_REFRESHED':
        case 'PASSWORD_RECOVERY':
        {
          actionRevision.current += 1
          lifecycleRevision.current += 1
          setAuthLoading(false)
          setError(null)
          const nextUser = session?.user ?? null
          if (event === 'SIGNED_IN' || event === 'PASSWORD_RECOVERY'
            || lastSeenUserId.current !== (nextUser?.id ?? null)) logoutAuthority.current += 1
          if (!nextUser) {
            resetUserState()
            break
          }
          // Compare against the identity tracked by the subscription handler
          // itself (not state), so a change always bumps the generation
          // synchronously before any new profile fetch starts.
          if (lastSeenUserId.current !== (nextUser?.id ?? null)) {
            lastSeenUserId.current = nextUser?.id ?? null
            identityGeneration.current += 1
            profileRevision.current += 1
            setProfile(null)
            setCurrentUser(nextUser ? toContextUser(nextUser) : null)
            void loadProfile(nextUser.id, identityGeneration.current)
          } else if (nextUser) {
            // Same identity (token refresh / user update): keep profile.
            setCurrentUser(toContextUser(nextUser))
          }
          break
        }
        default:
          break
      }
    })

    return () => {
      disposed = true
      mounted.current = false
      profileRevision.current += 1
      actionRevision.current += 1
      lifecycleRevision.current += 1
      identityGeneration.current += 1
      subscription.subscription.unsubscribe()
    }
  }, [loadProfile, resetUserState])

  const signUp = useCallback(async (input: SignUpInput): Promise<SignUpResult> => {
    const intent = ++mutationIntent.current
    const action = ++actionRevision.current
    const revision = lifecycleRevision.current
    if (mounted.current) setError(null)
    const result = await enqueue(async () => {
      if (!mounted.current || intent !== mutationIntent.current) return { ok: false, error: supersededAuthError() }
      activeMutation.current = { intent, kind: 'login' }
      try { return await signUpWithPassword(input) }
      catch (cause) { return { ok: false, error: classifyAuthError(cause) } }
      finally { activeMutation.current = null }
    })
    if (!mounted.current || intent !== mutationIntent.current) return { ok: false, error: supersededAuthError() }
    if (mounted.current && actionRevision.current === action && lifecycleRevision.current === revision
      && !result.ok && result.error) setError(result.error)
    return result
  }, [enqueue])

  const signIn = useCallback(async (input: SignInInput): Promise<SignInResult> => {
    const intent = ++mutationIntent.current
    const action = ++actionRevision.current
    const revision = lifecycleRevision.current
    if (mounted.current) setError(null)
    const result = await enqueue(async () => {
      if (!mounted.current || intent !== mutationIntent.current) return { ok: false, error: supersededAuthError() }
      activeMutation.current = { intent, kind: 'login' }
      try { return await signInWithPassword(input) }
      catch (cause) { return { ok: false, error: classifyAuthError(cause) } }
      finally { activeMutation.current = null }
    })
    if (!mounted.current || intent !== mutationIntent.current) return { ok: false, error: supersededAuthError() }
    if (mounted.current && actionRevision.current === action && lifecycleRevision.current === revision
      && !result.ok && result.error) setError(result.error)
    return result
  }, [enqueue])

  const signOut = useCallback((): Promise<void> => {
    if (pendingLogout.current?.intent === mutationIntent.current) return pendingLogout.current.promise
    if (!mounted.current || identityGeneration.current !== renderIdentityGeneration
      || lastSeenUserId.current !== (currentUser?.id ?? null)) return Promise.reject(supersededAuthError())
    const intent = ++mutationIntent.current
    actionRevision.current += 1
    lifecycleRevision.current += 1 // invalidate any pending bootstrap immediately
    setError(null)
    setSigningOut(true)
    const operation = enqueue(async () => {
      const ownsIntent = () => mounted.current && intent === mutationIntent.current
      if (!ownsIntent()) throw supersededAuthError()
      lifecycleRevision.current += 1
      const authority = logoutAuthority.current
      activeMutation.current = { intent, kind: 'logout' }
      try {
        try {
          await signOutEverywhere()
        } catch (cause) {
          // A newer authenticated event owns the state; do not reconcile an
          // old logout over it. SIGNED_OUT itself is safe to reconcile.
          if (!mounted.current || (logoutAuthority.current !== authority && lastSeenUserId.current !== null)) {
            throw supersededAuthError()
          }
          const inspectionAuthority = logoutAuthority.current
          const inspection = await inspectAuthSession()
          if (!mounted.current) throw supersededAuthError()
          let failure = classifyAuthError(cause)
          if (logoutAuthority.current !== inspectionAuthority) {
            // An authoritative sign-out during inspection must not be undone
            // by its stale verified-user response. Still report this SDK failure.
            if (lastSeenUserId.current !== null || !ownsIntent()) throw supersededAuthError()
            setAuthLoading(false)
            setError(failure)
            throw failure
          }
          if (inspection.state === 'authenticated') {
            if (lastSeenUserId.current !== inspection.user.id) {
              resetUserState()
              lastSeenUserId.current = inspection.user.id
              setCurrentUser(toContextUser(inspection.user))
              void loadProfile(inspection.user.id, identityGeneration.current)
            }
          } else {
            // No confirmed identity means no household scope may be exposed.
            // Unknown is not reported as logout success and does not delete SDK storage.
            resetUserState()
            if (inspection.state === 'unconfirmed') failure = inspection.error
          }
          setAuthLoading(false)
          if (!ownsIntent()) throw supersededAuthError()
          setError(failure)
          throw failure
        }
        if (!mounted.current || (logoutAuthority.current !== authority && lastSeenUserId.current !== null)) {
          throw supersededAuthError()
        }
        resetUserState()
        setAuthLoading(false)
        // Clear a confirmed absent SDK session even if a newer login is queued
        // and SIGNED_OUT was omitted, but never let this old caller navigate.
        if (!ownsIntent()) throw supersededAuthError()
      } finally {
        activeMutation.current = null
      }
    })
    const settled = operation.finally(() => {
      if (pendingLogout.current?.promise === settled) {
        pendingLogout.current = null
        if (mounted.current) setSigningOut(false)
      }
    })
    pendingLogout.current = { intent, promise: settled }
    return settled
  }, [currentUser, renderIdentityGeneration, enqueue, loadProfile, resetUserState])

  const refreshProfile = useCallback(async (): Promise<void> => {
    const userId = currentUser?.id
    if (!userId) return
    await loadProfile(userId, renderIdentityGeneration)
  }, [currentUser, loadProfile, renderIdentityGeneration])

  const value: AuthContextValue = {
    currentUser,
    profile,
    authLoading: authLoading || profileLoading,
    error,
    configMissing,
    signingOut,
    signUp,
    signIn,
    signOut,
    refreshProfile,
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
