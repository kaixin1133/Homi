/**
 * Shared database types for the Homi Supabase schema (see
 * supabase/README.md and supabase/migrations/). All four developers must
 * import household/user identifiers and row types from this module —
 * do not redeclare them in feature modules.
 */

export type HouseholdRole = 'owner' | 'admin' | 'member'

export interface Profile {
  /** Equals the Supabase Auth user id (auth.users.id). */
  id: string
  full_name: string
  email: string
  avatar_url: string | null
  created_at: string
  updated_at: string
}

export interface Household {
  id: string
  name: string
  address: string | null
  created_by: string
  created_at: string
  updated_at: string
}

export interface HouseholdMember {
  id: string
  household_id: string
  user_id: string
  role: HouseholdRole
  joined_at: string
}

export interface HouseholdInvitation {
  id: string
  household_id: string
  invitation_code: string
  created_by: string
  expires_at: string
  created_at: string
  used_at: string | null
  revoked_at: string | null
}

/** An invitation is redeemable only while unused and unexpired. */
export function isInvitationValid(
  invitation: Pick<HouseholdInvitation, 'expires_at' | 'used_at' | 'revoked_at'>,
  now: Date = new Date(),
): boolean {
  return invitation.revoked_at === null && invitation.used_at === null && new Date(invitation.expires_at) > now
}

/** Narrowing helper for the role column. */
export function isHouseholdRole(value: string): value is HouseholdRole {
  return value === 'owner' || value === 'admin' || value === 'member'
}

/**
 * RPC signatures (SECURITY DEFINER, execute granted to authenticated only).
 * See supabase/migrations/00005_security_corrections.sql and 00006.
 */
export interface HouseholdRpc {
  /** Creates a household and inserts the caller as owner, atomically. Returns the household id. */
  createHousehold: {
    args: { p_household_name: string }
    returns: string
    errors:
      | 'AUTHENTICATION_REQUIRED'
      | 'INVALID_HOUSEHOLD_NAME'
      | 'PROFILE_REQUIRED'
  }
  /** Redeems an invitation code: locked, single-use, expiry-checked. Returns the household id. */
  acceptHouseholdInvitation: {
    args: { p_invitation_code: string }
    returns: string
    errors:
      | 'AUTHENTICATION_REQUIRED'
      | 'INVALID_INVITATION_CODE'
      | 'INVITATION_NOT_FOUND'
      | 'INVITATION_ALREADY_USED'
      | 'INVITATION_EXPIRED'
      | 'INVITATION_REVOKED'
      | 'ALREADY_A_MEMBER'
  }
  /** Owner-only ownership transfer; locks the household; keeps at least one owner at all times. */
  transferOwnership: {
    args: { p_household_id: string; p_new_owner_user_id: string }
    returns: void
    errors:
      | 'AUTHENTICATION_REQUIRED'
      | 'NOT_AUTHORISED'
      | 'TARGET_NOT_A_MEMBER'
      | 'INTEGRITY_OWNER_REQUIRED'
  }
  /** Admin-only invitation creation; CSPRNG code; returns the code once. */
  createHouseholdInvitation: {
    args: { p_household_id: string; p_expires_interval?: string }
    returns: string
    errors:
      | 'AUTHENTICATION_REQUIRED'
      | 'NOT_AUTHORISED'
      | 'INVALID_EXPIRY'
      | 'CODE_GENERATION_FAILED'
      | 'INVALID_HOUSEHOLD'
      | 'INVITATION_RATE_LIMIT'
  }
  revokeHouseholdInvitation: {
    args: { p_invitation_id: string }
    returns: void
    errors: 'AUTHENTICATION_REQUIRED' | 'NOT_AUTHORISED'
  }
  manageHouseholdMember: {
    args: { p_membership_id: string; p_role?: 'admin' | 'member' | null; p_remove?: boolean }
    returns: void
    errors: 'AUTHENTICATION_REQUIRED' | 'INVALID_MEMBER_OPERATION' | 'MEMBER_NOT_FOUND' | 'LAST_OWNER' | 'NOT_AUTHORISED'
  }
}

/** Public profile rows deliberately omit private email. */
export type PublicProfile = Omit<Profile, 'email'>
export interface SharedHouseholdMember {
 membershipId: string
 userId: string
 householdId: string
 fullName: string
 avatarUrl: string | null
 role: HouseholdRole
 joinedAt: string
}
