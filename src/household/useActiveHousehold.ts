import { useContext } from 'react'
import { HouseholdContext } from './HouseholdContext'

/**
 * Access the shared active-household context. Must be rendered inside
 * <HouseholdProvider> (which is mounted below <AuthProvider>); usage
 * outside the provider is a programming error and throws.
 */
export function useActiveHousehold() {
  const context = useContext(HouseholdContext)
  if (!context) throw new Error('useActiveHousehold must be used within <HouseholdProvider>')
  return context
}
