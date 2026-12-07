/**
 * Developer 04 — Household Resources preview demo data.
 * ALL records are clearly fictional and local-only for the /dev/household
 * preview. They are never passed to Supabase and never rendered by any
 * production route. Member identifiers follow the shared conventions
 * (userId ≠ membershipId; householdId is a fictional UUID shape).
 */

export const DEMO_HOUSEHOLD_ID = '00000000-0000-4000-8000-000000000001'
export const DEMO_HOUSEHOLD_NAME = 'Sunrise Villa (demo)'

export const DEMO_CATEGORIES = [
  'Kitchen',
  'Cleaning',
  'Electronics',
  'Furniture',
  'Bathroom',
  'Other',
] as const
export type DemoCategory = (typeof DEMO_CATEGORIES)[number]

export const ISSUE_CATEGORIES = [
  'Plumbing',
  'Electrical',
  'Appliance',
  'Furniture',
  'Pest',
  'Internet',
  'Other',
] as const
export type DemoIssueCategory = (typeof ISSUE_CATEGORIES)[number]

export const ISSUE_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const
export type DemoIssuePriority = (typeof ISSUE_PRIORITIES)[number]

export const ISSUE_STATUSES = ['open', 'in_progress', 'resolved', 'closed'] as const
export type DemoIssueStatus = (typeof ISSUE_STATUSES)[number]

export const REQUEST_STATUSES = ['pending', 'approved', 'rejected', 'cancelled', 'borrowed', 'fulfilled', 'returned'] as const
export type DemoRequestStatus = (typeof REQUEST_STATUSES)[number]

export interface DemoMember {
  userId: string
  membershipId: string
  householdId: string
  fullName: string
  role: 'owner' | 'admin' | 'member'
  /** Demo stand-in for household-membership removal (r5 §8.5). Departed members keep their profile (history attribution) but lose member rights. */
  active: boolean
}

export const DEMO_MEMBERS: DemoMember[] = [
  { userId: '00000000-0000-4000-8000-0000000000a1', membershipId: '00000000-0000-4000-8000-0000000000b1', householdId: DEMO_HOUSEHOLD_ID, fullName: 'Amir Danial (demo)', role: 'owner', active: true },
  { userId: '00000000-0000-4000-8000-0000000000a2', membershipId: '00000000-0000-4000-8000-0000000000b2', householdId: DEMO_HOUSEHOLD_ID, fullName: 'Mei Ling (demo)', role: 'admin', active: true },
  { userId: '00000000-0000-4000-8000-0000000000a3', membershipId: '00000000-0000-4000-8000-0000000000b3', householdId: DEMO_HOUSEHOLD_ID, fullName: 'Kavitha R. (demo)', role: 'member', active: false },
  { userId: '00000000-0000-4000-8000-0000000000a4', membershipId: '00000000-0000-4000-8000-0000000000b4', householdId: DEMO_HOUSEHOLD_ID, fullName: 'Joel Tan (demo)', role: 'member', active: true },
]

/** The fictional "signed-in" member for the preview. Clearly labelled in the UI. */
export const DEMO_CURRENT_USER_ID = DEMO_MEMBERS[0].userId

export function demoMemberName(userId: string): string {
  return DEMO_MEMBERS.find((member) => member.userId === userId)?.fullName ?? 'Unknown member'
}

/** r5 §8.2: a member who is not active has departed; profile/snapshot attribution is preserved. */
export function isDemoMemberActive(userId: string): boolean {
  return DEMO_MEMBERS.find((member) => member.userId === userId)?.active ?? false
}

export type DemoStockStatus = 'in_stock' | 'low' | 'out'

/** The two item kinds from design proposal r5: assets are borrowed, consumables are used up. */
export const ITEM_KINDS = ['asset', 'consumable'] as const
export type DemoItemKind = (typeof ITEM_KINDS)[number]

/**
 * Stock status is DERIVED from quantity vs threshold, never stored or edited
 * (mirrors the proposed production rule pending schema approval).
 */
