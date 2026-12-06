/**
 * Week view derivation (non-component exports).
 *
 * Builds the per-day chore schedule for the Week View from the EXISTING
 * recurrence engine (getOccurrences) and recorded assignments — occurrences
 * without a recorded assignment are presented as "Up for grabs" rather than
 * creating assignment records. No state is mutated, no points awarded.
 */
import { isChoreArchived, type Chore, type ChoreAssignment, type ChoreDateOnly } from '../../types/chores'
import { getOccurrences } from '../../utils/chores/recurrence'

export interface WeekChoreItem {
  /** Recorded assignment id, or `virtual-<choreId>-<date>` for unassigned occurrences. */
  id: string
  chore: Chore
  dueDate: ChoreDateOnly
  assigneeId: string | null
  /** Points from the chore definition (matches assignment workload). */
  workloadPoints: number
  completed: boolean
  completedDate: ChoreDateOnly | null
  source: 'recorded' | 'occurrence'
}

export interface WeekDay {
  date: ChoreDateOnly
  items: WeekChoreItem[]
}

export interface WeekData {
  monday: ChoreDateOnly
  sunday: ChoreDateOnly
  days: WeekDay[]
}

/**
 * Derives the week's chore schedule. For each chore:
 * - one-time chores appear on their start date (if inside the week);
 * - recurring chores expand via the recurrence engine;
 * - an occurrence with a recorded assignment (matched by choreId+dueDate)
 *   keeps that assignment's assignee/completion facts;
 * - an occurrence without a record is shown unassigned ("Up for grabs") —
 *   nothing is written back to state.
 */
export function buildWeekData(
  chores: Chore[],
  assignments: ChoreAssignment[],
  weekAnchor: ChoreDateOnly,
): WeekData {
  const { monday, sunday } = weekBounds(weekAnchor)
  const days: WeekDay[] = Array.from({ length: 7 }, (_, i) => ({
    date: shiftDate(monday, i),
    items: [],
  }))
  const byDate = new Map<string, WeekDay>(days.map((d) => [d.date, d]))
  const scheduledKeys = new Set<string>()

  for (const chore of chores) {
    if (isChoreArchived(chore)) continue
    // One-time chores only appear on their start date.
    if (chore.recurrence.pattern === 'one-time') {
      const day = byDate.get(chore.startDate)
      if (day === undefined) continue
      const recorded = assignments.find((a) => a.choreId === chore.id && a.dueDate === chore.startDate)
      day.items.push(toItem(chore, chore.startDate, recorded))
      scheduledKeys.add(`${chore.id}:${chore.startDate}`)
      continue
    }
    const outcome = getOccurrences(chore, monday, sunday)
    if (!outcome.valid) continue
    for (const date of outcome.occurrences) {
      const day = byDate.get(date)
      if (day === undefined) continue
      const recorded = assignments.find((a) => a.choreId === chore.id && a.dueDate === date)
      day.items.push(toItem(chore, date, recorded))
      scheduledKeys.add(`${chore.id}:${date}`)
    }
  }

  // An edit can change a recurring chore's future pattern while preserving
  // already assigned occurrences. Keep those explicit assignments visible
  // even when their dates no longer fall on the new recurrence pattern.
  for (const assignment of assignments) {
    const day = byDate.get(assignment.dueDate)
    if (day === undefined) continue
    const chore = chores.find((candidate) => candidate.id === assignment.choreId)
    if (chore === undefined || isChoreArchived(chore)) continue
    const key = `${chore.id}:${assignment.dueDate}`
    if (scheduledKeys.has(key)) continue
    day.items.push(toItem(chore, assignment.dueDate, assignment))
    scheduledKeys.add(key)
  }

  for (const day of days) {
    day.items.sort((a, b) => a.chore.title.localeCompare(b.chore.title) || a.id.localeCompare(b.id))
  }
  return { monday, sunday, days }
}

function toItem(chore: Chore, date: ChoreDateOnly, recorded: ChoreAssignment | undefined): WeekChoreItem {
  if (recorded !== undefined) {
    return {
      id: recorded.id,
      chore,
      dueDate: date,
      assigneeId: recorded.assigneeId,
      workloadPoints: recorded.workloadPoints,
      completed: recorded.completedDate !== null,
      completedDate: recorded.completedDate,
      source: 'recorded',
    }
  }
  return {
    id: `virtual-${chore.id}-${date}`,
    chore,
    dueDate: date,
    assigneeId: null,
    workloadPoints: chore.workloadPoints,
    completed: false,
    completedDate: null,
    source: 'occurrence',
  }
}

function weekBounds(anchor: ChoreDateOnly): { monday: string; sunday: string } {
  const t = toUtc(anchor)
  const dow = new Date(t).getUTCDay()
  const offset = dow === 0 ? -6 : 1 - dow
  const monday = t + offset * 86_400_000
  return { monday: fromUtc(monday), sunday: fromUtc(monday + 6 * 86_400_000) }
}

function shiftDate(date: ChoreDateOnly, days: number): string {
  return fromUtc(toUtc(date) + days * 86_400_000)
}

function toUtc(date: string): number {
  const [y, m, d] = date.split('-').map(Number)
  return Date.UTC(y!, m! - 1, d!)
}

function fromUtc(ms: number): string {
  const d = new Date(ms)
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
}
