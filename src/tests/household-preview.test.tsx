import { describe, expect, it } from 'vitest'
import {
  DEMO_CATEGORIES,
  DEMO_CURRENT_USER_ID,
  DEMO_HOUSEHOLD_ID,
  DEMO_MEMBERS,
  createInitialDemoState,
  deriveStockStatus,
  isDemoMemberActive,
} from '../dev/household/demoData'
import {
  maxRequestableQuantity,
  validateIssueForm,
  validateItemForm,
  validateRequestForm,
  type IssueFormValues,
  type ItemFormValues,
  type RequestFormValues,
} from '../dev/household/formValidation'
import { reducer } from '../dev/household/useHouseholdDemoStore'

/**
 * MOCKED-preview tests for the Developer 04 Household Resources preview:
 * pure validation/derivation logic and the demo reducer (r5 split item-kind
 * lifecycles). No Supabase client is touched — the demo store is local-only
 * state by design.
 */

describe('stock status derivation (consumables)', () => {
  it('reports out of stock at zero quantity', () => {
    expect(deriveStockStatus(0, 4)).toBe('out')
  })

  it('reports low stock at or below the threshold', () => {
    expect(deriveStockStatus(2, 2)).toBe('low')
    expect(deriveStockStatus(1, 2)).toBe('low')
  })

  it('reports in stock above the threshold', () => {
    expect(deriveStockStatus(5, 2)).toBe('in_stock')
  })

  it('treats a zero threshold as in stock whenever any quantity exists', () => {
    expect(deriveStockStatus(1, 0)).toBe('in_stock')
  })
})

describe('item form validation', () => {
  const asset: ItemFormValues = { name: 'Rice cooker', description: '', category: 'Kitchen', location: '', itemKind: 'asset', quantity: '1', minimumStock: '0' }
  const consumable: ItemFormValues = { name: 'Dish soap', description: '', category: 'Cleaning', location: '', itemKind: 'consumable', quantity: '3', minimumStock: '2' }

  it('accepts a valid asset and a valid consumable', () => {
    expect(validateItemForm(asset)).toEqual({})
    expect(validateItemForm(consumable)).toEqual({})
  })

  it('requires a name, category and item kind', () => {
    const errors = validateItemForm({ ...asset, name: '   ', category: '', itemKind: '' })
    expect(errors.name).toBeTruthy()
    expect(errors.category).toBeTruthy()
    expect(errors.itemKind).toBeTruthy()
  })

  it('rejects names over 120 characters', () => {
    expect(validateItemForm({ ...asset, name: 'x'.repeat(121) }).name).toBeTruthy()
  })

  it('requires whole non-negative numbers and a sane threshold for consumables', () => {
    const errors = validateItemForm({ ...consumable, quantity: '-2', minimumStock: '1.5' })
    expect(errors.quantity).toBeTruthy()
    expect(errors.minimumStock).toBeTruthy()
  })

  it('rejects a minimum stock above the current stock quantity', () => {
    const errors = validateItemForm({ ...consumable, quantity: '2', minimumStock: '5' })
    expect(errors.minimumStock).toBeTruthy()
  })
})

describe('request form validation (kind-aware)', () => {
  const asset = { itemKind: 'asset' as const, quantity: 2, availableQuantity: 1 }
  const consumable = { itemKind: 'consumable' as const, quantity: 4, availableQuantity: 4 }

  it('requires an item, a quantity of 1+, and a note', () => {
    const errors = validateRequestForm({ itemId: '', quantity: '0', note: '' } satisfies RequestFormValues)
    expect(errors.itemId).toBeTruthy()
    expect(errors.quantity).toBeTruthy()
    expect(errors.note).toBeTruthy()
  })

  it('allows requesting up to stock for consumables and availability for assets', () => {
    expect(validateRequestForm({ itemId: 'i', quantity: '4', note: 'ok' }, consumable)).toEqual({})
    expect(validateRequestForm({ itemId: 'i', quantity: '1', note: 'ok' }, asset)).toEqual({})
    expect(validateRequestForm({ itemId: 'i', quantity: '5', note: 'ok' }, consumable).quantity).toBeTruthy()
    expect(validateRequestForm({ itemId: 'i', quantity: '2', note: 'ok' }, asset).quantity).toBeTruthy()
  })

  it('rejects notes over 200 characters', () => {
    const errors = validateRequestForm({ itemId: 'item-demo-0001', quantity: '1', note: 'x'.repeat(201) })
    expect(errors.note).toBeTruthy()
  })

  it('exposes the kind-aware maximum', () => {
    expect(maxRequestableQuantity(consumable)).toBe(4)
    expect(maxRequestableQuantity(asset)).toBe(1)
  })
})

