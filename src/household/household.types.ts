import type { Household, HouseholdMember, HouseholdInvitation } from '../types/database'
import type { HouseholdError } from './household.errors'

/**
 * Household service types. Row types come from the shared database module —
 * they are never redeclared here. IDs: `userId` is the Auth user id
 * (auth.users.id = profiles.id = household_members.user_id); `membershipId`
 * is household_members.id. Never interchange them.
 */

/** The authenticated user's membership plus the household it belongs to. */
export interface MembershipWithHousehold {
  /** household_members.id — membership id, NOT a user id. */
  membershipId: string
  householdId: string
  userId: string
  role: HouseholdMember['role']
  joinedAt: string
  household: Pick<Household, 'id' | 'name'>
}

/** Invitation row as visible to an admin of its household. */
export type HouseholdInvitationRecord = HouseholdInvitation

export interface CreateHouseholdInput {
  /** 1–120 chars after the RPC's own whitespace normalisation. */
  name: string
}

export interface JoinHouseholdInput {
  /** 6–12 uppercase alphanumeric chars; normalised (trim/upper) client-side. */
  invitationCode: string
}

export interface CreateInvitationInput {
  householdId: string
  /** Optional Postgres interval string; default '7 days', 1 minute–30 days. */
  expiresInterval?: string
}

export interface RevokeInvitationInput {
  invitationId: string
}

export interface ChangeMemberRoleInput {
  /** household_members.id — a membership id, NEVER a user id. */
  membershipId: string
  /** The RPC accepts only admin/member here; owner changes need transfer_ownership. */
  role: 'admin' | 'member'
}

export interface RemoveMemberInput {
  /** household_members.id — a membership id, NEVER a user id. */
  membershipId: string
}

export interface TransferOwnershipInput {
  householdId: string
  /**
   * The Auth user id of an EXISTING member (household_members.user_id) —
   * transfer_ownership takes a user id, unlike the membership
   * administration RPC.
   */
  newOwnerUserId: string
}

export type HouseholdResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: HouseholdError }

/** A refresh may finish, fail, or yield to a newer identity/scope request. */
export type HouseholdRefreshResult =
  | { ok: true }
  | { ok: false; reason: 'superseded' }
  | { ok: false; reason: 'failed'; error: HouseholdError }
