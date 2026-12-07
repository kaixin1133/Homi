import { createContext, useContext } from 'react'
import type { DemoMember } from './resource-model'

export interface ResourceIdentity {
  currentUserId: string
  members: DemoMember[]
  canManage: boolean
  pending: boolean
  error: string | null
  memberName: (id: string) => string
  isMemberActive: (id: string) => boolean
}
export const ResourceIdentityContext = createContext<ResourceIdentity | null>(null)
export function useResourceIdentity(): ResourceIdentity {
  const identity = useContext(ResourceIdentityContext)
  if (!identity) throw new Error('Household Resources identity provider is required')
  return identity
}
