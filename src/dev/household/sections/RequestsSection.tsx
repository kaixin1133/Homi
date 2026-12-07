import { useMemo, useState } from 'react'
import { Check, Hand, PackageCheck, Plus, ThumbsDown, Undo2, UserPlus, X } from 'lucide-react'
import { Button, Card, EmptyState, Modal, SelectInput, TextInput } from '../../../components/ui'
import { DEMO_CURRENT_USER_ID, DEMO_MEMBERS, isDemoMemberActive, type DemoItemRequest, type DemoMember, type DemoRequestStatus } from '../demoData'
import type { HouseholdDemoStore } from '../useHouseholdDemoStore'
import { Field, MemberName, RequestStatusBadge } from '../display'
import { formatDemoDate } from '../displayMeta'
import { REQUEST_STATUS_FILTERS, maxRequestableQuantity, validateRequestForm, type RequestFormErrors, type RequestFormValues } from '../formValidation'

/**
 * Shared-item requests section (preview). Members submit requests for shared
 * items and the fictional housemate committee resolves them locally. No
 * stock deduction or approval transaction happens — those require the
 * future approved RPCs.
 */

interface RequestFormModalProps {
  open: boolean
  onClose: () => void
  onSubmit: (itemId: string, quantity: number, note: string) => void
  items: HouseholdDemoStore['state']['items']
}

function RequestFormModal({ open, onClose, onSubmit, items }: RequestFormModalProps) {
  const [values, setValues] = useState<RequestFormValues>({ itemId: '', quantity: '1', note: '' })
  const [errors, setErrors] = useState<RequestFormErrors>({})

  const requestable = items
  const selectedItem = requestable.find((item) => item.id === values.itemId)

  const handleSubmit = () => {
    const nextErrors = validateRequestForm(values, selectedItem)
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return
    onSubmit(values.itemId, Number(values.quantity), values.note.trim())
    onClose()
    setValues({ itemId: '', quantity: '1', note: '' })
  }

  return (
    <Modal open={open} onClose={onClose} title="Request an item (preview)" confirmLabel="Submit request" onConfirm={handleSubmit}>
      <div className="space-y-3">
        <SelectInput
          label="Item"
          value={values.itemId}
          onChange={(event) => { setValues((previous) => ({ ...previous, itemId: event.target.value, quantity: '1' })); setErrors((previous) => ({ ...previous, itemId: undefined, quantity: undefined })) }}
          error={errors.itemId}
        >
          <option value="">Select item…</option>
          {requestable.map((item) => (
            <option key={item.id} value={item.id}>{item.name} ({item.itemKind === 'asset' ? `${item.availableQuantity}/${item.quantity} available` : `${item.quantity} in stock`})</option>
          ))}
        </SelectInput>
        {selectedItem && (
          <TextInput
            label="Quantity"
            type="number"
            min={1}
            max={maxRequestableQuantity(selectedItem)}
            value={values.quantity}
            onChange={(event) => { setValues((previous) => ({ ...previous, quantity: event.target.value })); setErrors((previous) => ({ ...previous, quantity: undefined })) }}
            error={errors.quantity}
            hint={selectedItem.itemKind === 'asset' ? 'Assets are borrowed and returned' : 'Consumables are fulfilled from stock'}
          />
        )}
        <TextInput
          label="Note"
          value={values.note}
          onChange={(event) => { setValues((previous) => ({ ...previous, note: event.target.value })); setErrors((previous) => ({ ...previous, note: undefined })) }}
          error={errors.note}
          maxLength={200}
          placeholder="What do you need it for?"
        />
        <p className="text-xs text-forest/50">Preview only — requests stay in local demo state. Stock deduction and approvals will be database transactions later.</p>
      </div>
    </Modal>
  )
}

