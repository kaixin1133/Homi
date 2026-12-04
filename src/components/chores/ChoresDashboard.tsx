import { AlertTriangle, CalendarCheck, CheckCircle2, ClipboardList, Sparkles } from 'lucide-react'
import type { ChoreCardData, ChoreHistoryEntry } from '../../types/chores-ui'
import type { ContributionSummary } from '../../types/chores'
import { formatChoreDateLabel, getRelativeDaysLabel } from '../../utils/chores/display'
import { Card } from '../ui'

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
  assigneeName: (memberId: string) => string
  currentDate: string
  /** Latest completions, newest first. */
  recentActivity: ChoreHistoryEntry[]
  /** Fair-allocation hint for the member with the lightest workload. */
  allocationHint: string | null
}

function StatTile({
  label,
  value,
  icon,
}: {
  label: string
  value: number
  icon: React.ReactNode
}) {
  return (
    <div className="rounded-control border border-forest/10 bg-surface p-3">
      <div className="flex items-center gap-2 text-forest/60">
        {icon}
        <span className="text-xs font-medium">{label}</span>
      </div>
      <p className="mt-1.5 text-2xl font-bold text-forest" data-testid={`stat-${label.toLowerCase()}`}>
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
    <div className="space-y-4">
      <Card title="Your contribution">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-forest/60">Completed points (this household)</p>
            <p className="mt-1 text-3xl font-bold text-forest" data-testid="user-completed-points">
              {currentUserSummary.completedPoints}
            </p>
          </div>
          <div className="text-right">
            <p className="text-xs font-medium text-forest/60">Outstanding workload</p>
            <p className="mt-1 text-3xl font-bold text-sage" data-testid="user-outstanding-points">
              {currentUserSummary.outstandingPoints}
            </p>
          </div>
        </div>
        <p className="mt-3 text-xs text-forest/60">
          {userName}, points reflect completed work — open chores do not earn points until they are marked completed.
        </p>
      </Card>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile label="Total" value={totalChores} icon={<ClipboardList size={16} aria-hidden="true" />} />
        <StatTile label="Pending" value={pendingCount} icon={<CalendarCheck size={16} aria-hidden="true" />} />
        <StatTile label="Completed" value={completedCount} icon={<CheckCircle2 size={16} aria-hidden="true" />} />
        <StatTile label="Overdue" value={overdueCount} icon={<AlertTriangle size={16} aria-hidden="true" />} />
      </div>

      <Card title="Upcoming chores">
        {upcoming.length === 0 ? (
          <p className="py-4 text-center text-sm text-forest/60">Nothing due — enjoy the calm.</p>
        ) : (
          <ul className="space-y-2.5">
            {upcoming.slice(0, 4).map(({ assignment, chore }) => (
              <li key={assignment.id} className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-forest">{chore.title}</p>
                  <p className="text-xs text-forest/60">
                    {assigneeName(assignment.assigneeId)} · {formatChoreDateLabel(assignment.dueDate)} ({getRelativeDaysLabel(assignment.dueDate, currentDate)})
                  </p>
                </div>
                <span className="shrink-0 text-xs font-medium text-forest/70">
                  {assignment.workloadPoints} pts
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Recent activity">
        {recentActivity.length === 0 ? (
          <p className="py-4 text-center text-sm text-forest/60">No completions yet.</p>
        ) : (
          <ul className="space-y-2.5">
            {recentActivity.slice(0, 4).map(({ assignment, chore, member }) => (
              <li key={assignment.id} className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-forest">{chore.title}</p>
                  <p className="text-xs text-forest/60">
                    {member.name} completed on {formatChoreDateLabel(assignment.completedDate!)}
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-mint px-2 py-0.5 text-xs font-medium text-forest">
                  +{assignment.workloadPoints} pts
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {allocationHint !== null && (
        <Card title="Fair allocation suggestion">
          <div className="flex items-start gap-3">
            <Sparkles size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-amber" />
            <div>
              <p className="text-sm text-forest/80">{allocationHint}</p>
              <p className="mt-1.5 text-xs text-forest/60">Use the Allocate tab to see the full breakdown and apply it.</p>
            </div>
          </div>
        </Card>
      )}
    </div>
  )
}
