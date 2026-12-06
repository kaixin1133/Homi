/**
 * Future feature-summary integration boundary (Prompt 06).
 *
 * The Finance, Chores and Household-resource modules are owned by other
 * developers and are NOT integrated yet. The dashboard renders honest
 * "pending integration" placeholders for them; when a feature module is
 * ready, it will provide a household-scoped summary through this
 * contract instead of the dashboard querying feature tables itself.
 *
 * Integration rules:
 * - A summary provider is keyed to the ACTIVE household: it must be
 *   fetched only with a non-null `activeHouseholdId` from
 *   useActiveHousehold() and cleared/refetched when that id changes.
 * - A provider returns `null` (not zero) while loading and throws on
 *   failure — the dashboard decides how to present that, feature
 *   components never render into the dashboard directly.
 * - Money values are integer sen (MYR); dates are ISO strings rendered
 *   through src/utils/datetime.ts. No feature tables are queried by the
 *   Core dashboard — only these summary providers are consumed.
 */

/** Household-scoped Finance summary the Finance module (Dev 02) will provide. */
export interface FinanceSummary {
  householdId: string
  /** The current user's outstanding balance in sen (may be negative). */
  myOutstandingSen: number
  /** Count of upcoming payment deadlines for the household. */
  upcomingDeadlines: number
}

/** Household-scoped Chores summary the Chores module (Dev 03) will provide. */
export interface ChoresSummary {
  householdId: string
  /** Chores currently assigned to the current user and not completed. */
  myPendingChores: number
  /** Household chores completed within the current window. */
  completedChores: number
}

/**
 * Household-scoped resource summary the Household-resource module
 * (Dev 04) will provide.
 */
export interface HouseholdResourcesSummary {
  householdId: string
  /** Shared resources/assets tracked for the household. */
  resourceCount: number
  /** Open maintenance issues reported for the household. */
  openIssues: number
}

export type FeatureKey = 'finance' | 'chores' | 'household'

/** A loaded summary, or null while loading — never a fabricated value. */
export type FeatureSummaryResult<T> = T | null
