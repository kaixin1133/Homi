import { NavLink } from 'react-router-dom'
import { NAV_ITEMS } from './nav-items'
import { HouseholdSwitcher } from './HouseholdSwitcher'


const linkClasses = ({ isActive }: { isActive: boolean }) =>
  `flex min-h-touch flex-1 flex-col items-center justify-center gap-1 rounded-control px-2 py-1.5 ` +
  `text-[0.6875rem] font-medium transition-colors ` +
  `${isActive ? 'text-forest' : 'text-forest/50 hover:text-forest/80'}`

/** Fixed bottom navigation shown on mobile (< lg). NavLink sets aria-current automatically. */
export function BottomNav() {
  return (
    <nav
      aria-label="Primary navigation"
      className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-forest/10 bg-surface/95 backdrop-blur lg:hidden"
    >
      <ul className="homi-container flex items-stretch">
        {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
          <li key={to} className="flex-1">
            <NavLink to={to} className={linkClasses}>
              {({ isActive }) => (
                <>
                  <span
                    aria-hidden="true"
                    className={`flex size-touch items-center justify-center rounded-full ${isActive ? 'bg-mint' : ''}`}
                  >
                    <Icon size={20} strokeWidth={isActive ? 2.25 : 1.75} />
                  </span>
                  <span>{label}</span>
                </>
              )}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}

/** Sidebar navigation shown on desktop (>= lg). */
export function SidebarNav() {
  return (
    <nav
      aria-label="Primary navigation"
      className="hidden w-60 shrink-0 flex-col gap-1 border-r border-forest/10 bg-surface p-4 lg:flex"
    >
      <div className="mb-4 flex items-center gap-2 px-2 pt-2">
        <span aria-hidden="true" className="flex size-9 items-center justify-center rounded-control bg-forest text-sm font-bold text-cream">
          h
        </span>
        <span className="text-lg font-bold text-forest">homi.</span>
      </div>
      <div className="mb-4 px-1">
        <HouseholdSwitcher />
      </div>
      {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
        <NavLink
          key={to}
          to={to}
          className={({ isActive }) =>
            `flex min-h-touch items-center gap-3 rounded-control px-3 py-2 text-sm font-medium transition-colors ` +
            `${isActive ? 'bg-mint text-forest' : 'text-forest/60 hover:bg-cream hover:text-forest'}`
          }
        >
          <Icon size={18} aria-hidden="true" />
          {label}
        </NavLink>
      ))}
    </nav>
  )
}
