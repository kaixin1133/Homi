import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../auth'
import { LoadingIndicator, ErrorState } from '../components/ui'

export interface ProtectedRouteProps {
  children: ReactNode
}

/**
 * Guards protected routes using the real auth provider state.
 * - authLoading: full-screen loading (no login-page flash).
 * - Signed out: redirect to /login preserving the intended path.
 * - Unconfigured Supabase: explicit configuration error, not a redirect loop.
 */
export function ProtectedRoute({ children }: ProtectedRouteProps) {
  const { currentUser, authLoading, configMissing } = useAuth()
  const location = useLocation()

  if (configMissing) {
    return (
      <div className="flex min-h-dvh flex-1 items-center justify-center p-6">
        <ErrorState
          title="Configuration required"
          description="Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your .env file — see .env.example."
        />
      </div>
    )
  }

  if (authLoading) {
    return (
      <div className="flex min-h-dvh flex-1 items-center justify-center">
        <LoadingIndicator label="Signing you in…" />
      </div>
    )
  }

  if (!currentUser) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />
  }

  return <>{children}</>
}
