import { createContext } from 'react'
import type { AuthContextValue } from './auth.types'

/**
 * Shared auth context. Consumers use the useAuth() hook (useAuth.ts) instead
 * of importing this context directly, so the null-check stays in one place.
 */
export const AuthContext = createContext<AuthContextValue | null>(null)
