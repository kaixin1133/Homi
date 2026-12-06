import { getSupabase } from '../services/supabase'
import { householdError, classifyHouseholdError, isHouseholdServiceError } from './household.errors'
import type { HouseholdRole, SharedHouseholdMember } from '../types/database'
import type {
  ChangeMemberRoleInput,
  CreateHouseholdInput,
  CreateInvitationInput,
  HouseholdInvitationRecord,
  HouseholdResult,
  JoinHouseholdInput,
  MembershipWithHousehold,
  RemoveMemberInput,
  RevokeInvitationInput,
  TransferOwnershipInput,
} from './household.types'

/**
 * Typed household data access over the shared Supabase client. All mutations
 * run through the deployed SECURITY DEFINER RPCs; reads use the RLS-gated
 * tables. The HouseholdProvider consumes these functions directly — they
 * hold no component or provider state.
 */

const MEMBERSHIP_FIELDS = 'id, household_id, user_id, role, joined_at' as const
const HOUSEHOLD_FIELDS = 'id, name' as const

/**
 * The manual Database generic intentionally has empty Relationships (see
 * src/types/supabase.ts), so the embedded `households(...)` select is not
 * statically known. This narrow local type is the safe typed alternative:
 * every field is exactly what MEMBERSHIP_FIELDS + HOUSEHOLD_FIELDS request,
 * and rows pass through `unknown` — no broad any casts.
 */
interface MembershipRow {
  id: string
  household_id: string
  user_id: string
  role: MembershipWithHousehold['role']
  joined_at: string
  households: { id: string; name: string } | null
}

function requireClient() {
  const supabase = getSupabase()
  if (!supabase) throw householdError('CONFIG_MISSING')
  return supabase
}

/**
 * The caller's own memberships with the household name of each. RLS:
 * household_members are visible where user_id = auth.uid() (or a shared
 * household); the explicit eq(user_id) filter keeps the result the caller's
 * own rows. An empty array is a valid result (zero memberships).
 */
export async function fetchMyMemberships(userId: string): Promise<MembershipWithHousehold[]> {
  const supabase = requireClient()
  const { data, error } = await supabase
    .from('household_members')
    .select(`${MEMBERSHIP_FIELDS}, households(${HOUSEHOLD_FIELDS})`)
    .eq('user_id', userId)
  if (error) throw classifyHouseholdError(error)
  const rows = (data ?? []) as unknown as MembershipRow[]
  return rows.map((row) => ({
    membershipId: row.id,
    householdId: row.household_id,
    userId: row.user_id,
    role: row.role,
    joinedAt: row.joined_at,
    household: {
      id: row.households?.id ?? row.household_id,
      name: row.households?.name ?? '',
    },
  }))
}

/**
 * A household record the caller is authorised to see (RLS: members only).
 * Throws NOT_AUTHORISED/QUERY_FAILED when the row is not visible or absent.
 */
export async function fetchHousehold(householdId: string): Promise<{ id: string; name: string }> {
  const supabase = requireClient()
  const { data, error } = await supabase
    .from('households')
    .select(HOUSEHOLD_FIELDS)
    .eq('id', householdId)
    .maybeSingle()
  if (error) throw classifyHouseholdError(error)
  if (!data) throw householdError('NOT_AUTHORISED')
  return { id: data.id, name: data.name }
}

/**
 * Creates a household through the create_household RPC. The database
 * atomically inserts the caller's owner membership — no owner role is ever
 * assigned client-side. Returns the new household id.
 */
export async function createHousehold(input: CreateHouseholdInput): Promise<string> {
  const supabase = requireClient()
  const name = input.name.trim().replace(/\s+/g, ' ')
  if (name.length < 1 || name.length > 120) throw householdError('INVALID_HOUSEHOLD_NAME')
  const { data, error } = await supabase.rpc('create_household', { p_household_name: name })
  if (error) throw classifyHouseholdError(error)
  return data as string
}