export function deriveStockStatus(quantity: number, minimumStock: number): DemoStockStatus {
  if (quantity <= 0) return 'out'
  if (quantity <= minimumStock) return 'low'
  return 'in_stock'
}

export interface DemoItem {
  id: string
  name: string
  description: string
  category: DemoCategory
  location: string
  /**
   * r5 model: assets are borrowed (availability-tracked); consumables are
   * used up (stock-tracked). `available_quantity` only moves for assets;
   * `quantity` (owned total) never changes through requests.
   */
  itemKind: DemoItemKind
  /** Owned total. Assets: total units. Consumables: stock on hand. */
  quantity: number
  /** Currently borrowable units — assets only; always equals `quantity` for consumables. */
  availableQuantity: number
  /** Minimum-stock alert threshold — consumables only; 0 for assets. */
  minimumStock: number
  /** True when this item is a tracked consumable (supply). Kept as derived helper for legacy UI. */
  trackStock: boolean
  /** Soft-delete fields (r5): archived items stay in the store, excluded from active lists. */
  archivedAt: string | null
  archivedBy: string | null
  createdBy: string
  createdAt: string
}

export interface DemoItemRequest {
  id: string
  itemId: string
  requestedBy: string
  /** Units requested; deducted once at consumable fulfilment / asset borrowing. */
  quantity: number
  note: string
  status: DemoRequestStatus
  requestedAt: string
  resolvedAt: string | null
}

export interface DemoIssueUpdate {
  id: string
  action: 'assigned' | 'status_changed' | 'resolved' | 'closed' | 'reopened' | 'commented'
  fromStatus: DemoIssueStatus | null
  toStatus: DemoIssueStatus | null
  note: string
  authorId: string
  createdAt: string
}

export interface DemoIssue {
  id: string
  title: string
  description: string
  category: DemoIssueCategory
  priority: DemoIssuePriority
  reportedBy: string
  assignedTo: string | null
  status: DemoIssueStatus
  createdAt: string
  resolvedAt: string | null
  updates: DemoIssueUpdate[]
}

export interface DemoActivity {
  id: string
  type:
    | 'item_created'
    | 'item_updated'
    | 'stock_changed'
    | 'item_removed'
    | 'item_archived'
    | 'request_submitted'
    | 'request_resolved'
    | 'request_rejected'
    | 'request_fulfilled'
    | 'request_returned'
    | 'issue_reported'
    | 'issue_assigned'
    | 'issue_status_changed'
    | 'member_departure_recovered'
    | 'shopping_list_created'
    | 'shopping_list_updated'
    | 'shopping_list_removed'
    | 'shopping_item_added'
    | 'shopping_item_updated'
    | 'shopping_item_removed'
    | 'shopping_item_status_changed'
    | 'shopping_item_claimed'
    | 'shopping_item_released'
    | 'shopping_item_purchased'
    | 'facility_added'
    | 'facility_updated'
    | 'facility_availability_changed'
    | 'booking_created'
    | 'booking_updated'
    | 'booking_cancelled'
    | 'booking_admin_cancelled'
    | 'rule_created'
    | 'rule_updated'
    | 'rule_archived'
    | 'rule_restored'
    | 'rule_acknowledged'
  message: string
  actorId: string
  refId: string
  createdAt: string
}

/**
 * H-07 — Facility Bookings (demo). Slots are 1-hour windows between
 * BOOKING_HOUR_START and BOOKING_HOUR_END in Asia/Kuala_Lumpur local time
 * (dates are local 'YYYY-MM-DD', times are 'HH:00' strings). Overlap
 * prevention is enforced in the reducer; cancelled bookings never block.
 */
export const BOOKING_HOUR_START = 9
export const BOOKING_HOUR_END = 22
export const BOOKING_SLOTS_PER_DAY = BOOKING_HOUR_END - BOOKING_HOUR_START

export const FACILITY_BOOKING_STATUSES = ['upcoming', 'completed', 'cancelled'] as const
export type DemoFacilityBookingStatus = (typeof FACILITY_BOOKING_STATUSES)[number]

