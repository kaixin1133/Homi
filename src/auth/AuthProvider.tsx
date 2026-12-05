import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { AuthError, AuthContextUser, AuthContextValue, SignInInput, SignUpInput, SignUpResult, SignInResult } from './auth.types'
import { AuthContext } from './AuthContext'
import { fetchPublicProfile, signInWithPassword, signOutEverywhere, signUpWithPassword } from './auth.service'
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
  const configMissing = !isSupabaseConfigured

  // Monotonic identity generation: bumped on every identity change so stale
  // profile responses and late async callbacks are discarded.
  const identityGeneration = useRef(0)
  // Identity currently reflected in state; compared in the subscription
  // handler without waiting for React state updates.
  const lastSeenUserId = useRef<string | null>(null)
  // Guards the bootstrap race: the first auth event must not fight the
  // initial getSession/getUser sequence.
  const bootstrapped = useRef(false)

  const loadProfile = useCallback(async (userId: string): Promise<void> => {
    const generation = identityGeneration.current
    setProfileLoading(true)
    try {
      const nextProfile = await fetchPublicProfile(userId)
      if (identityGeneration.current !== generation) return // identity changed mid-flight
      setProfile(nextProfile)
    } catch {
      if (identityGeneration.current !== generation) return
      // Missing/unreadable profile is not fatal; the shell still renders.
      setProfile(null)
    } finally {
      if (identityGeneration.current === generation) setProfileLoading(false)
    }
  }, [])

  const resetUserState = useCallback((): void => {
    identityGeneration.current += 1
    lastSeenUserId.current = null
    setCurrentUser(null)
    setProfile(null)
    setProfileLoading(false)
  }, [])

  // Bootstrap + single subscription. StrictMode double-mounts: the effect
  // cleanup tears the subscription down, and the second mount re-runs it.
  useEffect(() => {
    const supabase = getSupabase()
    if (!supabase) {
      // Defer the state transition out of the synchronous effect body.
      const unconfigured = setTimeout(() => setAuthLoading(false), 0)
      return () => clearTimeout(unconfigured)
    }

    let disposed = false
    void (async () => {
      // 1. Restore any persisted session, then verify identity server-side.
      const { data: sessionData } = await supabase.auth.getSession()
      let user: User | null = sessionData.session?.user ?? null
      if (user) {
        const { data: userData, error: userError } = await supabase.auth.getUser()
        if (userError) user = null // cached session no longer valid
        else user = userData.user
      }
      if (disposed) return
      if (user) {
        lastSeenUserId.current = user.id
        setCurrentUser(toContextUser(user))
        void loadProfile(user.id)
      } else {
        resetUserState()
      }
      bootstrapped.current = true
      setAuthLoading(false)
    })()

    // 2. Single managed subscription for subsequent auth events.
    const { data: subscription } = supabase.auth.onAuthStateChange((event, session) => {
      if (disposed) return
      // Keep the visible user in sync; no blocking client calls in here.
      switch (event) {
        case 'SIGNED_OUT':
          resetUserState()
          break
        case 'SIGNED_IN':
        case 'USER_UPDATED':
        case 'TOKEN_REFRESHED':
        case 'INITIAL_SESSION': {
          if (event === 'INITIAL_SESSION' && bootstrapped.current) return
          const nextUser = session?.user ?? null
          // Compare against the identity tracked by the subscription handler
          // itself (not state), so a change always bumps the generation
          // synchronously before any new profile fetch starts.
          if (lastSeenUserId.current !== (nextUser?.id ?? null)) {
            lastSeenUserId.current = nextUser?.id ?? null
            identityGeneration.current += 1
            setProfile(null)
            setCurrentUser(nextUser ? toContextUser(nextUser) : null)
            if (nextUser) void loadProfile(nextUser.id)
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
      subscription.subscription.unsubscribe()
      bootstrapped.current = false
    }
  }, [loadProfile, resetUserState])

  const signUp = useCallback(async (input: SignUpInput): Promise<SignUpResult> => {
    setError(null)
    const result = await signUpWithPassword(input)
    if (!result.ok && result.error) setError(result.error)
    return result
  }, [])

  const signIn = useCallback(async (input: SignInInput): Promise<SignInResult> => {
    setError(null)
    const result = await signInWithPassword(input)
    if (!result.ok && result.error) setError(result.error)
    return result
  }, [])

  const signOut = useCallback(async (): Promise<void> => {
    setError(null)
    try {
      await signOutEverywhere()
    } catch {
      setError({ code: 'UNKNOWN', message: 'Could not sign out. Please try again.' })
      return
    }
    // Reset immediately even if the SIGNED_OUT event is delayed or lost;
    // the event handler is idempotent.
    resetUserState()
  }, [resetUserState])

  const refreshProfile = useCallback(async (): Promise<void> => {
    const userId = currentUser?.id
    if (!userId) return
    await loadProfile(userId)
  }, [currentUser, loadProfile])

  const value: AuthContextValue = {
    currentUser,
    profile,
    authLoading: authLoading || profileLoading,
    error,
    configMissing,
    signUp,
    signIn,
    signOut,
    refreshProfile,
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
