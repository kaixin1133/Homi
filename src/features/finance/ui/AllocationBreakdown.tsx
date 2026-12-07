import { Card } from '../../../components/ui/Card'
import { formatMYR } from '../../../utils/currency'
import type { AllocationResult } from '../types'

export interface AllocationBreakdownProps {
  allocation: AllocationResult
  /** userId → display name map; falls back to the userId. */
  memberNames: Record<string, string>
}

/** Transparent per-participant allocation breakdown (PROJECT_CONTEXT.md Module 04). */
export function AllocationBreakdown({ allocation, memberNames }: AllocationBreakdownProps) {
  const nameOf = (userId: string) => memberNames[userId] ?? userId
  return (
    <Card title="Allocation breakdown">
      <p className="mb-3 text-xs uppercase tracking-wide text-forest/60">
        {allocation.method} split · {formatMYR(allocation.totalSen)} total
      </p>
      <ul className="divide-y divide-forest/10">
        {allocation.allocations.map((entry) => {
          const fixed = entry.fixedSen
          const variable = entry.variableSen
          return (
            <li key={entry.userId} className="flex items-center justify-between gap-3 py-2.5">
              <span className="text-sm font-medium">{nameOf(entry.userId)}</span>
              <span className="text-right">
                <span className="text-sm font-semibold">{formatMYR(entry.allocatedSen)}</span>
                {fixed !== undefined && variable !== undefined && (
                  <span className="block text-xs text-forest/60">
                    {formatMYR(fixed)} fixed + {formatMYR(variable)} variable
                  </span>
                )}
              </span>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}
