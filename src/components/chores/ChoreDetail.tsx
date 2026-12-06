import { useState } from 'react'
import { ArrowLeftRight, CalendarDays, Check, Repeat, User } from 'lucide-react'
import type { ChoreCardData, DemoMember, SwapChoreOption } from '../../types/chores-ui'
import type { MaybePromise, MutationResult } from '../../hooks/useChoresDemoState'
import {
  describePointChange,
  formatChoreDateLabel,
  getRecurrenceSummary,
  getRelativeDaysLabel,
} from '../../utils/chores/display'
import { ChoreButton, ChorePill, ChoreSheet, type ChoreStatusPill } from './ui'

export interface ChoreDetailProps {
  card: ChoreCardData
  assigneeName: string
  currentDate: string
  description?: string
  onClose: () => void
  onComplete: (assignmentId: string) => Promise<boolean>
  /** Receives the assignment id of the chore being viewed. */
  onEdit: (choreId: string) => void
  /** Opens the archive confirmation (Phase 1). */
  onArchive?: (choreId: string) => void
  /**
   * Offer this chore to another member (Chore Exchange, Module 09): a
   * hand-over, or a swap when `targetAssignmentId` is one of their chores.
   */
  onOffer?: (assignmentId: string, targetMemberId: string, targetAssignmentId?: string | null) => MaybePromise<MutationResult>
  /** The chosen housemate's chores that can be asked for in return. */
  getSwapOptions?: (memberId: string) => SwapChoreOption[]
  /** Household members (for the offer target select). */
  members?: DemoMember[]
  /** The observing member's id — only the assignee may offer. */
  currentUserId?: string
}

const PILL_VARIANTS: Record<ChoreCardData['status'], ChoreStatusPill> = {
  pending: 'pending',
  completed: 'completed',
  overdue: 'overdue',
}

const STATUS_HINTS: Record<ChoreCardData['status'], string> = {
  pending: 'Still to be done.',
  completed: 'Finished — points have been earned.',
  overdue: 'Past its due date, still waiting to be done.',
}

/**
 * Animated completion checkbox. Renders the checked state as a CSS
 * transition on the check mark's path length (scale + opacity), so it works
 * without a runtime animation library and settles instantly under
 * prefers-reduced-motion via the chores.css global reduce rule.
 */
function CompletionCheckbox({ done, label }: { done: boolean; label: string }) {
  return (
    <span
      role="img"
      aria-label={label}
      className="flex size-6 shrink-0 items-center justify-center rounded-md border transition-colors duration-200"
      style={{
        borderColor: done ? '#9c5f49' : '#cfc2b0',
        backgroundColor: done ? '#b87961' : 'transparent',
      }}
    >
      <Check
        size={14}
        strokeWidth={2.4}
        aria-hidden="true"
        className={`text-[#fdfbf7] transition-all duration-200 ${done ? 'scale-100 opacity-100' : 'scale-50 opacity-0'}`}
      />
    </span>
  )
}

