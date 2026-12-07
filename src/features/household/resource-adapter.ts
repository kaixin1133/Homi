import type { DemoState } from './resource-model'
import type { HouseholdDemoStore } from './resource-store.types'
import type { ResourceRow, ResourceSnapshot, ResourceValue } from './resources.service'
const str = (r: ResourceRow, key: string) => String(r[key] ?? '')
const optional = (r: ResourceRow, key: string) => r[key] == null ? null : String(r[key])

export function resourcePresentation(data: ResourceSnapshot, now: number): DemoState {
  return {
    items: data.items.map(r => ({ id: r.id, name: str(r, 'name'), description: str(r, 'description'), category: str(r, 'category'), location: str(r, 'location'), itemKind: str(r, 'item_kind'), quantity: Number(r.quantity), availableQuantity: Number(r.available_quantity), minimumStock: Number(r.minimum_stock), trackStock: r.item_kind === 'consumable', archivedAt: optional(r, 'archived_at'), archivedBy: null, createdBy: str(r, 'created_by'), createdAt: str(r, 'created_at') })) as DemoState['items'],
    requests: data.requests.map(r => ({ id: r.id, itemId: str(r, 'item_id'), requestedBy: str(r, 'requested_by'), quantity: Number(r.quantity), note: str(r, 'note'), status: str(r, 'status'), requestedAt: str(r, 'created_at'), resolvedAt: r.status === 'pending' ? null : str(r, 'updated_at') })) as DemoState['requests'],
    issues: data.issues.map(r => ({ id: r.id, title: str(r, 'title'), description: str(r, 'description'), category: str(r, 'category'), priority: str(r, 'priority'), reportedBy: str(r, 'reported_by'), assignedTo: optional(r, 'assigned_to'), status: str(r, 'status'), createdAt: str(r, 'created_at'), resolvedAt: optional(r, 'resolved_at'), updates: data.activity.filter(a => a.entity_id === r.id).map(a => ({ id: a.id, action: a.action === 'issue.assign' ? 'assigned' : a.action === 'issue.comment' ? 'commented' : 'status_changed', fromStatus: null, toStatus: a.details && typeof a.details === 'object' && !Array.isArray(a.details) ? a.details.status ?? null : null, note: a.details && typeof a.details === 'object' && !Array.isArray(a.details) ? String(a.details.note ?? '') : '', authorId: str(a, 'actor_id'), createdAt: str(a, 'created_at') })) })) as DemoState['issues'],
    activity: data.activity.map(r => ({ id: r.id, type: activityType(str(r, 'action')), message: `${str(r, 'actor_name')}: ${str(r, 'action').replaceAll('.', ' ')}${r.details && typeof r.details === 'object' && !Array.isArray(r.details) ? ` ${String(r.details.name ?? r.details.note ?? '')}` : ''}`, actorId: str(r, 'actor_id'), refId: str(r, 'entity_id'), createdAt: str(r, 'created_at') })),
    departedUserIds: [],
    shoppingLists: data.lists.filter(r => !r.archived_at).map(r => ({ id: r.id, name: str(r, 'name'), createdBy: str(r, 'created_by'), createdAt: str(r, 'created_at'), items: data.shopping.filter(i => i.list_id === r.id && !i.archived_at).map(i => ({ id: i.id, name: str(i, 'name'), quantity: Number(i.quantity), unit: str(i, 'unit'), estimatedPriceSen: i.estimated_price_sen == null ? null : Number(i.estimated_price_sen), category: optional(i, 'category'), notes: str(i, 'notes'), addedBy: str(i, 'added_by'), claimedBy: optional(i, 'claimed_by'), purchasedBy: optional(i, 'purchased_by'), purchasedAt: optional(i, 'purchased_at'), status: str(i, 'status'), createdAt: str(i, 'created_at') })) })) as DemoState['shoppingLists'],
    facilities: data.facilities.map(r => ({ id: r.id, name: str(r, 'name'), description: str(r, 'description'), available: Boolean(r.available), createdBy: str(r, 'created_by'), createdAt: str(r, 'created_at') })),
    facilityBookings: data.bookings.map(r => ({ id: r.id, facilityId: str(r, 'facility_id'), date: str(r, 'booking_date'), startHour: Number(r.start_hour), bookedBy: str(r, 'booked_by'), notes: str(r, 'notes'), status: r.cancelled_at ? 'cancelled' : new Date(`${str(r, 'booking_date')}T${String(r.start_hour).padStart(2, '0')}:00:00+08:00`).getTime() + 3600000 <= now ? 'completed' : 'upcoming', cancelledBy: optional(r, 'cancelled_by'), cancellationReason: optional(r, 'cancellation_reason'), createdAt: str(r, 'created_at') })) as DemoState['facilityBookings'],
    houseRules: data.rules.map(r => ({ id: r.id, currentRevision: Number(r.revision), revisions: data.revisions.filter(v => v.rule_id === r.id).map(v => ({ revision: Number(v.revision), title: str(v, 'title'), text: str(v, 'body'), category: str(v, 'category'), priority: str(v, 'priority'), effectiveDate: str(v, 'effective_date'), explanation: str(v, 'explanation'), editedBy: str(v, 'edited_by'), editedAt: str(v, 'created_at') })), archivedAt: optional(r, 'archived_at'), archivedBy: null, acknowledgements: Object.fromEntries(data.acknowledgements.filter(a => a.rule_id === r.id).sort((a, b) => Number(a.revision) - Number(b.revision)).map(a => [str(a, 'user_id'), { revision: Number(a.revision), acknowledgedAt: str(a, 'created_at') }])), createdBy: str(r, 'created_by'), createdAt: str(r, 'created_at') })) as DemoState['houseRules'],
  }
}
function activityType(action: string): DemoState['activity'][number]['type'] {
  const mapping: Record<string, DemoState['activity'][number]['type']> = { 'item.create': 'item_created', 'item.update': 'item_updated', 'item.stock': 'stock_changed', 'item.archive': 'item_archived', 'request.create': 'request_submitted', 'request.status': 'request_resolved', 'issue.create': 'issue_reported', 'issue.assign': 'issue_assigned', 'issue.status': 'issue_status_changed', 'list.create': 'shopping_list_created', 'shopping.create': 'shopping_item_added', 'booking.create': 'booking_created', 'rule.create': 'rule_created', 'rule.update': 'rule_updated', 'rule.acknowledge': 'rule_acknowledged' }
  const additional: Record<string, DemoState['activity'][number]['type']> = {
    'request.reconcile': 'request_resolved',
    'list.rename': 'shopping_list_updated', 'list.archive': 'shopping_list_removed',
    'shopping.update': 'shopping_item_updated', 'shopping.archive': 'shopping_item_removed',
    'shopping.status': 'shopping_item_status_changed', 'shopping.claim': 'shopping_item_claimed',
    'facility.create': 'facility_added', 'facility.update': 'facility_updated',
    'facility.availability': 'facility_availability_changed', 'booking.update': 'booking_updated',
    'booking.cancel': 'booking_cancelled', 'rule.archive': 'rule_archived',
    'rule.restore': 'rule_restored', 'member.recover': 'member_departure_recovered',
    'issue.comment': 'issue_status_changed', 'item.correct': 'stock_changed',
  }
  return mapping[action] ?? additional[action] ?? 'item_updated'
}

