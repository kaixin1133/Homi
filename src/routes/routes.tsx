import type { RouteObject } from 'react-router-dom'
import { AppLayout, PublicLayout } from '../components/layout'
import { ProtectedRoute } from './ProtectedRoute'
import {
  LandingPage,
  LoginPage,
  RegisterPage,
  ModulePlaceholderPage,
  NotFoundPage,
  HouseholdSetupPage,
} from '../pages'

/**
 * Route conventions:
 * - Public: /, /login, /register
 * - Protected (require future authentication): /household/setup, /home,
 *   /finance, /chores, /household, /profile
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
      { path: '/household/setup', element: <HouseholdSetupPage /> },
    ],
  },
  {
    element: (
      <ProtectedRoute>
        <AppLayout />
      </ProtectedRoute>
    ),
    children: [
      { path: '/home', element: <ModulePlaceholderPage module="Home Dashboard" /> },
      { path: '/finance', element: <ModulePlaceholderPage module="Finance" /> },
      { path: '/chores', element: <ModulePlaceholderPage module="Chores" /> },
      { path: '/household', element: <ModulePlaceholderPage module="Household" /> },
      { path: '/profile', element: <ModulePlaceholderPage module="Profile" /> },
    ],
  },
  { path: '*', element: <PublicLayout><NotFoundPage /></PublicLayout> },
]
