import type { RouteObject } from 'react-router-dom'
import { Outlet } from 'react-router-dom'
import { AppLayout, PublicLayout } from '../components/layout'
import { ProtectedRoute } from './ProtectedRoute'
import { HouseholdRequiredRoute } from './HouseholdRequiredRoute'
import { FinancePage } from '../features/finance/FinancePage'
import { ChoresPage } from '../pages/chores/ChoresPage'
import { HouseholdPage } from '../features/household/HouseholdPage'
import {
  LandingPage,
  LoginPage,
  RegisterPage,
  NotFoundPage,
  HouseholdSetupPage,
  AuthCallbackPage,
  ProfilePage,
  HomePage,
  HouseholdManagementPage,
  InvitationsPage,
} from '../pages'

/**
 * Route conventions:
 * - Public: /, /login, /register, /auth/callback (email confirmation lands
 *   here without a session; tokens are consumed by the shared client)
 * - Protected (authentication only): /household/setup, /profile
 * - Protected (authentication + validated active household): /home,
 *   /finance, /chores, /household, /household/manage,
 *   /household/invitations
 *
 * Prompt 06: /home is the Core-owned functional dashboard; /household/manage
 * is Core-owned household MEMBERSHIP administration. /household remains
 * Developer 04's household-resource module (placeholder until integration).
 */
export const routes: RouteObject[] = [
  // Vite eliminates this branch and its entire module graph in production.
  ...(import.meta.env.DEV ? [{
    path: '/dev/*',
    hydrateFallbackElement: <p role="status">Loading development preview…</p>,
    lazy: () => import('../dev/devRoutes'),
  }] : []),
  {
    element: <PublicLayout />,
    children: [
      { path: '/', element: <LandingPage /> },
      { path: '/login', element: <LoginPage /> },
      { path: '/register', element: <RegisterPage /> },
      { path: '/auth/callback', element: <AuthCallbackPage /> },
    ],
  },
  {
    element: (
      <ProtectedRoute>
        <AppLayout />
      </ProtectedRoute>
    ),
    children: [
      // Authentication-only routes: household-independent, always reachable.
      { path: '/household/setup', element: <HouseholdSetupPage /> },
      { path: '/profile', element: <ProfilePage /> },
      // Household-dependent routes: require a validated active household.
      {
        element: (
          <HouseholdRequiredRoute>
            <Outlet />
          </HouseholdRequiredRoute>
        ),
        children: [
          { path: '/home', element: <HomePage /> },
          { path: '/finance', element: <FinancePage /> },
          { path: '/chores', element: <ChoresPage /> },
          { path: '/household/*', element: <HouseholdPage /> },
          { path: '/household/manage', element: <HouseholdManagementPage /> },
          { path: '/household/invitations', element: <InvitationsPage /> },
        ],
      },
    ],
  },
  { path: '*', element: <PublicLayout><NotFoundPage /></PublicLayout> },
]