export function RequestsSection({ store }: { store: HouseholdDemoStore }) {
  const { requests, items } = store.state
  const [statusFilter, setStatusFilter] = useState<DemoRequestStatus | 'all'>('all')
  const [formOpen, setFormOpen] = useState(false)
  const [detail, setDetail] = useState<DemoItemRequest | null>(null)
  const [cancelling, setCancelling] = useState<DemoItemRequest | null>(null)

  const filtered = useMemo(
    () => requests.filter((request) => statusFilter === 'all' || request.status === statusFilter),
    [requests, statusFilter],
  )

  const detailItem = detail ? items.find((item) => item.id === detail.itemId) : null

  return (
    <div className="space-y-4">
      <Card
        title="Item requests"
        actions={<Button onClick={() => setFormOpen(true)}><Plus size={16} aria-hidden="true" /> New request</Button>}
      >
        <select
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value as DemoRequestStatus | 'all')}
          aria-label="Filter requests by status"
          className="min-h-touch w-full rounded-control border border-forest/25 bg-white px-3 text-sm text-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage sm:max-w-xs"
        >
          {REQUEST_STATUS_FILTERS.map((status) => (
            <option key={status} value={status}>{status === 'all' ? 'All statuses' : REQUEST_STATUS_FILTERS_LABEL[status]}</option>
          ))}
        </select>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState
          title={requests.length === 0 ? 'No requests yet' : 'No requests match this filter'}
          description={requests.length === 0 ? 'Request a shared item when you need to borrow it.' : 'Try another status.'}
          action={requests.length === 0 ? <Button onClick={() => setFormOpen(true)}>New request</Button> : undefined}
        />
      ) : (
        <ul className="space-y-3">
          {filtered.map((request) => {
            const item = items.find((entry) => entry.id === request.itemId)
            const requesterDeparted = !isDemoMemberActive(request.requestedBy)
            return (
              <li key={request.id}>
                <Card>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <button type="button" onClick={() => setDetail(request)} className="text-left text-sm font-semibold text-forest underline-offset-2 hover:underline">
                      {item?.name ?? 'Unknown item'}
                    </button>
                    <RequestStatusBadge status={request.status} />
                  </div>
                  <p className="mt-1 text-xs text-forest/60">
                    <MemberName userId={request.requestedBy} /> · {formatDemoDate(request.requestedAt)}
                  </p>
                  {requesterDeparted && (
                    <p className="mt-1 text-xs font-medium text-amber-800">
                      Requester has left the household — only admin recovery can resolve this record.
                    </p>
                  )}
                  {request.status === 'pending' && !requesterDeparted && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button onClick={() => store.actions.setRequestStatus(request.id, 'approved')}>
                        <Check size={14} aria-hidden="true" /> Approve
                      </Button>
                      <Button variant="secondary" onClick={() => store.actions.setRequestStatus(request.id, 'rejected')}>
                        <ThumbsDown size={14} aria-hidden="true" /> Reject
                      </Button>
                      {/* Gap 5: cancel-own-request — requester only, with confirmation. */}
                      {request.requestedBy === DEMO_CURRENT_USER_ID && (
                        <Button variant="secondary" onClick={() => setCancelling(request)}>
                          <X size={14} aria-hidden="true" /> Cancel my request
                        </Button>
                      )}
                    </div>
                  )}
                  {request.status === 'approved' && !requesterDeparted && item && (
                    <div className="mt-3">
                      {item.itemKind === 'consumable' ? (
                        <Button onClick={() => store.actions.setRequestStatus(request.id, 'fulfilled')}>
                          <PackageCheck size={14} aria-hidden="true" /> Mark fulfilled
                        </Button>
                      ) : (
                        <Button onClick={() => store.actions.setRequestStatus(request.id, 'borrowed')}>
                          <Hand size={14} aria-hidden="true" /> Mark borrowed
                        </Button>
                      )}
                    </div>
                  )}
                  {request.status === 'borrowed' && (
                    <div className="mt-3">
                      {requesterDeparted ? (
                        <p className="text-xs text-forest/60">Ordinary return unavailable — requester has departed. Use the recovery panel below.</p>
                      ) : (
                        <Button onClick={() => store.actions.setRequestStatus(request.id, 'returned')}>
                          <Undo2 size={14} aria-hidden="true" /> Mark returned
                        </Button>
                      )}
                    </div>
                  )}
                </Card>
              </li>
            )
          })}
        </ul>
      )}

      {/* Departed-member recovery panel (r5 §8.5) — admin affordance; the demo
          reducer enforces the departed state and idempotency. */}
      <DepartureRecoveryPanel store={store} />

      <RequestFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        items={items}
        onSubmit={(itemId, quantity, note) => store.actions.submitRequest({ itemId, quantity, note })}
      />

      {/* Gap 5: cancel-own-request confirmation */}
      <Modal
        open={cancelling !== null}
        onClose={() => setCancelling(null)}
        title="Cancel my request (preview)"
        confirmLabel="Cancel request"
        onConfirm={() => {
          if (cancelling) store.actions.setRequestStatus(cancelling.id, 'cancelled')
          setCancelling(null)
        }}
      >
        <p>
          Cancel your pending request for “{items.find((entry) => entry.id === cancelling?.itemId)?.name}”?
          The request moves to Cancelled and stays in the household history — nothing is deleted.
        </p>
      </Modal>

      <Modal open={detail !== null} onClose={() => setDetail(null)} title="Request details (preview)">
        {detail && (
          <div className="space-y-2">
            <Field label="Item">{detailItem?.name ?? 'Unknown item'}</Field>
            <Field label="Status"><RequestStatusBadge status={detail.status} /></Field>
            <Field label="Requested by"><MemberName userId={detail.requestedBy} /></Field>
            <Field label="Requested">{formatDemoDate(detail.requestedAt)}</Field>
            {detail.resolvedAt && <Field label="Resolved">{formatDemoDate(detail.resolvedAt)}</Field>}
            <Field label="Note">{detail.note}</Field>
            <p className="text-xs text-forest/50">
              Acting member in this preview: <MemberName userId={DEMO_CURRENT_USER_ID} />. Approval/return actions here only change local demo state.
            </p>
          </div>
        )}
      </Modal>
    </div>
  )
}

