import { useState, type ReactElement } from 'react'
import { ArrowLeftRight } from 'lucide-react'
import type { ChoreExchange } from '../../types/chores'
import type { DemoMember, SwapChoreOption } from '../../types/chores-ui'
import type { MaybePromise, MutationResult } from '../../hooks/useChoresDemoState'
import { describePointChange, formatChoreDateLabel } from '../../utils/chores/display'
import { ChoreAvatar, ChoreButton, ChoreEmpty, ChorePanel, ChorePill } from './ui'

export interface ExchangePanelProps {
  /** Incoming (targeted at the user) + own outgoing requests, any status. */
  exchanges: ChoreExchange[]
  /** Chore title, points and due date for an assignment id (display only). */
  describeAssignment: (assignmentId: string) => SwapChoreOption | undefined
  members: DemoMember[]
  memberName: (memberId: string | null) => string
  currentUserId: string
  currentDate: string
  onAccept: (exchangeId: string) => MaybePromise<MutationResult>
  onReject: (exchangeId: string) => MaybePromise<MutationResult>
  onCancel: (exchangeId: string) => MaybePromise<MutationResult>
}

const HISTORY_PILL: Record<
  Exclude<ChoreExchange['status'], 'pending'>,
  { label: string; variant: 'completed' | 'overdue' | 'attention' }
> = {
  accepted: { label: 'Done', variant: 'completed' },
  rejected: { label: 'Passed', variant: 'overdue' },
  cancelled: { label: 'Cancelled', variant: 'attention' },
  expired: { label: 'Expired', variant: 'attention' },
}

function ChoreLine({ option }: { option: SwapChoreOption | undefined }): ReactElement {
  if (option === undefined) return <span>a chore that no longer exists</span>
  return (
    <span>
      <strong>{option.title}</strong>
      <span className="text-[var(--chores-text-faint)]">
        {' '}· {option.workloadPoints} pts · due {formatChoreDateLabel(option.dueDate)}
      </span>
    </span>
  )
}

/**
 * Chore Exchange (Module 09). Incoming offers show exactly what moves in each
 * direction and how the user's workload changes, with Take it / Pass. The
 * user's own pending offers show who they are waiting for, with Cancel. Every
 * decided exchange stays in "Past swaps" (exchange history).
 */
export function ExchangePanel({
  exchanges,
  describeAssignment,
  members,
  memberName,
  currentUserId,
  currentDate,
  onAccept,
  onReject,
  onCancel,
}: ExchangePanelProps): ReactElement {
  const incoming = exchanges.filter((e) => e.targetMemberId === currentUserId && e.status === 'pending')
  const outgoing = exchanges.filter((e) => e.requesterId === currentUserId && e.status === 'pending')
  const history = exchanges
    .filter((e) => e.status !== 'pending')
    .sort((a, b) => (b.decidedDate ?? '').localeCompare(a.decidedDate ?? ''))
  const [error, setError] = useState<string | null>(null)

  const handle = async (fn: (id: string) => MaybePromise<MutationResult>, id: string): Promise<void> => {
    const outcome = await fn(id)
    setError(outcome.ok ? null : outcome.message)
  }

  return (
    <div className="space-y-4">
      <ChorePanel label="Swap offers">
        {incoming.length === 0 ? (
          <ChoreEmpty
            title="No swaps waiting"
            description="To offer one of your chores, open it from To do and tap Offer to swap."
            art="leaf"
          />
        ) : (
          <ul className="space-y-3">
            {incoming.map((exchange) => {
              const offered = describeAssignment(exchange.requesterAssignmentId)
              const isSwap = exchange.targetAssignmentId !== undefined
              const wanted = isSwap ? describeAssignment(exchange.targetAssignmentId!) : undefined
              const from = memberName(exchange.requesterId)
              const delta = (offered?.workloadPoints ?? 0) - (wanted?.workloadPoints ?? 0)
              return (
                <li key={exchange.id} className="rounded-xl border border-[var(--chores-hairline)] px-3.5 py-3">
                  <p className="text-sm text-[var(--chores-charcoal)]">
                    <strong>{from}</strong> {isSwap ? 'wants to swap with you' : 'offers you a chore'}
                  </p>
                  <dl className="mt-2 space-y-1 text-sm text-[var(--chores-charcoal)]">
                    <div>
                      <dt className="inline text-[var(--chores-text-soft)]">You take: </dt>
                      <dd className="inline"><ChoreLine option={offered} /></dd>
                    </div>
                    {isSwap && (
                      <div>
                        <dt className="inline text-[var(--chores-text-soft)]">{from} takes: </dt>
                        <dd className="inline"><ChoreLine option={wanted} /></dd>
                      </div>
                    )}
                  </dl>
                  <p className="mt-1.5 text-xs text-[var(--chores-text-faint)]" data-testid="swap-comparison">
                    If you take it, {describePointChange(delta, 'you')}.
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

      {outgoing.length > 0 && (
        <ChorePanel label="Your offers">
          <ul className="space-y-3">
            {outgoing.map((exchange) => {
              const offered = describeAssignment(exchange.requesterAssignmentId)
              const wanted = exchange.targetAssignmentId !== undefined ? describeAssignment(exchange.targetAssignmentId) : undefined
              const to = memberName(exchange.targetMemberId)
              return (
                <li key={exchange.id} className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <ChoreAvatar memberId={exchange.targetMemberId} name={to} />
                    <div className="min-w-0 text-sm text-[var(--chores-charcoal)]">
                      <p>
                        {offered?.title ?? 'A chore'} → {to}
                        {wanted !== undefined && <> for {wanted.title}</>}
                      </p>
                      <p className="text-xs text-[var(--chores-text-faint)]">Waiting for {to} to answer</p>
                    </div>
                  </div>
                  <ChoreButton
                    variant="ghost"
                    aria-label="Cancel your swap offer"
                    onClick={() => void handle(onCancel, exchange.id)}
                  >
                    Cancel
                  </ChoreButton>
                </li>
              )
            })}
          </ul>
        </ChorePanel>
      )}

      {history.length > 0 && (
        <ChorePanel label="Past swaps">
          <ul className="space-y-2">
            {history.map((exchange) => {
              const status = HISTORY_PILL[exchange.status as Exclude<ChoreExchange['status'], 'pending'>]
              const offered = describeAssignment(exchange.requesterAssignmentId)
              const wanted = exchange.targetAssignmentId !== undefined ? describeAssignment(exchange.targetAssignmentId) : undefined
              const from = exchange.requesterId === currentUserId ? 'You' : memberName(exchange.requesterId)
              const to = exchange.targetMemberId === currentUserId ? 'you' : memberName(exchange.targetMemberId)
              return (
                <li key={exchange.id} className="flex items-start justify-between gap-3 text-sm text-[var(--chores-charcoal)]">
                  <div className="min-w-0">
                    <p>
                      {from} → {to}: {offered?.title ?? 'a chore'}
                      {wanted !== undefined && <> for {wanted.title}</>}
                    </p>
                    {exchange.status === 'expired' && (
                      <p className="text-xs text-[var(--chores-text-faint)]">A chore changed before the swap was accepted, so nothing moved.</p>
                    )}
                  </div>
                  <ChorePill variant={status.variant}>{status.label}</ChorePill>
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
          {incoming.length} incoming and {outgoing.length} outgoing swap offers as of{' '}
          {formatChoreDateLabel(currentDate)}.
        </p>
      )}
    </div>
  )
}
