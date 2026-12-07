/**
 * Finance production context adapter (Phase A).
 *
 * Bridges the shared Core providers (`useAuth`, `useActiveHousehold`) into
 * the single readiness signal Finance data loading is gated on, plus the
 * member/participant mapping Finance UI needs. This module NEVER re-implements
 * auth or household logic — it composes the shared hooks.
 *
 * Identifier conventions (docs/SHARED_CONTRACTS.md):
 * - userId: Supabase authenticated user id (auth.users.id).
 * - membershipId: household_members.id — never interchanged with userId.
 * - householdId: households.id.
 */
import { useAuth } from '../../auth'
import { useActiveHousehold } from '../../household'
import type { SharedHouseholdMember, HouseholdRole } from '../../types/database'
import type { AnalyticsObligation } from './analytics'

export { useAuth, useActiveHousehold }

/** Readiness snapshot Finance data loading is gated on. */
export interface FinanceReadiness {
  /** True only when Core reports status='ready' and a user exists. */
  isReady: boolean
  /** Why data loading is gated (shown in UI states). */
  reason:
    | 'auth-loading'
    | 'unauthenticated'
    | 'household-loading'
    | 'empty'
    | 'error'
    | 'invalidated'
    | 'config-missing'
    | 'ready'
  /** Actual authenticated Supabase user id (never a membership id). */
  userId: string | null
  activeHouseholdId: string | null
  activeHouseholdName: string | null
  /** Members of the active household, mapped for Finance participant selection. */
  members: FinanceMember[]
  /** The current user's membership in the active household. */
  currentMembershipId: string | null
  role: HouseholdRole | null
  /** Household context error message (status='error'), safe to display. */
  householdError: string | null
}

export interface FinanceMember {
  userId: string
  membershipId: string
  displayName: string
}

/** Maps a shared household member into the Finance participant shape. */
export function toFinanceMember(member: SharedHouseholdMember): FinanceMember {
  return {
    userId: member.userId,
    membershipId: member.membershipId,
    displayName: member.fullName,
  }
}

/**
 * Composes the shared Core hooks into the Finance readiness gate.
 * Data loading must never run unless `isReady` is true.
 */
export function useFinanceReadiness(): FinanceReadiness {
  const { currentUser, authLoading, configMissing } = useAuth()
  const household = useActiveHousehold()

  if (configMissing) {
    return {
      isReady: false,
      reason: 'config-missing',
      userId: null,
      activeHouseholdId: null,
      activeHouseholdName: null,
      members: [],
      currentMembershipId: null,
      role: null,
      householdError: null,
    }
  }
  if (authLoading) {
    return notReady('auth-loading')
  }
  if (!currentUser) {
    return notReady('unauthenticated')
  }
  if (household.status === 'invalidated') return notReady('invalidated')
  if (household.status === 'error') {
    return {
      ...notReady('error'),
      householdError: household.error?.message ?? 'Household data could not be loaded.',
    }
  }
  if (household.status === 'empty') return notReady('empty')
  if (household.status === 'auth-loading' || household.status === 'loading' || household.status === 'household-loading') {
    return notReady('household-loading')
  }
  if (household.status !== 'ready' || !household.activeHouseholdId) {
    return notReady('household-loading')
  }

  return {
    isReady: true,
    reason: 'ready',
    userId: currentUser.id,
    activeHouseholdId: household.activeHouseholdId,
    activeHouseholdName: household.activeHousehold?.name ?? null,
    members: (household.members ?? []).map(toFinanceMember),
    currentMembershipId: household.currentMembership?.membershipId ?? null,
    role: household.role,
    householdError: null,
  }
}

function notReady(reason: FinanceReadiness['reason']): FinanceReadiness {
  return {
    isReady: false,
    reason,
    userId: null,
    activeHouseholdId: null,
    activeHouseholdName: null,
    members: [],
    currentMembershipId: null,
    role: null,
    householdError: null,
  }
}

/**
 * Converts Core `SharedHouseholdMember`s into Finance `AnalyticsObligation`
 * participant ids. Kept here so obligation building never guesses identity.
 */
export function participantIdsFromMembers(members: FinanceMember[]): string[] {
  return members.map((member) => member.userId)
}

/**
 * Stale-response guard token: derived from user + household identity so
 * async service responses from a previous account or household are detected.
 */
export function identityToken(userId: string | null, householdId: string | null): string {
  return `${userId ?? 'anon'}:${householdId ?? 'none'}`
}

/** Type re-export for obligation builders in services. */
export type { AnalyticsObligation }