const REQUEST_STATUS_FILTERS_LABEL: Record<DemoRequestStatus, string> = {
  pending: 'Pending',
  approved: 'Approved',
  borrowed: 'Borrowed',
  fulfilled: 'Fulfilled',
  cancelled: 'Cancelled',
  rejected: 'Rejected',
  returned: 'Returned',
}

/**
 * Departed-member recovery panel (r5 §8.5, demo): lists departed members who
 * still have outstanding pending/approved/borrowed requests and lets an
 * admin/owner run the labelled recovery. Feedback distinguishes: recovered,
 * blocked (member still active / not authorised), and already-completed.
 */
function DepartureRecoveryPanel({ store }: { store: HouseholdDemoStore }) {
  const { requests } = store.state
  const [confirming, setConfirming] = useState<DemoMember | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  const departedWithOutstanding = DEMO_MEMBERS.filter(
    (member) => !member.active && requests.some((request) => request.requestedBy === member.userId && ['pending', 'approved', 'borrowed'].includes(request.status)),
  )
  const actingAdmin = isDemoMemberActive(DEMO_CURRENT_USER_ID)

  const runRecovery = (member: DemoMember) => {
    const before = requests.filter((request) => request.requestedBy === member.userId && ['pending', 'approved', 'borrowed'].includes(request.status)).length
    store.actions.recoverDepartedRecords(member.userId)
    const after = store.state.requests.filter((request) => request.requestedBy === member.userId && ['pending', 'approved', 'borrowed'].includes(request.status)).length
    // Feedback based on the reducer's documented outcomes:
    if (after === 0 && before > 0) setFeedback(`Recovered all outstanding records for ${member.fullName}.`)
    else if (before === 0) setFeedback('Nothing left to recover — this recovery was already completed (idempotent no-op).')
    else setFeedback('Recovery blocked — no eligible records or unauthorised actor.')
    setConfirming(null)
  }

  return (
    <Card title="Departed-member recovery (admin)">
      {departedWithOutstanding.length === 0 ? (
        <EmptyState title="No departures need recovery" description="When a member leaves with outstanding requests, the recovery actions appear here." />
      ) : (
        <ul className="space-y-2">
          {departedWithOutstanding.map((member) => {
            const outstanding = requests.filter((request) => request.requestedBy === member.userId && ['pending', 'approved', 'borrowed'].includes(request.status))
            const borrowedCount = outstanding.filter((request) => request.status === 'borrowed').length
            return (
              <li key={member.userId} className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-forest/10 bg-cream px-3 py-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-forest">{member.fullName.replace(' (demo)', '')} (departed)</p>
                  <p className="text-xs text-forest/60">
                    {outstanding.length} outstanding record{outstanding.length === 1 ? '' : 's'}
                    {borrowedCount > 0 && ` — including ${borrowedCount} borrowed asset${borrowedCount === 1 ? '' : 's'}`}
                  </p>
                </div>
                <Button
                  onClick={() => setConfirming(member)}
                  disabled={!actingAdmin}
                  title={actingAdmin ? undefined : 'Only active admins can recover departed records'}
                >
                  <UserPlus size={14} aria-hidden="true" /> Recover records
                </Button>
              </li>
            )
          })}
        </ul>
      )}
      {feedback && (
        <p role="status" className="mt-3 rounded-control border border-forest/10 bg-mint px-3 py-2 text-xs font-medium text-forest">
          {feedback}
        </p>
      )}

      <Modal
        open={confirming !== null}
        onClose={() => setConfirming(null)}
        title="Recover departed-member records (preview)"
        confirmLabel="Recover"
        onConfirm={() => {
          if (confirming) runRecovery(confirming)
        }}
      >
        <div className="space-y-2">
          <p>
            Recover all outstanding records of <span className="font-medium">{confirming?.fullName}</span>?
            Pending and approved requests are rejected; borrowed assets are marked returned through this labelled
            recovery (availability restored once). The requester's identity and history are preserved; nothing is deleted.
          </p>
          <p className="text-xs text-forest/50">Preview only — local demo state; production behaviour awaits the approved RPC design.</p>
        </div>
      </Modal>
    </Card>
  )
}
