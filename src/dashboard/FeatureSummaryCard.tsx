import { Link } from 'react-router-dom'
import { ChevronRight, Clock } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Card } from '../components/ui'

export interface FeatureSummaryCardProps {
  title: string
  description: string
  to: string
  icon: LucideIcon
  /**
   * Summary rows to render once the owning module integrates. Until then
   * the caller passes an empty array and the pending-integration state is
   * shown — never fabricated statistics.
   */
  rows: Array<{ label: string; value: string }>
}

/**
 * Reusable feature summary card for the dashboard. Renders real summary
 * rows when a feature module provides them; with no rows it shows an
 * honest "pending integration" state labelled per the actual module
 * ownership (Finance — Dev 02, Chores — Dev 03, Resources — Dev 04).
 */
export function FeatureSummaryCard({ title, description, to, icon: Icon, rows }: FeatureSummaryCardProps) {
  const hasSummary = rows.length > 0
  return (
    <Card>
      <div className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <span aria-hidden="true" className="flex size-touch items-center justify-center rounded-control bg-mint text-sage">
              <Icon size={18} />
            </span>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-forest">{title}</h3>
              <p className="text-xs text-forest/60">{description}</p>
            </div>
          </div>
        </div>
        {hasSummary ? (
          <dl className="space-y-1.5">
            {rows.map((row) => (
              <div key={row.label} className="flex items-center justify-between text-sm">
                <dt className="text-forest/70">{row.label}</dt>
                <dd className="font-semibold text-forest">{row.value}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="flex items-center gap-1.5 rounded-control bg-cream px-3 py-2 text-xs text-forest/60">
            <Clock size={14} aria-hidden="true" className="shrink-0 text-forest/40" />
            Coming soon — this module has not been integrated yet.
          </p>
        )}
        <Link
          to={to}
          className="flex min-h-touch items-center justify-between gap-2 rounded-control border border-sage/40 px-3 py-2 text-sm font-medium text-sage transition-colors hover:bg-mint"
        >
          Open {title.toLowerCase()}
          <ChevronRight size={16} aria-hidden="true" />
        </Link>
      </div>
    </Card>
  )
}
