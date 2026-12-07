import { Link } from 'react-router-dom'
import { ChevronRight, Package, ShoppingCart, Wrench, ClipboardList } from 'lucide-react'
import { Card, EmptyState, StatusIndicator } from '../../../components/ui'
import type { HouseholdDemoStore } from '../useHouseholdDemoStore'
import { IssuePriorityBadge, IssueStatusBadge } from '../display'
import { formatDemoDate } from '../displayMeta'

/**
 * Household Resources overview — summary cards, alerts and recent activity
 * for the /dev/household preview (fictional demo data only).
 */

const SECTIONS = [
  { to: 'items', title: 'Shared Items', description: 'Browse, add and manage shared household items.', icon: Package },
  { to: 'supplies', title: 'Supplies', description: 'Track consumable stock and low-stock alerts.', icon: ShoppingCart },
  { to: 'requests', title: 'Requests', description: 'Request shared items and track their status.', icon: ClipboardList },
  { to: 'issues', title: 'Issues & Maintenance', description: 'Report problems and follow their resolution.', icon: Wrench },
] as const

export function OverviewSection({ store }: { store: HouseholdDemoStore }) {
  const { summary, state } = store

  const summaryCards = [
    { label: 'Shared items', value: summary.totalItems, to: 'items' },
    { label: 'Supplies tracked', value: summary.totalSupplies, to: 'supplies' },
    { label: 'Pending requests', value: summary.pendingRequests, to: 'requests' },
    { label: 'Open issues', value: summary.openIssues, to: 'issues' },
  ]

  const alerts: Array<{ id: string; text: string }> = []
  if (summary.outOfStockCount > 0) alerts.push({ id: 'out', text: `${summary.outOfStockCount} suppl${summary.outOfStockCount === 1 ? 'y is' : 'ies are'} out of stock.` })
  if (summary.lowStockCount > 0) alerts.push({ id: 'low', text: `${summary.lowStockCount} suppl${summary.lowStockCount === 1 ? 'y is' : 'ies are'} running low.` })
  if (summary.pendingRequests > 0) alerts.push({ id: 'req', text: `${summary.pendingRequests} request${summary.pendingRequests === 1 ? ' needs' : 's need'} a response.` })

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
        actions={<Link to="activity" className="text-xs font-medium text-forest underline underline-offset-2">View all</Link>}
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

      <Card title="Urgent & high-priority issues">
        {state.issues.filter((issue) => issue.priority === 'urgent' || issue.priority === 'high').length === 0 ? (
          <EmptyState title="No urgent issues" description="High and urgent priority reports will appear here." />
        ) : (
          <ul className="space-y-2">
            {state.issues
              .filter((issue) => issue.priority === 'urgent' || issue.priority === 'high')
              .map((issue) => (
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
    </div>
  )
}
