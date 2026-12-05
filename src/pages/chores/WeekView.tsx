import { useMemo, useState, type ReactElement } from 'react'
import { Check, ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import type { ChoreCardData } from '../../types/chores-ui'
import type { UseChoresDemoStateReturn } from '../../hooks/useChoresDemoState'
import type { ChoreFilterScope } from '../../components/chores/ChoreFilters'
import { ChoreCard } from '../../components/chores'
import { ChoreButton, ChoreEmpty } from '../../components/chores/ui'
import { getChoreDayDiff } from '../../utils/chores/display'
import { buildWeekData, type WeekChoreItem, type WeekData } from './WeekViewData'
import { getWeekDates, WEEKDAY_LABELS } from './chores-page-context'

/**
 * Timetable-style Week View inside Chores → To do.
 *
 * Mobile (<1024px): seven day pills with chore-count dots, the selected
 * day's chores as existing ChoreCard rows. Desktop (≥1024px): a weekly rota
 * grid — one row per member plus "Up for grabs", Monday–Sunday columns.
 * Both derive from buildWeekData (existing recurrence engine + recorded
 * assignments; no records are created or mutated here). Completion flows
 * through the parent's existing handler.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const

function dayIndex(date: string): number {
  const [y, m, d] = date.split('-').map(Number)
  const dow = new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay()
  return dow === 0 ? 6 : dow - 1
}

function formatDayNumber(date: string): string {
  return String(Number(date.slice(8, 10)))
}

function formatRangeLabel(monday: string, sunday: string): string {
  const mDay = formatDayNumber(monday)
  const sDay = formatDayNumber(sunday)
  const mMonth = MONTHS[Number(monday.slice(5, 7)) - 1]
  const sMonth = MONTHS[Number(sunday.slice(5, 7)) - 1]
  return mMonth === sMonth ? `${mDay} – ${sDay} ${sMonth}` : `${mDay} ${mMonth} – ${sDay} ${sMonth}`
}

function isLate(item: WeekChoreItem, today: string): boolean {
  return !item.completed && getChoreDayDiff(item.dueDate, today) < 0
}

export interface WeekViewProps {
  chores: UseChoresDemoStateReturn
  onOpen: (assignmentId: string) => void
  onToggle: (assignmentId: string) => void
  openCreate: (prefillDate?: string) => void
  scope?: ChoreFilterScope
  currentUserId?: string
  /** Assign action for virtual ("up for grabs") rows — explicit user action. */
  onAssign: (choreId: string, dueDate: string, missed: boolean) => void
}

export function WeekView({
  chores,
  onOpen,
  onToggle,
  openCreate,
  onAssign,
  scope = 'all',
  currentUserId,
}: WeekViewProps): ReactElement {
  const today = chores.state.currentDate
  // The visible week's anchor date. Defaults to today; week navigation moves
  // it; returning to the current week re-selects today via selected-date reset.
  const [weekAnchor, setWeekAnchor] = useState(today)
  const [selectedDate, setSelectedDate] = useState(today)

  const fullWeek = useMemo(
    () => buildWeekData(chores.state.chores, chores.state.assignments, weekAnchor),
    [chores.state.chores, chores.state.assignments, weekAnchor],
  )
  const week = useMemo(() => {
    if (scope === 'all') return fullWeek
    const memberId = currentUserId ?? chores.state.currentUserId
    return {
      ...fullWeek,
      days: fullWeek.days.map((day) => ({
        ...day,
        items: day.items.filter((item) => item.assigneeId === memberId),
      })),
    }
  }, [fullWeek, scope, currentUserId, chores.state.currentUserId])
  const weekDates = useMemo(() => getWeekDates(weekAnchor), [weekAnchor])

  const goWeek = (direction: -1 | 1): void => {
    const nextAnchor = shiftWeek(weekAnchor, direction)
    setWeekAnchor(nextAnchor)
    // Selecting Monday of the new week, or today when back in the current week.
    const monday = getWeekDates(nextAnchor)[0]!
    setSelectedDate(isInWeek(today, nextAnchor) ? today : monday)
  }

  const selectDay = (date: string): void => {
    setSelectedDate(date)
    // If the day belongs to another week (defensive), move the anchor too.
    if (!isInWeek(date, weekAnchor)) setWeekAnchor(date)
  }

  return (
    <div className="chores-fade space-y-3">
      <div className="week-rangebar">
        <span className="text-sm text-[var(--chores-charcoal)]" data-testid="week-range">
          {formatRangeLabel(week.monday, week.sunday)}
        </span>
        <span className="week-rangebar__actions">
          <button
            type="button"
            onClick={() => goWeek(-1)}
            aria-label="Previous week"
            className="flex size-11 items-center justify-center rounded-full text-[var(--chores-text-soft)] transition-colors hover:bg-[var(--chores-sand-tint)]"
          >
            <ChevronLeft size={18} />
          </button>
          <button
            type="button"
            onClick={() => goWeek(1)}
            aria-label="Next week"
            className="flex size-11 items-center justify-center rounded-full text-[var(--chores-text-soft)] transition-colors hover:bg-[var(--chores-sand-tint)]"
          >
            <ChevronRight size={18} />
          </button>
        </span>
      </div>

      <WeekMobile
        week={week}
        weekDates={weekDates}
        today={today}
        selectedDate={selectedDate}
        onSelectDay={selectDay}
        onOpen={onOpen}
        onToggle={onToggle}
        openCreate={openCreate}
        onAssign={onAssign}
      />
    </div>
  )
}

