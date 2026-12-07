import type { Session, User } from '@supabase/supabase-js'
import type { PublicProfile } from '../types/database'

/**
 * Coarse error classification surfaced by the auth service so UI can show a
 * user-friendly message without matching on raw provider strings.
 */
export type AuthErrorCode =
  | 'CONFIG_MISSING'
  | 'INVALID_CREDENTIALS'
  | 'EMAIL_NOT_CONFIRMED'
  | 'EMAIL_TAKEN'
  | 'WEAK_PASSWORD'
  | 'RATE_LIMITED'
  | 'NETWORK_ERROR'
  | 'SUPERSEDED'
  | 'SESSION_UNCONFIRMED'
  | 'UNKNOWN'

export interface AuthError {
  code: AuthErrorCode
  /** Human-readable message safe to display (never contains tokens). */
  message: string
}

export interface AuthContextUser {
  id: string
  email: string | null
  /** True until the server has confirmed the identity on first load. */
  emailConfirmed: boolean
}

export interface AuthContextValue {
  /** Verified SDK identity; null when absent or unconfirmed (see error). */
  currentUser: AuthContextUser | null
  /** Safe public profile from public_profiles, or null while loading/none. */
  profile: PublicProfile | null
  /** True while session bootstrap or profile retrieval is in flight. */
  authLoading: boolean
  /** Last error from auth actions (sign-in/up/out), cleared on new attempts. */
  error: AuthError | null
  /** True when Supabase is not configured (no client). */
  configMissing: boolean
  /** One shared sign-out operation; duplicate calls join it. */
  signingOut: boolean
  signUp: (input: SignUpInput) => Promise<SignUpResult>
  signIn: (input: SignInInput) => Promise<SignInResult>
  /** Rejects on SDK failure or supersession, even if reconciliation finds no session. */
  signOut: () => Promise<void>
  refreshProfile: () => Promise<void>
}

export interface SignUpInput {
  fullName: string
  email: string
  password: string
}

export interface SignInInput {
  email: string
  password: string
}

/** Discriminated result: ok=false always carries a displayable AuthError. */
export interface SignUpResult {
  ok: boolean
  error?: AuthError
  /** True when Supabase created the user but no session exists (confirmation required). */
  confirmationRequired?: boolean
}

export interface SignInResult {
  ok: boolean
  error?: AuthError
}

export type { User, Session }
