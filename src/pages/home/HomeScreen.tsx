import { useMemo, useState } from 'react'
import { Check, House, Sparkles, Wallet } from 'lucide-react'
import { useChoresPage } from '../chores/chores-page-context'
import { getRelativeDaysLabel } from '../../utils/chores/display'
import { getGreeting, formatGreetingDate } from './greeting'

/**
 * Home screen for the development preview. Chores data comes from the single
 * existing demo provider (useChoresPage) — no duplicate state system. Money
 * and House modules are not implemented yet, so their cards show friendly
 * empty states rather than invented data.
 */

interface TodayRow {
  assignmentId: string
  title: string
  dueLabel: string
  points: number
  completed: boolean
}

function TodayCheckbox({ done, onToggle }: { done: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={done}
      aria-label={done ? 'Completed' : 'Mark as completed'}
      onClick={onToggle}
      className="home-check"
    >
      <Check size={12} strokeWidth={3} aria-hidden="true" />
    </button>
  )
}

export function HomeScreen() {
  const { chores } = useChoresPage()
  const { state, memberName, completeChore } = chores
  const [justEarned, setJustEarned] = useState<{ id: string; points: number } | null>(null)

  const userName = memberName(state.currentUserId)
  const today = state.currentDate

  // The user's open chores for the demo "today": due today or earlier, plus
  // the next few upcoming. Derived entirely from the existing demo state.
  const todayRows = useMemo<TodayRow[]>(() => {
    const mine = chores.choreCards.filter(
      (c) => c.assignment.assigneeId === state.currentUserId,
    )
    const open = mine.filter((c) => c.status !== 'completed')
    const relevant = open
      .filter((c) => c.assignment.dueDate <= today)
      .concat(open.filter((c) => c.assignment.dueDate > today).slice(0, 2))
    return relevant.map(({ assignment, chore }) => ({
      assignmentId: assignment.id,
      title: chore.title,
      dueLabel: getRelativeDaysLabel(assignment.dueDate, today),
      points: assignment.workloadPoints,
      completed: false,
    }))
  }, [chores.choreCards, state.currentUserId, today])

  // Rows already completed today (from recorded facts — never re-awarded).
  const completedToday = useMemo(() => {
    return chores.choreCards
      .filter(
        (c) =>
          c.assignment.assigneeId === state.currentUserId &&
          c.assignment.completedDate === today,
      )
      .map(({ assignment, chore }) => ({
        assignmentId: assignment.id,
        title: chore.title,
        dueLabel: getRelativeDaysLabel(assignment.dueDate, today),
        points: assignment.workloadPoints,
        completed: true,
      }))
  }, [chores.choreCards, state.currentUserId, today])

  const allRows = [...todayRows, ...completedToday]
  const doneCount = allRows.filter((r) => r.completed).length
  const allDone = allRows.length > 0 && doneCount === allRows.length

  const handleToggle = async (row: TodayRow): Promise<void> => {
    if (row.completed) return // duplicate completion is prevented upstream
    const result = await completeChore(row.assignmentId)
    if (result.ok) {
      setJustEarned({ id: row.assignmentId, points: result.awardedPoints })
    }
  }

  return (
    <div className="home-stagger space-y-4">
      <div className="home-two-col">
        <div className="home-two-col-left">
          <div>
            <h2 className="text-xl font-medium tracking-tight text-[var(--home-green)]">
              {getGreeting()}, {userName}
            </h2>
            <p className="mt-0.5 text-sm text-[var(--home-text-faint)]">{formatGreetingDate()}</p>
          </div>

          <section className="home-card px-4 py-4" aria-label="Today's chores">
        <header className="flex items-center justify-between gap-3">
          <h3 className="text-base font-medium text-[var(--home-charcoal)]">Today</h3>
          <p className="text-xs text-[var(--home-text-soft)]" data-testid="today-summary">
            {allRows.length === 0 ? 'Nothing due' : `${doneCount} of ${allRows.length} done`}
          </p>
        </header>
        <div className="home-meter mt-2.5" aria-hidden="true">
          <div
            className="home-meter-fill"
            style={{
              width: `${allRows.length === 0 ? 0 : (doneCount / allRows.length) * 100}%`,
            }}
          />
        </div>
        {allRows.length === 0 ? (
          <p className="py-5 text-center text-sm text-[var(--home-text-soft)]">
            Nothing left for today — enjoy the calm.
          </p>
        ) : allDone ? (
          <p className="py-5 text-center text-sm font-medium text-[var(--home-terracotta-deep)]">
            All done for today 🎉
          </p>
        ) : (
          <ul className="mt-1.5">
            {allRows.map((row) => (
              <li key={row.assignmentId} className="home-chore-row list-none">
                <TodayCheckbox done={row.completed} onToggle={() => handleToggle(row)} />
                <span className="min-w-0 flex-1">
                  <span
                    className={`block truncate text-sm ${
                      row.completed
                        ? 'text-[var(--home-text-faint)] line-through decoration-[var(--home-taupe)]'
                        : 'text-[var(--home-charcoal)]'
                    }`}
                  >
                    {row.title}
                  </span>
                  <span className="block text-xs text-[var(--home-text-faint)]">
                    {row.completed ? `Done · +${row.points} pts earned` : `Due ${row.dueLabel}`}
                  </span>
                </span>
                <span className="shrink-0 text-xs font-medium tabular-nums text-[var(--home-text-soft)]">
                  {row.points} pts
                </span>
                {justEarned?.id === row.assignmentId && (
                  <span className="home-pop home-pill home-pill--soon" role="status">
                    +{justEarned.points} pts
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      </div>

      <div className="home-two-col-right">
      <section className="home-card px-4 py-4" aria-label="Money summary">
        <div className="flex items-center gap-3">
          <span className="home-tile home-tile--accent">
            <Wallet size={18} strokeWidth={1.6} aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="home-card-label">Money</p>
            <p className="mt-0.5 text-sm text-[var(--home-charcoal)]">Shared bills are coming soon</p>
          </div>
        </div>
        <p className="mt-2.5 text-xs leading-relaxed text-[var(--home-text-soft)]">
          Keep track of household spending together, all in one place.
        </p>
      </section>

      <section className="home-card px-4 py-4" aria-label="House summary">
        <div className="flex items-center gap-3">
          <span className="home-tile">
            <House size={18} strokeWidth={1.6} aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="home-card-label">House</p>
            <p className="mt-0.5 text-sm text-[var(--home-charcoal)]">House notes are coming soon</p>
          </div>
          <span className="home-pill home-pill--soon">Soon</span>
        </div>
        <p className="mt-2.5 text-xs leading-relaxed text-[var(--home-text-soft)]">
          Your shared home information will have a place here.
        </p>
      </section>
      </div>
      </div>

      <p className="flex items-center justify-center gap-1.5 pt-1 text-xs text-[var(--home-text-faint)]">
        <Sparkles size={12} aria-hidden="true" />
        A calm home is a happy home
      </p>
    </div>
  )
}
