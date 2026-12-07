import { useState, type FormEvent, type ReactElement } from 'react'
import { CalendarOff } from 'lucide-react'
import type { DemoAvailability, DemoMember } from '../../types/chores-ui'
import type { LifestyleMode } from '../../types/chores'
import type { MaybePromise, MutationResult } from '../../hooks/useChoresDemoState'
import { getAvailabilityDraftError, type AvailabilityDraft } from '../../chores/operations'
import { formatChoreDateLabel } from '../../utils/chores/display'
import { LIFESTYLE_MODES, getAvailabilityModeLabel, getLifestyleModeInfo } from '../../utils/chores/lifestyle'
import { ChoreAvatar, ChoreButton, ChoreEmpty, ChoreField, ChorePanel, ChorePill, ChoreSelect } from './ui'

export interface AvailabilityPanelProps {
  /** All availability periods (own +, for admins, pending household requests). */
  requests: DemoAvailability[]
  /** The observing member's own requests (subset, for the own list). */
  ownRequests: DemoAvailability[]
  members: DemoMember[]
  memberName: (memberId: string | null) => string
  currentUserId: string
  currentDate: string
  /** Owner/admin in the shared household context; demo is clearly labelled. */
  canDecide: boolean
  /** Label explaining where the decision authority comes from. */
  canDecideNote: string
  onSubmit: (draft: AvailabilityDraft) => MaybePromise<MutationResult>
  onDecide: (availabilityId: string, approved: boolean) => MaybePromise<MutationResult>
  /** The current user withdraws their own request. */
  onWithdraw: (availabilityId: string) => MaybePromise<MutationResult>
  /** Owner/admin revokes another member's approved request. */
  onRevoke: (availabilityId: string) => MaybePromise<MutationResult>
}

const STATUS_PILL: Record<string, { label: string; variant: 'pending' | 'completed' | 'overdue' | 'attention' }> = {
  pending: { label: 'Waiting for approval', variant: 'pending' },
  approved: { label: 'Approved', variant: 'completed' },
  rejected: { label: 'Rejected', variant: 'overdue' },
  withdrawn: { label: 'Withdrawn', variant: 'attention' },
  revoked: { label: 'Revoked by admin', variant: 'attention' },
}

/**
 * Availability management (Phase 4) with student lifestyle modes (Module 10):
 * members request a mode for a date range (Exam/Assignment = lighter load,
 * Semester break/Internship-Away/Other = no new chores), admins approve or
 * reject, members withdraw their own, admins revoke approved ones. Only
 * APPROVED periods affect the fair-allocation engine.
 */
export function AvailabilityPanel({
  requests,
  ownRequests,
  members,
  memberName,
  currentUserId,
  currentDate,
  canDecide,
  canDecideNote,
  onSubmit,
  onDecide,
  onWithdraw,
  onRevoke,
}: AvailabilityPanelProps) {
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [reason, setReason] = useState('')
  const [mode, setMode] = useState<LifestyleMode>('exam')
  const modeInfo = getLifestyleModeInfo(mode)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const handleSubmit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    const draft: AvailabilityDraft = { startDate, endDate, reason: reason.trim(), mode }
    const validation = getAvailabilityDraftError(draft)
    if (validation !== null) {
      setError(validation)
      setNotice(null)
      return
    }
    const outcome = await onSubmit(draft)
    if (!outcome.ok) {
      setError(outcome.message)
      return
    }
    setError(null)
    setNotice('Request sent — waiting for approval.')
    setStartDate('')
    setEndDate('')
    setReason('')
    setMode('exam')
  }

  const handleDecide = async (availabilityId: string, approved: boolean): Promise<MutationResult> => {
    const outcome = await onDecide(availabilityId, approved)
    setError(outcome.ok ? null : outcome.message)
    return outcome
  }

  const handleWithdraw = async (availabilityId: string): Promise<MutationResult> => {
    const outcome = await onWithdraw(availabilityId)
    setError(outcome.ok ? null : outcome.message)
    return outcome
  }

  const handleRevoke = async (availabilityId: string): Promise<MutationResult> => {
    const outcome = await onRevoke(availabilityId)
    setError(outcome.ok ? null : outcome.message)
    return outcome
  }

  const statusOf = (r: DemoAvailability): string => r.status ?? (r.approved ? 'approved' : 'pending')
  const pendingFromOthers = requests.filter((r) => r.memberId !== currentUserId && statusOf(r) === 'pending')
  const approvedFromOthers = requests.filter((r) => r.memberId !== currentUserId && statusOf(r) === 'approved')

  return (
    <div className="space-y-4">
      <ChorePanel label="Lifestyle mode">
        <form className="space-y-3" onSubmit={(event) => void handleSubmit(event)} noValidate>
          <ChoreSelect
            label="Mode"
            value={mode}
            onChange={(e) => setMode(e.target.value as LifestyleMode)}
            hint={modeInfo.description}
          >
            {LIFESTYLE_MODES.map((m) => (
              <option key={m.mode} value={m.mode}>
                {m.label}
              </option>
            ))}
          </ChoreSelect>
          <div className="grid gap-3 sm:grid-cols-2">
            <ChoreField
              label="From"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
            <ChoreField
              label="Until"
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
            />
          </div>
          {/* The mode says what kind of request this is; the text only adds
              detail — except for "Other", where the reason is required. */}
          <ChoreField
            id="availability-reason"
            label={modeInfo.requiresReason ? 'Reason' : 'Note (optional)'}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            aria-required={modeInfo.requiresReason || undefined}
            placeholder={modeInfo.requiresReason ? 'e.g. Sick, family emergency' : 'e.g. 3 papers on 14–16 Dec'}
            hint="Your mode only takes effect once an admin approves it."
          />
          <ChoreButton type="submit" className="w-full">
            <CalendarOff size={15} aria-hidden="true" />
            Request mode
          </ChoreButton>
          {error !== null && (
            <p role="alert" className="text-sm text-[var(--chores-error)]">{error}</p>
          )}
          {notice !== null && (
            <p role="status" className="text-sm text-[var(--chores-charcoal)]">{notice}</p>
          )}
        </form>
        {ownRequests.length === 0 ? null : (
          <ul className="mt-4 space-y-2 border-t border-[var(--chores-hairline)] pt-3">
            {ownRequests.map((r) => (
              <AvailabilityRow
                key={r.id}
                request={r}
                name="You"
                isOwn
                onDecide={handleDecide}
                onWithdraw={handleWithdraw}
                showDecide={false}
              />
            ))}
          </ul>
        )}
      </ChorePanel>

      {canDecide ? (
        <ChorePanel label="Requests to review">
          <p className="mb-2 text-xs text-[var(--chores-text-faint)]">{canDecideNote}</p>
          {pendingFromOthers.length === 0 && approvedFromOthers.length === 0 ? (
            <ChoreEmpty
              title="Nothing waiting on you"
              description="Members' lifestyle mode requests land here for a yes or no."
              art="calendar"
            />
          ) : (
            <ul className="space-y-3">
              {pendingFromOthers.map((r) => (
                <AvailabilityRow
                  key={r.id}
                  request={r}
                  name={memberName(r.memberId)}
                  isOwn={false}
                  onDecide={handleDecide}
                  showDecide
                />
              ))}
              {approvedFromOthers.map((r) => (
                <AvailabilityRow
                  key={r.id}
                  request={r}
                  name={memberName(r.memberId)}
                  isOwn={false}
                  onDecide={handleDecide}
                  onRevoke={handleRevoke}
                  showDecide={false}
                />
              ))}
            </ul>
          )}
        </ChorePanel>
      ) : (
        pendingFromOthers.length > 0 && (
          <ChorePanel label="Household requests">
            <ul className="space-y-2">
              {pendingFromOthers.map((r) => (
                <AvailabilityRow
                  key={r.id}
                  request={r}
                  name={memberName(r.memberId)}
                  isOwn={false}
                  onDecide={handleDecide}
                  showDecide={false}
                />
              ))}
            </ul>
          </ChorePanel>
        )
      )}
      {members.length > 0 && (
        <p className="sr-only" aria-live="polite">
          {requests.length} availability requests shown as of {formatChoreDateLabel(currentDate)}.
        </p>
      )}
    </div>
  )
}

