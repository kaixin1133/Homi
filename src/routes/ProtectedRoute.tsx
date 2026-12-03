import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'

export interface ProtectedRouteProps {
  children: ReactNode
}

/**
 * Guards protected routes. Authentication will be integrated in a later
 * module (Module 01); until then there is no session, so the guard always
 * redirects to /login.
 */
export function ProtectedRoute({ children }: ProtectedRouteProps) {
  const location = useLocation()
  const isAuthenticated = false

  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />
  }

  return <>{children}</>
}