describe('issue form validation', () => {
  const base: IssueFormValues = { title: 'Tap leaking', description: 'Drips constantly', category: 'Plumbing', priority: 'high' }

  it('accepts a valid issue', () => {
    expect(validateIssueForm(base)).toEqual({})
  })

  it('requires every field', () => {
    const errors = validateIssueForm({ title: '', description: '', category: '', priority: '' })
    expect(errors.title).toBeTruthy()
    expect(errors.description).toBeTruthy()
    expect(errors.category).toBeTruthy()
    expect(errors.priority).toBeTruthy()
  })

  it('rejects titles over 120 characters', () => {
    expect(validateIssueForm({ ...base, title: 'x'.repeat(121) }).title).toBeTruthy()
  })
})

describe('demo reducer — item creation (Part E cases 1–2)', () => {
  const actor = DEMO_CURRENT_USER_ID

  it('adds an asset with availability defaulting to the total and records activity', () => {
    const state = createInitialDemoState()
    const next = reducer(state, { type: 'item_added', actorId: actor, input: { name: 'Steam iron', description: '', category: 'Electronics', location: 'Store room', itemKind: 'asset', quantity: 3, minimumStock: 0 } })
    const item = next.items.find((entry) => entry.name === 'Steam iron')!
    expect(item.itemKind).toBe('asset')
    expect(item.quantity).toBe(3)
    expect(item.availableQuantity).toBe(3)
    expect(item.minimumStock).toBe(0)
    expect(next.activity[0].type).toBe('item_created')
    expect(next.activity[0].message).toContain('asset')
  })

  it('adds a consumable with stock and threshold and records activity', () => {
    const state = createInitialDemoState()
    const next = reducer(state, { type: 'item_added', actorId: actor, input: { name: 'Floor cleaner', description: '', category: 'Cleaning', location: 'Store room', itemKind: 'consumable', quantity: 5, minimumStock: 2 } })
    const item = next.items.find((entry) => entry.name === 'Floor cleaner')!
    expect(item.itemKind).toBe('consumable')
    expect(item.quantity).toBe(5)
    expect(item.availableQuantity).toBe(5)
    expect(item.minimumStock).toBe(2)
    expect(next.activity[0].message).toContain('consumable')
  })
})