/** Mobile: seven day pills + the selected day's chore rows. */
function WeekMobile({
  week,
  weekDates,
  today,
  selectedDate,
  onSelectDay,
  onOpen,
  onToggle,
  openCreate,
  onAssign,
}: {
  week: WeekData
  weekDates: string[]
  today: string
  selectedDate: string
  onSelectDay: (date: string) => void
  onOpen: (assignmentId: string) => void
  onToggle: (assignmentId: string) => void
  openCreate: (prefillDate?: string) => void
  onAssign: (choreId: string, dueDate: string, missed: boolean) => void
}): ReactElement {
  const selectedItems = week.days.find((d) => d.date === selectedDate)?.items ?? []
  return (
    <div className="week-mobile">
      <div className="week-pills" role="listbox" aria-label="Days of the week">
        {week.days.map((day, i) => {
          const isSelected = day.date === selectedDate
          const isToday = day.date === today
          const shown = day.items.slice(0, 4)
          const extra = day.items.length - shown.length
          return (
            <button
              key={day.date}
              type="button"
              role="option"
              aria-selected={isSelected}
              aria-label={`${WEEKDAY_LABELS[i]} ${formatDayNumber(day.date)}`}
              onClick={() => onSelectDay(day.date)}
              className={`week-pill ${isToday ? 'week-pill--today' : ''} ${isSelected ? 'week-pill--selected' : ''}`}
            >
              <span className="week-pill-day">{WEEKDAY_LABELS[i]}</span>
              <span className="week-pill-date">{formatDayNumber(day.date)}</span>
              <span className="week-pill-dots" aria-hidden="true">
                {shown.map((item) => (
                  <span
                    key={item.id}
                    className={`week-dot ${isLate(item, today) ? 'week-dot--late' : ''}`}
                  />
                ))}
                {extra > 0 && <span className="week-dot-extra">+{extra}</span>}
              </span>
            </button>
          )
        })}
      </div>
      <DayDetail
        date={selectedDate}
        items={selectedItems}
        today={today}
        onOpen={onOpen}
        onToggle={onToggle}
        openCreate={openCreate}
        onAssign={onAssign}
      />
      <p className="sr-only" aria-live="polite">
        {weekDates.length} days shown.
      </p>
    </div>
  )
}

