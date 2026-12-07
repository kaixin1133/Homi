import { Navigate, Route, Routes } from 'react-router-dom'
import { DEMO_CURRENT_USER_ID, DEMO_HOUSEHOLD_NAME, demoMemberName } from '../household/demoData'
import { useHouseholdDemoStore } from '../household/useHouseholdDemoStore'
import { HouseholdTabNav } from '../household/HouseholdTabNav'
import { OverviewSection } from '../household/sections/OverviewSection'
import { InventorySection } from '../household/sections/InventorySection'
import { IssuesSection } from '../household/sections/IssuesSection'
import { ActivityHistorySection } from '../household/sections/ActivityHistorySection'
import { ShoppingSection } from '../household/sections/ShoppingSection'
import { BookingsSection } from '../household/sections/BookingsSection'
import { HouseRulesSection } from '../household/sections/HouseRulesSection'
import { ACTIVITY_HISTORY_PATH } from '../household/navDestinations'

/**
 * Developer 04 — Household Resources preview entry mounted at /dev/household/*.
 * Entirely demo-based: fictional members, local state, no Supabase calls and
 * no production routing impact. The section pages are kept data-source
 * agnostic so the future approved service layer can replace the demo store.
 *
 * Demo UI task: app header with the homi. logo, six rounded main-navigation
 * tabs placed below the heading (wrapping on narrow screens), Inventory
 * grouping (Items/Supplies/Requests) and Activity History kept out of the
 * main navigation but fully reachable from the Overview preview. Legacy
 * /items /supplies /requests paths redirect into the Inventory hub so old
 * links keep working.
 */

export default function HouseholdPreview() {
  const store = useHouseholdDemoStore(DEMO_CURRENT_USER_ID)

  return (
    <div className="space-y-4">
      <header className="space-y-1">
        <div className="flex items-center gap-3">
          <img src="/icons/logo.svg" alt="" width={40} height={40} aria-hidden="true" className="shrink-0 rounded-control" />
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-2xl font-bold leading-tight text-forest">Household Resources</h1>
            <p className="truncate text-xs text-forest/60">
              {DEMO_HOUSEHOLD_NAME} · acting as <span className="font-medium">{demoMemberName(DEMO_CURRENT_USER_ID)}</span>
            </p>
          </div>
        </div>
        <p className="text-xs text-forest/50">
          Development preview · every record on this page is fictional and stored only in local state.
        </p>
      </header>

      <HouseholdTabNav />

      <Routes>
        <Route index element={<OverviewSection store={store} />} />
        <Route path="inventory/*" element={<InventorySection store={store} />} />
        <Route path="items" element={<Navigate to="inventory/items" replace />} />
        <Route path="supplies" element={<Navigate to="inventory/supplies" replace />} />
        <Route path="requests" element={<Navigate to="inventory/requests" replace />} />
        <Route path="issues" element={<IssuesSection store={store} />} />
        <Route path={ACTIVITY_HISTORY_PATH.replace('/dev/household/', '')} element={<ActivityHistorySection activity={store.state.activity} />} />
        <Route path="shopping" element={<ShoppingSection store={store} />} />
        <Route path="bookings" element={<BookingsSection store={store} />} />
        <Route path="rules" element={<HouseRulesSection store={store} />} />
        <Route path="*" element={<Navigate to="/dev/household" replace />} />
      </Routes>
    </div>
  )
}
