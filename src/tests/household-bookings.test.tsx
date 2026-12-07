import { describe, expect, it } from 'vitest'
import {
  BOOKING_HOUR_END,
  BOOKING_HOUR_START,
  DEMO_MEMBERS,
  createInitialDemoState,
  DEMO_CURRENT_USER_ID,
} from '../dev/household/demoData'
import { reducer } from '../dev/household/useHouseholdDemoStore'

/**
 * H-07 — facility booking reducer tests. Slots are 1-hour; overlap, past-date,
 * availability, permission and idempotency rules all live in the reducer.
 */

const owner = DEMO_CURRENT_USER_ID // Amir (owner)
const joel = DEMO_MEMBERS[3].userId // active member
const departed = DEMO_MEMBERS[2].userId // Kavitha — seeded departed

function futureDate(daysAhead = 7): string {
  const d = new Date()
  d.setDate(d.getDate() + daysAhead)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function book(dryer = false) {
  const state = createInitialDemoState()
  const facilityId = dryer ? 'fac-demo-0002' : 'fac-demo-0001' // washing machine
  const withBooking = reducer(state, { type: 'booking_created', facilityId, date: futureDate(), startHour: 10, notes: '', actorId: owner })
  const bookingId = withBooking.facilityBookings[withBooking.facilityBookings.length - 1].id
  return { withBooking, facilityId, bookingId }
}

describe('demo reducer — facility bookings (H-07)', () => {
  it('saves description-only facility edits without changing the name', () => {
    const state = createInitialDemoState()
    const facility = state.facilities[0]
    const next = reducer(state, { type: 'facility_updated', facilityId: facility.id, name: facility.name, description: 'Updated description', actorId: owner })
    expect(next.facilities.find(entry => entry.id === facility.id)?.description).toBe('Updated description')
    expect(next.activity[0].type).toBe('facility_updated')
    expect(state.facilities[0].description).toBe(facility.description)
  })

  it('keeps unchanged facility edits idempotent', () => {
    const state = createInitialDemoState()
    const facility = state.facilities[0]
    expect(reducer(state, { type: 'facility_updated', facilityId: facility.id, name: facility.name, description: facility.description, actorId: owner })).toBe(state)
  })

  it('creates an upcoming booking with attribution and activity', () => {
    const { withBooking, bookingId, facilityId } = book()
    const booking = withBooking.facilityBookings.find((entry) => entry.id === bookingId)!
    expect(booking.status).toBe('upcoming')
    expect(booking.bookedBy).toBe(owner)
    expect(withBooking.activity[0].type).toBe('booking_created')
    expect(withBooking.facilities.find((entry) => entry.id === facilityId)).toBeDefined()
  })

  it('refuses overlapping bookings on the same facility, date and slot', () => {
    const { withBooking, facilityId } = book()
    const duplicate = reducer(withBooking, { type: 'booking_created', facilityId, date: futureDate(), startHour: 10, notes: '', actorId: joel })
    expect(duplicate).toBe(withBooking)
    // A different slot on the same date is fine.
    const otherSlot = reducer(withBooking, { type: 'booking_created', facilityId, date: futureDate(), startHour: 11, notes: '', actorId: joel })
    expect(otherSlot.facilityBookings.length).toBe(withBooking.facilityBookings.length + 1)
    // The same slot on a different facility is fine.
    const otherFacility = reducer(withBooking, { type: 'booking_created', facilityId: 'fac-demo-0002', date: futureDate(), startHour: 10, notes: '', actorId: joel })
    expect(otherFacility.facilityBookings.length).toBe(withBooking.facilityBookings.length + 1)
  })

  it('cancelled bookings never block a slot', () => {
    const { withBooking, bookingId, facilityId } = book()
    const cancelled = reducer(withBooking, { type: 'booking_cancelled', bookingId, reason: 'changed plans', actorId: owner })
    const rebooked = reducer(cancelled, { type: 'booking_created', facilityId, date: futureDate(), startHour: 10, notes: '', actorId: joel })
    expect(rebooked.facilityBookings.length).toBe(cancelled.facilityBookings.length + 1)
    void bookingId
  })

  it('refuses bookings in the past and outside the slot range', () => {
    const state = createInitialDemoState()
    const past = reducer(state, { type: 'booking_created', facilityId: 'fac-demo-0001', date: '2020-01-01', startHour: 10, notes: '', actorId: owner })
    expect(past).toBe(state)
    const tooEarly = reducer(state, { type: 'booking_created', facilityId: 'fac-demo-0001', date: futureDate(), startHour: BOOKING_HOUR_START - 1, notes: '', actorId: owner })
    expect(tooEarly).toBe(state)
    const tooLate = reducer(state, { type: 'booking_created', facilityId: 'fac-demo-0001', date: futureDate(), startHour: BOOKING_HOUR_END, notes: '', actorId: owner })
    expect(tooLate).toBe(state)
  })

  it('refuses bookings when the facility is unavailable for maintenance', () => {
    const state = createInitialDemoState()
    // fac-demo-0005 (entertainment area) is seeded unavailable.
    const attempt = reducer(state, { type: 'booking_created', facilityId: 'fac-demo-0005', date: futureDate(), startHour: 10, notes: '', actorId: owner })
    expect(attempt).toBe(state)
    // Toggling availability unblocks booking.
    const available = reducer(state, { type: 'facility_availability_set', facilityId: 'fac-demo-0005', available: true, actorId: owner })
    const booked = reducer(available, { type: 'booking_created', facilityId: 'fac-demo-0005', date: futureDate(), startHour: 10, notes: '', actorId: owner })
    expect(booked.facilityBookings.length).toBe(state.facilityBookings.length + 1)
    expect(booked.activity[0].type).toBe('booking_created')
  })

  it('lets members reschedule their own upcoming bookings with conflict checking', () => {
    const { withBooking, bookingId, facilityId } = book()
    const rescheduled = reducer(withBooking, { type: 'booking_updated', bookingId, date: futureDate(9), startHour: 15, notes: 'later', actorId: owner })
    const updated = rescheduled.facilityBookings.find((entry) => entry.id === bookingId)!
    expect(updated.date).toBe(futureDate(9))
    expect(updated.startHour).toBe(15)
    expect(rescheduled.activity[0].type).toBe('booking_updated')
    // Rescheduling into a taken slot on the SAME facility is refused: first create a second booking there.
    const withSecond = reducer(withBooking, { type: 'booking_created', facilityId, date: futureDate(9), startHour: 11, notes: '', actorId: joel })
    const conflict = reducer(withSecond, { type: 'booking_updated', bookingId, date: futureDate(9), startHour: 11, notes: '', actorId: owner })
    expect(conflict).toBe(withSecond)
    // Others cannot reschedule someone else's booking.
    expect(reducer(withBooking, { type: 'booking_updated', bookingId, date: futureDate(9), startHour: 15, notes: '', actorId: joel })).toBe(withBooking)
    void facilityId
  })

  it('cancels own bookings with recorded reason and attribution; others need admin', () => {
    const { withBooking, bookingId } = book()
    const own = reducer(withBooking, { type: 'booking_cancelled', bookingId, reason: 'plans changed', actorId: owner })
    const cancelled = own.facilityBookings.find((entry) => entry.id === bookingId)!
    expect(cancelled.status).toBe('cancelled')
    expect(cancelled.cancelledBy).toBe(owner)
    expect(cancelled.cancellationReason).toBe('plans changed')
    expect(own.activity[0].type).toBe('booking_cancelled')
    // Joel cancelling Amir's booking without admin flag: refused.
    const fresh = createInitialDemoState()
    void fresh
    const attempt = reducer(withBooking, { type: 'booking_cancelled', bookingId, reason: '', actorId: joel })
    expect(attempt).toBe(withBooking)
    // Admin cancellation records the admin and reason distinctly.
    const adminCancel = reducer(withBooking, { type: 'booking_cancelled', bookingId, reason: 'facility check', actorId: joel, isAdmin: true })
    expect(adminCancel.facilityBookings.find((entry) => entry.id === bookingId)!.cancelledBy).toBe(joel)
    expect(adminCancel.activity[0].type).toBe('booking_admin_cancelled')
    // Cancelling twice is a no-op (already cancelled).
    expect(reducer(own, { type: 'booking_cancelled', bookingId, reason: 'again', actorId: owner })).toBe(own)
  })

  it('admin facility actions: add, edit and availability changes with activity', () => {
    const state = createInitialDemoState()
    const added = reducer(state, { type: 'facility_added', name: 'Bicycle shed', description: 'Covered racks', actorId: owner })
    const facility = added.facilities.find((entry) => entry.name === 'Bicycle shed')!
    expect(facility.available).toBe(true)
    expect(added.activity[0].type).toBe('facility_added')
    // Empty name refused.
    expect(reducer(state, { type: 'facility_added', name: '  ', description: '', actorId: owner })).toBe(state)
    // Edit.
    const edited = reducer(added, { type: 'facility_updated', facilityId: facility.id, name: 'Bicycle shed (covered)', description: 'Covered racks', actorId: owner })
    expect(edited.facilities.find((entry) => entry.id === facility.id)!.name).toBe('Bicycle shed (covered)')
    expect(edited.activity[0].type).toBe('facility_updated')
    // Maintenance toggle + activity.
    const maintenance = reducer(added, { type: 'facility_availability_set', facilityId: 'fac-demo-0001', available: false, actorId: owner })
    expect(maintenance.facilities.find((entry) => entry.id === 'fac-demo-0001')!.available).toBe(false)
    expect(maintenance.activity[0].type).toBe('facility_availability_changed')
    // Redundant toggle is a no-op.
    expect(reducer(maintenance, { type: 'facility_availability_set', facilityId: 'fac-demo-0001', available: false, actorId: owner })).toBe(maintenance)
  })

  it('departed members cannot create bookings', () => {
    const state = createInitialDemoState()
    const attempt = reducer(state, { type: 'booking_created', facilityId: 'fac-demo-0001', date: futureDate(), startHour: 10, notes: '', actorId: departed })
    expect(attempt).toBe(state)
  })
})
