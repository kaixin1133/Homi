/**
 * Chores page state contract and helpers (non-component exports).
 *
 * Split from ChoresPageProvider.tsx so react-refresh rules stay satisfied:
 * this file holds only types, the context, and the pure filter helper.
 */
import { createContext, useContext } from 'react'
import type { ChoreCardData } from '../../types/chores-ui'
import { isAssignmentOpen, type ChoreAssignment } from '../../types/chores'
import type { ChoreDraft, MaybePromise, MutationResult, UseChoresDemoStateReturn } from '../../hooks/useChoresDemoState'

export type Overlay =
  | { kind: 'none' }
  | { kind: 'create' }
  | {
      kind: 'edit'
      choreId: string
      /**
       * The chore row version OBSERVED when the edit form was opened — the
       * optimistic-concurrency token the eventual submit compares against.
       * Captured at open time (not read at submit time) so a background
       * refresh between opening and submitting cannot silently revalidate
       * the user's edit against a newer version. Undefined for session-local
       * state (no server rows).
       */
      observedVersion?: string
    }
  | { kind: 'detail'; assignmentId: string }
  /**
   * Archive confirmation for a chore (explicit Confirm/Cancel; archival is
   * reversible in the domain but never without a deliberate user decision).
   */
  | { kind: 'archive-confirm'; choreId: string }
  /**
   * Assign an open occurrence (chore + due date) to a member — the explicit
   * action that turns an unassigned/missed occurrence into an assignment.
   */
  | {
      kind: 'assign'
      choreId: string
      dueDate: string
      missed: boolean
      /** Open assignee seen when the sheet opened (null = none) — stale-write guard. */
      expectedAssigneeId: string | null
    }

export interface ChoresPageContextValue {
  chores: UseChoresDemoStateReturn
  overlay: Overlay
  openCreate: () => void
  openEdit: (choreId: string) => void
  openDetail: (assignmentId: string) => void
  /** Opens the archive confirmation for a chore. */
  openArchiveConfirm: (choreId: string) => void
  /** Opens the assign sheet for an open occurrence. */
  openAssign: (choreId: string, dueDate: string, missed: boolean) => void
  closeOverlay: () => void
  submitDraft: (draft: ChoreDraft) => Promise<void>
  completeChore: (assignmentId: string) => Promise<boolean>
  applyAllocation: UseChoresDemoStateReturn['applyAllocation']
  /** Confirms archiving the chore in the open archive-confirm overlay. */
  confirmArchive: () => Promise<void>
  /** Assigns the occurrence in the open assign overlay to the given member. */
  assignTo: (memberId: string) => MaybePromise<MutationResult>
}

export const ChoresPageContext = createContext<ChoresPageContextValue | null>(null)

/** Access to the shared chores page state (demo household + overlays). */
export function useChoresPage(): ChoresPageContextValue {
  const value = useContext(ChoresPageContext)
  if (value === null) throw new Error('useChoresPage must be used within ChoresPageProvider')
  return value
}

/** Filters chore cards by household or current-member scope. */
export function filterChoreCards(
  cards: ChoreCardData[],
  currentUserId: string,
  scope: 'all' | 'mine',
): ChoreCardData[] {
  return cards.filter((card) => {
    if (scope === 'mine' && card.assignment.assigneeId !== currentUserId) return false
    return true
  })
}

export interface CollapsedRecurringResult {
  /** Open daily/weekly rows collapsed to the latest occurrence per chore. */
  cards: ChoreCardData[]
  /** assignmentId → friendly "Missed yesterday" note for kept rows. */
  missedNotes: Record<string, string>
}/**
 * Presentation-only collapse for the To do list: for daily/weekly recurring
 * chores, keep only the latest OPEN occurrence per chore and summarise the
 * earlier missed ones as a note ("Missed yesterday") on that row. Completed
 * occurrences, one-time and monthly chores pass through untouched, and no
 * assignment records are modified — this only changes what the list renders.
 */
