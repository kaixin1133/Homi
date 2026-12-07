import { useState, type ReactElement } from 'react'
import { ArrowLeftRight } from 'lucide-react'
import type { ChoreAssignment, ChoreExchange } from '../../types/chores'
import type { DemoMember } from '../../types/chores-ui'
import type { MaybePromise, MutationResult } from '../../hooks/useChoresDemoState'
import { formatChoreDateLabel } from '../../utils/chores/display'
import { ChoreAvatar, ChoreButton, ChoreEmpty, ChorePanel, ChorePill } from './ui'

export interface ExchangePanelProps {
  /** Incoming (targeted at the user) + own outgoing requests. */
  exchanges: ChoreExchange[]
  getAssignmentById: (assignmentId: string) => ChoreAssignment | undefined
  members: DemoMember[]
  memberName: (memberId: string | null) => string
  currentUserId: string
  currentDate: string
  onAccept: (exchangeId: string) => MaybePromise<MutationResult>
  onReject: (exchangeId: string) => MaybePromise<MutationResult>
  onCancel: (exchangeId: string) => MaybePromise<MutationResult>
}

const STATUS_PILL: Record<string, { label: string; variant: 'pending' | 'completed' | 'overdue' | 'attention' }> = {
  pending: { label: 'Waiting', variant: 'pending' },
  accepted: { label: 'Swapped', variant: 'completed' },
  rejected: { label: 'Declined', variant: 'overdue' },
  cancelled: { label: 'Cancelled', variant: 'attention' },
}

/**
 * Chore Exchange (Module 09, Phase 5): incoming swap offers with Accept /
 * Reject, and the user's own outgoing offers with their status and Cancel.
 * Assignments change hands only on the target's acceptance.
 */
export function ExchangePanel({
  exchanges,
  getAssignmentById,
  members,
  memberName,
  currentUserId,
  currentDate,
  onAccept,
  onReject,
  onCancel,
}: ExchangePanelProps): ReactElement {
  const incoming = exchanges.filter(
    (e) => e.targetMemberId === currentUserId && e.status === 'pending',
  )
  const own = exchanges.filter((e) => e.requesterId === currentUserId)
  const [error, setError] = useState<string | null>(null)

  const handle = async (fn: (id: string) => MaybePromise<MutationResult>, id: string): Promise<void> => {
    const outcome = await fn(id)
    if (!outcome.ok) setError(outcome.message)
    else setError(null)
  }

  return (
    <div className="space-y-4">
      <ChorePanel label="Swap offers">
        {incoming.length === 0 ? (
          <ChoreEmpty
            title="No swaps waiting"
            description="When someone offers you a chore, you can take it or pass here."
            art="leaf"
          />
        ) : (
          <ul className="space-y-3">
            {incoming.map((exchange) => {
              const assignment = getAssignmentById(exchange.requesterAssignmentId)
              return (
                <li key={exchange.id} className="rounded-xl border border-[var(--chores-hairline)] px-3.5 py-3">
                  <p className="text-sm text-[var(--chores-charcoal)]">
                    <strong>{memberName(exchange.requesterId)}</strong> offers you{' '}
                    <strong>{assignment ? `${assignment.workloadPoints} pts` : 'a chore'}</strong>
                    {assignment !== undefined && (
                      <span className="text-[var(--chores-text-faint)]">
                        {' '}· due {formatChoreDateLabel(assignment.dueDate)}
                      </span>
                    )}
                  </p>
                  <div className="mt-2 flex justify-end gap-2">
                    <ChoreButton
                      variant="quiet"
                      aria-label="Accept this swap"
                      onClick={() => void handle(onAccept, exchange.id)}
                    >
                      <ArrowLeftRight size={14} aria-hidden="true" />
                      Take it
                    </ChoreButton>
                    <ChoreButton
                      variant="ghost"
                      aria-label="Reject this swap"
                      onClick={() => void handle(onReject, exchange.id)}
                    >
                      Pass
                    </ChoreButton>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </ChorePanel>

      {own.length > 0 && (
        <ChorePanel label="Your offers">
          <ul className="space-y-2">
            {own.map((exchange) => {
              const assignment = getAssignmentById(exchange.requesterAssignmentId)
              const status = STATUS_PILL[exchange.status] ?? STATUS_PILL.pending!
              return (
                <li key={exchange.id} className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <ChoreAvatar memberId={exchange.targetMemberId} name={memberName(exchange.targetMemberId)} />
                    <div className="min-w-0">
                      <p className="truncate text-sm text-[var(--chores-charcoal)]">
                        Offered to {memberName(exchange.targetMemberId)}
                        {assignment !== undefined && (
                          <span className="text-[var(--chores-text-faint)]"> · {assignment.workloadPoints} pts</span>
                        )}
                      </p>
                      <ChorePill variant={status.variant}>{status.label}</ChorePill>
                    </div>
                  </div>
                  {exchange.status === 'pending' && (
                    <ChoreButton
                      variant="ghost"
                      aria-label="Cancel your swap offer"
                      onClick={() => void handle(onCancel, exchange.id)}
                    >
                      Cancel
                    </ChoreButton>
                  )}
                </li>
              )
            })}
          </ul>
        </ChorePanel>
      )}
      {error !== null && (
        <p role="alert" className="text-sm text-[var(--chores-error)]">{error}</p>
      )}
      {members.length > 0 && (
        <p className="sr-only" aria-live="polite">
          {incoming.length} incoming and {own.length} outgoing swap offers as of{' '}
          {formatChoreDateLabel(currentDate)}.
        </p>
      )}
    </div>
  )
}
