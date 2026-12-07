import {
  CalendarDays,
  ClipboardList,
  Home,
  Scale,
  ShoppingCart,
  Wrench,
  type LucideIcon,
} from 'lucide-react'

/**
 * Main navigation destinations for the /dev/household preview (demo UI task):
 * six rounded tab destinations with interactive icons, rendered near the top
 * of the page under the heading, wrapping into rows on narrow screens.
 * Activity History stays out of the main navigation (accessed from the
 * Overview preview). Non-component exports live here (react-refresh).
 */

export interface HouseholdNavDestination {
  /** Absolute path of the destination. */
  to: string
  /** Label shown beside the icon (and used as the accessible name). */
  label: string
  icon: LucideIcon
}

export const HOUSEHOLD_NAV_DESTINATIONS: HouseholdNavDestination[] = [
  { to: '/dev/household', label: 'Overview', icon: Home },
  { to: '/dev/household/inventory', label: 'Inventory', icon: ClipboardList },
  { to: '/dev/household/shopping', label: 'Shopping Lists', icon: ShoppingCart },
  { to: '/dev/household/issues', label: 'Maintenance', icon: Wrench },
  { to: '/dev/household/bookings', label: 'Facilities', icon: CalendarDays },
  { to: '/dev/household/rules', label: 'House Rules', icon: Scale },
]

/** Route of the full activity-history page (kept out of the main nav). */
export const ACTIVITY_HISTORY_PATH = '/dev/household/activity'