export function collapseRecurringOpenCards(
  cards: ChoreCardData[],
  currentDate: string,
): CollapsedRecurringResult {
  const open = cards.filter((c) => c.status !== 'completed')
  const done = cards.filter((c) => c.status === 'completed')
  const recurringGroups = new Map<string, ChoreCardData[]>()
  const passthrough: ChoreCardData[] = []
  for (const card of open) {
    const pattern = card.chore.recurrence.pattern
    if (pattern === 'daily' || pattern === 'weekly') {
      const group = recurringGroups.get(card.chore.id) ?? []
      group.push(card)
      recurringGroups.set(card.chore.id, group)
    } else {
      passthrough.push(card)
    }
  }
  const kept: ChoreCardData[] = []
  const missedNotes: Record<string, string> = {}
  const toTime = (date: string): number => {
    const [y, m, d] = date.split('-').map(Number)
    return Date.UTC(y!, m! - 1, d!)
  }
  const DAY_MS = 86_400_000
  for (const group of recurringGroups.values()) {
    const sorted = [...group].sort((a, b) => toTime(a.assignment.dueDate) - toTime(b.assignment.dueDate))
    const latest = sorted[sorted.length - 1]!
    kept.push(latest)
    const missed = sorted.slice(0, -1)
    if (missed.length > 0) {
      const mostRecentMissed = missed[missed.length - 1]!
      const days = Math.round((toTime(currentDate) - toTime(mostRecentMissed.assignment.dueDate)) / DAY_MS)
      const when = days === 1 ? 'yesterday' : days === 2 ? '2 days ago' : `${days} days ago`
      const extra = missed.length > 1 ? ` (+${missed.length - 1} more)` : ''
      missedNotes[latest.assignment.id] = `Missed ${when}${extra}`
    }
  }
  // Preserve the card order (incomplete by due date) of the incoming list.
  const collapsedOpen = [...passthrough, ...kept].sort(
    (a, b) => toTime(a.assignment.dueDate) - toTime(b.assignment.dueDate),
  )
  return { cards: [...collapsedOpen, ...done], missedNotes }
}

/* --- Week view helpers (date-only, Monday-start) --------------------------- */

const WEEK_DAY_MS = 86_400_000

function toUtc(date: string): number {
  const [y, m, d] = date.split('-').map(Number)
  return Date.UTC(y!, m! - 1, d!)
}

function fromUtc(ms: number): string {
  const d = new Date(ms)
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
}

/** Monday-start week containing the given date. Returns [monday, sunday]. */
export function getWeekBounds(date: string): { monday: string; sunday: string } {
  const t = toUtc(date)
  const dow = new Date(t).getUTCDay() // 0=Sun … 6=Sat
  const offsetToMonday = dow === 0 ? -6 : 1 - dow
  const monday = t + offsetToMonday * WEEK_DAY_MS
  return { monday: fromUtc(monday), sunday: fromUtc(monday + 6 * WEEK_DAY_MS) }
}

/** The seven dates of the Monday-start week containing `date`. */
export function getWeekDates(date: string): string[] {
  const { monday } = getWeekBounds(date)
  const t = toUtc(monday)
  return Array.from({ length: 7 }, (_, i) => fromUtc(t + i * WEEK_DAY_MS))
}

/** Shift a date by whole weeks (date-only, no timezone math). */
export function addWeeks(date: string, weeks: number): string {
  return fromUtc(toUtc(date) + weeks * 7 * WEEK_DAY_MS)
}

/** Short Monday-first weekday labels for the week pills/columns. */
export const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const

/**
 * The OPEN assignee of an occurrence (chore + due date), or null when it is
 * unassigned. Captured when a user starts an assign/allocate action and sent
 * back as `expectedAssigneeId`, so a stale action cannot overwrite a newer one.
 */
export function openAssigneeId(assignments: ReadonlyArray<ChoreAssignment>, choreId: string, dueDate: string): string | null {
  return assignments.find((a) => a.choreId === choreId && a.dueDate === dueDate && isAssignmentOpen(a))?.assigneeId ?? null
}
