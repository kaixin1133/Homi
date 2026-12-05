import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronsUpDown, Plus } from 'lucide-react'
import { useActiveHousehold } from '../../household/useActiveHousehold'

/**
 * Core-owned household switcher: shows the active household's actual name and
 * lets a multi-household user switch between their authorised memberships.
 * Selection runs through the shared provider (validated there); the UI never
 * assigns households or roles itself.
 */
export function HouseholdSwitcher() {
  const { memberships, activeHousehold, activeHouseholdId, status, switchHousehold } = useActiveHousehold()
  const [open, setOpen] = useState(false)
  const [switchingTo, setSwitchingTo] = useState<string | null>(null)

  if (status !== 'ready') {
    // Outside a validated ready state the switcher shows nothing — the route
    // guard already renders the appropriate loading/error/empty state.
    return null
  }

  const handleSwitch = async (householdId: string) => {
    if (switchingTo) return
    setSwitchingTo(householdId)
    try {
      await switchHousehold(householdId)
    } finally {
      setSwitchingTo(null)
      setOpen(false)
    }
  }

  return (
    <div className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Active household: ${activeHousehold?.name ?? 'None'}. Switch household.`}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-touch w-full items-center justify-between gap-2 rounded-control border border-forest/10 bg-surface px-3 py-2 text-sm text-forest transition-colors hover:bg-mint"
      >
        <span className="min-w-0 truncate font-semibold">
          {activeHousehold?.name || 'Untitled household'}
        </span>
        <ChevronsUpDown size={16} aria-hidden="true" className="shrink-0 text-forest/50" />
      </button>

      {open && (
        <ul role="listbox" aria-label="Your households" className="absolute z-40 mt-1 w-full overflow-hidden rounded-control border border-forest/10 bg-surface shadow-lg">
          {memberships.map((m) => (
            <li key={m.householdId} role="option" aria-selected={m.householdId === activeHouseholdId}>
              <button
                type="button"
                onClick={() => void handleSwitch(m.householdId)}
                disabled={switchingTo !== null}
                className={`flex min-h-touch w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm transition-colors hover:bg-mint ${
                  m.householdId === activeHouseholdId ? 'bg-mint font-semibold text-forest' : 'text-forest/80'
                } disabled:opacity-60`}
              >
                <span className="min-w-0 truncate">{m.household.name || 'Untitled household'}</span>
                <span className="shrink-0 text-xs text-forest/50">{m.role}</span>
              </button>
            </li>
          ))}
          <li className="border-t border-forest/10">
            <Link
              to="/household/setup"
              className="flex min-h-touch items-center gap-2 px-3 py-2 text-sm text-sage transition-colors hover:bg-mint"
              onClick={() => setOpen(false)}
            >
              <Plus size={16} aria-hidden="true" />
              Create or join another household
            </Link>
          </li>
        </ul>
      )}
    </div>
  )
}
