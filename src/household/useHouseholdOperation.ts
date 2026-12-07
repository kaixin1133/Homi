import { useCallback, useLayoutEffect, useRef } from 'react'
import { useAuth } from '../auth/useAuth'
import { useActiveHousehold } from './useActiveHousehold'

/** Bind a rendered callback to its owner before starting asynchronous work. */
export function useHouseholdOperation() {
  const { currentUser } = useAuth()
  const userId = currentUser?.id ?? null
  const { scopeGeneration, captureScope } = useActiveHousehold()
  const owner = useRef<{ userId: string | null; generation: number } | null>(null)
  useLayoutEffect(() => {
    owner.current = { userId, generation: scopeGeneration }
    return () => { owner.current = null }
  }, [userId, scopeGeneration])
  return useCallback((householdId?: string) => {
    if (!owner.current || owner.current.userId !== userId || owner.current.generation !== scopeGeneration) {
      return () => false
    }
    const current = captureScope(householdId)
    return (target?: string) => owner.current !== null && owner.current.userId === userId && current(target)
  }, [userId, scopeGeneration, captureScope])
}
