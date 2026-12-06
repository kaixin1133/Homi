import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { Card } from '../components/ui'
import type { QuickAction } from './dashboard-config'

interface DashboardQuickActionsProps {
  actions: QuickAction[]
}

/** Grid of dashboard quick-action links to Core destinations. */
export function DashboardQuickActions({ actions }: DashboardQuickActionsProps) {
  return (
    <Card title="Quick actions">
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {actions.map((action) => (
          <li key={action.to}>
            <Link
              to={action.to}
              className="flex min-h-touch items-center justify-between gap-2 rounded-control border border-sage/40 px-3 py-2 text-left transition-colors hover:bg-mint"
            >
              <span className="min-w-0">
                <span className="block text-sm font-medium text-forest">{action.label}</span>
                <span className="block truncate text-xs text-forest/60">{action.description}</span>
              </span>
              <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-sage" />
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  )
}
