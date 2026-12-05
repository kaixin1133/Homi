import type { ChoreStatus } from '../../types/chores'

export type ChoreFilterScope = 'all' | 'mine'

export interface ChoreFilter {
  scope: ChoreFilterScope
  status: ChoreStatus | 'all'
}

export interface ChoreFiltersProps {
  value: ChoreFilter
  onChange: (filter: ChoreFilter) => void
  counts: { all: number; pending: number; completed: number; overdue: number; mine: number }
}

/**
 * Two friendly filter chips: Everyone (default) and Mine (the signed-in
 * member's chores). Scope only — the grouped To-do list always shows every
 * open status in its Late/Today/This week/Done sections.
 */
export function ChoreFilters({ value, onChange, counts }: ChoreFiltersProps) {
  const options: Array<{ id: ChoreFilterScope; label: string; count: number }> = [
    { id: 'all', label: 'Everyone', count: counts.all },
    { id: 'mine', label: 'Mine', count: counts.mine },
  ]
  return (
    <div className="chore-chips" role="group" aria-label="Filter chores by person">
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={value.scope === option.id}
          onClick={() => onChange({ ...value, scope: option.id })}
          className="chore-chip-btn"
        >
          {option.label}
          <span aria-hidden="true" className="tabular-nums opacity-70">
            {option.count}
          </span>
        </button>
      ))}
    </div>
  )
}