/** The selected day's chores: recorded rows via ChoreCard, virtual rows as notes. */
function DayDetail({
  date,
  items,
  today,
  onOpen,
  onToggle,
  openCreate,
  onAssign,
}: {
  date: string
  items: WeekChoreItem[]
  today: string
  onOpen: (assignmentId: string) => void
  onToggle: (assignmentId: string) => void
  openCreate: (prefillDate?: string) => void
  onAssign: (choreId: string, dueDate: string, missed: boolean) => void
}): ReactElement {
  const recorded = items.filter((i) => i.source === 'recorded' && i.assigneeId !== null)
  const virtual = items.filter((i) => i.source === 'occurrence' || i.assigneeId === null)
  const cards = toCards(recorded, today)
  const weekday = WEEKDAY_LABELS[dayIndex(date)]
  return (
    <div className="week-day-detail">
      <div className="week-day-head">
        <p className="chore-list-heading">
          <span data-testid="week-day-heading">
            {weekday} · {items.length === 1 ? '1 chore' : `${items.length} chores`}
          </span>
        </p>
      </div>
      {items.length === 0 ? (
        <ChoreEmpty
          title="Nothing planned for this day"
          description="Add a chore and it will show up here."
          art="sprout"
          action={
            <ChoreButton variant="quiet" onClick={() => openCreate(date)}>
              <Plus size={15} aria-hidden="true" />
              Add chore
            </ChoreButton>
          }
        />
      ) : (
        <>
          {cards.length > 0 && (
            <div className="chore-group">
              <ul>
                {cards.map((card) => (
                  <li key={card.assignment.id} className="list-none">
                    <ChoreCard
                      card={card}
                      assigneeName={card.assignment.assigneeId === null ? 'Unassigned' : card.assignment.assigneeId}
                      assigneeId={card.assignment.assigneeId ?? ''}
                      currentDate={today}
                      currentUserId={undefined}
                      onOpen={onOpen}
                      onToggle={onToggle}
                    />
                  </li>
                ))}
              </ul>
            </div>
          )}
          {virtual.length > 0 && (
            <div className="chore-group">
              <ul>
                {virtual.map((item) => (
                  <li key={item.id} className="list-none">
                    <VirtualChoreRow item={item} today={today} onAssign={onAssign} />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  )
}

/**
 * Occurrence without a recorded assignment — "Up for grabs" row with an
 * explicit Assign action (opens the assign sheet; never a silent assignment).
 */
function VirtualChoreRow({
  item,
  today,
  onAssign,
}: {
  item: WeekChoreItem
  today: string
  onAssign: (choreId: string, dueDate: string, missed: boolean) => void
}): ReactElement {
  const late = isLate(item, today)
  const diff = Math.abs(getChoreDayDiff(item.dueDate, today))
  return (
    <div className="chore-row">
      <span
        role="checkbox"
        aria-checked={false}
        aria-label={`Open: ${item.chore.title}`}
        className="chore-row-check chore-row-check--open"
      >
        <Check size={12} strokeWidth={3} aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="chore-row-title block truncate">{item.chore.title}</span>
        <span className="chore-row-due mt-0.5 block">
          {late ? (
            <span className="chore-row-due--late">
              {diff === 1 ? '1 day late' : `${diff} days late`}
            </span>
          ) : (
            'Scheduled'
          )}
          <span> · {item.workloadPoints} pts</span>
        </span>
      </span>
      <button
        type="button"
        onClick={() => onAssign(item.chore.id, item.dueDate, late)}
        aria-label={`Assign ${item.chore.title}`}
        className="chore-pill chore-pill--pending shrink-0 transition-transform hover:scale-105"
        data-testid="assign-chore"
      >
        Up for grabs
      </button>
    </div>
  )
}


/** Converts recorded week items into the ChoreCardData shape (display only). */
function toCards(items: WeekChoreItem[], today: string): ChoreCardData[] {
  const cards: ChoreCardData[] = []
  for (const item of items) {
    const diff = getChoreDayDiff(item.dueDate, today)
    const status = item.completed ? 'completed' : diff < 0 ? 'overdue' : 'pending'
    cards.push({
      assignment: {
        id: item.id,
        choreId: item.chore.id,
        assigneeId: item.assigneeId,
        dueDate: item.dueDate,
        workloadPoints: item.workloadPoints,
        completedDate: item.completedDate,
        source: 'manual',
      },
      chore: item.chore,
      status,
    })
  }
  return cards
}

function shiftWeek(anchor: string, weeks: number): string {
  const [y, m, d] = anchor.split('-').map(Number)
  const ms = Date.UTC(y!, m! - 1, d!) + weeks * 7 * 86_400_000
  const next = new Date(ms)
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}-${String(next.getUTCDate()).padStart(2, '0')}`
}

function isInWeek(date: string, weekAnchor: string): boolean {
  return getWeekDates(weekAnchor).includes(date)
}
