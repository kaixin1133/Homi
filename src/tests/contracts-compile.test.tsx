import { describe, expect, it } from 'vitest'
import type { HouseholdContextValue } from '../household'
import type { AuthContextValue } from '../auth'
import type { MembershipWithHousehold } from '../household'
import type { HouseholdRole, SharedHouseholdMember } from '../types/database'

/**
 * Shared-contract compile checks: the documented consumer surface must match
 * the actual TypeScript exports exactly (no runtime behaviour claimed).
 */
describe('Shared contracts (compile-level)', () => {
  it('useActiveHousehold context shape matches the documented interface', () => {
    // Structural assignment proves every documented field exists with the
    // documented type on the ACTUAL exported interface.
    const value: HouseholdContextValue = {
      scopeGeneration: 0,
      captureScope: () => () => true,
      memberships: [] as MembershipWithHousehold[],
      activeHousehold: null,
      activeHouseholdId: null,
      currentMembership: null,
      members: null as SharedHouseholdMember[] | null,
      role: null as HouseholdRole | null,
      status: 'auth-loading',
      loading: true,
      error: null,
      switchHousehold: async () => false,
      refreshMemberships: async () => ({ ok: true }),
      refreshMembers: async () => ({ ok: true }),
    }
    expect(Object.keys(value).sort()).toEqual([
      'activeHousehold', 'activeHouseholdId', 'currentMembership', 'error',
      'loading', 'members', 'memberships', 'refreshMembers',
      'refreshMemberships', 'role', 'status', 'switchHousehold', 'scopeGeneration', 'captureScope',
    ].sort())
  })

  it('useAuth context shape matches the documented interface', () => {
    const value: AuthContextValue = {
      currentUser: { id: 'u', email: 'e', emailConfirmed: true },
      profile: null,
      authLoading: false,
      error: null,
      configMissing: false,
      signingOut: false,
      signUp: async () => ({ ok: true }),
      signIn: async () => ({ ok: true }),
      signOut: async () => undefined,
      refreshProfile: async () => undefined,
    }
    expect(Object.keys(value).sort()).toEqual([
      'authLoading', 'configMissing', 'currentUser', 'error', 'profile',
      'refreshProfile', 'signIn', 'signOut', 'signUp', 'signingOut',
    ].sort())
  })

  it('membershipId and userId are distinct documented fields on every member/membership contract', () => {
    const member: SharedHouseholdMember = {
      membershipId: 'mem-1', userId: 'user-1', householdId: 'hh-1',
      fullName: 'A', avatarUrl: null, role: 'member', joinedAt: 'x',
    }
    const membership: MembershipWithHousehold = {
      membershipId: 'mem-1', householdId: 'hh-1', userId: 'user-1',
      role: 'member', joinedAt: 'x', household: { id: 'hh-1', name: 'N' },
    }
    expect(member.membershipId).not.toBe(member.userId)
    expect(membership.membershipId).not.toBe(membership.userId)
  })
})
