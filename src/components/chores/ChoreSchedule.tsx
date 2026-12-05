import { useMemo } from 'react'
import type { Chore, ChoreAssignment } from '../../types/chores'
import type { DemoMember } from '../../types/chores-ui'
import { getOccurrences } from '../../utils/chores/recurrence'
import { compareChoreDates } from '../../utils/chores/dates'
import { formatDueLabel, formatLateLabel, getRecurrenceLabel } from '../../utils/chores/display'
import { ChoreAvatar, ChoreEmpty } from './ui'

export interface ChoreScheduleProps {
  chores: Chore[]
  assignments: ChoreAssignment[]
  members: DemoMember[]
  currentDate: string
  /** Days ahead to show recurring occurrences for. */
  windowDays?: number
  /** Days back to include, so late occurrences are visible. Default 7. */
  lookbackDays?: number
  assigneeName: (memberId: string | null) => string
}

interface ScheduleRow {
  chore: Chore
  dueDate: string
  assigneeId: string | null
  assigneeName: string
  status: 'pending' | 'completed' | 'overdue'
}

/**
 * Cleaning schedule: recurring chores expanded into occurrences via the
 * existing recurrence engine (getOccurrences), matched with recorded
 * assignments. Completed occurrences never show a late label — completion
 * wins over the calendar. Friendly due labels; unassigned shows "Up for
 * grabs" with a dashed checkbox, not an empty avatar.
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
          assigneeId: matched?.assigneeId ?? null,
          assigneeName: matched !== undefined ? assigneeName(matched.assigneeId) : 'Unassigned',
          status,
        })
      }
    }
    return result.sort((a, b) => compareChoreDates(a.dueDate, b.dueDate))
  }, [chores, assignments, windowStart, windowEnd, currentDate, assigneeName])

  return (
    <div className="space-y-1">
      {rows.length === 0 ? (
        <ChoreEmpty
          title="No repeating chores yet"
          description="Repeating cleaning tasks you add will appear here with their upcoming dates."
          art="calendar"
        />
      ) : (
        <ol>
          {rows.map(({ chore, dueDate, assigneeId, assigneeName: who, status }) => {
            const done = status === 'completed'
            const late = !done && status === 'overdue'
            const unassigned = assigneeId === null
            const dueLabel = done
              ? formatDueLabel(dueDate, currentDate)
              : late
                ? formatLateLabel(dueDate, currentDate)
                : formatDueLabel(dueDate, currentDate)
            return (
              <li
                key={`${chore.id}-${dueDate}`}
                className="flex items-center justify-between gap-3 border-b border-[var(--chores-hairline)] py-2 last:border-b-0"
              >
                <div className="min-w-0 flex-1">
                  <p className={`truncate text-sm ${done ? 'chore-row-title--done' : 'text-[var(--chores-charcoal)]'}`}>
                    {chore.title}
                  </p>
                  <p className={`text-xs ${late ? 'chore-row-due--late' : 'text-[var(--chores-text-faint)]'}`}>
                    {dueLabel} · {getRecurrenceLabel(chore.recurrence.pattern)}
                  </p>
                </div>
                {unassigned ? (
                  <span className="chore-pill chore-pill--pending shrink-0">Up for grabs</span>
                ) : (
                  <span title={who} className="shrink-0">
                    <ChoreAvatar memberId={assigneeId} name={who} />
                  </span>
                )}
              </li>
            )
          })}
        </ol>
      )}
      <p className="sr-only" aria-live="polite">
        {rows.length} scheduled occurrences for {members.length} household members.
      </p>
    </div>
  )
}