/**
 * Redeems an invitation code through accept_household_invitation. The RPC
 * normalises (upper/trim), validates format, locks, checks expiry/revocation/
 * use, inserts the member role and marks the invitation used — atomically.
 * Returns the joined household id.
 */
export async function joinHouseholdByInvitation(input: JoinHouseholdInput): Promise<string> {
  const supabase = requireClient()
  const code = input.invitationCode.trim().toUpperCase()
  if (!/^[A-Z0-9]{6,12}$/.test(code)) throw householdError('INVALID_INVITATION_CODE')
  const { data, error } = await supabase.rpc('accept_household_invitation', { p_invitation_code: code })
  if (error) throw classifyHouseholdError(error)
  return data as string
}

/**
 * Invitation rows visible to the caller (RLS: household admins/owners only).
 * Ordinary members receive an empty list, not an error.
 */
export async function fetchInvitations(householdId: string): Promise<HouseholdInvitationRecord[]> {
  const supabase = requireClient()
  const { data, error } = await supabase
    .from('household_invitations')
    .select('id, household_id, invitation_code, created_by, expires_at, created_at, used_at, revoked_at')
    .eq('household_id', householdId)
    .order('created_at', { ascending: false })
  if (error) throw classifyHouseholdError(error)
  return data ?? []
}

/**
 * Generates an invitation code through create_household_invitation (admin/
 * owner only — enforced by the RPC, the client check is UI guidance only).
 * Returns the code exactly once; it is the only moment the full code is
 * available to the caller.
 */
export async function createInvitation(input: CreateInvitationInput): Promise<string> {
  const supabase = requireClient()
  const args: { p_household_id: string; p_expires_interval?: string } = { p_household_id: input.householdId }
  if (input.expiresInterval) args.p_expires_interval = input.expiresInterval
  const { data, error } = await supabase.rpc('create_household_invitation', args)
  if (error) throw classifyHouseholdError(error)
  return data as string
}

/**
 * Revokes an invitation through revoke_household_invitation (admin/owner
 * only). Idempotent server-side: revoked_at is set if not already set.
 */
export async function revokeInvitation(input: RevokeInvitationInput): Promise<void> {
  const supabase = requireClient()
  const { error } = await supabase.rpc('revoke_household_invitation', { p_invitation_id: input.invitationId })
  if (error) throw classifyHouseholdError(error)
}

/**
 * The members of the active household (RLS: visible where the caller is a
 * member of that household), with safe display fields from public_profiles.
 * Display info is fetched in ONE batched in-list query — never per-member,
 * and never from profiles (the email column is private). Members whose
 * profile row is missing/unreadable keep a placeholder name; identity is
 * never misattributed (matching is by exact user id).
 */
export async function fetchHouseholdMembers(householdId: string): Promise<SharedHouseholdMember[]> {
  const supabase = requireClient()
  const { data: memberRows, error: memberError } = await supabase
    .from('household_members')
    .select('id, household_id, user_id, role, joined_at')
    .eq('household_id', householdId)
  if (memberError) throw classifyHouseholdError(memberError)
  const members = (memberRows ?? []) as unknown as Array<{
    id: string
    household_id: string
    user_id: string
    role: HouseholdRole
    joined_at: string
  }>
  if (members.length === 0) return []

  // Single batched lookup of safe display fields for all member user ids.
  const { data: profileRows, error: profileError } = await supabase
    .from('public_profiles')
    .select('id, full_name, avatar_url')
    .in('id', members.map((m) => m.user_id))
  // A failed display lookup degrades names, not the member list itself.
  const profiles = new Map<string, { full_name: string; avatar_url: string | null }>()
  if (!profileError) {
    for (const row of (profileRows ?? []) as unknown as Array<{ id: string; full_name: string; avatar_url: string | null }>) {
      profiles.set(row.id, { full_name: row.full_name, avatar_url: row.avatar_url })
    }
  }

  return members.map((m) => ({
    membershipId: m.id,
    userId: m.user_id,
    householdId: m.household_id,
    fullName: profiles.get(m.user_id)?.full_name ?? 'homi. member',
    avatarUrl: profiles.get(m.user_id)?.avatar_url ?? null,
    role: m.role,
    joinedAt: m.joined_at,
  }))
}

