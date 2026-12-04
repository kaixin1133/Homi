import { useMemo } from 'react'
import type { Chore, ChoreAssignment } from '../../types/chores'
import type { DemoMember } from '../../types/chores-ui'
import { getOccurrences } from '../../utils/chores/recurrence'
import { compareChoreDates } from '../../utils/chores/dates'
import { formatChoreDateLabel, getRecurrenceLabel } from '../../utils/chores/display'
import { Card, EmptyState, StatusIndicator, type StatusTone } from '../ui'

export interface ChoreScheduleProps {
  chores: Chore[]
  assignments: ChoreAssignment[]
  members: DemoMember[]
  currentDate: string
  /** Days ahead to show recurring occurrences for. */
  windowDays?: number
  /** Days back to include, so overdue occurrences are visible. Default 7. */
  lookbackDays?: number
  assigneeName: (memberId: string) => string
}

interface ScheduleRow {
  chore: Chore
  dueDate: string
  assigneeName: string
  status: 'pending' | 'completed' | 'overdue'
}

const STATUS_TONES: Record<ScheduleRow['status'], StatusTone> = {
  pending: 'info',
  completed: 'success',
  overdue: 'danger',
}

/**
 * Cleaning schedule: recurring chores expanded into occurrences via the
 * existing recurrence engine (getOccurrences), matched with recorded
 * assignments to derive each occurrence's status and assignee.
 */
export function ChoreSchedule({ chores, assignments, members, currentDate, windowDays = 28, lookbackDays = 7, assigneeName }: ChoreScheduleProps) {
  const windowEnd = useMemo(() => {
    const [y, m, d] = currentDate.split('-').map(Number)
    const total = new Date(Date.UTC(y, m - 1, d) + windowDays * 86_400_000)
    return `${total.getUTCFullYear()}-${String(total.getUTCMonth() + 1).padStart(2, '0')}-${String(total.getUTCDate()).padStart(2, '0')}`
  }, [currentDate, windowDays])
  const windowStart = useMemo(() => {
    const [y, m, d] = currentDate.split('-').map(Number)
    const start = new Date(Date.UTC(y, m - 1, d) - lookbackDays * 86_400_000)
    return `${start.getUTCFullYear()}-${String(start.getUTCMonth() + 1).padStart(2, '0')}-${String(start.getUTCDate()).padStart(2, '0')}`
  }, [currentDate, lookbackDays])

  const rows = useMemo<ScheduleRow[]>(() => {
    const recurring = chores.filter((chore) => chore.recurrence.pattern !== 'one-time')
    const result: ScheduleRow[] = []
    for (const chore of recurring) {
      const outcome = getOccurrences(chore, windowStart, windowEnd)
      if (!outcome.valid) continue
      for (const dueDate of outcome.occurrences) {
        // Match a recorded assignment for this chore occurrence.
        const matched = assignments.find((a) => a.choreId === chore.id && a.dueDate === dueDate)
        const status: ScheduleRow['status'] =
          matched !== undefined && matched.completedDate !== null
            ? 'completed'
            : compareChoreDates(dueDate, currentDate) < 0
              ? 'overdue'
              : 'pending'
        result.push({
          chore,
          dueDate,
          assigneeName: matched !== undefined ? assigneeName(matched.assigneeId) : 'Unassigned',
          status,
        })
      }
    }
    return result.sort((a, b) => compareChoreDates(a.dueDate, b.dueDate))
  }, [chores, assignments, windowStart, windowEnd, currentDate, assigneeName])

  return (
    <Card title="Cleaning schedule (next 4 weeks)">
      {rows.length === 0 ? (
        <EmptyState
          title="No recurring chores"
          description="Recurring cleaning tasks you add will appear here with their upcoming dates."
        />
      ) : (
        <ol className="space-y-2.5">
          {rows.map(({ chore, dueDate, assigneeName: who, status }) => (
            <li
              key={`${chore.id}-${dueDate}`}
              className="flex items-center justify-between gap-3 border-b border-forest/5 pb-2.5 last:border-b-0 last:pb-0"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-forest">{chore.title}</p>
                <p className="text-xs text-forest/60">
                  {formatChoreDateLabel(dueDate)} · {who}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span className="rounded-full bg-cream px-2 py-0.5 text-xs font-medium text-forest/70">
                  {getRecurrenceLabel(chore.recurrence.pattern)}
                </span>
                <StatusIndicator tone={STATUS_TONES[status]}>{status}</StatusIndicator>
              </div>
            </li>
          ))}
        </ol>
      )}
      <p className="sr-only" aria-live="polite">
        {rows.length} scheduled occurrences for {members.length} household members.
      </p>
    </Card>
  )
}