describe('demo reducer — consumable lifecycle (Part E cases 3–6, 9, 10)', () => {
  const actor = DEMO_CURRENT_USER_ID

  function consumableRequest() {
    const state = createInitialDemoState()
    // Dish soap is a consumable with stock 1, minimum 2.
    const item = state.items.find((entry) => entry.name === 'Dish soap')!
    const stateWithRequest = reducer(state, { type: 'request_submitted', actorId: actor, input: { itemId: item.id, quantity: 1, note: 'weekend' } })
    const requestId = stateWithRequest.requests[0].id
    return { stateWithRequest, item, requestId }
  }

  it('approves without deducting stock', () => {
    const { stateWithRequest, item, requestId } = consumableRequest()
    const stockBefore = stateWithRequest.items.find((entry) => entry.id === item.id)!.quantity
    const next = reducer(stateWithRequest, { type: 'request_status_set', requestId, status: 'approved', actorId: actor })
    expect(next.items.find((entry) => entry.id === item.id)!.quantity).toBe(stockBefore)
    expect(next.requests[0].status).toBe('approved')
  })

  it('fulfils an approved consumable request, deducting stock exactly once', () => {
    const { stateWithRequest, item, requestId } = consumableRequest()
    const approved = reducer(stateWithRequest, { type: 'request_status_set', requestId, status: 'approved', actorId: actor })
    const fulfilled = reducer(approved, { type: 'request_status_set', requestId, status: 'fulfilled', actorId: actor })
    const after = fulfilled.items.find((entry) => entry.id === item.id)!
    expect(after.quantity).toBe(0)
    expect(after.availableQuantity).toBe(0)
    expect(fulfilled.requests[0].status).toBe('fulfilled')
    expect(fulfilled.activity[0].type).toBe('request_fulfilled')
    // Exactly once: no further deduction possible.
    const duplicate = reducer(fulfilled, { type: 'request_status_set', requestId, status: 'fulfilled', actorId: actor })
    expect(duplicate).toBe(fulfilled)
    expect(duplicate.items.find((entry) => entry.id === item.id)!.quantity).toBe(0)
    expect(duplicate.activity.length).toBe(fulfilled.activity.length)
  })

  it('rejects fulfilment when stock is insufficient at fulfilment time, without corrupting state', () => {
    const { stateWithRequest, item, requestId } = consumableRequest()
    const approved = reducer(stateWithRequest, { type: 'request_status_set', requestId, status: 'approved', actorId: actor })
    // Simulate stock being consumed elsewhere between approval and fulfilment.
    const depleted = reducer(approved, { type: 'stock_adjusted', itemId: item.id, delta: -1, reason: 'used up', actorId: actor })
    const stockBefore = depleted.items.find((entry) => entry.id === item.id)!.quantity
    const attempted = reducer(depleted, { type: 'request_status_set', requestId, status: 'fulfilled', actorId: actor })
    expect(attempted).toBe(depleted)
    expect(attempted.items.find((entry) => entry.id === item.id)!.quantity).toBe(stockBefore)
    expect(attempted.requests.find((request) => request.id === requestId)!.status).toBe('approved')
  })

  it('prevents consumable borrowing: approved->borrowed is a no-op for consumables', () => {
    const { stateWithRequest, item, requestId } = consumableRequest()
    const approved = reducer(stateWithRequest, { type: 'request_status_set', requestId, status: 'approved', actorId: actor })
    const attempted = reducer(approved, { type: 'request_status_set', requestId, status: 'borrowed', actorId: actor })
    expect(attempted).toBe(approved)
    expect(attempted.requests.find((request) => request.id === requestId)!.status).toBe('approved')
    expect(attempted.items.find((entry) => entry.id === item.id)!.availableQuantity).toBe(item.quantity)
  })
})

