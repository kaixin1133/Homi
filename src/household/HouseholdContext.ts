import { createContext } from 'react'
import type { HouseholdContextValue } from './household-context.types'

/**
 * Shared household context. Consumers use the useActiveHousehold() hook
 * (useActiveHousehold.ts) instead of importing this context directly, so the
 * null-check stays in one place.
 */
export const HouseholdContext = createContext<HouseholdContextValue | null>(null)
