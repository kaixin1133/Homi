import type { RouteObject } from 'react-router-dom'
import { Outlet } from 'react-router-dom'
import { AppLayout, PublicLayout } from '../components/layout'
import { FinancePage } from '../features/finance/FinancePage'
import { ProtectedRoute } from './ProtectedRoute'
import { HouseholdRequiredRoute } from './HouseholdRequiredRoute'
import {
  LandingPage,
  LoginPage,
  RegisterPage,
  ModulePlaceholderPage,
  NotFoundPage,
  HouseholdSetupPage,
  AuthCallbackPage,
  ProfilePage,
  InvitationsPage,
} from '../pages'

/**
 * Route conventions:
 * - Public: /, /login, /register, /auth/callback (email confirmation lands
 *   here without a session; tokens are consumed by the shared client)
 * - Protected (authentication only): /household/setup, /profile
 * - Protected (authentication + validated active household): /home,
 *   /finance, /chores, /household, /household/invitations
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
          { path: '/home', element: <ModulePlaceholderPage module="Home Dashboard" /> },
          { path: '/finance', element: <FinancePage /> },
          { path: '/chores', element: <ModulePlaceholderPage module="Chores" /> },
          { path: '/household', element: <ModulePlaceholderPage module="Household" /> },
          { path: '/household/invitations', element: <InvitationsPage /> },
        ],
      },
    ],
  },
  { path: '*', element: <PublicLayout><NotFoundPage /></PublicLayout> },
]
