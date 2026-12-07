import { Link } from 'react-router-dom'
import { CalendarClock, ChevronRight, ClipboardList, History, Package, Plus, ShoppingCart, Wrench } from 'lucide-react'
import { Card, EmptyState, StatusIndicator } from '../../../components/ui'
import type { HouseholdDemoStore } from '../useHouseholdDemoStore'
import { ACTIVITY_HISTORY_PATH } from '../navDestinations'
import { IssuePriorityBadge, IssueStatusBadge } from '../display'
import { formatDemoDate } from '../displayMeta'

/**
 * Household Resources overview — household summary, alerts for things that
 * need attention, quick actions that deep-link into the existing workflows,
 * and a recent-activity preview with a "View all activity" link (the full
 * Activity History page stays reachable, just not from the main nav).
 */

const SECTIONS = [
  { to: 'inventory/items', title: 'Inventory', description: 'Browse, add and manage shared household items.', icon: Package },
  { to: 'shopping', title: 'Shopping Lists', description: 'Plan shared purchases and track progress.', icon: ShoppingCart },
  { to: 'issues', title: 'Maintenance', description: 'Report problems and follow their resolution.', icon: Wrench },
  { to: 'bookings', title: 'Facilities', description: 'Book shared facilities in one-hour slots.', icon: CalendarClock },
  { to: 'rules', title: 'House Rules', description: 'House rules, revisions and acknowledgements.', icon: ClipboardList },
] as const

const QUICK_ACTIONS = [
  { to: 'inventory/items', label: 'Add shared item', icon: Package },
  { to: 'shopping', label: 'Create shopping list', icon: ShoppingCart },
  { to: 'issues', label: 'Report maintenance issue', icon: Wrench },
  { to: 'bookings', label: 'Book facility', icon: CalendarClock },
] as const

