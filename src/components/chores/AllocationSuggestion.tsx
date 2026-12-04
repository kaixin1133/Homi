import { useState } from 'react'
import { Sparkles, UserRound } from 'lucide-react'
import type { AllocationResult, ChoreMemberInput, Chore } from '../../types/chores'
import type { DemoMember } from '../../types/chores-ui'
import { Button, Card, EmptyState, StatusIndicator } from '../ui'
import { formatChoreDateLabel } from '../../utils/chores/display'
import { isDateInRange } from '../../utils/chores/dates'

export interface AllocationSuggestionProps {
  chores: Chore[]
  members: DemoMember[]
  /** Live member inputs (points, availability, history) from the state hook. */
  memberInputs: ChoreMemberInput[]
  memberName: (memberId: string) => string
  currentDate: string
  onSuggest: (choreId: string, dueDate: string) => AllocationResult
  onApply: (result: AllocationResult, dueDate: string) => { ok: true } | { ok: false; message: string }
}

/**
 * Fair allocation UI: uses the existing deterministic engine via onSuggest.
 * The explanation text is the engine's own AllocationExplanation.message —
 * never re-computed or invented here.
 */
export function AllocationSuggestion({
  chores,
  members,
  memberInputs,
  memberName,
  currentDate,
  onSuggest,
  onApply,
}: AllocationSuggestionProps) {
  const [choreId, setChoreId] = useState('')
  const [dueDate, setDueDate] = useState(currentDate)
  const [result, setResult] = useState<AllocationResult | null>(null)
  const [applied, setApplied] = useState<string | null>(null)
  const [applyError, setApplyError] = useState<string | null>(null)

  const handleSubmit = (e: React.FormEvent): void => {
    e.preventDefault()
    setApplied(null)
    setApplyError(null)
    if (choreId === '') return
    setResult(onSuggest(choreId, dueDate))
  }

  const handleApply = (): void => {
    if (result === null) return
    const outcome = onApply(result, dueDate)
    if (outcome.ok) {
      setApplied(result.assignedMemberId!)
      setApplyError(null)
    } else {
      setApplyError(outcome.message)
    }
  }

  if (chores.length === 0) {
    return (
      <Card title="Fair allocation">
        <EmptyState
          title="No chores to allocate"
          description="Create a chore first, then ask homi. who should take it."
        />
      </Card>
    )
  }

  return (
    <div className="space-y-4">
      <Card title="Suggest a fair assignment">
        <form className="space-y-3" onSubmit={handleSubmit}>
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-forest">Chore</span>
            <select
              value={choreId}
              onChange={(e) => {
                setChoreId(e.target.value)
                setResult(null)
                setApplied(null)
              }}
              className="w-full min-h-touch rounded-control border border-forest/25 bg-white px-3.5 py-2.5 text-sm text-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage"
            >
              <option value="">Choose a chore…</option>
              {chores.map((chore) => (
                <option key={chore.id} value={chore.id}>
                  {chore.title} ({chore.workloadPoints} pts)
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-forest">Due date</span>
            <input
              type="date"
              value={dueDate}
              onChange={(e) => {
                setDueDate(e.target.value)
                setResult(null)
                setApplied(null)
              }}
              className="w-full min-h-touch rounded-control border border-forest/25 bg-white px-3.5 py-2.5 text-sm text-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage"
            />
          </label>
          <Button type="submit" disabled={choreId === ''} className="w-full">
            <Sparkles size={16} aria-hidden="true" />
            Suggest assignee
          </Button>
        </form>
      </Card>

      {result !== null && (
        <Card title="Suggestion">
          {result.outcome !== 'assigned' ? (
            <div role="status" className="space-y-2">
              <StatusIndicator tone="warning">No eligible member</StatusIndicator>
              <p className="text-sm text-forest/80">{result.reason}</p>
              <p className="text-xs text-forest/60">
                No assignment was made. homi. never silently assigns a chore when nobody is eligible.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center gap-3 rounded-control bg-mint px-3 py-2.5">
                <UserRound size={20} aria-hidden="true" className="shrink-0 text-forest" />
                <div className="min-w-0">
                  <p className="text-xs font-medium text-forest/60">Suggested assignee</p>
                  <p className="truncate text-base font-bold text-forest" data-testid="allocation-assignee">
                    {memberName(result.assignedMemberId!)}
                  </p>
                </div>
              </div>
              {result.explanation !== null && (
                <div className="rounded-control border border-forest/10 bg-surface px-3 py-2.5">
                  <p className="text-xs font-semibold text-forest/70">Why this member?</p>
                  <p className="mt-1 text-sm text-forest/80" data-testid="allocation-explanation">
                    {result.explanation.message}
                  </p>
                  <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-forest/70">
                    <div>
                      <dt className="inline text-forest/60">Load score: </dt>
                      <dd className="inline font-medium">{result.explanation.loadScore}</dd>
                    </div>
                    <div>
                      <dt className="inline text-forest/60">Eligible members: </dt>
                      <dd className="inline font-medium">{result.explanation.eligibleMemberCount}</dd>
                    </div>
                    <div>
                      <dt className="inline text-forest/60">Completed: </dt>
                      <dd className="inline font-medium">{result.explanation.completedPoints} pts</dd>
                    </div>
                    <div>
                      <dt className="inline text-forest/60">Outstanding: </dt>
                      <dd className="inline font-medium">{result.explanation.outstandingPoints} pts</dd>
                    </div>
                  </dl>
                </div>
              )}
              {applied !== null ? (
                <p role="status" className="text-sm font-medium text-forest">
                  Applied — {memberName(applied)} now has this chore (demo state only).
                </p>
              ) : (
                <Button onClick={handleApply} className="w-full">
                  Apply this assignment
                </Button>
              )}
              {applyError !== null && (
                <p role="alert" className="text-sm text-red-700">
                  {applyError}
                </p>
              )}
            </div>
          )}
        </Card>
      )}

      <Card title="Household workload">
        <ul className="space-y-2.5">
          {memberInputs.map((input) => {
            const unavailable = input.availability.some(
              (av) => av.approved && isDateInRange(dueDate, av.startDate, av.endDate),
            )
            return (
              <li key={input.memberId} className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-forest">{memberName(input.memberId)}</p>
                  <p className="text-xs text-forest/60">
                    {input.completedPoints} completed · {input.outstandingPoints} outstanding
                  </p>
                </div>
                <span className="shrink-0 text-xs font-semibold text-forest/70">
                  {input.completedPoints + input.outstandingPoints} load
                </span>
                {unavailable && <StatusIndicator tone="warning">Away</StatusIndicator>}
              </li>
            )
          })}
        </ul>
        <p className="mt-3 text-xs text-forest/50">
          Members marked "Away" are excluded only when an approved availability period covers the chosen due date.
        </p>
      </Card>

      {members.length > 0 && (
        <p className="sr-only" aria-live="polite">
          Allocation suggestions are deterministic and based on completed points, outstanding workload
          and same-chore recency as of {formatChoreDateLabel(currentDate)}.
        </p>
      )}
    </div>
  )
}
