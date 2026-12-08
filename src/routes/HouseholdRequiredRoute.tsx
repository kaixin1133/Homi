import { Fragment, type ReactNode } from 'react'
import { Navigate, useLocation, Link } from 'react-router-dom'
import { Button, Card, LoadingIndicator } from '../components/ui'
import { useActiveHousehold } from '../household/useActiveHousehold'

export interface HouseholdRequiredRouteProps {
  children: ReactNode
}

/**
 * Membership-aware guard for household-dependent routes (Prompt 05).
 * Requires: authentication (enforced by ProtectedRoute above it in the route
 * tree) PLUS a validated active household.
 *
 * - auth-loading/loading/household-loading: full loading state.
 * - unauthenticated: delegated back to /login (ProtectedRoute normally
 *   handles this; kept as a safety net without loops).
 * - error/invalidated: explicit error + retry; profile/logout remain
 *   reachable (those routes are household-independent).
 * - empty: redirect to /household/setup (confirmed zero memberships only).
 * - ready: render children with a validated active household.
 */
export function HouseholdRequiredRoute({ children }: HouseholdRequiredRouteProps) {
  const { status, refreshMemberships, scopeGeneration } = useActiveHousehold()
  const location = useLocation()

  if (status === 'auth-loading' || status === 'loading' || status === 'household-loading') {
    return (
      <div className="flex min-h-dvh flex-1 items-center justify-center">
        <LoadingIndicator label="Preparing your household…" />
      </div>
    )
  }

  if (status === 'unauthenticated') {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />
  }

  if (status === 'error' || status === 'invalidated') {
    return (
      <div className="flex min-h-dvh flex-1 items-center justify-center p-6">
        <Card>
          <div className="flex flex-col gap-3">
            <p role="alert" className="text-sm text-red-700">
              Could not load your household information.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => void refreshMemberships()}>Retry</Button>
              <Link to="/profile">
                <Button variant="secondary">Go to profile</Button>
              </Link>
            </div>
          </div>
        </Card>
      </div>
    )
  }

  if (status === 'empty') {
    return <Navigate to="/household/setup" replace state={{ householdRequired: true }} />
  }

  return <Fragment key={scopeGeneration}>{children}</Fragment>
}
