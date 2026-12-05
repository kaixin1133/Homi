import type { Household, HouseholdRole, SharedHouseholdMember } from '../types/database'
import type { MembershipWithHousehold } from './household.types'
import type { HouseholdError } from './household.errors'

/**
 * Household context types (Prompt 05). Row/role types come from the shared
 * database module — never redeclared here.
 */

/** The active household's safe record. */
export type ActiveHousehold = Pick<Household, 'id' | 'name'>

/**
 * Explicit status discriminator so consumers can reliably distinguish every
 * state without inferring from combinations of fields:
 *
 * - `auth-loading`      — authentication bootstrap still in flight.
 * - `unauthenticated`   — no signed-in user.
 * - `loading`           — membership/active-household retrieval in progress.
 * - `error`             — retrieval FAILED (never equivalent to `empty`).
 * - `empty`             — retrieval succeeded with zero memberships.
 * - `household-loading` — memberships validated; active household/member
 *                         list still loading.
 * - `ready`             — validated active household + member list exposed.
 * - `invalidated`       — the previously active household is no longer
 *                         authorised for the current user; memberships are
 *                         being refreshed.
 */
export type HouseholdStatus =
  | 'auth-loading'
  | 'unauthenticated'
  | 'loading'
  | 'error'
  | 'empty'
  | 'household-loading'
  | 'ready'
  | 'invalidated'

export interface HouseholdContextValue {
  /** All of the current user's memberships (empty array when status='empty'). */
  memberships: MembershipWithHousehold[]
  /** The validated active household record, or null outside status='ready'. */
  activeHousehold: ActiveHousehold | null
  /** The validated active household id, or null outside status='ready'. */
  activeHouseholdId: string | null
  /** The current user's membership row in the ACTIVE household; null outside 'ready'. */
  currentMembership: MembershipWithHousehold | null
  /** All members of the active household with safe display fields; null outside 'ready'. */
  members: SharedHouseholdMember[] | null
  /** The current user's role in the active household; null outside 'ready'. */
  role: HouseholdRole | null
  /** Explicit status discriminator — see HouseholdStatus. */
  status: HouseholdStatus
  /** True while any household-related retrieval is in flight. */
  loading: boolean
  /** Last retrieval failure (status='error'); null otherwise. */
  error: HouseholdError | null
  /**
   * Switches the active household. Resolves true only after the given
   * household was validated against the CURRENT user's memberships and its
   * member list loaded. Unauthorised/unknown ids resolve false and change
   * nothing. A failed switch RETAINS the previously validated household.
   */
  switchHousehold: (householdId: string) => Promise<boolean>
  /** Re-fetches memberships; revalidates/reselects the active household. */
  refreshMemberships: () => Promise<void>
  /** Re-fetches the active household's member list. */
  refreshMembers: () => Promise<void>
}