describe('demo reducer — asset lifecycle (Part E cases 7–9)', () => {
  const actor = DEMO_CURRENT_USER_ID

  function assetRequest() {
    const state = createInitialDemoState()
    // Rice cooker: asset with quantity 1, availableQuantity 1.
    const item = state.items.find((entry) => entry.name === 'Rice cooker')!
    const stateWithRequest = reducer(state, { type: 'request_submitted', actorId: actor, input: { itemId: item.id, quantity: 1, note: 'dinner' } })
    const requestId = stateWithRequest.requests[0].id
    return { stateWithRequest, item, requestId }
  }

  it('prevents asset fulfilment: approved->fulfilled is a no-op for assets', () => {
    const { stateWithRequest, item, requestId } = assetRequest()
    const approved = reducer(stateWithRequest, { type: 'request_status_set', requestId, status: 'approved', actorId: actor })
    const attempted = reducer(approved, { type: 'request_status_set', requestId, status: 'fulfilled', actorId: actor })
    expect(attempted).toBe(approved)
    expect(attempted.requests.find((request) => request.id === requestId)!.status).toBe('approved')
    expect(attempted.items.find((entry) => entry.id === item.id)!.availableQuantity).toBe(1)
  })

  it('borrows (availability −1 exactly once) and returns (availability +1 exactly once) without changing total quantity', () => {
    const { stateWithRequest, item, requestId } = assetRequest()
    const approved = reducer(stateWithRequest, { type: 'request_status_set', requestId, status: 'approved', actorId: actor })
    expect(approved.items.find((entry) => entry.id === item.id)!.availableQuantity).toBe(1) // approval reserves nothing

    const borrowed = reducer(approved, { type: 'request_status_set', requestId, status: 'borrowed', actorId: actor })
    expect(borrowed.items.find((entry) => entry.id === item.id)!.availableQuantity).toBe(0)
    expect(borrowed.items.find((entry) => entry.id === item.id)!.quantity).toBe(1)
    expect(borrowed.requests.find((request) => request.id === requestId)!.status).toBe('borrowed')

    const returned = reducer(borrowed, { type: 'request_status_set', requestId, status: 'returned', actorId: actor })
    expect(returned.items.find((entry) => entry.id === item.id)!.availableQuantity).toBe(1)
    expect(returned.items.find((entry) => entry.id === item.id)!.quantity).toBe(1)
    expect(returned.requests.find((request) => request.id === requestId)!.status).toBe('returned')
    expect(returned.activity[0].type).toBe('request_returned')
  })

  it('rejects duplicate fulfilment and duplicate return attempts', () => {
    const { stateWithRequest, item, requestId } = assetRequest()
    const approved = reducer(stateWithRequest, { type: 'request_status_set', requestId, status: 'approved', actorId: actor })
    const borrowed = reducer(approved, { type: 'request_status_set', requestId, status: 'borrowed', actorId: actor })
    const returned = reducer(borrowed, { type: 'request_status_set', requestId, status: 'returned', actorId: actor })
    const availableAfterReturn = returned.items.find((entry) => entry.id === item.id)!.availableQuantity

    const secondReturn = reducer(returned, { type: 'request_status_set', requestId, status: 'returned', actorId: actor })
    expect(secondReturn).toBe(returned)
    expect(secondReturn.items.find((entry) => entry.id === item.id)!.availableQuantity).toBe(availableAfterReturn)
    expect(secondReturn.activity.length).toBe(returned.activity.length)
  })
})

