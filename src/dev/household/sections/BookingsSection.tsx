import { useMemo, useState } from 'react'
import { CalendarDays, Pencil, Plus, X } from 'lucide-react'
import { Button, Card, EmptyState, Modal, StatusIndicator, TextInput, SelectInput } from '../../../components/ui'
import {
  BOOKING_HOUR_END,
  BOOKING_HOUR_START,
  DEMO_CURRENT_USER_ID,
  isDemoMemberActive,
  type DemoFacility,
  type DemoFacilityBooking,
} from '../demoData'
import type { HouseholdDemoStore } from '../useHouseholdDemoStore'
import { Field, MemberName } from '../display'
import { formatDemoDate } from '../displayMeta'

/**
 * H-07 — Facility Bookings section (demo). One-hour slots between
 * BOOKING_HOUR_START and BOOKING_HOUR_END; overlap prevention and
 * past-date prevention live in the reducer. Cancelled bookings never block.
 */

function todayLocal(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function slotLabel(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00–${String(hour + 1).padStart(2, '0')}:00`
}

function bookingSlotLabel(date: string, hour: number): string {
  return `${date} · ${slotLabel(hour)}`
}

const BOOKING_STATUS_META = {
  upcoming: { label: 'Upcoming', tone: 'info' as const, statusIcon: 'clock' as const },
  completed: { label: 'Completed', tone: 'neutral' as const, statusIcon: 'check' as const },
  cancelled: { label: 'Cancelled', tone: 'danger' as const, statusIcon: 'danger' as const },
}

function BookingStatusBadge({ status }: { status: DemoFacilityBooking['status'] }) {
  return <StatusIndicator tone={BOOKING_STATUS_META[status].tone} icon={BOOKING_STATUS_META[status].statusIcon}>{BOOKING_STATUS_META[status].label}</StatusIndicator>
}

interface BookingFormValues {
  date: string
  startHour: string
  notes: string
}

interface BookingFormModalProps {
  open: boolean
  onClose: () => void
  onSubmit: (date: string, startHour: number, notes: string) => void
  facility: DemoFacility
  bookings: HouseholdDemoStore['state']['facilityBookings']
  /** When set, this booking's slot is excluded from the conflict check (edit mode). */
  editing: DemoFacilityBooking | null
}

function BookingFormModal({ open, onClose, onSubmit, facility, bookings, editing }: BookingFormModalProps) {
  const [values, setValues] = useState<BookingFormValues>(() =>
    editing
      ? { date: editing.date, startHour: String(editing.startHour), notes: editing.notes }
      : { date: todayLocal(), startHour: String(BOOKING_HOUR_START), notes: '' },
  )
  const [errors, setErrors] = useState<Partial<Record<'date' | 'startHour', string>>>({})

  const takenHours = new Set(
    bookings.filter((booking) => booking.facilityId === facility.id && booking.date === values.date && booking.status !== 'cancelled' && booking.id !== editing?.id).map((booking) => booking.startHour),
  )
  const hours = Array.from({ length: BOOKING_HOUR_END - BOOKING_HOUR_START }, (_, index) => BOOKING_HOUR_START + index)

  const set = <K extends keyof BookingFormValues>(key: K, value: BookingFormValues[K]) => {
    setValues((previous) => ({ ...previous, [key]: value }))
    setErrors((previous) => ({ ...previous, [key]: undefined }))
  }

  const handleSubmit = () => {
    const nextErrors: typeof errors = {}
    if (!values.date) nextErrors.date = 'Choose a booking date.'
    else if (values.date < todayLocal()) nextErrors.date = 'Bookings cannot be in the past.'
    const hour = Number(values.startHour)
    if (!Number.isInteger(hour) || hour < BOOKING_HOUR_START || hour >= BOOKING_HOUR_END) nextErrors.startHour = 'Choose a valid time slot.'
    else if (takenHours.has(hour)) nextErrors.startHour = 'That slot is already booked — pick another time.'
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return
    onSubmit(values.date, hour, values.notes.trim())
    onClose()
  }

  return (
    <Modal open={open} onClose={onClose} title={editing ? `Reschedule booking (preview)` : `Book “${facility.name}” (preview)`} confirmLabel={editing ? 'Save booking' : 'Confirm booking'} onConfirm={handleSubmit}>
      <div className="space-y-3">
        {!facility.available && (
          <p className="text-sm font-medium text-red-700">This facility is unavailable for maintenance — booking is disabled.</p>
        )}
        <TextInput label="Date" type="date" min={todayLocal()} value={values.date} onChange={(event) => set('date', event.target.value)} error={errors.date} />
        <SelectInput label="Time slot (1 hour)" value={values.startHour} onChange={(event) => set('startHour', event.target.value)} error={errors.startHour}>
          {hours.map((hour) => (
            <option key={hour} value={String(hour)} disabled={takenHours.has(hour)}>
              {slotLabel(hour)}{takenHours.has(hour) ? ' — taken' : ''}
            </option>
          ))}
        </SelectInput>
        <TextInput label="Notes (optional)" value={values.notes} onChange={(event) => set('notes', event.target.value)} placeholder="e.g. bringing own detergent" />
        <p className="text-xs text-forest/50">Preview only — local demo state. Cancelled bookings never block a slot.</p>
      </div>
    </Modal>
  )
}

interface FacilityFormModalProps {
  open: boolean
  onClose: () => void
  onSubmit: (name: string, description: string) => void
  title: string
  confirmLabel: string
  initial?: { name: string; description: string }
}

function FacilityFormModal({ open, onClose, onSubmit, title, confirmLabel, initial }: FacilityFormModalProps) {
  const [name, setName] = useState(initial?.name ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [error, setError] = useState<string | undefined>(undefined)
  return (
    <Modal open={open} onClose={onClose} title={title} confirmLabel={confirmLabel} onConfirm={() => {
      if (!name.trim()) { setError('Facility name is required.'); return }
      onSubmit(name.trim(), description.trim())
      onClose()
      setName(initial?.name ?? '')
      setDescription(initial?.description ?? '')
      setError(undefined)
    }}>
      <div className="space-y-3">
        <TextInput label="Facility name" value={name} onChange={(event) => { setName(event.target.value); setError(undefined) }} error={error} maxLength={120} placeholder="e.g. Washing machine" />
        <TextInput label="Description" value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Short description (optional)" />
        <p className="text-xs text-forest/50">Admin demo action — preview state only.</p>
      </div>
    </Modal>
  )
}

type StatusFilter = DemoFacilityBooking['status'] | 'all'
type DateFilter = 'all' | 'upcoming' | 'past'

export function BookingsSection({ store }: { store: HouseholdDemoStore }) {
  const { facilities, facilityBookings } = store.state
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [dateFilter, setDateFilter] = useState<DateFilter>('all')
  const [facilityFilter, setFacilityFilter] = useState<string>('all')
  const [bookingFacilityId, setBookingFacilityId] = useState<string | null>(null)
  const [rescheduling, setRescheduling] = useState<DemoFacilityBooking | null>(null)
  const [cancelling, setCancelling] = useState<{ booking: DemoFacilityBooking; admin: boolean } | null>(null)
  const [cancelReason, setCancelReason] = useState('')
  const [facilityForm, setFacilityForm] = useState<{ mode: 'add' } | { mode: 'edit'; facility: DemoFacility } | null>(null)
  const [maintenanceFacility, setMaintenanceFacility] = useState<DemoFacility | null>(null)
  const [viewingFacility, setViewingFacility] = useState<DemoFacility | null>(null)

  // Demo acting member (Amir) is the owner, so admin affordances are shown.
  const actingAdmin = isDemoMemberActive(DEMO_CURRENT_USER_ID)

  const today = todayLocal()
  const isPast = (booking: DemoFacilityBooking) => booking.date < today

  const visibleBookings = useMemo(() => facilityBookings.filter((booking) => {
    if (statusFilter !== 'all' && booking.status !== statusFilter) return false
    if (facilityFilter !== 'all' && booking.facilityId !== facilityFilter) return false
    if (dateFilter === 'upcoming' && (booking.date < today || booking.status === 'cancelled')) return false
    if (dateFilter === 'past' && booking.date >= today) return false
    return true
  }).sort((a, b) => a.date.localeCompare(b.date) || a.startHour - b.startHour), [facilityBookings, statusFilter, facilityFilter, dateFilter, today])

  const bookingFacility = facilities.find((entry) => entry.id === bookingFacilityId) ?? null
  const rescheduleFacility = rescheduling ? facilities.find((entry) => entry.id === rescheduling.facilityId) ?? null : null

  return (
    <div className="space-y-4">
      {/* Facilities */}
      <Card
        title="Shared facilities"
        actions={actingAdmin ? <Button onClick={() => setFacilityForm({ mode: 'add' })}><Plus size={16} aria-hidden="true" /> Add facility</Button> : undefined}
      >
        <ul className="space-y-2">
          {facilities.map((facility) => {
            const upcoming = facilityBookings.filter((booking) => booking.facilityId === facility.id && booking.status === 'upcoming' && booking.date >= today).length
            return (
              <li key={facility.id} className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-forest/10 bg-cream px-3 py-2">
                <button type="button" onClick={() => setViewingFacility(facility)} className="min-w-0 text-left">
                  <p className="text-sm font-semibold text-forest underline-offset-2 hover:underline">{facility.name}</p>
                  <p className="text-xs text-forest/60">{facility.description}</p>
                </button>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusIndicator tone={facility.available ? 'success' : 'danger'} icon={facility.available ? 'check' : 'warning'}>{facility.available ? 'Available' : 'Maintenance'}</StatusIndicator>
                  <StatusIndicator tone="neutral">{upcoming} upcoming</StatusIndicator>
                  <Button size="md" disabled={!facility.available} aria-label={`Book ${facility.name}`} onClick={() => setBookingFacilityId(facility.id)}>
                    <CalendarDays size={14} aria-hidden="true" /> Book
                  </Button>
                  {actingAdmin && (
                    <>
                      <Button size="md" variant="secondary" aria-label={`Edit facility ${facility.name}`} onClick={() => setFacilityForm({ mode: 'edit', facility })}>
                        <Pencil size={14} aria-hidden="true" />
                      </Button>
                      <Button size="md" variant="secondary" aria-label={facility.available ? `Mark maintenance ${facility.name}` : `Mark available ${facility.name}`} onClick={() => setMaintenanceFacility(facility)}>
                        {facility.available ? 'Mark maintenance' : 'Mark available'}
                      </Button>
                    </>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      </Card>

      {/* Bookings list with filters */}
      <Card title="Bookings">
        <div className="flex flex-col gap-2 sm:flex-row">
          <select value={facilityFilter} onChange={(event) => setFacilityFilter(event.target.value)} aria-label="Filter bookings by facility" className="min-h-touch w-full rounded-control border border-forest/25 bg-white px-3 text-sm text-forest sm:max-w-[31%]">
            <option value="all">All facilities</option>
            {facilities.map((facility) => (
              <option key={facility.id} value={facility.id}>{facility.name}</option>
            ))}
          </select>
          <select value={dateFilter} onChange={(event) => setDateFilter(event.target.value as DateFilter)} aria-label="Filter bookings by date" className="min-h-touch w-full rounded-control border border-forest/25 bg-white px-3 text-sm text-forest sm:max-w-[31%]">
            <option value="all">All dates</option>
            <option value="upcoming">Upcoming only</option>
            <option value="past">Past only</option>
          </select>
          <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as StatusFilter)} aria-label="Filter bookings by status" className="min-h-touch w-full rounded-control border border-forest/25 bg-white px-3 text-sm text-forest sm:max-w-[31%]">
            <option value="all">All statuses</option>
            <option value="upcoming">Upcoming</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>
      </Card>

      {visibleBookings.length === 0 ? (
        <EmptyState title="No bookings match" description="Book a facility above or adjust the filters." />
      ) : (
        <ul className="space-y-3">
          {visibleBookings.map((booking) => {
            const facility = facilities.find((entry) => entry.id === booking.facilityId)
            const mine = booking.bookedBy === DEMO_CURRENT_USER_ID
            const past = isPast(booking)
            return (
              <li key={booking.id}>
                <Card>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-forest">{facility?.name ?? 'Unknown facility'}</p>
                      <p className="text-xs text-forest/60">{bookingSlotLabel(booking.date, booking.startHour)}</p>
                    </div>
                    <BookingStatusBadge status={booking.status} />
                  </div>
                  <p className="mt-1 text-xs text-forest/60">Booked by <MemberName userId={booking.bookedBy} /></p>
                  {booking.notes && <p className="mt-1 text-xs text-forest/60">“{booking.notes}”</p>}
                  {booking.status === 'cancelled' && (
                    <p className="mt-1 text-xs text-forest/50">
                      Cancelled by <MemberName userId={booking.cancelledBy!} />{booking.cancellationReason ? ` — “${booking.cancellationReason}”` : ''}
                    </p>
                  )}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {mine && booking.status === 'upcoming' && !past && (
                      <Button variant="secondary" onClick={() => setRescheduling(booking)}>
                        <Pencil size={14} aria-hidden="true" /> Reschedule
                      </Button>
                    )}
                    {mine && booking.status === 'upcoming' && !past && (
                      <Button variant="secondary" onClick={() => { setCancelling({ booking, admin: false }); setCancelReason('') }}>
                        <X size={14} aria-hidden="true" /> Cancel booking
                      </Button>
                    )}
                    {actingAdmin && !mine && booking.status === 'upcoming' && !past && (
                      <Button variant="secondary" onClick={() => { setCancelling({ booking, admin: true }); setCancelReason('') }}>
                        <X size={14} aria-hidden="true" /> Cancel as admin
                      </Button>
                    )}
                    {past && booking.status === 'upcoming' && <StatusIndicator tone="neutral">Completed (past)</StatusIndicator>}
                  </div>
                </Card>
              </li>
            )
          })}
        </ul>
      )}

      {/* Booking creation */}
      {bookingFacility && (
        <BookingFormModal
          key={bookingFacility.id + String(facilityBookings.length)}
          open
          onClose={() => setBookingFacilityId(null)}
          onSubmit={(date, startHour, notes) => store.actions.createBooking(bookingFacility.id, date, startHour, notes)}
          facility={bookingFacility}
          bookings={facilityBookings}
          editing={null}
        />
      )}

      {/* Reschedule */}
      {rescheduling && rescheduleFacility && (
        <BookingFormModal
          key={rescheduling.id}
          open
          onClose={() => setRescheduling(null)}
          onSubmit={(date, startHour, notes) => store.actions.updateBooking(rescheduling.id, date, startHour, notes)}
          facility={rescheduleFacility}
          bookings={facilityBookings}
          editing={rescheduling}
        />
      )}

      {/* Cancellation with reason */}
      <Modal
        open={cancelling !== null}
        onClose={() => setCancelling(null)}
        title={cancelling?.admin ? 'Cancel booking as admin (preview)' : 'Cancel booking (preview)'}
        confirmLabel={cancelling?.admin ? 'Cancel as admin' : 'Cancel booking'}
        onConfirm={() => {
          if (cancelling) store.actions.cancelBooking(cancelling.booking.id, cancelReason.trim(), cancelling.admin)
          setCancelling(null)
          setCancelReason('')
        }}
      >
        <div className="space-y-3">
          <p>
            Cancel <span className="font-medium">{facilities.find((entry) => entry.id === cancelling?.booking.facilityId)?.name}</span> on{' '}
            {cancelling && bookingSlotLabel(cancelling.booking.date, cancelling.booking.startHour)}?
            {cancelling?.admin && cancelling.booking.bookedBy !== DEMO_CURRENT_USER_ID && ' Admin action — a recorded reason is recommended.'}
          </p>
          <TextInput label="Reason (recorded in history)" value={cancelReason} onChange={(event) => setCancelReason(event.target.value)} maxLength={200} placeholder="e.g. machine breakdown" />
          <p className="text-xs text-forest/50">Cancelled bookings free the slot and never block future availability.</p>
        </div>
      </Modal>

      {/* Admin facility form */}
      {facilityForm?.mode === 'add' && (
        <FacilityFormModal open onClose={() => setFacilityForm(null)} title="Add facility (admin preview)" confirmLabel="Add facility" onSubmit={(name, description) => store.actions.addFacility(name, description)} />
      )}
      {facilityForm?.mode === 'edit' && (
        <FacilityFormModal
          key={facilityForm.facility.id}
          open
          onClose={() => setFacilityForm(null)}
          title={`Edit facility “${facilityForm.facility.name}” (admin preview)`}
          confirmLabel="Save facility"
          initial={{ name: facilityForm.facility.name, description: facilityForm.facility.description }}
          onSubmit={(name, description) => store.actions.updateFacility(facilityForm.facility.id, name, description)}
        />
      )}

      {/* Maintenance toggle confirmation */}
      <Modal
        open={maintenanceFacility !== null}
        onClose={() => setMaintenanceFacility(null)}
        title="Change facility availability (admin preview)"
        confirmLabel={maintenanceFacility?.available ? 'Mark unavailable' : 'Mark available'}
        onConfirm={() => {
          if (maintenanceFacility) store.actions.setFacilityAvailability(maintenanceFacility.id, !maintenanceFacility.available)
          setMaintenanceFacility(null)
        }}
      >
        <p>
          {maintenanceFacility?.available
            ? `Mark “${maintenanceFacility?.name}” unavailable for maintenance? Existing bookings remain, but no new bookings can be made until it is marked available again.`
            : `Mark “${maintenanceFacility?.name}” available again? Members will be able to book it immediately.`}
        </p>
      </Modal>

      {/* Facility detail */}
      <Modal open={viewingFacility !== null} onClose={() => setViewingFacility(null)} title={viewingFacility ? `${viewingFacility.name} (preview)` : 'Facility'}>
        {viewingFacility && (
          <div className="space-y-2">
            <p className="text-sm">{viewingFacility.description || 'No description.'}</p>
            <Field label="Status">
              <StatusIndicator tone={viewingFacility.available ? 'success' : 'danger'} icon={viewingFacility.available ? 'check' : 'warning'}>{viewingFacility.available ? 'Available' : 'Under maintenance'}</StatusIndicator>
            </Field>
            <Field label="Bookable slots">1-hour slots between {BOOKING_HOUR_START}:00 and {BOOKING_HOUR_END}:00</Field>
            <Field label="Added by"><MemberName userId={viewingFacility.createdBy} /></Field>
            <Field label="Added">{formatDemoDate(viewingFacility.createdAt)}</Field>
          </div>
        )}
      </Modal>

      <p className="text-xs text-forest/50">Demo note: bookings are 1-hour slots; overlapping reservations for the same facility and slot are refused by the demo store, and cancelled bookings never block availability.</p>
    </div>
  )
}
