import { useContext } from 'react'
import { AuthContext } from './AuthContext'

/**
 * Access the shared auth state. Must be rendered inside <AuthProvider>;
 * usage outside the provider is a programming error and throws.
 */
export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used within <AuthProvider>')
  return context
}