describe('demo reducer — item archiving (H-04.6 regression cases)', () => {
  const actor = DEMO_CURRENT_USER_ID

  it('archives an active item without pending requests or loans: sets fields, records activity', () => {
    const state = createInitialDemoState()
    // Study desk lamp: no requests reference it.
    const item = state.items.find((entry) => entry.name === 'Study desk lamp')!
    const next = reducer(state, { type: 'item_archived', itemId: item.id, actorId: actor })
    const archived = next.items.find((entry) => entry.id === item.id)!
    expect(archived.archivedAt).not.toBeNull()
    expect(archived.archivedBy).toBe(actor)
    expect(next.activity[0].type).toBe('item_archived')
    expect(next.activity[0].actorId).toBe(actor)
    // Success case 1: still present in the store.
    expect(next.items.some((entry) => entry.id === item.id)).toBe(true)
  })

  it('keeps archived items in the store and excludes them from active filtering predicates', () => {
    const state = createInitialDemoState()
    const item = state.items.find((entry) => entry.name === 'Study desk lamp')!
    const next = reducer(state, { type: 'item_archived', itemId: item.id, actorId: actor })
    const archived = next.items.find((entry) => entry.id === item.id)!
    // Case 2: active lists filter on archivedAt; case 3: item remains in the store for the archive view.
    expect(archived.archivedAt).not.toBeNull()
    expect(next.items.filter((entry) => !entry.archivedAt).some((entry) => entry.id === item.id)).toBe(false)
    expect(next.items.filter((entry) => entry.archivedAt).some((entry) => entry.id === item.id)).toBe(true)
    // History references survive: activity rows referencing the item are untouched.
    expect(next.activity.length).toBe(state.activity.length + 1)
  })

  it('cannot edit an archived item', () => {
    const state = createInitialDemoState()
    const item = state.items.find((entry) => entry.name === 'Study desk lamp')!
    const archived = reducer(state, { type: 'item_archived', itemId: item.id, actorId: actor })
    const editAttempt = reducer(archived, {
      type: 'item_updated',
      itemId: item.id,
      input: { name: 'Renamed', description: '', category: item.category, location: '', itemKind: item.itemKind, quantity: 9, minimumStock: 0 },
      actorId: actor,
    })
    expect(editAttempt).toBe(archived)
    expect(editAttempt.items.find((entry) => entry.id === item.id)!.name).toBe(item.name)
  })

  it('cannot receive requests once archived', () => {
    const state = createInitialDemoState()
    const item = state.items.find((entry) => entry.name === 'Study desk lamp')!
    const archived = reducer(state, { type: 'item_archived', itemId: item.id, actorId: actor })
    const requestAttempt = reducer(archived, { type: 'request_submitted', actorId: actor, input: { itemId: item.id, quantity: 1, note: 'please' } })
    expect(requestAttempt).toBe(archived)
    expect(requestAttempt.requests.some((request) => request.itemId === item.id)).toBe(false)
  })

  it('cannot archive an item with a pending request', () => {
    const state = createInitialDemoState()
    // The seeded pending request targets dish soap.
    const item = state.items.find((entry) => entry.id === state.requests.find((request) => request.status === 'pending')!.itemId)!
    const attempted = reducer(state, { type: 'item_archived', itemId: item.id, actorId: actor })
    expect(attempted).toBe(state)
    expect(attempted.items.find((entry) => entry.id === item.id)!.archivedAt).toBeNull()
  })

  it('cannot archive an item with an outstanding borrowed asset', () => {
    const state = createInitialDemoState()
    // The seeded borrowed request targets the vacuum cleaner.
    const item = state.items.find((entry) => entry.id === state.requests.find((request) => request.status === 'borrowed')!.itemId)!
    const attempted = reducer(state, { type: 'item_archived', itemId: item.id, actorId: actor })
    expect(attempted).toBe(state)
    expect(attempted.items.find((entry) => entry.id === item.id)!.archivedAt).toBeNull()
  })

  it('cannot double-archive; activity history remains intact after archive', () => {
    const state = createInitialDemoState()
    const item = state.items.find((entry) => entry.name === 'Study desk lamp')!
    const archived = reducer(state, { type: 'item_archived', itemId: item.id, actorId: actor })
    const activityLength = archived.activity.length
    const secondArchive = reducer(archived, { type: 'item_archived', itemId: item.id, actorId: actor })
    expect(secondArchive).toBe(archived)
    expect(secondArchive.activity.length).toBe(activityLength)
    // Case 8: pre-existing activity referencing the item survives unchanged.
    expect(secondArchive.activity.filter((entry) => entry.refId === item.id).length)
      .toBeGreaterThanOrEqual(1)
    expect(secondArchive.items.find((entry) => entry.id === item.id)!.archivedAt).toBe(archived.items.find((entry) => entry.id === item.id)!.archivedAt)
  })

  it('rejects submitting a request exceeding availability', () => {
    const state = createInitialDemoState()
    const item = state.items.find((entry) => entry.name === 'Vacuum cleaner')! // availableQuantity 0
    const next = reducer(state, { type: 'request_submitted', actorId: actor, input: { itemId: item.id, quantity: 1, note: 'nope' } })
    expect(next.requests.length).toBe(state.requests.length)
  })

  it('moves issue status and appends a history update', () => {
    const state = createInitialDemoState()
    const open = state.issues.find((issue) => issue.status === 'open')!
    const next = reducer(state, { type: 'issue_status_set', issueId: open.id, toStatus: 'in_progress', note: 'Plumber booked', actorId: actor })
    const updated = next.issues.find((issue) => issue.id === open.id)!
    expect(updated.status).toBe('in_progress')
    expect(updated.updates.at(-1)?.note).toBe('Plumber booked')
    expect(next.activity[0].type).toBe('issue_status_changed')
  })
})