/* ------------------------------------------------------------------ *
 * Member administration (Prompt 06). These wrap the ONLY two deployed
 * RPCs that may mutate household_members rows. Clients never write the
 * protected membership table directly (all direct grants were revoked in
 * migration 00007). Authorisation stays in the RPC/RLS layer — the UI
 * gating in the management page is guidance only.
 * ------------------------------------------------------------------ */

/**
 * Changes a member's role through manage_household_member (p_role form).
 * Admin/owner callers only; the target must not be the owner
 * (LAST_OWNER); only the admin/member roles are accepted here — owner
 * changes go through transferOwnership.
 */
export async function changeMemberRole(input: ChangeMemberRoleInput): Promise<void> {
  const supabase = requireClient()
  const { error } = await supabase.rpc('manage_household_member', {
    p_membership_id: input.membershipId,
    p_role: input.role,
    p_remove: false,
  })
  if (error) throw classifyHouseholdError(error)
}

/**
 * Removes a membership through manage_household_member (p_remove form).
 * Admin/owner callers may remove other members; ANY member may remove
 * their OWN membership (self-leave). The owner membership cannot be
 * removed (LAST_OWNER) — transfer ownership first.
 */
export async function removeMember(input: RemoveMemberInput): Promise<void> {
  const supabase = requireClient()
  const { error } = await supabase.rpc('manage_household_member', {
    p_membership_id: input.membershipId,
    p_role: null,
    p_remove: true,
  })
  if (error) throw classifyHouseholdError(error)
}

/**
 * Transfers household ownership through transfer_ownership. Owner-only;
 * the new owner must already be a member. The previous owner becomes an
 * admin. Takes the TARGET USER id (not a membership id).
 */
export async function transferOwnership(input: TransferOwnershipInput): Promise<void> {
  const supabase = requireClient()
  const { error } = await supabase.rpc('transfer_ownership', {
    p_household_id: input.householdId,
    p_new_owner_user_id: input.newOwnerUserId,
  })
  if (error) throw classifyHouseholdError(error)
}

/* ------------------------------------------------------------------ *
 * Preferred-household persistence (untrusted hint only).
 * Only a household UUID is stored, keyed by the authenticated user id;
 * member lists, roles and codes are NEVER persisted here, and the stored
 * value is always revalidated against fresh memberships before use.
 * ------------------------------------------------------------------ */

const PREFERRED_HOUSEHOLD_PREFIX = 'homi:preferred-household:'

function preferredKey(userId: string): string {
  return PREFERRED_HOUSEHOLD_PREFIX + userId
}

/** Reads the stored preferred household UUID; null when absent/malformed/unavailable. */
export function readPreferredHouseholdId(userId: string): string | null {
  try {
    const raw = window.localStorage.getItem(preferredKey(userId))
    if (!raw) return null
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw) ? raw : null
  } catch {
    return null // unavailable/corrupted storage is a soft failure
  }
}

/** Stores the preferred household UUID for this user. Soft-fails silently. */
export function writePreferredHouseholdId(userId: string, householdId: string): void {
  try {
    window.localStorage.setItem(preferredKey(userId), householdId)
  } catch {
    // Preference persistence is best-effort only.
  }
}

/** Clears the stored preference for this user (called on sign-out). */
export function clearPreferredHouseholdId(userId: string): void {
  try {
    window.localStorage.removeItem(preferredKey(userId))
  } catch {
    // Ignore.
  }
}

/** Result wrappers so callers can branch without try/catch when convenient. */
export async function safeCall<T>(fn: () => Promise<T>): Promise<HouseholdResult<T>> {
  try {
    return { ok: true, data: await fn() }
  } catch (error) {
    if (isHouseholdServiceError(error)) return { ok: false, error }
    return { ok: false, error: classifyHouseholdError(error) }
  }
}
