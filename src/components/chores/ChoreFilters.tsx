import type { ChoreStatus } from '../../types/chores'

export type ChoreFilterScope = 'all' | 'mine'

export interface ChoreFilter {
  scope: ChoreFilterScope
  status: ChoreStatus | 'all'
}

export interface ChoreFiltersProps {
  value: ChoreFilter
  onChange: (filter: ChoreFilter) => void
  /** id used to associate the group label with the status select. */
  counts: { all: number; pending: number; completed: number; overdue: number; mine: number }
}

const STATUS_OPTIONS: Array<{ value: ChoreStatus | 'all'; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'pending', label: 'Pending' },
  { value: 'completed', label: 'Completed' },
  { value: 'overdue', label: 'Overdue' },
]

export function ChoreFilters({ value, onChange, counts }: ChoreFiltersProps) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div role="group" aria-label="Filter chores by person" className="flex rounded-control border border-forest/15 bg-surface p-0.5">
        {(
          [
            { value: 'all' as const, label: `Household (${counts.all})` },
            { value: 'mine' as const, label: `Mine (${counts.mine})` },
          ]
        ).map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={value.scope === option.value}
            onClick={() => onChange({ ...value, scope: option.value })}
            className={`min-h-touch rounded-[calc(0.75rem-2px)] px-3 py-2 text-xs font-medium transition-colors ${
              value.scope === option.value
                ? 'bg-forest text-white'
                : 'text-forest/70 hover:bg-mint'
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
      <label className="flex min-h-touch items-center gap-1.5 rounded-control border border-forest/15 bg-surface px-3 text-xs font-medium text-forest/70">
        <span className="sr-only">Filter chores by status</span>
        <select
          value={value.status}
          onChange={(e) => onChange({ ...value, status: e.target.value as ChoreStatus | 'all' })}
          className="bg-transparent text-xs font-medium text-forest focus-visible:outline-none"
          aria-label="Filter chores by status"
        >
          {STATUS_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
              {option.value === 'all' ? '' : ` (${counts[option.value as ChoreStatus]})`}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}