describe('demo reducer — departed-member recovery (H-04.7)', () => {
  const admin = DEMO_CURRENT_USER_ID // Amir, owner
  const departed = DEMO_MEMBERS[2].userId // Kavitha — seeded departed, holds the borrowed vacuum request
  const activeMember = DEMO_MEMBERS[3].userId // Joel — active

  it('identifies the departed member\'s outstanding pending, approved and borrowed requests', () => {
    const state = createInitialDemoState()
    expect(isDemoMemberActive(departed)).toBe(false)
    const outstanding = state.requests.filter((request) => request.requestedBy === departed && ['pending', 'approved', 'borrowed'].includes(request.status))
    // Seed: Kavitha holds the borrowed vacuum loan.
    expect(outstanding.map((request) => request.status)).toContain('borrowed')
  })

  it('recovers pending and approved requests as rejected, without any quantity change', () => {
    const state = createInitialDemoState()
    // Create a pending + approved request pair for the departed member.
    const soap = state.items.find((entry) => entry.name === 'Dish soap')!
    const withPending = reducer(state, { type: 'request_submitted', input: { itemId: soap.id, quantity: 1, note: 'x' }, actorId: departed })
    const withApproved = reducer(withPending, { type: 'request_status_set', requestId: withPending.requests[0].id, status: 'approved', actorId: admin })
    const stockBefore = withApproved.items.find((entry) => entry.id === soap.id)!.quantity

    const recovered = reducer(withApproved, { type: 'departed_records_recovered', userId: departed, actorId: admin })
    const own = recovered.requests.filter((request) => request.requestedBy === departed)
    expect(own.every((request) => request.status === 'rejected' || request.status === 'returned')).toBe(true)
    expect(recovered.items.find((entry) => entry.id === soap.id)!.quantity).toBe(stockBefore)
    expect(recovered.activity[0].type).toBe('member_departure_recovered')
    expect(recovered.activity[0].actorId).toBe(admin)
  })

  it('recovers a borrowed asset through the labelled recovery path, restoring availability exactly once', () => {
    const state = createInitialDemoState()
    const vacuum = state.items.find((entry) => entry.name === 'Vacuum cleaner')!
    expect(vacuum.availableQuantity).toBe(0) // seeded loan is out

    const recovered = reducer(state, { type: 'departed_records_recovered', userId: departed, actorId: admin })
    const after = recovered.items.find((entry) => entry.id === vacuum.id)!
    expect(after.availableQuantity).toBe(1) // restored once
    expect(after.quantity).toBe(1) // owned total unchanged
    const loan = recovered.requests.find((request) => request.id === 'req-demo-0001')!
    expect(loan.status).toBe('returned') // only via the recovery action
    expect(recovered.activity[0].type).toBe('member_departure_recovered')
    // The original requester attribution on the request row is preserved.
    expect(loan.requestedBy).toBe(departed)
  })

  it('is idempotent: repeating recovery changes nothing and adds no activity', () => {
    const state = createInitialDemoState()
    const first = reducer(state, { type: 'departed_records_recovered', userId: departed, actorId: admin })
    const activityLength = first.activity.length
    const second = reducer(first, { type: 'departed_records_recovered', userId: departed, actorId: admin })
    expect(second).toBe(first)
    expect(second.activity.length).toBe(activityLength)
    expect(second.items.find((entry) => entry.name === 'Vacuum cleaner')!.availableQuantity).toBe(1)
  })

  it('prevents departed members from submitting new requests', () => {
    const state = createInitialDemoState()
    const lamp = state.items.find((entry) => entry.name === 'Study desk lamp')!
    const attempt = reducer(state, { type: 'request_submitted', input: { itemId: lamp.id, quantity: 1, note: 'departed' }, actorId: departed })
    expect(attempt).toBe(state)
    expect(attempt.requests.some((request) => request.requestedBy === departed)).toBe(state.requests.some((request) => request.requestedBy === departed))
  })

  it('blocks recovery when the target member is still active (MEMBER_STILL_ACTIVE)', () => {
    const state = createInitialDemoState()
    const attempted = reducer(state, { type: 'departed_records_recovered', userId: activeMember, actorId: admin })
    expect(attempted).toBe(state)
  })

  it('blocks recovery by a non-active actor', () => {
    const state = createInitialDemoState()
    const attempted = reducer(state, { type: 'departed_records_recovered', userId: departed, actorId: departed })
    expect(attempted).toBe(state)
  })

  it('records the departure itself with attribution and preserves prior history', () => {
    const state = createInitialDemoState()
    const next = reducer(state, { type: 'member_departed', userId: activeMember, actorId: admin })
    expect(next.activity[0].type).toBe('member_departure_recovered')
    expect(next.activity[0].actorId).toBe(admin)
    // Prior history preserved untouched.
    expect(next.activity.slice(1)).toEqual(state.activity)
    expect(next.items).toEqual(state.items)
    expect(next.requests).toEqual(state.requests)
  })
})

