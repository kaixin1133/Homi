import { NavLink, Navigate, Route, Routes } from 'react-router-dom'
import { DEMO_CURRENT_USER_ID, DEMO_HOUSEHOLD_NAME, demoMemberName } from '../household/demoData'
import { useHouseholdDemoStore } from '../household/useHouseholdDemoStore'
import { OverviewSection } from '../household/sections/OverviewSection'
import { SharedItemsSection } from '../household/sections/SharedItemsSection'
import { SuppliesSection } from '../household/sections/SuppliesSection'
import { RequestsSection } from '../household/sections/RequestsSection'
import { IssuesSection } from '../household/sections/IssuesSection'
import { ActivityHistorySection } from '../household/sections/ActivityHistorySection'
import { ShoppingSection } from '../household/sections/ShoppingSection'
import { BookingsSection } from '../household/sections/BookingsSection'
import { HouseRulesSection } from '../household/sections/HouseRulesSection'

/**
 * Developer 04 — Household Resources preview entry mounted at /dev/household/*.
 * Entirely demo-based: fictional members, local state, no Supabase calls and
 * no production routing impact. The section pages are kept data-source
 * agnostic so the future approved service layer can replace the demo store.
 */

const SECTION_TABS: Array<{ to: string; label: string; end?: boolean }> = [
  { to: '/dev/household', label: 'Overview', end: true },
  { to: '/dev/household/items', label: 'Shared Items' },
  { to: '/dev/household/supplies', label: 'Supplies' },
  { to: '/dev/household/requests', label: 'Requests' },
  { to: '/dev/household/issues', label: 'Issues & Maintenance' },
  { to: '/dev/household/activity', label: 'Activity History' },
  { to: '/dev/household/shopping', label: 'Shopping Lists' },
  { to: '/dev/household/bookings', label: 'Facility Booking' },
  { to: '/dev/household/rules', label: 'House Rules' },
]

export default function HouseholdPreview() {
  const store = useHouseholdDemoStore(DEMO_CURRENT_USER_ID)

  return (
    <div className="space-y-4">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold text-forest">Household Resources</h1>
        <p className="text-sm text-forest/70">
          Shared items, supplies, requests and maintenance for <span className="font-medium">{DEMO_HOUSEHOLD_NAME}</span>.
        </p>
        <p className="text-xs text-forest/50">
          Development preview · acting as <span className="font-medium">{demoMemberName(DEMO_CURRENT_USER_ID)}</span> · every record on this page is fictional and stored only in local state.
        </p>
      </header>

      <nav aria-label="Household preview sections" className="flex flex-wrap gap-2">
        {SECTION_TABS.map((tab) => (
          <NavLink
            key={tab.to}
            to={tab.to}
            end={tab.end}
            className={({ isActive }) =>
              `inline-flex min-h-touch items-center rounded-control px-3 text-sm font-medium transition-colors ${
                isActive ? 'bg-forest text-cream' : 'bg-surface text-forest border border-forest/15 hover:bg-mint'
              }`
            }
          >
            {tab.label}
          </NavLink>
        ))}
      </nav>

      <Routes>
        <Route index element={<OverviewSection store={store} />} />
        <Route path="items" element={<SharedItemsSection store={store} />} />
        <Route path="supplies" element={<SuppliesSection store={store} />} />
        <Route path="requests" element={<RequestsSection store={store} />} />
        <Route path="issues" element={<IssuesSection store={store} />} />
        <Route path="activity" element={<ActivityHistorySection activity={store.state.activity} />} />
        <Route path="shopping" element={<ShoppingSection store={store} />} />
        <Route path="bookings" element={<BookingsSection store={store} />} />
        <Route path="rules" element={<HouseRulesSection store={store} />} />
        <Route path="*" element={<Navigate to="/dev/household" replace />} />
      </Routes>
    </div>
  )
}