function AvailabilityRow({
  request,
  name,
  isOwn,
  showDecide,
  onDecide,
  onWithdraw,
  onRevoke,
}: {
  request: DemoAvailability
  name: string
  isOwn: boolean
  showDecide: boolean
  onDecide: (availabilityId: string, approved: boolean) => MaybePromise<MutationResult>
  /** Own rows only: withdraw a pending or approved request. */
  onWithdraw?: (availabilityId: string) => MaybePromise<MutationResult>
  /** Admin rows only: revoke another member's approved request. */
  onRevoke?: (availabilityId: string) => MaybePromise<MutationResult>
}): ReactElement {
  const state = request.status ?? (request.approved ? 'approved' : 'pending')
  const status = STATUS_PILL[request.status ?? (request.approved ? 'approved' : 'pending')] ?? STATUS_PILL.pending!
  const modeLabel = getAvailabilityModeLabel(request) ?? 'Time away'
  return (
    <li className="availability-request">
      <div className="availability-request__details">
        {!isOwn && <ChoreAvatar memberId={request.memberId} name={name} />}
        <div className="availability-request__copy">
          <p className="availability-request__name">{name === 'You' ? 'Your request' : name}</p>
          <p className="availability-request__period">
            {modeLabel} · {formatChoreDateLabel(request.startDate)} – {formatChoreDateLabel(request.endDate)}
          </p>
          {request.reason?.trim() && (
            <p className="availability-request__reason">{request.reason}</p>
          )}
          <div className="availability-request__status">
            <ChorePill variant={status.variant}>{status.label}</ChorePill>
          </div>
        </div>
      </div>
      <div className="availability-request__actions">
        {showDecide && (
          <>
            <ChoreButton
              variant="quiet"
              aria-label={`Approve ${name}'s request`}
              onClick={() => void onDecide(request.id, true)}
            >
              Approve
            </ChoreButton>
            <ChoreButton
              variant="ghost"
              aria-label={`Reject ${name}'s request`}
              onClick={() => void onDecide(request.id, false)}
            >
              Reject
            </ChoreButton>
          </>
        )}
        {isOwn && onWithdraw !== undefined && (state === 'pending' || state === 'approved') && (
          <ChoreButton
            variant="ghost"
            aria-label="Withdraw your request"
            onClick={() => void onWithdraw(request.id)}
          >
            Withdraw
          </ChoreButton>
        )}
        {!isOwn && onRevoke !== undefined && state === 'approved' && (
          <ChoreButton
            variant="ghost"
            aria-label={`Revoke ${name}'s approved request`}
            onClick={() => void onRevoke(request.id)}
          >
            Revoke
          </ChoreButton>
        )}
      </div>
    </li>
  )
}
