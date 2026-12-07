import { describe, expect, it } from 'vitest'
import {
  DEMO_CURRENT_USER_ID,
  DEMO_MEMBERS,
  DEMO_HOUSEHOLD_ID,
  createInitialDemoState,
} from '../dev/household/demoData'
import { reducer } from '../dev/household/useHouseholdDemoStore'

/**
 * H-09 — cross-module integration tests: state isolation, shared identity,
 * departure restrictions across all five modules, activity coverage,
 * shopping/inventory separation, and ID-namespace hygiene.
 */

const owner = DEMO_CURRENT_USER_ID // Amir (owner)
const activeMember = DEMO_MEMBERS[3].userId // Joel
const departed = DEMO_MEMBERS[2].userId // Kavitha — seeded departed

describe('H-09 integration: demo data invariants across all five modules', () => {
  it('every seeded record belongs to the single demo household and member namespace', () => {
    const state = createInitialDemoState()
    for (const member of DEMO_MEMBERS) {
      expect(member.householdId).toBe(DEMO_HOUSEHOLD_ID)
      expect(member.userId).not.toBe(member.membershipId)
    }
    // Inventory, shopping and facilities all reference known members only.
    const memberIds = DEMO_MEMBERS.map((m) => m.userId)
    for (const item of state.items) expect(memberIds).toContain(item.createdBy)
    for (const list of state.shoppingLists) {
      expect(memberIds).toContain(list.createdBy)
      for (const entry of list.items) expect(memberIds).toContain(entry.addedBy)
    }
    for (const facility of state.facilities) expect(memberIds).toContain(facility.createdBy)
    for (const booking of state.facilityBookings) expect(memberIds).toContain(booking.bookedBy)
    for (const rule of state.houseRules) expect(memberIds).toContain(rule.createdBy)
    for (const issue of state.issues) expect(memberIds).toContain(issue.reportedBy)
  })

  it('no duplicate ids exist within or across demo collections', () => {
    const state = createInitialDemoState()
    const collect = (rows: Array<{ id: string }>) => rows.map((row) => row.id)
    const all = [
      ...collect(state.items),
      ...state.shoppingLists.flatMap((list) => [list.id, ...collect(list.items)]),
      ...collect(state.facilities),
      ...collect(state.facilityBookings),
      ...collect(state.houseRules),
      ...collect(state.issues),
    ]
    expect(new Set(all).size).toBe(all.length)
  })

  it('departed members are restricted in shopping, bookings and rules alike', () => {
    const state = createInitialDemoState()
    const lamp = state.items.find((entry) => entry.name === 'Study desk lamp')!
    // Shopping: cannot add items to a list.
    const list = state.shoppingLists[0]
    expect(reducer(state, { type: 'shopping_item_added', listId: list.id, item: { name: 'X', quantity: 1, unit: '', estimatedPriceSen: null, category: null, notes: '' }, actorId: departed })).toBe(state)
    // Bookings: cannot create bookings.
    expect(reducer(state, { type: 'booking_created', facilityId: 'fac-demo-0001', date: '2099-01-01', startHour: 10, notes: '', actorId: departed })).toBe(state)
    // Rules: cannot create or acknowledge.
    expect(reducer(state, { type: 'rule_created', input: { title: 'T', text: 'T', category: 'General household conduct', priority: 'normal', effectiveDate: '2099-01-01', explanation: '' }, actorId: departed })).toBe(state)
    expect(reducer(state, { type: 'rule_acknowledged', ruleId: 'rule-demo-0001', actorId: departed })).toBe(state)
    // Inventory requests: blocked elsewhere (covered in module suites) — lamp archive unaffected.
    expect(state.items.some((entry) => entry.id === lamp.id)).toBe(true)
  })

  it('shopping purchases never mutate inventory, bookings or rules', () => {
    const state = createInitialDemoState()
    const list = state.shoppingLists.find((entry) => entry.id === 'slist-demo-0001')!
    const item = list.items.find((entry) => entry.status === 'needed')!
    const next = reducer(state, { type: 'shopping_item_status_set', listId: list.id, itemId: item.id, status: 'purchased', actorId: owner })
    expect(next.items).toEqual(state.items) // inventory byte-identical
    expect(next.facilities).toEqual(state.facilities)
    expect(next.facilityBookings).toEqual(state.facilityBookings)
    expect(next.houseRules).toEqual(state.houseRules)
  })

  it('facility bookings never mutate other modules', () => {
    const state = createInitialDemoState()
    const next = reducer(state, { type: 'booking_created', facilityId: 'fac-demo-0002', date: '2099-01-01', startHour: 10, notes: '', actorId: owner })
    expect(next.items).toEqual(state.items)
    expect(next.shoppingLists).toEqual(state.shoppingLists)
    expect(next.houseRules).toEqual(state.houseRules)
    expect(next.requests).toEqual(state.requests)
  })

  it('rule acknowledgements stay tied to the correct revision across edits', () => {
    const state = createInitialDemoState()
    const rule = state.houseRules.find((entry) => entry.id === 'rule-demo-0002')! // Amir ack'd rev 2
    const edited = reducer(state, { type: 'rule_updated', ruleId: rule.id, input: { title: rule.revisions[1].title, text: 'Stricter text v3', category: rule.revisions[1].category, priority: 'important', effectiveDate: rule.revisions[1].effectiveDate, explanation: '' }, actorId: owner })
    const updated = edited.houseRules.find((entry) => entry.id === rule.id)!
    expect(updated.currentRevision).toBe(3)
    expect(updated.acknowledgements[owner].revision).toBe(2) // stale, kept as history
    const reacked = reducer(edited, { type: 'rule_acknowledged', ruleId: rule.id, actorId: owner })
    expect(reacked.houseRules.find((entry) => entry.id === rule.id)!.acknowledgements[owner].revision).toBe(3)
    // Revision history grew but nothing was lost.
    expect(updated.revisions.length).toBe(state.houseRules.find((entry) => entry.id === rule.id)!.revisions.length + 1)
  })

  it('inventory archive and departed-member recovery still work after all module additions', () => {
    const state = createInitialDemoState()
    // Archive the lamp (no requests reference it).
    const lamp = state.items.find((entry) => entry.name === 'Study desk lamp')!
    const archived = reducer(state, { type: 'item_archived', itemId: lamp.id, actorId: owner })
    expect(archived.items.find((entry) => entry.id === lamp.id)!.archivedAt).not.toBeNull()
    // Recover the departed member's outstanding loan (seeded borrowed vacuum).
    const recovered = reducer(archived, { type: 'departed_records_recovered', userId: departed, actorId: owner })
    const vacuum = recovered.items.find((entry) => entry.id === 'item-demo-0002')!
    expect(vacuum.availableQuantity).toBe(1) // restored exactly once
    expect(recovered.activity[0].type).toBe('member_departure_recovered')
  })

  it('maintenance issue lifecycle is unaffected by other modules', () => {
    const state = createInitialDemoState()
    const open = state.issues.find((issue) => issue.status === 'open')!
    const assigned = reducer(state, { type: 'issue_assigned', issueId: open.id, assigneeId: activeMember, actorId: owner })
    const progressed = reducer(assigned, { type: 'issue_status_set', issueId: open.id, toStatus: 'in_progress', note: '', actorId: owner })
    const resolved = reducer(progressed, { type: 'issue_status_set', issueId: open.id, toStatus: 'resolved', note: 'done', actorId: owner })
    const reopened = reducer(resolved, { type: 'issue_status_set', issueId: open.id, toStatus: 'in_progress', note: '', actorId: owner })
    expect(reopened.issues.find((issue) => issue.id === open.id)!.status).toBe('in_progress')
    expect(reopened.items).toEqual(state.items)
    expect(reopened.houseRules).toEqual(state.houseRules)
  })

  it('activity history records events from all five modules', () => {
    const state = createInitialDemoState()
    const types = new Set(state.activity.map((entry) => entry.type))
    // Inventory + requests
    expect(types.has('request_submitted')).toBe(true)
    // Shopping
    expect(types.has('shopping_list_created')).toBe(true)
    expect(types.has('shopping_item_purchased')).toBe(true)
    // Bookings
    expect(types.has('booking_created')).toBe(true)
    expect(types.has('booking_cancelled')).toBe(true)
    // Rules
    expect(types.has('rule_created')).toBe(true)
    expect(types.has('rule_acknowledged')).toBe(true)
    // Issues
    expect(types.has('issue_reported')).toBe(true)
    // Departure
    expect(types.has('member_departure_recovered')).toBe(true)
  })

  it('a single state object carries all five modules (no split stores)', () => {
    const state = createInitialDemoState()
    expect(state.items).toBeDefined()
    expect(state.shoppingLists).toBeDefined()
    expect(state.facilities).toBeDefined()
    expect(state.facilityBookings).toBeDefined()
    expect(state.houseRules).toBeDefined()
    expect(state.issues).toBeDefined()
    expect(state.departedUserIds).toEqual([departed])
  })
})
