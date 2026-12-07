import type { AuthError, AuthErrorCode, SignUpInput, SignInInput, SignUpResult, SignInResult } from './auth.types'
import type { PublicProfile } from '../types/database'
import { getSupabase } from '../services/supabase'
import type { User } from '@supabase/supabase-js'

/**
 * Thin adapters over the shared Supabase client. All classification happens
 * here so provider/UI never inspect raw Supabase error messages; raw errors
 * are never surfaced to the UI (they may contain provider detail).
 */

export function classifyAuthError(error: unknown): AuthError {
  // Preserve our safe classified errors without trusting arbitrary SDK messages.
  if (typeof error === 'object' && error !== null && 'code' in error && 'message' in error) {
    const code = String(error.code) as AuthErrorCode
    const safe = AUTH_MESSAGES[code]
    if (typeof safe === 'string') return { code, message: safe }
  }
  // Supabase returns plain { message } objects, not Error instances.
  const raw = error instanceof Error ? error.message : typeof error === 'object' && error !== null && 'message' in error ? String((error as { message: unknown }).message) : ''
  const message = raw.toLowerCase()
  if (message.includes('fetch') || message.includes('network') || message.includes('failed to fetch')) {
    return { code: 'NETWORK_ERROR', message: 'Cannot reach the server. Check your connection and try again.' }
  }
  if (message.includes('invalid login credentials')) {
    return { code: 'INVALID_CREDENTIALS', message: 'Incorrect email or password.' }
  }
  if (message.includes('email not confirmed')) {
    return { code: 'EMAIL_NOT_CONFIRMED', message: 'Please confirm your email before signing in. Check your inbox for the confirmation link.' }
  }
  if (message.includes('already registered') || message.includes('already exists') || message.includes('duplicate')) {
    return { code: 'EMAIL_TAKEN', message: 'An account with this email may already exist. Try signing in or resetting your password.' }
  }
  if (message.includes('password should be')) {
    return { code: 'WEAK_PASSWORD', message: 'That password is not strong enough. Use at least 8 characters.' }
  }
  if (message.includes('over_email_send_rate_limit') || message.includes('rate limit')) {
    return { code: 'RATE_LIMITED', message: 'Too many requests. Please wait a moment and try again.' }
  }
  if (message.includes('signup requires a valid password')) {
    return { code: 'WEAK_PASSWORD', message: 'Please choose a valid password.' }
  }
  return { code: 'UNKNOWN', message: 'Something went wrong. Please try again.' }
}

const AUTH_MESSAGES: Partial<Record<AuthErrorCode, string>> = {
  CONFIG_MISSING: 'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your .env file - see .env.example.',
  NETWORK_ERROR: 'Cannot reach the server. Check your connection and try again.',
  INVALID_CREDENTIALS: 'Incorrect email or password.',
  EMAIL_NOT_CONFIRMED: 'Please confirm your email before signing in. Check your inbox for the confirmation link.',
  EMAIL_TAKEN: 'An account with this email may already exist. Try signing in or resetting your password.',
  WEAK_PASSWORD: 'That password is not strong enough. Use at least 8 characters.',
  RATE_LIMITED: 'Too many requests. Please wait a moment and try again.',
  UNKNOWN: 'Something went wrong. Please try again.',
  SUPERSEDED: 'A newer authentication action replaced this request.',
  SESSION_UNCONFIRMED: 'We could not confirm your session after sign-out failed. Sign in again to verify your account; logout was not confirmed.',
}

export function supersededAuthError(): AuthError {
  return { code: 'SUPERSEDED', message: AUTH_MESSAGES.SUPERSEDED! }
}

export type AuthSessionInspection =
  | { state: 'authenticated'; user: User }
  | { state: 'signed-out' }
  | { state: 'unconfirmed'; error: AuthError }