export interface DemoFacility {
  id: string
  name: string
  description: string
  /** false = under maintenance / unavailable for new bookings */
  available: boolean
  createdBy: string
  createdAt: string
}

export interface DemoFacilityBooking {
  id: string
  facilityId: string
  /** Local calendar date, 'YYYY-MM-DD'. */
  date: string
  /** Start hour (BOOKING_HOUR_START..BOOKING_HOUR_END-1). The booking covers one hour. */
  startHour: number
  bookedBy: string
  notes: string
  status: DemoFacilityBookingStatus
  /** Set on cancellation: who cancelled and why (r5-style history preservation). */
  cancelledBy: string | null
  cancellationReason: string | null
  createdAt: string
}

/**
 * H-08 — House Rules (demo). Rules carry revision history; acknowledgements
 * reference a specific revision, and material edits bump the revision so
 * members re-acknowledge. Acknowledgement is a read receipt — never legal
 * agreement or enforcement.
 */
export const RULE_CATEGORIES = [
  'Cleaning and hygiene',
  'Kitchen and food',
  'Noise and quiet hours',
  'Shared facilities',
  'Guests and visitors',
  'Safety and security',
  'General household conduct',
] as const
export type DemoRuleCategory = (typeof RULE_CATEGORIES)[number]

export const RULE_PRIORITIES = ['normal', 'important'] as const
export type DemoRulePriority = (typeof RULE_PRIORITIES)[number]

export interface DemoRuleRevision {
  revision: number
  title: string
  text: string
  category: DemoRuleCategory
  priority: DemoRulePriority
  effectiveDate: string
  explanation: string
  editedBy: string
  editedAt: string
}

export interface DemoRuleAcknowledgement {
  userId: string
  /** The revision the member acknowledged. */
  revision: number
  acknowledgedAt: string
}

export interface DemoRule {
  id: string
  /** Current revision number; increments on every material edit. */
  currentRevision: number
  revisions: DemoRuleRevision[]
  archivedAt: string | null
  archivedBy: string | null
  /** userId -> latest acknowledged revision. */
  acknowledgements: Record<string, { revision: number; acknowledgedAt: string }>
  createdBy: string
  createdAt: string
}

export interface DemoState {
  items: DemoItem[]
  requests: DemoItemRequest[]
  issues: DemoIssue[]
  activity: DemoActivity[]
  /** User ids of members who have departed (r5 §8.2). Derived truth lives here, not in the static member list. */
  departedUserIds: string[]
  /** Shared shopping lists (H-06). Deliberately separate from inventory — buying here never changes stock. */
  shoppingLists: DemoShoppingList[]
  /** Shared facilities and their bookings (H-07). */
  facilities: DemoFacility[]
  facilityBookings: DemoFacilityBooking[]
  /** House rules (H-08) with revision history and acknowledgements. */
  houseRules: DemoRule[]
}

/**
 * H-06 — Shared Shopping Lists (demo). Estimated price is stored in integer
 * sen (RM1 = 100 sen) — never floating-point money. Purchasing an item here
 * does NOT touch inventory or finance (explicit integration decision).
 */
export const SHOPPING_ITEM_STATUSES = ['needed', 'purchased', 'unavailable'] as const
export type DemoShoppingItemStatus = (typeof SHOPPING_ITEM_STATUSES)[number]

export interface DemoShoppingItem {
  id: string
  name: string
  quantity: number
  unit: string
  /** Estimated price per unit in sen; null when not estimated. */
  estimatedPriceSen: number | null
  category: DemoCategory | null
  notes: string
  addedBy: string
  claimedBy: string | null
  purchasedBy: string | null
  purchasedAt: string | null
  status: DemoShoppingItemStatus
  createdAt: string
}

export interface DemoShoppingList {
  id: string
  name: string
  createdBy: string
  createdAt: string
  items: DemoShoppingItem[]
}

function minutesAgo(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000).toISOString()
}

