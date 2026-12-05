import { useEffect, useRef, useState } from 'react'
import { Sparkles } from 'lucide-react'
import type { ChoreCardData, ChoreHistoryEntry } from '../../types/chores-ui'
import type { ContributionSummary } from '../../types/chores'
import { formatChoreDateLabel, getRelativeDaysLabel } from '../../utils/chores/display'
import { ChorePanel, ChorePointsChip, ChorePill } from './ui'

export interface ChoresDashboardProps {
  /** "You" in the demo data. */
  userName: string
  totalChores: number
  pendingCount: number
  completedCount: number
  overdueCount: number
  currentUserSummary: ContributionSummary
  /** Next few upcoming chores (pending, by due date). */
  upcoming: ChoreCardData[]
  assigneeName: (memberId: string | null) => string
  currentDate: string
  /** Latest completions, newest first. */
  recentActivity: ChoreHistoryEntry[]
  /** Fair-allocation hint for the member with the lightest workload. */
  allocationHint: string | null
}

/**
 * Eases the displayed number toward its target over ~450ms. Returns the
 * target immediately under prefers-reduced-motion so counters never feel
 * stuck waiting on an animation.
 */
function useGentleNumber(target: number): number {
  const [display, setDisplay] = useState(target)
  const frameRef = useRef(0)
  const reduced = useRef(
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false,
  )

  useEffect(() => {
    if (reduced.current || display === target) return
    const start = performance.now()
    const from = display
    const duration = 450
    const step = (now: number): void => {
      const progress = Math.min((now - start) / duration, 1)
      const eased = 1 - (1 - progress) ** 3
      setDisplay(Math.round(from + (target - from) * eased))
      if (progress < 1) frameRef.current = requestAnimationFrame(step)
    }
    frameRef.current = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frameRef.current)
    // display is intentionally excluded: it only seeds the starting value.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target])

  return display
}

function GentleNumber({ value, testId }: { value: number; testId: string }) {
  const display = useGentleNumber(value)
  return (
    <span data-testid={testId} className="font-mono text-3xl font-light tabular-nums text-[var(--chores-charcoal)]">
      {display}
    </span>
  )
}

function StatTile({ label, value, testId }: { label: string; value: number; testId: string }) {
  return (
    <div className="chore-tile px-3.5 py-3">
      <p className="text-[0.6875rem] font-medium tracking-wide text-[var(--chores-text-faint)]">{label}</p>
      <p className="mt-1 text-2xl font-light tabular-nums text-[var(--chores-charcoal)]" data-testid={testId}>
        {value}
      </p>
    </div>
  )
}

export function ChoresDashboard({
  userName,
  totalChores,
  pendingCount,
  completedCount,
  overdueCount,
  currentUserSummary,
  upcoming,
  assigneeName,
  currentDate,
  recentActivity,
  allocationHint,
}: ChoresDashboardProps) {
  return (
    <div className="chores-stagger space-y-4">
      <ChorePanel paper label="Your contribution">
        <div className="flex items-end justify-between gap-4">
          <div>
            <p className="text-xs text-[var(--chores-text-soft)]">Earned points</p>
            <GentleNumber value={currentUserSummary.completedPoints} testId="user-completed-points" />
          </div>
          <div className="text-right">
            <p className="text-xs text-[var(--chores-text-soft)]">Still to do</p>
            <span
              data-testid="user-outstanding-points"
              className="font-mono text-3xl font-light tabular-nums text-[var(--chores-terracotta)]"
            >
              {currentUserSummary.outstandingPoints}
            </span>
          </div>
        </div>
        <p className="mt-3 text-xs leading-relaxed text-[var(--chores-text-soft)]">
          {userName}, points are earned only when a chore is finished — chores still waiting don&apos;t
          count yet.
        </p>
      </ChorePanel>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile label="Total" value={totalChores} testId="stat-total" />
        <StatTile label="Waiting" value={pendingCount} testId="stat-pending" />
        <StatTile label="Finished" value={completedCount} testId="stat-completed" />
        <StatTile label="Overdue" value={overdueCount} testId="stat-overdue" />
      </div>

      <ChorePanel label="Upcoming chores">
        {upcoming.length === 0 ? (
          <p className="py-4 text-center text-sm text-[var(--chores-text-soft)]">
            All caught up! Nothing left for now.
          </p>
        ) : (
          <ul className="space-y-3">
            {upcoming.slice(0, 4).map(({ assignment, chore }) => (
              <li key={assignment.id} className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm text-[var(--chores-charcoal)]">{chore.title}</p>
                  <p className="text-xs text-[var(--chores-text-faint)]">
                    {assigneeName(assignment.assigneeId)} · {formatChoreDateLabel(assignment.dueDate)} ({getRelativeDaysLabel(assignment.dueDate, currentDate)})
                  </p>
                </div>
                <ChorePointsChip points={assignment.workloadPoints} />
              </li>
            ))}
          </ul>
        )}
      </ChorePanel>

      <ChorePanel label="Recent activity">
        {recentActivity.length === 0 ? (
          <p className="py-4 text-center text-sm text-[var(--chores-text-soft)]">
            Nothing finished yet — the first one is the sweetest.
          </p>
        ) : (
          <ul className="space-y-3">
            {recentActivity.slice(0, 4).map(({ assignment, chore, member }) => (
              <li key={assignment.id} className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm text-[var(--chores-charcoal)]">{chore.title}</p>
                  <p className="text-xs text-[var(--chores-text-faint)]">
                    {member.name} finished on {formatChoreDateLabel(assignment.completedDate!)}
                  </p>
                </div>
                <ChorePointsChip points={assignment.workloadPoints} earned />
              </li>
            ))}
          </ul>
        )}
      </ChorePanel>

      {allocationHint !== null && (
        <ChorePanel paper label="A fair hand">
          <div className="flex items-start gap-3">
            <Sparkles size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-[var(--chores-terracotta)]" />
            <div>
              <p className="text-sm leading-relaxed text-[var(--chores-charcoal)]">{allocationHint}</p>
              <p className="mt-1.5 text-xs text-[var(--chores-text-faint)]">
                Visit the Allocate tab to see the full picture and hand the chore over.
              </p>
            </div>
          </div>
        </ChorePanel>
      )}

      {overdueCount > 0 && (
        <div className="flex items-center gap-2">
          <ChorePill variant="overdue">{overdueCount} overdue</ChorePill>
          <span className="text-xs text-[var(--chores-text-faint)]">— gently catch up when you can.</span>
        </div>
      )}
    </div>
  )
}