/** Read-only SDK storage inspection plus server verification; never retries logout. */
export async function inspectAuthSession(): Promise<AuthSessionInspection> {
  const supabase = getSupabase()
  try {
    if (!supabase) throw CONFIG_MISSING_ERROR
    const { data, error } = await supabase.auth.getSession()
    if (error) throw error
    if (!data.session) return { state: 'signed-out' }
    const verified = await supabase.auth.getUser()
    if (verified.error || !verified.data.user) throw verified.error ?? new Error('Unconfirmed session')
    if (verified.data.user.id !== data.session.user.id) throw new Error('Session identity changed')
    return { state: 'authenticated', user: verified.data.user }
  } catch {
    return { state: 'unconfirmed', error: {
      code: 'SESSION_UNCONFIRMED', message: AUTH_MESSAGES.SESSION_UNCONFIRMED!,
    } }
  }
}

const CONFIG_MISSING_ERROR: AuthError = {
  code: 'CONFIG_MISSING',
  message: 'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your .env file — see .env.example.',
}

const emailRegexp = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function validateEmail(email: string): boolean {
  return emailRegexp.test(email)
}

export function validatePassword(password: string): boolean {
  return password.length >= 8
}

export async function signUpWithPassword(input: SignUpInput): Promise<SignUpResult> {
  const supabase = getSupabase()
  if (!supabase) return { ok: false, error: CONFIG_MISSING_ERROR }

  if (!validateEmail(input.email)) {
    return { ok: false, error: { code: 'INVALID_CREDENTIALS' as AuthErrorCode, message: 'Enter a valid email address.' } }
  }
  if (!validatePassword(input.password)) {
    return { ok: false, error: { code: 'WEAK_PASSWORD', message: 'Password must be at least 8 characters.' } }
  }
  const fullName = input.fullName.trim()
  if (fullName.length < 1 || fullName.length > 120) {
    return { ok: false, error: { code: 'UNKNOWN', message: 'Enter your full name (1–120 characters).' } }
  }

  // The deployed handle_new_user() trigger reads raw_user_meta_data.full_name;
  // profiles are created server-side — never inserted from the browser.
  const { data, error } = await supabase.auth.signUp({
    email: input.email,
    password: input.password,
    options: { data: { full_name: fullName } },
  })
  if (error) return { ok: false, error: classifyAuthError(error) }

  // Confirmation-required signups return a user without a session.
  const confirmationRequired = data.session === null
  return { ok: true, confirmationRequired }
}

export async function signInWithPassword(input: SignInInput): Promise<SignInResult> {
  const supabase = getSupabase()
  if (!supabase) return { ok: false, error: CONFIG_MISSING_ERROR }

  if (!validateEmail(input.email) || input.password.length < 1) {
    return { ok: false, error: { code: 'INVALID_CREDENTIALS', message: 'Enter your email and password.' } }
  }

  const { error } = await supabase.auth.signInWithPassword({
    email: input.email,
    password: input.password,
  })
  if (error) return { ok: false, error: classifyAuthError(error) }
  return { ok: true }
}

export async function signInWithGoogle(): Promise<SignInResult> {
  const supabase = getSupabase()
  if (!supabase) return { ok: false, error: CONFIG_MISSING_ERROR }
  try {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/auth/callback?provider=google` },
    })
    if (error) return { ok: false, error: classifyAuthError(error) }
    return { ok: true }
  } catch (error) {
    return { ok: false, error: classifyAuthError(error) }
  }
}

export async function signOutEverywhere(): Promise<void> {
  const supabase = getSupabase()
  if (!supabase) throw CONFIG_MISSING_ERROR
  try {
    const { error } = await supabase.auth.signOut()
    if (error) throw error
  } catch (cause) {
    throw classifyAuthError(cause)
  }
}

/**
 * Loads the caller's safe profile columns from the public_profiles view.
 * Never selects from profiles (email column is private). Returns null when
 * the row is missing; throws a classified error on transport/permission failure.
 */
export async function fetchPublicProfile(userId: string): Promise<PublicProfile | null> {
  const supabase = getSupabase()
  if (!supabase) throw CONFIG_MISSING_ERROR
  const { data, error } = await supabase
    .from('public_profiles')
    .select('id, full_name, avatar_url, created_at, updated_at')
    .eq('id', userId)
    .maybeSingle()
  if (error) throw classifyAuthError(error)
  return data as PublicProfile | null
}