let idCounter = 0
/**
 * Deterministic local-only id; never used against any database. The `x`
 * segment keeps dynamically created ids out of the seeded `*-demo-000N`
 * namespace — a collision would make id-keyed updates hit two rows
 * (discovered during H-04.6: a new item reused `item-demo-0001`, so
 * archiving it also archived the rice cooker).
 */
export function demoId(prefix: string): string {
  idCounter += 1
  return `${prefix}-x-demo-${idCounter.toString(36).padStart(4, '0')}`
}

export function createInitialDemoState(): DemoState {
  const items: DemoItem[] = [
    { id: 'item-demo-0001', name: 'Rice cooker', description: '1.8L non-stick rice cooker shared by all rooms.', category: 'Kitchen', location: 'Kitchen shelf', itemKind: 'asset', quantity: 1, availableQuantity: 1, minimumStock: 0, trackStock: false, archivedAt: null, archivedBy: null, createdBy: DEMO_MEMBERS[0].userId, createdAt: minutesAgo(60 * 24 * 30) },
    { id: 'item-demo-0002', name: 'Vacuum cleaner', description: 'Cordless vacuum; please recharge after use.', category: 'Electronics', location: 'Store room', itemKind: 'asset', quantity: 1, availableQuantity: 0, minimumStock: 0, trackStock: false, archivedAt: null, archivedBy: null, createdBy: DEMO_MEMBERS[1].userId, createdAt: minutesAgo(60 * 24 * 28) },
    { id: 'item-demo-0003', name: 'Study desk lamp', description: 'Warm-white LED desk lamp for the common table.', category: 'Furniture', location: 'Common area', itemKind: 'asset', quantity: 2, availableQuantity: 2, minimumStock: 0, trackStock: false, archivedAt: null, archivedBy: null, createdBy: DEMO_MEMBERS[2].userId, createdAt: minutesAgo(60 * 24 * 21) },
    { id: 'item-demo-0004', name: 'Dish soap', description: 'Lime dishwashing liquid, shared bottle near the sink.', category: 'Cleaning', location: 'Under the sink', itemKind: 'consumable', quantity: 1, availableQuantity: 1, minimumStock: 2, trackStock: true, archivedAt: null, archivedBy: null, createdBy: DEMO_MEMBERS[0].userId, createdAt: minutesAgo(60 * 24 * 14) },
    { id: 'item-demo-0005', name: 'Laundry detergent', description: '2kg front-load detergent tub.', category: 'Cleaning', location: 'Laundry basket', itemKind: 'consumable', quantity: 2, availableQuantity: 2, minimumStock: 1, trackStock: true, archivedAt: null, archivedBy: null, createdBy: DEMO_MEMBERS[3].userId, createdAt: minutesAgo(60 * 24 * 14) },
    { id: 'item-demo-0006', name: 'Toilet paper', description: '3-ply rolls, shared bathroom cabinet.', category: 'Bathroom', location: 'Bathroom cabinet', itemKind: 'consumable', quantity: 0, availableQuantity: 0, minimumStock: 4, trackStock: true, archivedAt: null, archivedBy: null, createdBy: DEMO_MEMBERS[1].userId, createdAt: minutesAgo(60 * 24 * 10) },
    { id: 'item-demo-0007', name: 'Extension cord', description: '5-meter surge-protected extension cord.', category: 'Electronics', location: 'Living room', itemKind: 'asset', quantity: 1, availableQuantity: 1, minimumStock: 0, trackStock: false, archivedAt: null, archivedBy: null, createdBy: DEMO_MEMBERS[2].userId, createdAt: minutesAgo(60 * 24 * 7) },
  ]

  const requests: DemoItemRequest[] = [
    { id: 'req-demo-0001', itemId: 'item-demo-0002', requestedBy: DEMO_MEMBERS[2].userId, quantity: 1, note: 'Cleaning my room this weekend.', status: 'borrowed', requestedAt: minutesAgo(60 * 30), resolvedAt: minutesAgo(60 * 26) },
    { id: 'req-demo-0002', itemId: 'item-demo-0004', requestedBy: DEMO_MEMBERS[3].userId, quantity: 1, note: 'We are out of dish soap for the weekend.', status: 'pending', requestedAt: minutesAgo(90), resolvedAt: null },
    { id: 'req-demo-0003', itemId: 'item-demo-0007', requestedBy: DEMO_MEMBERS[1].userId, quantity: 1, note: 'Setting up the projector.', status: 'rejected', requestedAt: minutesAgo(60 * 50), resolvedAt: minutesAgo(60 * 48) },
  ]

  const issues: DemoIssue[] = [
    {
      id: 'issue-demo-0001', title: 'Kitchen tap leaking', description: 'Slow drip from the cold tap; pooling under the sink.', category: 'Plumbing', priority: 'high', reportedBy: DEMO_MEMBERS[0].userId, assignedTo: DEMO_MEMBERS[1].userId, status: 'in_progress', createdAt: minutesAgo(60 * 20), resolvedAt: null,
      updates: [
        { id: 'upd-demo-0001', action: 'assigned', fromStatus: null, toStatus: null, note: 'Mei Ling will contact the landlord.', authorId: DEMO_MEMBERS[0].userId, createdAt: minutesAgo(60 * 18) },
        { id: 'upd-demo-0002', action: 'status_changed', fromStatus: 'open', toStatus: 'in_progress', note: 'Waiting for plumber visit Saturday.', authorId: DEMO_MEMBERS[1].userId, createdAt: minutesAgo(60 * 16) },
      ],
    },
    {
      id: 'issue-demo-0002', title: 'Wi-Fi drops every night', description: 'Router restarts needed around midnight daily.', category: 'Internet', priority: 'medium', reportedBy: DEMO_MEMBERS[3].userId, assignedTo: null, status: 'open', createdAt: minutesAgo(60 * 8), resolvedAt: null,
      updates: [],
    },
    {
      id: 'issue-demo-0003', title: 'Broken study chair', description: 'One of the common-area chairs has a cracked leg.', category: 'Furniture', priority: 'low', reportedBy: DEMO_MEMBERS[2].userId, assignedTo: DEMO_MEMBERS[3].userId, status: 'resolved', createdAt: minutesAgo(60 * 24 * 6), resolvedAt: minutesAgo(60 * 24 * 2),
      updates: [
        { id: 'upd-demo-0003', action: 'assigned', fromStatus: null, toStatus: null, note: 'Joel will tape and reinforce it.', authorId: DEMO_MEMBERS[0].userId, createdAt: minutesAgo(60 * 24 * 5) },
        { id: 'upd-demo-0004', action: 'resolved', fromStatus: 'in_progress', toStatus: 'resolved', note: 'Reinforced and stable now.', authorId: DEMO_MEMBERS[3].userId, createdAt: minutesAgo(60 * 24 * 2) },
      ],
    },
  ]

  const facilities: DemoFacility[] = [
    { id: 'fac-demo-0001', name: 'Washing machine', description: 'Front-load washer, 8kg capacity.', available: true, createdBy: DEMO_MEMBERS[0].userId, createdAt: minutesAgo(60 * 24 * 60) },
    { id: 'fac-demo-0002', name: 'Dryer', description: 'Heat-pump dryer for shared use.', available: true, createdBy: DEMO_MEMBERS[0].userId, createdAt: minutesAgo(60 * 24 * 60) },
    { id: 'fac-demo-0003', name: 'Parking space', description: 'Covered lot P2 for residents.', available: true, createdBy: DEMO_MEMBERS[1].userId, createdAt: minutesAgo(60 * 24 * 45) },
    { id: 'fac-demo-0004', name: 'Study room', description: 'Quiet room with desk and lamp.', available: true, createdBy: DEMO_MEMBERS[1].userId, createdAt: minutesAgo(60 * 24 * 45) },
    { id: 'fac-demo-0005', name: 'Shared entertainment area', description: 'TV and lounge corner.', available: false, createdBy: DEMO_MEMBERS[2].userId, createdAt: minutesAgo(60 * 24 * 30) },
  ]

  // Local-date helpers for readable seeds (today / tomorrow in local time).
  const dayOffset = (days: number) => {
    const d = new Date()
    d.setDate(d.getDate() + days)
    const mm = String(d.getMonth() + 1).padStart(2, '0')
    const dd = String(d.getDate()).padStart(2, '0')
    return `${d.getFullYear()}-${mm}-${dd}`
  }

  const facilityBookings: DemoFacilityBooking[] = [
    { id: 'bk-demo-0001', facilityId: 'fac-demo-0001', date: dayOffset(0), startHour: 20, bookedBy: DEMO_MEMBERS[1].userId, notes: 'Blankets and curtains', status: 'upcoming', cancelledBy: null, cancellationReason: null, createdAt: minutesAgo(60 * 24 * 2) },
    { id: 'bk-demo-0002', facilityId: 'fac-demo-0004', date: dayOffset(1), startHour: 14, bookedBy: DEMO_MEMBERS[3].userId, notes: 'Exam revision', status: 'upcoming', cancelledBy: null, cancellationReason: null, createdAt: minutesAgo(60 * 24) },
    { id: 'bk-demo-0003', facilityId: 'fac-demo-0001', date: dayOffset(-3), startHour: 10, bookedBy: DEMO_MEMBERS[0].userId, notes: '', status: 'completed', cancelledBy: null, cancellationReason: null, createdAt: minutesAgo(60 * 24 * 5) },
    { id: 'bk-demo-0004', facilityId: 'fac-demo-0003', date: dayOffset(2), startHour: 9, bookedBy: DEMO_MEMBERS[0].userId, notes: 'Guest visiting', status: 'cancelled', cancelledBy: DEMO_MEMBERS[0].userId, cancellationReason: 'Guest visit postponed', createdAt: minutesAgo(60 * 24 * 3) },
  ]

  const houseRules: DemoRule[] = [
    {
      id: 'rule-demo-0001', currentRevision: 1, archivedAt: null, archivedBy: null,
      acknowledgements: { [DEMO_MEMBERS[0].userId]: { revision: 1, acknowledgedAt: minutesAgo(60 * 30) }, [DEMO_MEMBERS[1].userId]: { revision: 1, acknowledgedAt: minutesAgo(60 * 28) } },
      createdBy: DEMO_MEMBERS[0].userId, createdAt: minutesAgo(60 * 24 * 40),
      revisions: [{ revision: 1, title: 'Quiet hours after 11pm', text: 'Keep noise to a minimum between 11pm and 8am on weekdays.', category: 'Noise and quiet hours', priority: 'important', effectiveDate: '2026-11-01', explanation: 'Everyone has exams or early classes at some point.', editedBy: DEMO_MEMBERS[0].userId, editedAt: minutesAgo(60 * 24 * 40) }],
    },
    {
      id: 'rule-demo-0002', currentRevision: 2, archivedAt: null, archivedBy: null,
      acknowledgements: { [DEMO_MEMBERS[0].userId]: { revision: 2, acknowledgedAt: minutesAgo(60 * 10) } },
      createdBy: DEMO_MEMBERS[0].userId, createdAt: minutesAgo(60 * 24 * 40),
      revisions: [
        { revision: 1, title: 'Wash dishes same day', text: 'Rinse and load your dishes within 2 hours of use.', category: 'Kitchen and food', priority: 'normal', effectiveDate: '2026-11-01', explanation: '', editedBy: DEMO_MEMBERS[0].userId, editedAt: minutesAgo(60 * 24 * 40) },
        { revision: 2, title: 'Wash dishes within 2 hours', text: 'Rinse and load your dishes within 2 hours of use. Deep-clean the sink weekly.', category: 'Kitchen and food', priority: 'normal', effectiveDate: '2026-12-01', explanation: 'Sink was grimy last month.', editedBy: DEMO_MEMBERS[1].userId, editedAt: minutesAgo(60 * 24 * 12) },
      ],
    },
    {
      id: 'rule-demo-0003', currentRevision: 1, archivedAt: minutesAgo(60 * 24 * 5), archivedBy: DEMO_MEMBERS[0].userId,
      acknowledgements: {},
      createdBy: DEMO_MEMBERS[1].userId, createdAt: minutesAgo(60 * 24 * 30),
      revisions: [{ revision: 1, title: 'Guests must be announced', text: 'Give at least 24 hours notice before overnight guests.', category: 'Guests and visitors', priority: 'important', effectiveDate: '2026-11-15', explanation: '', editedBy: DEMO_MEMBERS[1].userId, editedAt: minutesAgo(60 * 24 * 30) }],
    },
  ]

  const shoppingLists: DemoShoppingList[] = [
    {
      id: 'slist-demo-0001', name: 'Weekly groceries', createdBy: DEMO_MEMBERS[0].userId, createdAt: minutesAgo(60 * 24 * 3),
      items: [
        { id: 'sitem-demo-0001', name: 'Eggs', quantity: 2, unit: 'trays', estimatedPriceSen: 1250, category: 'Kitchen', notes: 'Grade A', addedBy: DEMO_MEMBERS[0].userId, claimedBy: DEMO_MEMBERS[1].userId, purchasedBy: null, purchasedAt: null, status: 'needed', createdAt: minutesAgo(60 * 24 * 3) },
        { id: 'sitem-demo-0002', name: 'Instant noodles', quantity: 5, unit: 'packs', estimatedPriceSen: 599, category: 'Kitchen', notes: '', addedBy: DEMO_MEMBERS[3].userId, claimedBy: null, purchasedBy: DEMO_MEMBERS[3].userId, purchasedAt: minutesAgo(60 * 20), status: 'purchased', createdAt: minutesAgo(60 * 24 * 3) },
        { id: 'sitem-demo-0003', name: 'Sponge', quantity: 3, unit: 'pieces', estimatedPriceSen: 150, category: 'Cleaning', notes: 'Out of stock everywhere last week', addedBy: DEMO_MEMBERS[1].userId, claimedBy: null, purchasedBy: null, purchasedAt: null, status: 'unavailable', createdAt: minutesAgo(60 * 24 * 2) },
        { id: 'sitem-demo-0004', name: 'Rice 5kg', quantity: 1, unit: 'bag', estimatedPriceSen: 3200, category: 'Kitchen', notes: 'Split cost evenly', addedBy: DEMO_MEMBERS[0].userId, claimedBy: null, purchasedBy: null, purchasedAt: null, status: 'needed', createdAt: minutesAgo(60 * 22) },
      ],
    },
    {
      id: 'slist-demo-0002', name: 'Cleaning supplies restock', createdBy: DEMO_MEMBERS[1].userId, createdAt: minutesAgo(60 * 24 * 1),
      items: [
        { id: 'sitem-demo-0005', name: 'Floor cleaner', quantity: 1, unit: 'bottle', estimatedPriceSen: 890, category: 'Cleaning', notes: '', addedBy: DEMO_MEMBERS[1].userId, claimedBy: DEMO_MEMBERS[1].userId, purchasedBy: null, purchasedAt: null, status: 'needed', createdAt: minutesAgo(60 * 24 * 1) },
      ],
    },
  ]

  const activity: DemoActivity[] = [
    { id: 'act-demo-0001', type: 'issue_reported', message: 'Kavitha R. (demo) reported "Broken study chair".', actorId: DEMO_MEMBERS[2].userId, refId: 'issue-demo-0003', createdAt: minutesAgo(60 * 24 * 6) },
    { id: 'act-demo-0002', type: 'issue_reported', message: 'Amir Danial (demo) reported "Kitchen tap leaking".', actorId: DEMO_MEMBERS[0].userId, refId: 'issue-demo-0001', createdAt: minutesAgo(60 * 20) },
    { id: 'act-demo-0003', type: 'issue_assigned', message: 'Issue "Kitchen tap leaking" assigned to Mei Ling (demo).', actorId: DEMO_MEMBERS[0].userId, refId: 'issue-demo-0001', createdAt: minutesAgo(60 * 18) },
    { id: 'act-demo-0004', type: 'request_submitted', message: 'Kavitha R. (demo) requested "Vacuum cleaner".', actorId: DEMO_MEMBERS[2].userId, refId: 'req-demo-0001', createdAt: minutesAgo(60 * 30) },
    { id: 'act-demo-0005', type: 'request_resolved', message: 'Request for "Vacuum cleaner" approved and borrowed.', actorId: DEMO_MEMBERS[0].userId, refId: 'req-demo-0001', createdAt: minutesAgo(60 * 26) },
    { id: 'act-demo-0006', type: 'request_submitted', message: 'Joel Tan (demo) requested "Dish soap".', actorId: DEMO_MEMBERS[3].userId, refId: 'req-demo-0002', createdAt: minutesAgo(90) },
    { id: 'act-demo-0007', type: 'member_departure_recovered', message: 'Kavitha R. (demo) is no longer an active member of this household (demo).', actorId: DEMO_MEMBERS[0].userId, refId: DEMO_MEMBERS[2].userId, createdAt: minutesAgo(30) },
    { id: 'act-demo-0008', type: 'shopping_list_created', message: 'Amir Danial (demo) created shopping list "Weekly groceries".', actorId: DEMO_MEMBERS[0].userId, refId: 'slist-demo-0001', createdAt: minutesAgo(60 * 24 * 3) },
    { id: 'act-demo-0009', type: 'shopping_item_added', message: 'Joel Tan (demo) added "Instant noodles" to "Weekly groceries".', actorId: DEMO_MEMBERS[3].userId, refId: 'sitem-demo-0002', createdAt: minutesAgo(60 * 24 * 3) },
    { id: 'act-demo-0010', type: 'shopping_item_purchased', message: 'Joel Tan (demo) purchased "Instant noodles" (5 packs).', actorId: DEMO_MEMBERS[3].userId, refId: 'sitem-demo-0002', createdAt: minutesAgo(60 * 20) },
    { id: 'act-demo-0011', type: 'shopping_item_claimed', message: 'Mei Ling (demo) claimed "Eggs" in "Weekly groceries".', actorId: DEMO_MEMBERS[1].userId, refId: 'sitem-demo-0001', createdAt: minutesAgo(60 * 18) },
    { id: 'act-demo-0012', type: 'booking_created', message: 'Joel Tan (demo) booked "Study room" for ' + dayOffset(1) + ' at 14:00.', actorId: DEMO_MEMBERS[3].userId, refId: 'bk-demo-0002', createdAt: minutesAgo(60 * 24) },
    { id: 'act-demo-0013', type: 'booking_cancelled', message: 'Amir Danial (demo) cancelled their booking of "Parking space" (reason: Guest visit postponed).', actorId: DEMO_MEMBERS[0].userId, refId: 'bk-demo-0004', createdAt: minutesAgo(60 * 22) },
    { id: 'act-demo-0014', type: 'rule_created', message: 'Amir Danial (demo) created rule "Quiet hours after 11pm".', actorId: DEMO_MEMBERS[0].userId, refId: 'rule-demo-0001', createdAt: minutesAgo(60 * 24 * 40) },
    { id: 'act-demo-0015', type: 'rule_updated', message: 'Mei Ling (demo) updated rule "Wash dishes same day" to revision 2.', actorId: DEMO_MEMBERS[1].userId, refId: 'rule-demo-0002', createdAt: minutesAgo(60 * 24 * 12) },
    { id: 'act-demo-0016', type: 'rule_acknowledged', message: 'Amir Danial (demo) acknowledged "Wash dishes same day" (revision 2).', actorId: DEMO_MEMBERS[0].userId, refId: 'rule-demo-0002', createdAt: minutesAgo(60 * 10) },
  ]

  return { items, requests, issues, activity, departedUserIds: [DEMO_MEMBERS[2].userId], shoppingLists, facilities, facilityBookings, houseRules }
}
