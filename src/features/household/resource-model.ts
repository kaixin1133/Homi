// Shared presentation model extracted from Developer 04. No fixture records.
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
export type DemoStockStatus = 'in_stock' | 'low' | 'out'
export const ITEM_KINDS = ['asset', 'consumable'] as const
export type DemoItemKind = (typeof ITEM_KINDS)[number]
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