describe('demo reducer — H-04.8 gap closures', () => {
  const admin = DEMO_CURRENT_USER_ID
  const activeMember = DEMO_MEMBERS[3].userId // Joel

  it('gap 2: rejection records a distinct request_rejected activity event', () => {
    const state = createInitialDemoState()
    const pending = state.requests.find((request) => request.status === 'pending')!
    const next = reducer(state, { type: 'request_status_set', requestId: pending.id, status: 'rejected', actorId: admin })
    expect(next.activity[0].type).toBe('request_rejected')
    expect(next.activity[0].message).toContain('rejected')
  })

  it('gap 5: requester can cancel their own pending request (distinct cancelled status + activity)', () => {
    const state = createInitialDemoState()
    // Seed a pending request from the acting member (Joel's dish-soap request is pending but from activeMember).
    const pending = state.requests.find((request) => request.status === 'pending')!
    const ownPending = reducer(state, { type: 'request_submitted', input: { itemId: pending.itemId, quantity: 1, note: 'mine' }, actorId: activeMember })
    const ownRequestId = ownPending.requests[0].id
    const cancelled = reducer(ownPending, { type: 'request_status_set', requestId: ownRequestId, status: 'cancelled', actorId: activeMember })
    expect(cancelled.requests.find((request) => request.id === ownRequestId)!.status).toBe('cancelled')
    expect(cancelled.activity[0].type).toBe('request_resolved')
    expect(cancelled.activity[0].message).toContain('cancelled their request')
    // No quantity change on the item.
    const itemId = pending.itemId
    expect(cancelled.items.find((entry) => entry.id === itemId)!.quantity).toBe(state.items.find((entry) => entry.id === itemId)!.quantity)
  })

  it('gap 5: only the requester can cancel; others and non-pending states are refused', () => {
    const state = createInitialDemoState()
    const pending = state.requests.find((request) => request.status === 'pending')!
    // Another member cancelling someone else's request: refused.
    expect(reducer(state, { type: 'request_status_set', requestId: pending.id, status: 'cancelled', actorId: admin })).toBe(state)
    // Cancelling an approved request: refused.
    const approved = reducer(state, { type: 'request_status_set', requestId: pending.id, status: 'approved', actorId: admin })
    expect(reducer(approved, { type: 'request_status_set', requestId: pending.id, status: 'cancelled', actorId: admin })).toBe(approved)
  })

  it('gap 3: resolving without a note is refused; resolving with a note succeeds', () => {
    const state = createInitialDemoState()
    const inProgress = state.issues.find((issue) => issue.status === 'in_progress')!
    expect(reducer(state, { type: 'issue_status_set', issueId: inProgress.id, toStatus: 'resolved', note: '', actorId: admin })).toBe(state)
    const resolved = reducer(state, { type: 'issue_status_set', issueId: inProgress.id, toStatus: 'resolved', note: 'Fixed the tap', actorId: admin })
    expect(resolved.issues.find((issue) => issue.id === inProgress.id)!.status).toBe('resolved')
  })

  it('gap 4: reopen (resolved → in_progress) works; closed is terminal; open → closed is refused', () => {
    const state = createInitialDemoState()
    const resolved = state.issues.find((issue) => issue.status === 'resolved')!
    const reopened = reducer(state, { type: 'issue_status_set', issueId: resolved.id, toStatus: 'in_progress', note: '', actorId: admin })
    expect(reopened.issues.find((issue) => issue.id === resolved.id)!.status).toBe('in_progress')
    expect(reopened.issues.find((issue) => issue.id === resolved.id)!.updates.at(-1)!.action).toBe('reopened')
    // resolved_at is preserved as history when reopening (r5 keeps the timestamp; status reflects the reopen).
    expect(reopened.issues.find((issue) => issue.id === resolved.id)!.resolvedAt).toBe(resolved.resolvedAt)
    // open → closed is not in the transition map.
    const open = state.issues.find((issue) => issue.status === 'open')!
    expect(reducer(state, { type: 'issue_status_set', issueId: open.id, toStatus: 'closed', note: '', actorId: admin })).toBe(state)
    // closed is terminal.
    const closed = state.issues.find((issue) => issue.status === 'closed')
    if (closed) expect(reducer(state, { type: 'issue_status_set', issueId: closed.id, toStatus: 'open', note: '', actorId: admin })).toBe(state)
  })

  it('gap 1: assigning without a member or to a departed member is refused', () => {
    const state = createInitialDemoState()
    const open = state.issues.find((issue) => issue.status === 'open')!
    const departed = DEMO_MEMBERS[2].userId
    // Empty selection: refused.
    expect(reducer(state, { type: 'issue_assigned', issueId: open.id, assigneeId: '', actorId: admin })).toBe(state)
    // Departed member: refused (not an active household member).
    expect(reducer(state, { type: 'issue_assigned', issueId: open.id, assigneeId: departed, actorId: admin })).toBe(state)
    // Active member: succeeds.
    const assigned = reducer(state, { type: 'issue_assigned', issueId: open.id, assigneeId: activeMember, actorId: admin })
    expect(assigned.issues.find((issue) => issue.id === open.id)!.assignedTo).toBe(activeMember)
  })
})

describe('demo data invariants', () => {
  it('uses fictional member identifiers with distinct userId/membershipId', () => {
    expect(DEMO_HOUSEHOLD_ID).toMatch(/^00000000-0000-4000-8000-/)
    for (const member of DEMO_MEMBERS) {
      expect(member.userId).not.toBe(member.membershipId)
      expect(member.householdId).toBe(DEMO_HOUSEHOLD_ID)
      expect(member.fullName).toContain('(demo)')
    }
  })

  it('seeds at least one low-stock and one out-of-stock consumable for UI states', () => {
    const state = createInitialDemoState()
    const supplies = state.items.filter((item) => item.itemKind === 'consumable')
    expect(supplies.some((item) => deriveStockStatus(item.quantity, item.minimumStock) === 'low')).toBe(true)
    expect(supplies.some((item) => deriveStockStatus(item.quantity, item.minimumStock) === 'out')).toBe(true)
  })

  it('keeps every demo category inside the approved example set', () => {
    expect(DEMO_CATEGORIES).toEqual(['Kitchen', 'Cleaning', 'Electronics', 'Furniture', 'Bathroom', 'Other'])
  })
})
