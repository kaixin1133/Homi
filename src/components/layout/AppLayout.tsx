import type { ReactNode } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { BottomNav, SidebarNav } from './Navigation'
import { HouseholdSwitcher } from './HouseholdSwitcher'
import { NAV_ITEMS } from './nav-items'

function titleForPath(pathname: string): string {
  if (pathname.startsWith('/household/setup')) return 'Household setup'
  if (pathname.startsWith('/household/invitations')) return 'Invitations'
  if (pathname.startsWith('/household/manage')) return 'Household management'
  const item = NAV_ITEMS.find((nav) => pathname.startsWith(nav.to))
  return item ? item.label : 'homi.'
}

/**
 * Application shell for authenticated (protected) routes.
 * Mobile: sticky header + fixed bottom navigation.
 * Desktop (lg+): sidebar navigation with main content area.
 */
export function AppLayout() {
  const { pathname } = useLocation()
  const pageTitle = titleForPath(pathname)

  return (
    <div className="flex min-h-dvh">
      <SidebarNav />
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile-only top header with the household switcher */}
        <header className="safe-top sticky top-0 z-30 border-b border-forest/10 bg-cream/95 backdrop-blur lg:hidden">
          <div className="homi-container flex min-h-touch items-center gap-3 py-1.5">
            <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-control bg-forest text-xs font-bold text-cream">
              h
            </span>
            <span className="shrink-0 text-base font-bold text-forest">homi.</span>
            <div className="ml-auto w-40 sm:w-56">
              <HouseholdSwitcher />
            </div>
          </div>
        </header>
        <span className="sr-only" role="heading" aria-level={1}>
          {pageTitle}
        </span>
        <main className="homi-container flex-1 pb-24 pt-4 lg:pb-8">
          <Outlet />
        </main>
        <BottomNav />
      </div>
    </div>
  )
}

/** Layout for public routes (login/register/landing): no app navigation. */
export function PublicLayout({ children }: { children?: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-cream">
      <main className="homi-container flex flex-1 flex-col py-6">{children ?? <Outlet />}</main>
    </div>
  )
}
