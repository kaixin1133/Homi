import type { Household, HouseholdRole, SharedHouseholdMember } from '../types/database'
import type { HouseholdRefreshResult, MembershipWithHousehold } from './household.types'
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
 *                         authorised for the current user; validated scope
 *                         is cleared until an explicit refresh/retry succeeds.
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
  /** Monotonic data-scope boundary; changes on identity, selection or invalidation. */
  scopeGeneration: number
  /** Capture BEFORE async work. Pass household id for household data/mutations.
   * No id is reserved for Core onboarding/selection follow-up; the returned
   * guard can additionally require a ready active target at invocation. */
  captureScope: (householdId?: string) => (activeHouseholdId?: string) => boolean
  /** Validated current-user memberships; empty outside status='ready'. */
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
  /** True for auth-loading, loading or household-loading status. */
  loading: boolean
  /** Current identity's retrieval failure in error/invalidated state, otherwise null. */
  error: HouseholdError | null
  /**
   * Switches the active household. Resolves true only after the given
   * household was validated against the CURRENT user's memberships and its
   * member list loaded. Load/revalidation failures clear validated scope and
   * expose error/invalidated; the previous household is not restored.
   * An unknown id rejected during membership discovery retains a ready
   * previous household only if its membership is still confirmed. Superseded
   * switches resolve false without overwriting the newer request's state.
   * Recovery after failure is an explicit refresh/retry.
   */
  switchHousehold: (householdId: string) => Promise<boolean>
  /** Revalidates scope. Failed and superseded requests resolve explicitly, never as success. */
  refreshMemberships: () => Promise<HouseholdRefreshResult>
  /** Revalidates the member list and the caller's own membership/role. */
  refreshMembers: () => Promise<HouseholdRefreshResult>
}
