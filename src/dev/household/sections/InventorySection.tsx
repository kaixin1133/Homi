import { Navigate, NavLink, Route, Routes } from 'react-router-dom'
import { Boxes, Package, ClipboardList } from 'lucide-react'
import type { HouseholdDemoStore } from '../useHouseholdDemoStore'
import { SharedItemsSection } from './SharedItemsSection'
import { SuppliesSection } from './SuppliesSection'
import { RequestsSection } from './RequestsSection'

/**
 * Inventory hub (demo UI task C): the three existing inventory workflows —
 * Shared Items, Supplies and Requests — grouped under one destination with
 * internal rounded tabs (same style as the main navigation). Each tab
 * renders the existing section component unchanged.
 */

const INVENTORY_TABS = [
  { to: '/dev/household/inventory/items', label: 'Items', icon: Package },
  { to: '/dev/household/inventory/supplies', label: 'Supplies', icon: Boxes },
  { to: '/dev/household/inventory/requests', label: 'Requests', icon: ClipboardList },
] as const

const BASE_TAB =
  'inline-flex min-h-touch items-center gap-1.5 rounded-control border px-3 text-sm font-medium ' +
  'transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage select-none'

export function InventorySection({ store }: { store: HouseholdDemoStore }) {
  return (
    <div className="space-y-4">
      <h2 className="text-xl font-bold text-forest">Inventory</h2>
      <nav aria-label="Inventory sections" className="flex flex-wrap gap-2">
        {INVENTORY_TABS.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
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
      <Routes>
        <Route index element={<Navigate to="items" replace />} />
        <Route path="items" element={<SharedItemsSection store={store} />} />
        <Route path="supplies" element={<SuppliesSection store={store} />} />
        <Route path="requests" element={<RequestsSection store={store} />} />
      </Routes>
    </div>
  )
}