/** Formats an upcoming booking date+hour as a short readable string. */
function formatBookingWhen(date: string, startHour: number): string {
  const [year, month, day] = date.split('-')
  const today = new Date()
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  const tomorrow = new Date(today)
  tomorrow.setDate(tomorrow.getDate() + 1)
  const tomorrowStr = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`
  const dayLabel = date === todayStr ? 'today' : date === tomorrowStr ? 'tomorrow' : `${day}/${month}/${year}`
  return `${dayLabel} at ${String(startHour).padStart(2, '0')}:00`
}

export function OverviewSection({ store }: { store: HouseholdDemoStore }) {
  const { summary, state } = store

  const summaryCards = [
    { label: 'Shared items', value: summary.totalItems, to: 'inventory/items' },
    { label: 'Supplies tracked', value: summary.totalSupplies, to: 'inventory/supplies' },
    { label: 'Pending requests', value: summary.pendingRequests, to: 'inventory/requests' },
    { label: 'Open issues', value: summary.openIssues, to: 'issues' },
  ]

  const upcomingBookings = state.facilityBookings
    .filter((booking) => booking.status === 'upcoming' && booking.date >= new Date().toISOString().slice(0, 10))
    .sort((a, b) => a.date.localeCompare(b.date) || a.startHour - b.startHour)
    .slice(0, 3)

  const openIssues = state.issues
    .filter((issue) => issue.status === 'open' || issue.status === 'in_progress')
    .slice(0, 3)

  const alerts: Array<{ id: string; text: string }> = []
  if (summary.outOfStockCount > 0) alerts.push({ id: 'out', text: `${summary.outOfStockCount} suppl${summary.outOfStockCount === 1 ? 'y is' : 'ies are'} out of stock.` })
  if (summary.lowStockCount > 0) alerts.push({ id: 'low', text: `${summary.lowStockCount} suppl${summary.lowStockCount === 1 ? 'y is' : 'ies are'} running low.` })
  if (summary.pendingRequests > 0) alerts.push({ id: 'req', text: `${summary.pendingRequests} request${summary.pendingRequests === 1 ? ' needs' : 's need'} a response.` })
  if (upcomingBookings.length > 0) alerts.push({ id: 'book', text: `${upcomingBookings.length} upcoming booking${upcomingBookings.length === 1 ? '' : 's'} in shared facilities.` })

  return (
    <div className="space-y-4">
      <Card title="Household summary (preview)">
        <div className="grid grid-cols-2 gap-3">
          {summaryCards.map((card) => (
            <Link
              key={card.label}
              to={card.to}
              className="rounded-card border border-forest/10 bg-cream px-4 py-3 transition-colors hover:bg-mint"
            >
              <p className="text-2xl font-bold text-forest">{card.value}</p>
              <p className="text-xs text-forest/60">{card.label}</p>
            </Link>
          ))}
        </div>
        {alerts.length > 0 ? (
          <ul className="mt-4 space-y-2">
            {alerts.map((alert) => (
              <li key={alert.id}>
                <StatusIndicator tone="warning">{alert.text}</StatusIndicator>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-4 text-xs text-forest/50">Nothing needs attention right now.</p>
        )}
        <p className="mt-3 text-xs text-forest/50">All numbers come from fictional preview data in local state — not the database.</p>
      </Card>

      <Card title="Quick actions">
        <div className="grid grid-cols-2 gap-2">
          {QUICK_ACTIONS.map(({ to, label, icon: Icon }) => (
            <Link
              key={label}
              to={to}
              className="inline-flex min-h-touch items-center gap-2 rounded-control border border-forest/10 bg-cream px-3 py-2 text-sm font-medium text-forest transition-colors hover:bg-mint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage"
            >
              <Plus size={14} aria-hidden="true" className="shrink-0 text-sage" />
              <span className="inline-flex items-center gap-1.5">
                <Icon size={16} aria-hidden="true" className="shrink-0 text-forest/70" />
                <span className="text-left leading-snug">{label}</span>
              </span>
            </Link>
          ))}
        </div>
        <p className="mt-2 text-xs text-forest/50">Each quick action opens the existing workflow — no duplicated forms.</p>
      </Card>

      <div className="grid gap-3 sm:grid-cols-2">
        {SECTIONS.map((section) => (
          <Link key={section.to} to={section.to} className="group">
            <Card>
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-3">
                  <span className="flex size-touch items-center justify-center rounded-control bg-mint text-forest">
                    <section.icon size={20} aria-hidden="true" />
                  </span>
                  <div>
                    <h2 className="text-sm font-semibold text-forest">{section.title}</h2>
                    <p className="mt-0.5 text-xs text-forest/60">{section.description}</p>
                  </div>
                </div>
                <ChevronRight size={18} aria-hidden="true" className="mt-1 shrink-0 text-forest/40 transition-transform group-hover:translate-x-0.5" />
              </div>
            </Card>
          </Link>
        ))}
      </div>

      <Card
        title="Recent activity"
        actions={
          <Link
            to={ACTIVITY_HISTORY_PATH}
            className="inline-flex items-center gap-1 text-xs font-medium text-forest underline underline-offset-2 hover:text-sage focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage"
          >
            <History size={12} aria-hidden="true" /> View all activity
          </Link>
        }
      >
        {state.activity.length === 0 ? (
          <EmptyState title="No activity yet" description="Household resource actions will appear here." />
        ) : (
          <ul className="space-y-2">
            {state.activity.slice(0, 5).map((entry) => (
              <li key={entry.id} className="rounded-control border border-forest/10 bg-cream px-3 py-2">
                <p className="text-sm text-forest/80">{entry.message}</p>
                <p className="text-xs text-forest/50">{formatDemoDate(entry.createdAt)}</p>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card
        title="Open maintenance issues"
        actions={
          openIssues.length > 0 ? (
            <Link to="issues" className="text-xs font-medium text-forest underline underline-offset-2">View all issues</Link>
          ) : undefined
        }
      >
        {openIssues.length === 0 ? (
          <EmptyState title="No open issues" description="Reports awaiting action or resolution will appear here." />
        ) : (
          <ul className="space-y-2">
            {openIssues.map((issue) => (
              <li key={issue.id} className="rounded-control border border-forest/10 bg-cream px-3 py-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-medium text-forest">{issue.title}</p>
                  <div className="flex gap-1.5">
                    <IssuePriorityBadge priority={issue.priority} />
                    <IssueStatusBadge status={issue.status} />
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Upcoming bookings">
        {upcomingBookings.length === 0 ? (
          <EmptyState
            title="No upcoming bookings"
            description="Your next facility bookings will appear here."
            action={<Link to="bookings" className="text-xs font-medium text-forest underline underline-offset-2">Go to Facilities</Link>}
          />
        ) : (
          <ul className="space-y-2">
            {upcomingBookings.map((booking) => {
              const facility = state.facilities.find((entry) => entry.id === booking.facilityId)
              return (
                <li key={booking.id} className="rounded-control border border-forest/10 bg-cream px-3 py-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-medium text-forest">{facility?.name ?? 'Unknown facility'}</p>
                    <StatusIndicator tone="info">{formatBookingWhen(booking.date, booking.startHour)}</StatusIndicator>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </Card>
    </div>
  )
}