export function resourceActions(data: ResourceSnapshot, run: (action: string, input: Record<string, ResourceValue>) => Promise<boolean>): HouseholdDemoStore['actions'] {
  const rowInput = (collection: keyof ResourceSnapshot, id: string, input: Record<string, ResourceValue> = {}) => ({ id, expectedUpdatedAt: data[collection].find(r => r.id === id)?.updated_at ?? null, ...input })
  const payload = (input: object) => input as Record<string, ResourceValue>
  const ruleInput = (input: { text: string }) => ({ ...input, body: input.text })
  return {
    addItem: input => run('item.create', payload(input)),
    updateItem: (id, input) => run('item.update', rowInput('items', id, payload(input))),
    archiveItem: id => run('item.archive', { id }),
    adjustStock: input => run('item.stock', { id: input.itemId, delta: input.delta, reason: input.reason }),
    submitRequest: input => run('request.create', payload(input)),
    setRequestStatus: (id, status) => run('request.status', { id, status }),
    reportIssue: input => run('issue.create', payload(input)),
    assignIssue: (id, assigneeId) => run('issue.assign', { id, assigneeId }),
    setIssueStatus: (id, status, note) => run('issue.status', { id, status, note }),
    departMember: () => Promise.resolve(false), // Core membership management remains separate.
    recoverDepartedRecords: userId => run('member.recover', { userId }),
    reconcileDepartedLoan: (id, resolution, note) => run('request.reconcile', { id, resolution, note }),
    createShoppingList: name => run('list.create', { name }),
    renameShoppingList: (id, name) => run('list.rename', rowInput('lists', id, { name })),
    removeShoppingList: id => run('list.archive', { id }),
    addShoppingItem: (listId, input) => run('shopping.create', { listId, ...payload(input) }),
    updateShoppingItem: (listId, id, patch) => {
      const item = data.shopping.find(r => r.id === id && r.list_id === listId)
      return run('shopping.update', rowInput('shopping', id, { name: item?.name ?? '', quantity: item?.quantity ?? 1, unit: item?.unit ?? 'units', estimatedPriceSen: item?.estimated_price_sen ?? null, notes: item?.notes ?? '', category: item?.category ?? null, ...payload(patch) }))
    },
    removeShoppingItem: (_listId, id) => run('shopping.archive', { id }),
    setShoppingItemStatus: (_listId, id, status) => run('shopping.status', { id, status }),
    toggleShoppingItemClaim: (_listId, id) => run('shopping.claim', { id }),
    addFacility: (name, description) => run('facility.create', { name, description }),
    updateFacility: (id, name, description) => run('facility.update', rowInput('facilities', id, { name, description })),
    setFacilityAvailability: (id, available) => run('facility.availability', { id, available }),
    createBooking: (facilityId, date, startHour, notes) => run('booking.create', { facilityId, date, startHour, notes }),
    updateBooking: (id, date, startHour, notes) => run('booking.update', rowInput('bookings', id, { date, startHour, notes })),
    cancelBooking: (id, reason) => run('booking.cancel', { id, reason }),
    createRule: input => run('rule.create', payload(ruleInput(input))),
    updateRule: (id, input) => run('rule.update', rowInput('rules', id, payload(ruleInput(input)))),
    archiveRule: id => run('rule.archive', { id }),
    restoreRule: id => run('rule.restore', { id }),
    acknowledgeRule: id => run('rule.acknowledge', { id, revision: data.rules.find(r => r.id === id)?.revision ?? null }),
  }
}
