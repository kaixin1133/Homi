import { useState } from 'react'
import { Sparkles } from 'lucide-react'
import type { AllocationResult, ChoreMemberInput, Chore } from '../../types/chores'
import type { DemoMember } from '../../types/chores-ui'
import type { MaybePromise, MutationResult } from '../../hooks/useChoresDemoState'
import { ChoreAvatar, ChoreButton, ChoreEmpty, ChorePanel, ChorePill, ChoreSelect, ChoreField } from './ui'
import { formatChoreDateLabel } from '../../utils/chores/display'
import { isExcludedOn, isReducedOn } from '../../utils/chores/lifestyle'

export interface AllocationSuggestionProps {
  chores: Chore[]
  members: DemoMember[]
  /** Live member inputs (points, availability, history) from the state hook. */
  memberInputs: ChoreMemberInput[]
  memberName: (memberId: string) => string
  currentDate: string
  onSuggest: (choreId: string, dueDate: string) => AllocationResult
  /** Open assignee of the occurrence right now (null = none), captured at suggestion time. */
  getOpenAssigneeId?: (choreId: string, dueDate: string) => string | null
  onApply: (result: AllocationResult, dueDate: string, expectedAssigneeId?: string | null) => MaybePromise<MutationResult>
}

/**
 * Fair share UI ("Who's next?"): uses the existing deterministic engine via
 * onSuggest. The explanation text is the engine's own
 * AllocationExplanation.message — never re-computed or invented here. Member
 * rows show fixed-colour avatars; away members get a small "Away" chip.
 */
export function AllocationSuggestion({
  chores,
  members,
  memberInputs,
  memberName,
  currentDate,
  onSuggest,
  getOpenAssigneeId,
  onApply,
}: AllocationSuggestionProps) {
  const [choreId, setChoreId] = useState('')
  const [dueDate, setDueDate] = useState(currentDate)
  const [result, setResult] = useState<AllocationResult | null>(null)
  const [applied, setApplied] = useState<string | null>(null)
  const [applyError, setApplyError] = useState<string | null>(null)
  // Who held the occurrence when the suggestion was made (stale-write guard).
  const [seenAssigneeId, setSeenAssigneeId] = useState<string | null | undefined>(undefined)

  const handleSubmit = (e: React.FormEvent): void => {
    e.preventDefault()
    setApplied(null)
    setApplyError(null)
    if (choreId === '') return
    setResult(onSuggest(choreId, dueDate))
    setSeenAssigneeId(getOpenAssigneeId?.(choreId, dueDate))
  }

  const handleApply = async (): Promise<void> => {
    if (result === null) return
    const outcome = await onApply(result, dueDate, seenAssigneeId)
    if (outcome.ok) {
      setApplied(result.assignedMemberId!)
      setApplyError(null)
    } else {
      setApplyError(outcome.message)
    }
  }

  if (chores.length === 0) {
    return (
      <ChorePanel label="Fair share">
        <ChoreEmpty
          title="Nothing to hand over yet"
          description="Add a chore first, then ask who should take it."
          art="leaf"
        />
      </ChorePanel>
    )
  }

  return (
    <div className="space-y-4">
      <ChorePanel label="Fair share">
        <form className="space-y-3" onSubmit={handleSubmit}>
          <ChoreSelect
            label="Chore"
            value={choreId}
            onChange={(e) => {
              setChoreId(e.target.value)
              setResult(null)
              setApplied(null)
            }}
          >
            <option value="">Choose a chore…</option>
            {chores.map((chore) => (
              <option key={chore.id} value={chore.id}>
                {chore.title} ({chore.workloadPoints} pts)
              </option>
            ))}
          </ChoreSelect>
          <ChoreField
            label="Due date"
            type="date"
            value={dueDate}
            onChange={(e) => {
              setDueDate(e.target.value)
              setResult(null)
              setApplied(null)
            }}
          />
          <ChoreButton type="submit" disabled={choreId === ''} className="w-full">
            <Sparkles size={15} aria-hidden="true" />
            Suggest someone
          </ChoreButton>
        </form>
      </ChorePanel>

      {result !== null && (
        <ChorePanel label="Suggestion" className="chores-fade">
          {result.outcome !== 'assigned' ? (
            <div role="status" className="space-y-2">
              <ChorePill variant="attention">No one free right now</ChorePill>
              <p className="text-sm leading-relaxed text-[var(--chores-charcoal)]">{result.reason}</p>
              <p className="text-xs text-[var(--chores-text-faint)]">
                No one was given the chore — it stays up for grabs.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="chores-fade flex items-center gap-3 rounded-xl bg-[var(--chores-terracotta-tint)] px-3.5 py-3">
                <ChoreAvatar
                  memberId={result.assignedMemberId!}
                  name={memberName(result.assignedMemberId!)}
                  size="md"
                />
                <div className="min-w-0">
                  <p className="text-xs text-[var(--chores-text-soft)]">Next up</p>
                  <p className="truncate text-base text-[var(--chores-charcoal)]" data-testid="allocation-assignee">
                    {memberName(result.assignedMemberId!)}
                  </p>
                </div>
              </div>
              {result.explanation !== null && (
                <div className="chores-fade rounded-xl border border-[var(--chores-hairline)] bg-[var(--chores-sand-tint)] px-3.5 py-3">
                  <p className="chore-panel-title">Why {memberName(result.assignedMemberId!)}?</p>
                  <p className="mt-1.5 text-sm leading-relaxed text-[var(--chores-charcoal)]" data-testid="allocation-explanation">
                    {result.explanation.message}
                  </p>
                </div>
              )}
              {applied !== null ? (
                <p role="status" className="chores-fade text-sm text-[var(--chores-charcoal)]">
                  Done — {memberName(applied)} now has this chore.
                </p>
              ) : (
                <ChoreButton onClick={() => void handleApply()} className="w-full">
                  Apply this assignment
                </ChoreButton>
              )}
              {applyError !== null && (
                <p role="alert" className="text-sm text-[var(--chores-error)]">
                  {applyError}
                </p>
              )}
            </div>
          )}
        </ChorePanel>
      )}

      <ChorePanel label="Everyone's load">
        <ul className="space-y-3">
          {memberInputs.map((input) => {
            const unavailable = isExcludedOn(input.availability, dueDate)
            const lighterLoad = !unavailable && isReducedOn(input.availability, dueDate)
            return (
              <li key={input.memberId} className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <ChoreAvatar
                    memberId={input.memberId}
                    name={memberName(input.memberId)}
                  />
                  <div className="min-w-0">
                    <p className="truncate text-sm text-[var(--chores-charcoal)]">{memberName(input.memberId)}</p>
                    <p className="text-xs text-[var(--chores-text-faint)]">
                      {input.completedPoints} earned · {input.outstandingPoints} to do
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="chore-chip chore-chip--quiet">
                    {input.completedPoints + input.outstandingPoints} load
                  </span>
                  {unavailable && <ChorePill variant="away">Away</ChorePill>}
                  {lighterLoad && <ChorePill variant="attention">Lighter load</ChorePill>}
                </div>
              </li>
            )
          })}
        </ul>
      </ChorePanel>

      {members.length > 0 && (
        <p className="sr-only" aria-live="polite">
          Allocation suggestions are deterministic and based on completed points, outstanding workload
          and same-chore recency as of {formatChoreDateLabel(currentDate)}.
        </p>
      )}
    </div>
  )
}
