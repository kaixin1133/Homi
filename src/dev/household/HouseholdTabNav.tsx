import { NavLink } from 'react-router-dom'
import { HOUSEHOLD_NAV_DESTINATIONS } from './navDestinations'

/**
 * Household preview main navigation — six destinations as compact rounded
 * tabs with icon + text label, placed near the top of the page below the
 * heading. Tabs wrap naturally into additional rows on narrow mobile
 * screens (no fixed bar, no horizontal scroll, no clipped tabs). The
 * selected tab uses the Homi dark-green background with light text; the
 * inactive tabs use a light background with a subtle border. Links are
 * keyboard-reachable anchors with visible focus rings.
 */

const BASE_TAB =
  'inline-flex min-h-touch items-center gap-1.5 rounded-control border px-3 text-sm font-medium ' +
  'transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage select-none'

export function HouseholdTabNav() {
  return (
    <nav aria-label="Household preview sections" className="flex flex-wrap gap-2">
      {HOUSEHOLD_NAV_DESTINATIONS.map(({ to, label, icon: Icon }) => (
        <NavLink
          key={to}
          to={to}
          end={to === '/dev/household'}
          className={({ isActive }) =>
            `${BASE_TAB} ${
              isActive
                ? 'border-forest bg-forest text-cream'
                : 'border-forest/15 bg-surface text-forest hover:bg-mint'
            }`
          }
        >
          <Icon size={16} aria-hidden="true" />
          {label}
        </NavLink>
      ))}
    </nav>
  )
}