export function ChoreDetail({ card, assigneeName, currentDate, description, onClose, onComplete, onEdit, onArchive, onOffer, getSwapOptions, members, currentUserId }: ChoreDetailProps) {
  const { assignment, chore, status } = card
  const [closing, setClosing] = useState(false)
  const [completing, setCompleting] = useState(false)
  const [offering, setOffering] = useState(false)
  const [targetId, setTargetId] = useState('')
  /** '' = hand it over (nothing back); otherwise the assignment asked for in return. */
  const [wantedId, setWantedId] = useState('')
  const [offerError, setOfferError] = useState<string | null>(null)
  const [offeredName, setOfferedName] = useState<string | null>(null)
  const done = status === 'completed'
  const canOffer =
    onOffer !== undefined &&
    members !== undefined &&
    !done &&
    assignment.assigneeId !== null &&
    assignment.assigneeId === currentUserId
  const candidateTargets = (members ?? []).filter((m) => m.id !== currentUserId)
  const swapOptions = targetId !== '' && getSwapOptions !== undefined ? getSwapOptions(targetId) : []
  const wanted = swapOptions.find((o) => o.assignmentId === wantedId) ?? null
  const targetName = candidateTargets.find((m) => m.id === targetId)?.name ?? ''

  const handleOffer = async (): Promise<void> => {
    if (onOffer === undefined || targetId === '') return
    const outcome = await onOffer(assignment.id, targetId, wanted?.assignmentId ?? null)
    if (!outcome.ok) {
      setOfferError(outcome.message)
      return
    }
    setOfferError(null)
    setOfferedName(targetName)
  }

  const handleCompleteClick = async (): Promise<void> => {
    if (done || closing || completing) return
    // Points are recorded by the parent immediately (exactly once — the
    // button is disabled hereafter, and the parent's own state guard
    // refuses duplicate completion). The beat below is purely visual.
    setCompleting(true)
    const succeeded = await onComplete(assignment.id)
    if (!succeeded) {
      setCompleting(false)
      return
    }
    setClosing(true)
    setTimeout(onClose, 900)
  }

  const showCompletedBeat = done || closing
  const titleStyle = showCompletedBeat
    ? 'text-[var(--chores-text-faint)] line-through decoration-[var(--chores-taupe)]'
    : 'text-[var(--chores-charcoal)]'

  return (
    <ChoreSheet
      open
      onClose={onClose}
      title={chore.title}
      titleClassName={`transition-all duration-500 ${titleStyle}`}
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <CompletionCheckbox
            done={showCompletedBeat}
            label={showCompletedBeat ? 'Chore completed' : 'Chore not yet completed'}
          />
          <ChorePill variant={PILL_VARIANTS[status]}>{status}</ChorePill>
        </div>
        <p className="text-xs text-[var(--chores-text-faint)]">{STATUS_HINTS[status]}</p>

        {closing && (
          <p className="chores-pop chore-chip" role="status">
            +{assignment.workloadPoints} pts earned
          </p>
        )}

        {description !== undefined && description !== '' && (
          <p className="text-sm leading-relaxed text-[var(--chores-text-soft)]">{description}</p>
        )}

        <dl className="space-y-3 text-sm">
          <div className="flex items-center gap-2">
            <User size={14} strokeWidth={1.6} aria-hidden="true" className="shrink-0 text-[var(--chores-taupe)]" />
            <dt className="w-28 shrink-0 text-[var(--chores-text-faint)]">Assigned to</dt>
            <dd className="min-w-0 truncate text-[var(--chores-charcoal)]">{assigneeName}</dd>
          </div>
          <div className="flex items-center gap-2">
            <CalendarDays size={14} strokeWidth={1.6} aria-hidden="true" className="shrink-0 text-[var(--chores-taupe)]" />
            <dt className="w-28 shrink-0 text-[var(--chores-text-faint)]">Due date</dt>
            <dd className="min-w-0 truncate text-[var(--chores-charcoal)]">
              {formatChoreDateLabel(assignment.dueDate)} · {getRelativeDaysLabel(assignment.dueDate, currentDate)}
            </dd>
          </div>
          <div className="flex items-center gap-2">
            <Repeat size={14} strokeWidth={1.6} aria-hidden="true" className="shrink-0 text-[var(--chores-taupe)]" />
            <dt className="w-28 shrink-0 text-[var(--chores-text-faint)]">Recurrence</dt>
            <dd className="min-w-0 truncate text-[var(--chores-charcoal)]">
              {getRecurrenceSummary(chore.recurrence, chore.startDate)}
            </dd>
          </div>
          <div className="flex items-center gap-2">
            <Check size={14} strokeWidth={1.6} aria-hidden="true" className="shrink-0 text-[var(--chores-taupe)]" />
            <dt className="w-28 shrink-0 text-[var(--chores-text-faint)]">Workload points</dt>
            <dd className="min-w-0 truncate tabular-nums text-[var(--chores-charcoal)]">
              {assignment.workloadPoints} {assignment.workloadPoints === 1 ? 'point' : 'points'}
            </dd>
          </div>
          {assignment.completedDate !== null && (
            <div className="flex items-center gap-2">
              <Check size={14} strokeWidth={1.6} aria-hidden="true" className="shrink-0 text-[var(--chores-terracotta)]" />
              <dt className="w-28 shrink-0 text-[var(--chores-text-faint)]">Completed on</dt>
              <dd className="min-w-0 truncate text-[var(--chores-charcoal)]">
                {formatChoreDateLabel(assignment.completedDate)}
              </dd>
            </div>
          )}
        </dl>

        <div className="flex justify-end gap-2 border-t border-[var(--chores-hairline)] pt-4">
          {onArchive !== undefined && (
            <ChoreButton variant="ghost" onClick={() => onArchive(chore.id)}>
              Archive chore
            </ChoreButton>
          )}
          <ChoreButton variant="quiet" onClick={() => onEdit(chore.id)}>
            Edit chore
          </ChoreButton>
        </div>

        {!done && (
          <div className="flex justify-end">
            <ChoreButton onClick={() => void handleCompleteClick()} disabled={closing || completing}>
              <Check size={16} aria-hidden="true" />
              {closing ? 'Well done!' : 'Mark as completed'}
            </ChoreButton>
          </div>
        )}

        {canOffer && offeredName === null && (
          <div className="border-t border-[var(--chores-hairline)] pt-4">
            {!offering ? (
              <div className="flex justify-end">
                <ChoreButton variant="ghost" onClick={() => setOffering(true)}>
                  <ArrowLeftRight size={15} aria-hidden="true" />
                  Offer to swap
                </ChoreButton>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-sm text-[var(--chores-charcoal)]">
                  Not the right day for it? Swap it for one of a housemate&apos;s chores, or just hand it over. They can take it or pass.
                </p>
                <label htmlFor="offer-target" className="mb-1.5 block text-sm font-medium text-[var(--chores-charcoal)]">
                  Offer to
                </label>
                <select
                  id="offer-target"
                  className="chore-input"
                  value={targetId}
                  onChange={(e) => {
                    setTargetId(e.target.value)
                    setWantedId('')
                  }}
                >
                  <option value="">Choose a member…</option>
                  {candidateTargets.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.name}
                    </option>
                  ))}
                </select>
                {targetId !== '' && getSwapOptions !== undefined && (
                  <>
                    <label htmlFor="offer-wanted" className="mb-1.5 block text-sm font-medium text-[var(--chores-charcoal)]">
                      In return
                    </label>
                    <select
                      id="offer-wanted"
                      className="chore-input"
                      value={wantedId}
                      onChange={(e) => setWantedId(e.target.value)}
                    >
                      <option value="">Nothing, just hand it over</option>
                      {swapOptions.map((o) => (
                        <option key={o.assignmentId} value={o.assignmentId}>
                          {o.title} · {o.workloadPoints} pts · {formatChoreDateLabel(o.dueDate)}
                        </option>
                      ))}
                    </select>
                    <p className="text-xs text-[var(--chores-text-faint)]" data-testid="offer-comparison">
                      {wanted === null
                        ? `You give ${assignment.workloadPoints} pts and get nothing back.`
                        : `You give ${assignment.workloadPoints} pts and get ${wanted.workloadPoints} pts back (${describePointChange(wanted.workloadPoints - assignment.workloadPoints, 'you')}).`}
                    </p>
                  </>
                )}
                {offerError !== null && (
                  <p role="alert" className="text-sm text-[var(--chores-error)]">{offerError}</p>
                )}
                <div className="flex justify-end gap-2">
                  <ChoreButton variant="quiet" onClick={() => setOffering(false)}>
                    Never mind
                  </ChoreButton>
                  <ChoreButton disabled={targetId === ''} onClick={() => void handleOffer()}>
                    Send offer
                  </ChoreButton>
                </div>
              </div>
            )}
          </div>
        )}
        {offeredName !== null && (
          <p role="status" className="border-t border-[var(--chores-hairline)] pt-4 text-right text-sm text-[var(--chores-charcoal)]">
            Offer sent to {offeredName}. You&apos;ll see their answer under Team → Swaps.
          </p>
        )}
      </div>
    </ChoreSheet>
  )
}
