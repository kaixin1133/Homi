import { useMemo, useState } from 'react'
import { Sparkles } from 'lucide-react'
import type { Chore } from '../../types/chores'
import type { DemoMember } from '../../types/chores-ui'
import type { MaybePromise, MutationResult } from '../../hooks/useChoresDemoState'
import type { AllocationResult, ChoreMemberInput } from '../../types/chores'
import { ChoreAvatar, ChoreButton, ChorePanel, ChorePill, ChoreSheet } from './ui'
import { formatChoreDateLabel } from '../../utils/chores/display'
import { isExcludedOn, isReducedOn } from '../../utils/chores/lifestyle'

export interface AssignOccurrenceSheetProps {
  chore: Chore
  dueDate: string
  /** True when the occurrence's due date has already passed. */
  missed: boolean
  members: DemoMember[]
  memberInputs: ChoreMemberInput[]
  memberName: (memberId: string) => string
  currentDate: string
  /** Engine suggestion for this occurrence (no state change). */
  suggest: () => AllocationResult
  onAssign: (memberId: string) => MaybePromise<MutationResult>
  onClose: () => void
}

/**
 * "Who should take this?" sheet: assigns one open occurrence (chore + due
 * date) to a member. Members covered by APPROVED availability on the due
 * date with an EXCLUDED lifestyle mode show an "Away" chip and cannot be
 * selected; members in a REDUCED-load mode (Exam, Assignment) stay selectable
 * with a "Lighter load" chip explaining why the engine may prefer someone
 * else. The engine's suggestion
 * (fair share) can be applied directly. Assignment happens only on the
 * explicit action — nothing is recorded by opening this sheet.
 */
export function AssignOccurrenceSheet({
  chore,
  dueDate,
  missed,
  members,
  memberInputs,
  memberName,
  currentDate,
  suggest,
  onAssign,
  onClose,
}: AssignOccurrenceSheetProps) {
  const [selectedId, setSelectedId] = useState('')
  const [result, setResult] = useState<AllocationResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [assignedName, setAssignedName] = useState<string | null>(null)

  const unavailableIds = useMemo(
    () =>
      new Set(
        memberInputs
          // Only excluded-effect modes block; reduced-load members stay assignable.
          .filter((input) => isExcludedOn(input.availability, dueDate))
          .map((input) => input.memberId),
      ),
    [memberInputs, dueDate],
  )

  const lighterLoadIds = useMemo(
    () =>
      new Set(
        memberInputs
          .filter((input) => !isExcludedOn(input.availability, dueDate) && isReducedOn(input.availability, dueDate))
          .map((input) => input.memberId),
      ),
    [memberInputs, dueDate],
  )

  const eligible = members.filter((m) => !unavailableIds.has(m.id))

  const handleSuggest = (): void => {
    setResult(suggest())
    setError(null)
  }

  const handleAssign = async (memberId: string): Promise<void> => {
    const outcome = await onAssign(memberId)
    if (!outcome.ok) {
      setError(outcome.message)
      return
    }
    setAssignedName(memberName(memberId))
    setError(null)
  }

  return (
    <ChoreSheet open onClose={onClose} title="Who should take this?">
      <div className="space-y-4">
        <div className="rounded-xl bg-[var(--chores-sand-tint)] px-3.5 py-3">
          <p className="text-sm font-medium text-[var(--chores-charcoal)]">{chore.title}</p>
          <p className="mt-0.5 text-xs text-[var(--chores-text-faint)]">
            {missed ? 'Missed · ' : 'Due '}
            {formatChoreDateLabel(dueDate)} · {chore.workloadPoints} pts
          </p>
        </div>

        {assignedName !== null ? (
          <p role="status" className="chores-fade px-1 text-sm text-[var(--chores-charcoal)]">
            Done — {assignedName} now has this chore.
          </p>
        ) : (
          <>
            <ChorePanel label="Household members">
              <ul className="space-y-2">
                {members.map((member) => {
                  const away = unavailableIds.has(member.id)
                  const lighterLoad = lighterLoadIds.has(member.id)
                  return (
                    <li key={member.id}>
                      <button
                        type="button"
                        disabled={away}
                        aria-pressed={selectedId === member.id}
                        onClick={() => setSelectedId(member.id)}
                        className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left transition-colors ${
                          selectedId === member.id ? 'bg-[var(--chores-mint)]' : 'hover:bg-[var(--chores-sand-tint)]'
                        } ${away ? 'opacity-60' : ''}`}
                      >
                        <ChoreAvatar memberId={member.id} name={member.name} />
                        <span className="min-w-0 flex-1 truncate text-sm text-[var(--chores-charcoal)]">
                          {member.name}
                        </span>
                        {away && <ChorePill variant="away">Away</ChorePill>}
                        {lighterLoad && <ChorePill variant="attention">Lighter load</ChorePill>}
                      </button>
                    </li>
                  )
                })}
              </ul>
              {eligible.length === 0 && (
                <p className="mt-2 text-xs text-[var(--chores-text-faint)]" role="status">
                  Everyone is away for this date — the chore stays up for grabs.
                </p>
              )}
            </ChorePanel>

            <ChoreButton
              className="w-full"
              disabled={selectedId === ''}
              onClick={() => void handleAssign(selectedId)}
            >
              Assign to {selectedId === '' ? '…' : memberName(selectedId)}
            </ChoreButton>

            <div className="flex items-center gap-2">
              <ChoreButton variant="ghost" className="flex-1" onClick={handleSuggest}>
                <Sparkles size={15} aria-hidden="true" />
                Suggest someone
              </ChoreButton>
              <span className="text-xs text-[var(--chores-text-faint)]">as of {formatChoreDateLabel(currentDate)}</span>
            </div>
            {result !== null && result.outcome === 'assigned' && result.assignedMemberId !== null && (
              <div role="status" className="chores-fade rounded-xl border border-[var(--chores-hairline)] px-3.5 py-3">
                <p className="text-xs text-[var(--chores-text-soft)]">Fair share suggests</p>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <p className="text-sm text-[var(--chores-charcoal)]" data-testid="assign-suggestion">
                    {memberName(result.assignedMemberId)}
                  </p>
                  <ChoreButton
                    variant="quiet"
                    onClick={() => void handleAssign(result.assignedMemberId!)}
                  >
                    Assign
                  </ChoreButton>
                </div>
              </div>
            )}
            {result !== null && result.outcome !== 'assigned' && (
              <p role="status" className="text-xs text-[var(--chores-text-soft)]">
                {result.reason ?? 'No one is free for this date.'}
              </p>
            )}
            {error !== null && (
              <p role="alert" className="text-sm text-[var(--chores-error)]">
                {error}
              </p>
            )}
          </>
        )}
      </div>
    </ChoreSheet>
  )
}
