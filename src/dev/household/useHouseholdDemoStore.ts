import { useCallback, useMemo, useReducer } from 'react'
import {
  createInitialDemoState,
  DEMO_MEMBERS,
  demoId,
  demoMemberName,
  deriveStockStatus,
  isDemoMemberActive,
  type DemoActivity,
  type DemoCategory,
  type DemoIssue,
  type DemoIssueCategory,
  type DemoIssuePriority,
  type DemoIssueStatus,
  type DemoItem,
  type DemoItemKind,
  type DemoItemRequest,
  type DemoRequestStatus,
  type DemoShoppingItem,
  type DemoShoppingItemStatus,
  type DemoState,
  BOOKING_HOUR_END,
  BOOKING_HOUR_START,
  type DemoRuleCategory,
  type DemoRulePriority,
} from './demoData'

/**
 * Isolated demo adapter for the /dev/household preview. Local state only —
 * no Supabase calls, no persistence. The reducer actions mirror the shape of
 * the future production service layer so pages can switch data sources with
 * minimal change once the feature schema is approved.
 */

export interface AddItemInput {
  name: string
  description: string
  category: DemoCategory
  location: string
  itemKind: DemoItemKind
  /** Consumables: stock on hand. Assets: owned total. */
  quantity: number
  /** Assets only: currently borrowable units; defaults to `quantity`. */
  availableQuantity?: number
  /** Consumables only: low-stock alert threshold. */
  minimumStock: number
}

export type AdjustStockInput = { itemId: string; delta: number; reason: string }

export interface SubmitRequestInput {
  itemId: string
  quantity: number
  note: string
}

export interface ReportIssueInput {
  title: string
  description: string
  category: DemoIssueCategory
  priority: DemoIssuePriority
}

export interface UpdateIssueInput {
  issueId: string
  toStatus: DemoIssueStatus
  note: string
}

export interface AssignIssueInput {
  issueId: string
  assigneeId: string
}

type DemoAction =
  | { type: 'item_added'; input: AddItemInput; actorId: string }
  | { type: 'item_updated'; itemId: string; input: AddItemInput; actorId: string }
  | { type: 'item_archived'; itemId: string; actorId: string }
  | { type: 'stock_adjusted'; itemId: string; delta: number; reason: string; actorId: string }
  | { type: 'availability_corrected'; itemId: string; newQuantity: number; newAvailable: number; actorId: string }
  | { type: 'request_submitted'; input: SubmitRequestInput; actorId: string }
  | { type: 'request_status_set'; requestId: string; status: DemoRequestStatus; actorId: string }
  | { type: 'issue_reported'; input: ReportIssueInput; actorId: string }
  | { type: 'issue_assigned'; issueId: string; assigneeId: string; actorId: string }
  | { type: 'issue_status_set'; issueId: string; toStatus: DemoIssueStatus; note: string; actorId: string }
  | { type: 'member_departed'; userId: string; actorId: string }
  | { type: 'departed_records_recovered'; userId: string; actorId: string }
  | { type: 'shopping_list_created'; name: string; actorId: string }
  | { type: 'shopping_list_updated'; listId: string; name: string; actorId: string }
  | { type: 'shopping_list_removed'; listId: string; actorId: string }
  | { type: 'shopping_item_added'; listId: string; item: Omit<DemoShoppingItem, 'id' | 'createdAt' | 'claimedBy' | 'purchasedBy' | 'purchasedAt' | 'status' | 'addedBy'>; actorId: string }
  | { type: 'shopping_item_updated'; listId: string; itemId: string; patch: Partial<Pick<DemoShoppingItem, 'name' | 'quantity' | 'unit' | 'estimatedPriceSen' | 'category' | 'notes'>>; actorId: string }
  | { type: 'shopping_item_removed'; listId: string; itemId: string; actorId: string }
  | { type: 'shopping_item_status_set'; listId: string; itemId: string; status: DemoShoppingItemStatus; actorId: string }
  | { type: 'shopping_item_claim_toggled'; listId: string; itemId: string; actorId: string }
  | { type: 'facility_added'; name: string; description: string; actorId: string }
  | { type: 'facility_updated'; facilityId: string; name: string; description: string; actorId: string }
  | { type: 'facility_availability_set'; facilityId: string; available: boolean; actorId: string }
  | { type: 'booking_created'; facilityId: string; date: string; startHour: number; notes: string; actorId: string; excludeBookingId?: string }
  | { type: 'booking_updated'; bookingId: string; date: string; startHour: number; notes: string; actorId: string }
  | { type: 'booking_cancelled'; bookingId: string; reason: string; actorId: string; isAdmin?: boolean }
  | { type: 'rule_created'; input: { title: string; text: string; category: DemoRuleCategory; priority: DemoRulePriority; effectiveDate: string; explanation: string }; actorId: string }
  | { type: 'rule_updated'; ruleId: string; input: { title: string; text: string; category: DemoRuleCategory; priority: DemoRulePriority; effectiveDate: string; explanation: string }; actorId: string }
  | { type: 'rule_archived'; ruleId: string; actorId: string }
  | { type: 'rule_restored'; ruleId: string; actorId: string }
  | { type: 'rule_acknowledged'; ruleId: string; actorId: string }


/** State-aware member-activity check: active in the static list AND not recorded as departed in this state. */
function isActiveMember(state: DemoState, userId: string): boolean {
  return isDemoMemberActive(userId) && !state.departedUserIds.includes(userId)
}

function pushActivity(state: DemoState, entry: Omit<DemoActivity, 'id' | 'createdAt'>): DemoActivity[] {
  return [{ ...entry, id: demoId('act'), createdAt: new Date().toISOString() }, ...state.activity]
}

/** Exported for direct unit testing of the demo state transitions. */
export function reducer(state: DemoState, action: DemoAction): DemoState {
  switch (action.type) {
    case 'item_added': {
      const { input, actorId } = action
      const availableQuantity = input.itemKind === 'asset' ? (input.availableQuantity ?? input.quantity) : input.quantity
      const item: DemoItem = {
        id: demoId('item'),
        name: input.name,
        description: input.description,
        category: input.category,
        location: input.location,
        itemKind: input.itemKind,
        quantity: input.quantity,
        availableQuantity,
        minimumStock: input.itemKind === 'asset' ? 0 : input.minimumStock,
        trackStock: input.itemKind === 'consumable',
        archivedAt: null,
        archivedBy: null,
        createdBy: actorId,
        createdAt: new Date().toISOString(),
      }
      return { ...state, items: [...state.items, item], activity: pushActivity(state, { type: 'item_created', message: `${demoMemberName(actorId)} added ${input.itemKind} "${item.name}".`, actorId, refId: item.id }) }
    }
    case 'item_updated': {
      const { itemId, input, actorId } = action
      const previous = state.items.find((item) => item.id === itemId)
      // r5: archived items are immutable (ITEM_ARCHIVED).
      if (!previous || previous.archivedAt) return state
      const availableQuantity = input.itemKind === 'asset' ? Math.min(previous.availableQuantity, input.quantity) : input.quantity
      const items = state.items.map((item) => (item.id === itemId ? { ...item, ...input, quantity: input.quantity, availableQuantity, minimumStock: input.itemKind === 'asset' ? 0 : input.minimumStock } : item))
      return { ...state, items, activity: pushActivity(state, { type: 'item_updated', message: `${demoMemberName(actorId)} updated "${input.name}".`, actorId, refId: itemId }) }
    }
    case 'item_archived': {
      const { itemId, actorId } = action
      const previous = state.items.find((item) => item.id === itemId)
      // Guards (r5 §11 RPC 4): already-archived items cannot re-archive, and
      // pending requests or outstanding loans would be stranded by archiving.
      if (!previous || previous.archivedAt) return state
      if (state.requests.some((request) => request.itemId === itemId && request.status === 'pending')) return state
      if (state.requests.some((request) => request.itemId === itemId && request.status === 'borrowed')) return state
      const items = state.items.map((item) => (item.id === itemId ? { ...item, archivedAt: new Date().toISOString(), archivedBy: actorId } : item))
      return { ...state, items, activity: pushActivity(state, { type: 'item_archived', message: `${demoMemberName(actorId)} archived "${previous.name}".`, actorId, refId: itemId }) }
    }
    case 'stock_adjusted': {
      const { itemId, delta, reason, actorId } = action
      const previous = state.items.find((item) => item.id === itemId)
      // Consumables only, never archived (ITEM_ARCHIVED).
      if (!previous || previous.itemKind !== 'consumable' || previous.archivedAt) return state
      const quantity = Math.max(0, previous.quantity + delta)
      const items = state.items.map((item) => (item.id === itemId ? { ...item, quantity, availableQuantity: quantity } : item))
      const label = delta > 0 ? `restocked +${delta}` : `used ${Math.abs(delta)}`
      return { ...state, items, activity: pushActivity(state, { type: 'stock_changed', message: `${demoMemberName(actorId)} ${label} on "${previous.name}"${reason ? ` — ${reason}` : ''}.`, actorId, refId: itemId }) }
    }
    case 'availability_corrected': {
      const { itemId, newQuantity, newAvailable, actorId } = action
      const previous = state.items.find((item) => item.id === itemId)
      if (!previous || previous.itemKind !== 'asset') return state
      // r5 §12.3: borrowed units are preserved; both values move atomically.
      const borrowedUnits = previous.quantity - previous.availableQuantity
      if (newQuantity < borrowedUnits || newAvailable < 0 || newAvailable > newQuantity) return state
      const items = state.items.map((item) => (item.id === itemId ? { ...item, quantity: newQuantity, availableQuantity: newAvailable } : item))
      return { ...state, items, activity: pushActivity(state, { type: 'item_updated', message: `${demoMemberName(actorId)} corrected "${previous.name}" quantity to ${newQuantity} (${newAvailable} available).`, actorId, refId: itemId }) }
    }
    case 'request_submitted': {
      const { input, actorId } = action
      // r5 §8.5: departed members cannot submit new requests (member-only action).
      if (!isActiveMember(state, actorId)) return state
      const item = state.items.find((entry) => entry.id === input.itemId)
      // Archived items cannot receive requests (ITEM_ARCHIVED).
      if (!item || item.archivedAt || input.quantity < 1) return state
      const availability = item.itemKind === 'consumable' ? item.quantity : item.availableQuantity
      if (input.quantity > availability) return state
      const request: DemoItemRequest = { id: demoId('req'), itemId: item.id, requestedBy: actorId, quantity: input.quantity, note: input.note, status: 'pending', requestedAt: new Date().toISOString(), resolvedAt: null }
      return { ...state, requests: [request, ...state.requests], activity: pushActivity(state, { type: 'request_submitted', message: `${demoMemberName(actorId)} requested ${input.quantity} × "${item.name}".`, actorId, refId: request.id }) }
    }
    /**
     * Split lifecycles (r5): consumables `pending → approved → fulfilled`
     * (stock deducted once at fulfilment); assets `pending → approved →
     * borrowed → returned` (availability moved at borrow, restored at return).
     * Approval NEVER changes quantities. Cross-kind or out-of-order
     * transitions leave state untouched. Owned `quantity` never changes
     * through requests.
     */
    case 'request_status_set': {
      const { requestId, status, actorId } = action
      const previous = state.requests.find((request) => request.id === requestId)
      if (!previous) return state
      const item = state.items.find((entry) => entry.id === previous.itemId)
      if (!item) return state
      const transition = `${previous.status}->${status}` as const
      const now = new Date().toISOString()
      const qty = previous.quantity

      if (transition === 'pending->approved') {
        // Approval reserves nothing for either kind.
        const requests = state.requests.map((request) => (request.id === requestId ? { ...request, status: 'approved' as const, resolvedAt: now } : request))
        return { ...state, requests, activity: pushActivity(state, { type: 'request_resolved', message: `Request for ${qty} × "${item.name}" approved.`, actorId, refId: requestId }) }
      }
      if (transition === 'approved->fulfilled') {
        // Consumables only: deduct stock exactly once, floored by revalidation.
        if (item.itemKind !== 'consumable') return state
        if (item.quantity < qty) return state // raced shortage — approval reserved nothing
        const items = state.items.map((entry) => (entry.id === item.id ? { ...entry, quantity: entry.quantity - qty, availableQuantity: entry.availableQuantity - qty } : entry))
        const requests = state.requests.map((request) => (request.id === requestId ? { ...request, status: 'fulfilled' as const, resolvedAt: now } : request))
        return { ...state, items, requests, activity: pushActivity(state, { type: 'request_fulfilled', message: `Request for ${qty} × "${item.name}" fulfilled — stock reduced by ${qty}.`, actorId, refId: requestId }) }
      }
      if (transition === 'approved->borrowed') {
        // Assets only: availability −qty exactly once; owned quantity untouched.
        if (item.itemKind !== 'asset') return state
        if (item.availableQuantity < qty) return state // raced shortage
        const items = state.items.map((entry) => (entry.id === item.id ? { ...entry, availableQuantity: entry.availableQuantity - qty } : entry))
        const requests = state.requests.map((request) => (request.id === requestId ? { ...request, status: 'borrowed' as const } : request))
        return { ...state, items, requests, activity: pushActivity(state, { type: 'request_resolved', message: `${qty} × "${item.name}" borrowed — ${item.availableQuantity - qty} now available.`, actorId, refId: requestId }) }
      }
      if (transition === 'borrowed->returned') {
        // Assets only: availability +qty exactly once; duplicate attempts never re-enter.
        if (item.itemKind !== 'asset') return state
        const items = state.items.map((entry) => (entry.id === item.id ? { ...entry, availableQuantity: Math.min(entry.availableQuantity + qty, entry.quantity) } : entry))
        const requests = state.requests.map((request) => (request.id === requestId ? { ...request, status: 'returned' as const, resolvedAt: now } : request))
        return { ...state, items, requests, activity: pushActivity(state, { type: 'request_returned', message: `${qty} × "${item.name}" returned — ${Math.min(item.availableQuantity + qty, item.quantity)} now available.`, actorId, refId: requestId }) }
      }
      if (transition === 'pending->rejected') {
        // Distinct request_rejected event (H-04.8 gap 2).
        const requests = state.requests.map((request) => (request.id === requestId ? { ...request, status: 'rejected' as const, resolvedAt: now } : request))
        return { ...state, requests, activity: pushActivity(state, { type: 'request_rejected', message: `Request for ${qty} × "${item.name}" rejected.`, actorId, refId: requestId }) }
      }
      if (transition === 'pending->cancelled') {
        // Cancel-own-request (H-04.8 gap 5): requester only, pending only.
        if (previous.requestedBy !== actorId) return state
        const requests = state.requests.map((request) => (request.id === requestId ? { ...request, status: 'cancelled' as const, resolvedAt: now } : request))
        return { ...state, requests, activity: pushActivity(state, { type: 'request_resolved', message: `${demoMemberName(actorId)} cancelled their request for ${qty} × "${item.name}".`, actorId, refId: requestId }) }
      }
      // Any other transition (fulfil an asset, borrow a consumable, double
      // fulfil/return, reject after approval, ...) is invalid: no state change.
      return state
    }
    case 'issue_reported': {
      const { input, actorId } = action
      const issue: DemoIssue = { id: demoId('issue'), title: input.title, description: input.description, category: input.category, priority: input.priority, reportedBy: actorId, assignedTo: null, status: 'open', createdAt: new Date().toISOString(), resolvedAt: null, updates: [] }
      return { ...state, issues: [issue, ...state.issues], activity: pushActivity(state, { type: 'issue_reported', message: `${demoMemberName(actorId)} reported "${issue.title}".`, actorId, refId: issue.id }) }
    }
    case 'issue_assigned': {
      const { issueId, assigneeId, actorId } = action
      const previous = state.issues.find((issue) => issue.id === issueId)
      // Empty selection / unknown member are refused (H-04.8 gap 1); the
      // assignee must be an active household member (r5 §11 RPC 14).
      if (!previous || previous.status === 'closed') return state
      if (!assigneeId || !isActiveMember(state, assigneeId)) return state
      const issues = state.issues.map((issue) => (issue.id === issueId ? { ...issue, assignedTo: assigneeId } : issue))
      const updates = [...previous.updates, { id: demoId('upd'), action: 'assigned' as const, fromStatus: null, toStatus: null, note: '', authorId: actorId, createdAt: new Date().toISOString() }]
      return { ...state, issues: issues.map((issue) => (issue.id === issueId ? { ...issue, updates } : issue)), activity: pushActivity(state, { type: 'issue_assigned', message: `Issue "${previous.title}" assigned to ${demoMemberName(assigneeId)}.`, actorId, refId: issueId }) }
    }
    case 'issue_status_set': {
      const { issueId, toStatus, note, actorId } = action
      const previous = state.issues.find((issue) => issue.id === issueId)
      if (!previous || previous.status === toStatus) return state
      // r5 §12.2 transition map: closed is terminal; reopen is resolved → in_progress.
      const allowed: Record<DemoIssueStatus, DemoIssueStatus[]> = {
        open: ['in_progress', 'resolved'],
        in_progress: ['resolved'],
        resolved: ['in_progress', 'closed'],
        closed: [],
      }
      if (!allowed[previous.status].includes(toStatus)) return state
      // Resolving requires a resolution note (H-04.8 gap 3).
      if (toStatus === 'resolved' && !note.trim()) return state
      const resolvedAt = toStatus === 'resolved' || toStatus === 'closed' ? new Date().toISOString() : null
      const updateAction = toStatus === 'resolved' ? 'resolved' as const : toStatus === 'closed' ? 'closed' as const : previous.status === 'resolved' ? 'reopened' as const : 'status_changed' as const
      const issues = state.issues.map((issue) => (issue.id === issueId ? { ...issue, status: toStatus, resolvedAt: resolvedAt ?? issue.resolvedAt } : issue))
      const updates = [...previous.updates, { id: demoId('upd'), action: updateAction, fromStatus: previous.status, toStatus, note, authorId: actorId, createdAt: new Date().toISOString() }]
      return { ...state, issues: issues.map((issue) => (issue.id === issueId ? { ...issue, updates } : issue)), activity: pushActivity(state, { type: 'issue_status_changed', message: `Issue "${previous.title}" is now ${toStatus.replace('_', ' ')}.`, actorId, refId: issueId }) }
    }
    /**
     * r5 §8.5 — departure of a member (demo stand-in for membership removal).
     * Their history and attribution are preserved; only their member rights
     * end. Any outstanding pending/approved/borrowed requests stay as they
     * are until an admin performs an explicit recovery (below).
     */
    case 'member_departed': {
      const { userId, actorId } = action
      const member = DEMO_MEMBERS.find((entry) => entry.userId === userId)
      // No mutation of the module-level member list — departed state lives in
      // DemoState so the reducer stays pure and tests stay independent.
      if (!member || !member.active || !isActiveMember(state, userId) || member.userId === actorId) return state
      return { ...state, departedUserIds: [...state.departedUserIds, userId], activity: pushActivity(state, { type: 'member_departure_recovered', message: `${demoMemberName(userId)} is no longer an active member of this household (demo).`, actorId, refId: userId }) }
    }
    /**
     * r5 §8.5 — departed-member recovery (owner/admin only in the UI layer;
     * the reducer validates the target is departed). Per Developer 01's
     * decisions: pending AND approved requests → rejected (approval reserved
     * nothing, so no quantity involvement); borrowed ASSET requests →
     * explicitly recovered (availability restored exactly once); the request
     * row keeps `borrowed` attribution fields untouched and its status moves
     * to `returned` ONLY via this labelled recovery action — never silently.
     * Every recovered record writes one annotated activity row; repeating the
     * recovery finds nothing left to recover and changes nothing (idempotent).
     */
    case 'departed_records_recovered': {
      const { userId, actorId } = action
      if (!isActiveMember(state, actorId)) return state
      const member = DEMO_MEMBERS.find((entry) => entry.userId === userId)
      if (!member || isActiveMember(state, userId)) return state // MEMBER_STILL_ACTIVE
      const outstanding = state.requests.filter((request) => request.requestedBy === userId && ['pending', 'approved', 'borrowed'].includes(request.status))
      if (outstanding.length === 0) return state // NOTHING_TO_RECOVER
      let items = state.items
      let requests = state.requests
      const recovered: string[] = []
      for (const request of outstanding) {
        const item = items.find((entry) => entry.id === request.itemId)
        if (!item) continue
        if (request.status === 'borrowed') {
          // Asset loan recovery: restore availability exactly once (clamped to owned total).
          if (item.itemKind !== 'asset') continue
          items = items.map((entry) => (entry.id === item.id ? { ...entry, availableQuantity: Math.min(entry.availableQuantity + request.quantity, entry.quantity) } : entry))
          requests = requests.map((entry) => (entry.id === request.id ? { ...entry, status: 'returned' as const, resolvedAt: new Date().toISOString() } : entry))
          recovered.push(`borrowed ${request.quantity} × "${item.name}" returned`)
        } else {
          // Pending or approved: administratively closed; no quantity involvement.
          requests = requests.map((entry) => (entry.id === request.id ? { ...entry, status: 'rejected' as const, resolvedAt: new Date().toISOString() } : entry))
          recovered.push(`${request.status} request for "${item.name}" closed`)
        }
      }
      if (recovered.length === 0) return state
      return { ...state, items, requests, activity: pushActivity(state, { type: 'member_departure_recovered', message: `${demoMemberName(actorId)} recovered ${demoMemberName(userId)}'s outstanding records: ${recovered.join('; ')}.`, actorId, refId: userId }) }
    }
    case 'shopping_list_created': {
      const { name, actorId } = action
      const trimmed = name.trim()
      if (!trimmed) return state
      const list = { id: demoId('slist'), name: trimmed, createdBy: actorId, createdAt: new Date().toISOString(), items: [] }
      return { ...state, shoppingLists: [...state.shoppingLists, list], activity: pushActivity(state, { type: 'shopping_list_created', message: `${demoMemberName(actorId)} created shopping list "${trimmed}".`, actorId, refId: list.id }) }
    }
    case 'shopping_list_updated': {
      const { listId, name, actorId } = action
      const trimmed = name.trim()
      const previous = state.shoppingLists.find((entry) => entry.id === listId)
      if (!previous || !trimmed || trimmed === previous.name) return state
      const shoppingLists = state.shoppingLists.map((entry) => (entry.id === listId ? { ...entry, name: trimmed } : entry))
      return { ...state, shoppingLists, activity: pushActivity(state, { type: 'shopping_list_updated', message: `${demoMemberName(actorId)} renamed shopping list "${previous.name}" to "${trimmed}".`, actorId, refId: listId }) }
    }
    case 'shopping_list_removed': {
      const { listId, actorId } = action
      const previous = state.shoppingLists.find((entry) => entry.id === listId)
      if (!previous) return state
      return { ...state, shoppingLists: state.shoppingLists.filter((entry) => entry.id !== listId), activity: pushActivity(state, { type: 'shopping_list_removed', message: `${demoMemberName(actorId)} removed shopping list "${previous.name}" (with ${previous.items.length} item${previous.items.length === 1 ? '' : 's'}).`, actorId, refId: listId }) }
    }
    case 'shopping_item_added': {
      const { listId, item, actorId } = action
      // H-09: departed members cannot perform member actions (consistent with requests/rules).
      if (!isActiveMember(state, actorId)) return state
      const list = state.shoppingLists.find((entry) => entry.id === listId)
      if (!list || !item.name.trim() || item.quantity < 1) return state
      const newItem: DemoShoppingItem = { ...item, addedBy: actorId, name: item.name.trim(), id: demoId('sitem'), createdAt: new Date().toISOString(), claimedBy: null, purchasedBy: null, purchasedAt: null, status: 'needed' }
      const shoppingLists = state.shoppingLists.map((entry) => (entry.id === listId ? { ...entry, items: [...entry.items, newItem] } : entry))
      return { ...state, shoppingLists, activity: pushActivity(state, { type: 'shopping_item_added', message: `${demoMemberName(actorId)} added "${newItem.name}" (${newItem.quantity} ${newItem.unit}) to "${list.name}".`, actorId, refId: newItem.id }) }
    }
    case 'shopping_item_updated': {
      const { listId, itemId, patch, actorId } = action
      const list = state.shoppingLists.find((entry) => entry.id === listId)
      const previous = list?.items.find((entry) => entry.id === itemId)
      if (!list || !previous) return state
      const cleaned = { ...patch }
      if (cleaned.name !== undefined && !cleaned.name.trim()) return state
      if (cleaned.quantity !== undefined && cleaned.quantity < 1) return state
      const shoppingLists = state.shoppingLists.map((entry) => (entry.id === listId ? { ...entry, items: entry.items.map((item) => (item.id === itemId ? { ...item, ...cleaned, ...(cleaned.name !== undefined ? { name: cleaned.name.trim() } : {}) } : item)) } : entry))
      return { ...state, shoppingLists, activity: pushActivity(state, { type: 'shopping_item_updated', message: `${demoMemberName(actorId)} updated "${previous.name}" in "${list.name}".`, actorId, refId: itemId }) }
    }
    case 'shopping_item_removed': {
      const { listId, itemId, actorId } = action
      const list = state.shoppingLists.find((entry) => entry.id === listId)
      const previous = list?.items.find((entry) => entry.id === itemId)
      if (!list || !previous) return state
      const shoppingLists = state.shoppingLists.map((entry) => (entry.id === listId ? { ...entry, items: entry.items.filter((item) => item.id !== itemId) } : entry))
      return { ...state, shoppingLists, activity: pushActivity(state, { type: 'shopping_item_removed', message: `${demoMemberName(actorId)} removed "${previous.name}" from "${list.name}".`, actorId, refId: itemId }) }
    }
    case 'shopping_item_status_set': {
      const { listId, itemId, status, actorId } = action
      const list = state.shoppingLists.find((entry) => entry.id === listId)
      const previous = list?.items.find((entry) => entry.id === itemId)
      if (!list || !previous || previous.status === status) return state
      // Purchasing attributes the buyer and timestamp; un-purchasing clears them. Claim is released on purchase.
      const shoppingLists = state.shoppingLists.map((entry) => (entry.id === listId ? {
        ...entry,
        items: entry.items.map((item) => (item.id === itemId ? {
          ...item,
          status,
          claimedBy: status === 'purchased' ? null : item.claimedBy,
          purchasedBy: status === 'purchased' ? actorId : null,
          purchasedAt: status === 'purchased' ? new Date().toISOString() : null,
        } : item)),
      } : entry))
      const message = status === 'purchased'
        ? `${demoMemberName(actorId)} purchased "${previous.name}" (${previous.quantity} ${previous.unit}).`
        : `"${previous.name}" in "${list.name}" marked ${status}.`
      return { ...state, shoppingLists, activity: pushActivity(state, { type: 'shopping_item_status_changed', message, actorId, refId: itemId }) }
    }
    case 'shopping_item_claim_toggled': {
      const { listId, itemId, actorId } = action
      const list = state.shoppingLists.find((entry) => entry.id === listId)
      const previous = list?.items.find((entry) => entry.id === itemId)
      if (!list || !previous || previous.status !== 'needed') return state
      if (previous.claimedBy && previous.claimedBy !== actorId) return state // someone else holds the claim
      const claiming = previous.claimedBy === null
      const shoppingLists = state.shoppingLists.map((entry) => (entry.id === listId ? { ...entry, items: entry.items.map((item) => (item.id === itemId ? { ...item, claimedBy: claiming ? actorId : null } : item)) } : entry))
      const message = claiming
        ? `${demoMemberName(actorId)} claimed "${previous.name}" in "${list.name}".`
        : `${demoMemberName(actorId)} released their claim on "${previous.name}".`
      return { ...state, shoppingLists, activity: pushActivity(state, { type: claiming ? 'shopping_item_claimed' : 'shopping_item_released', message, actorId, refId: itemId }) }
    }
    case 'facility_added': {
      const { name, description, actorId } = action
      const trimmed = name.trim()
      if (!trimmed || !isActiveMember(state, actorId)) return state
      const facility = { id: demoId('fac'), name: trimmed, description: description.trim(), available: true, createdBy: actorId, createdAt: new Date().toISOString() }
      return { ...state, facilities: [...state.facilities, facility], activity: pushActivity(state, { type: 'facility_added', message: `${demoMemberName(actorId)} added facility "${facility.name}".`, actorId, refId: facility.id }) }
    }
    case 'facility_updated': {
      const { facilityId, name, description, actorId } = action
      const previous = state.facilities.find((entry) => entry.id === facilityId)
      const trimmed = name.trim()
      if (!previous || !trimmed) return state
      if (trimmed === previous.name && description.trim() === previous.description) return state
      const facilities = state.facilities.map((entry) => (entry.id === facilityId ? { ...entry, name: trimmed, description: description.trim() } : entry))
      return { ...state, facilities, activity: pushActivity(state, { type: 'facility_updated', message: `${demoMemberName(actorId)} updated facility "${previous.name}" (now "${trimmed}").`, actorId, refId: facilityId }) }
    }
    case 'facility_availability_set': {
      const { facilityId, available, actorId } = action
      const previous = state.facilities.find((entry) => entry.id === facilityId)
      if (!previous || previous.available === available) return state
      const facilities = state.facilities.map((entry) => (entry.id === facilityId ? { ...entry, available } : entry))
      const label = available ? 'available again' : 'unavailable for maintenance'
      return { ...state, facilities, activity: pushActivity(state, { type: 'facility_availability_changed', message: `Facility "${previous.name}" is now ${label} (set by ${demoMemberName(actorId)}).`, actorId, refId: facilityId }) }
    }
    case 'booking_created': {
      const { facilityId, date, startHour, notes, actorId, excludeBookingId } = action
      const facility = state.facilities.find((entry) => entry.id === facilityId)
      if (!facility || !isActiveMember(state, actorId)) return state
      if (!facility.available) return state // FACILITY_UNAVAILABLE
      if (startHour < BOOKING_HOUR_START || startHour >= BOOKING_HOUR_END) return state // out of slot range
      const today = new Date()
      const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
      if (date < todayStr) return state // no bookings in the past
      // Overlap prevention: same facility + date + hour, ignoring cancelled bookings and the record being edited.
      const conflict = state.facilityBookings.some((booking) => booking.facilityId === facilityId && booking.date === date && booking.startHour === startHour && booking.status !== 'cancelled' && booking.id !== excludeBookingId)
      if (conflict) return state // BOOKING_SLOT_TAKEN
      const booking = { id: demoId('bk'), facilityId, date, startHour, bookedBy: actorId, notes: notes.trim(), status: 'upcoming' as const, cancelledBy: null, cancellationReason: null, createdAt: new Date().toISOString() }
      return { ...state, facilityBookings: [...state.facilityBookings, booking], activity: pushActivity(state, { type: 'booking_created', message: `${demoMemberName(actorId)} booked "${facility.name}" for ${date} at ${String(startHour).padStart(2, '0')}:00.`, actorId, refId: booking.id }) }
    }
    case 'booking_updated': {
      const { bookingId, date, startHour, notes, actorId } = action
      const previous = state.facilityBookings.find((entry) => entry.id === bookingId)
      if (!previous || previous.status !== 'upcoming' || previous.bookedBy !== actorId) return state
      const facility = state.facilities.find((entry) => entry.id === previous.facilityId)
      if (!facility || !facility.available) return state
      if (startHour < BOOKING_HOUR_START || startHour >= BOOKING_HOUR_END) return state
      const today = new Date()
      const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
      if (date < todayStr) return state
      const conflict = state.facilityBookings.some((booking) => booking.facilityId === previous.facilityId && booking.date === date && booking.startHour === startHour && booking.status !== 'cancelled' && booking.id !== bookingId)
      if (conflict) return state
      const facilityBookings = state.facilityBookings.map((entry) => (entry.id === bookingId ? { ...entry, date, startHour, notes: notes.trim() } : entry))
      return { ...state, facilityBookings, activity: pushActivity(state, { type: 'booking_updated', message: `${demoMemberName(actorId)} rescheduled "${facility.name}" to ${date} at ${String(startHour).padStart(2, '0')}:00.`, actorId, refId: bookingId }) }
    }
    case 'booking_cancelled': {
      const { bookingId, reason, actorId, isAdmin } = action
      const previous = state.facilityBookings.find((entry) => entry.id === bookingId)
      if (!previous || previous.status !== 'upcoming') return state
      const facility = state.facilities.find((entry) => entry.id === previous.facilityId)
      // Member cancels own booking; admin may cancel any upcoming booking with a reason.
      if (previous.bookedBy !== actorId && !isAdmin) return state
      if (isAdmin && previous.bookedBy === actorId && !reason.trim()) return state
      if (isAdmin && previous.bookedBy !== actorId && !reason.trim()) return state
      const facilityBookings = state.facilityBookings.map((entry) => (entry.id === bookingId ? { ...entry, status: 'cancelled' as const, cancelledBy: actorId, cancellationReason: reason.trim() || null } : entry))
      const label = isAdmin && previous.bookedBy !== actorId ? 'cancelled by admin' : 'cancelled'
      const suffix = reason.trim() ? ` (reason: ${reason.trim()})` : ''
      return { ...state, facilityBookings, activity: pushActivity(state, { type: isAdmin && previous.bookedBy !== actorId ? 'booking_admin_cancelled' : 'booking_cancelled', message: `${demoMemberName(actorId)} ${label} "${facility?.name ?? 'facility'}" on ${previous.date} at ${String(previous.startHour).padStart(2, '0')}:00${suffix}.`, actorId, refId: bookingId }) }
    }
    case 'rule_created': {
      const { input, actorId } = action
      if (!isActiveMember(state, actorId)) return state
      if (!input.title.trim() || !input.text.trim()) return state
      const revision = { revision: 1, title: input.title.trim(), text: input.text.trim(), category: input.category, priority: input.priority, effectiveDate: input.effectiveDate, explanation: input.explanation.trim(), editedBy: actorId, editedAt: new Date().toISOString() }
      const rule = { id: demoId('rule'), currentRevision: 1, revisions: [revision], archivedAt: null, archivedBy: null, acknowledgements: {}, createdBy: actorId, createdAt: new Date().toISOString() }
      return { ...state, houseRules: [...state.houseRules, rule], activity: pushActivity(state, { type: 'rule_created', message: `${demoMemberName(actorId)} created rule "${revision.title}" (${input.category}).`, actorId, refId: rule.id }) }
    }
    case 'rule_updated': {
      const { ruleId, input, actorId } = action
      if (!isActiveMember(state, actorId)) return state
      const previous = state.houseRules.find((entry) => entry.id === ruleId)
      if (!previous || previous.archivedAt) return state // archived rules cannot be edited
      if (!input.title.trim() || !input.text.trim()) return state
      const latest = previous.revisions[previous.revisions.length - 1]
      const changed = latest.title !== input.title.trim() || latest.text !== input.text.trim() || latest.category !== input.category || latest.priority !== input.priority || latest.effectiveDate !== input.effectiveDate
      if (!changed) return state
      const revision = { revision: previous.currentRevision + 1, title: input.title.trim(), text: input.text.trim(), category: input.category, priority: input.priority, effectiveDate: input.effectiveDate, explanation: input.explanation.trim(), editedBy: actorId, editedAt: new Date().toISOString() }
      const houseRules = state.houseRules.map((entry) => (entry.id === ruleId ? { ...entry, currentRevision: revision.revision, revisions: [...entry.revisions, revision] } : entry))
      return { ...state, houseRules, activity: pushActivity(state, { type: 'rule_updated', message: `${demoMemberName(actorId)} updated rule "${revision.title}" to revision ${revision.revision} — re-acknowledgement required.`, actorId, refId: ruleId }) }
    }
    case 'rule_archived': {
      const { ruleId, actorId } = action
      if (!isActiveMember(state, actorId)) return state
      const previous = state.houseRules.find((entry) => entry.id === ruleId)
      if (!previous || previous.archivedAt) return state
      const houseRules = state.houseRules.map((entry) => (entry.id === ruleId ? { ...entry, archivedAt: new Date().toISOString(), archivedBy: actorId } : entry))
      return { ...state, houseRules, activity: pushActivity(state, { type: 'rule_archived', message: `${demoMemberName(actorId)} archived rule "${previous.revisions[previous.revisions.length - 1].title}" (history preserved).`, actorId, refId: ruleId }) }
    }
    case 'rule_restored': {
      const { ruleId, actorId } = action
      if (!isActiveMember(state, actorId)) return state
      const previous = state.houseRules.find((entry) => entry.id === ruleId)
      if (!previous || !previous.archivedAt) return state
      const houseRules = state.houseRules.map((entry) => (entry.id === ruleId ? { ...entry, archivedAt: null, archivedBy: null } : entry))
      return { ...state, houseRules, activity: pushActivity(state, { type: 'rule_restored', message: `${demoMemberName(actorId)} restored rule "${previous.revisions[previous.revisions.length - 1].title}".`, actorId, refId: ruleId }) }
    }
    case 'rule_acknowledged': {
      const { ruleId, actorId } = action
      if (!isActiveMember(state, actorId)) return state
      const previous = state.houseRules.find((entry) => entry.id === ruleId)
      if (!previous || previous.archivedAt) return state // archived rules cannot receive acknowledgements
      const existing = previous.acknowledgements[actorId]
      // Duplicate acknowledgement for the same revision is a no-op (idempotent).
      if (existing && existing.revision === previous.currentRevision) return state
      const houseRules = state.houseRules.map((entry) => (entry.id === ruleId ? { ...entry, acknowledgements: { ...entry.acknowledgements, [actorId]: { revision: entry.currentRevision, acknowledgedAt: new Date().toISOString() } } } : entry))
      return { ...state, houseRules, activity: pushActivity(state, { type: 'rule_acknowledged', message: `${demoMemberName(actorId)} acknowledged "${previous.revisions[previous.revisions.length - 1].title}" (revision ${previous.currentRevision}).`, actorId, refId: ruleId }) }
    }
    default:
      return state
  }
}

export interface DemoSummary {
  totalItems: number
  totalSupplies: number
  pendingRequests: number
  openIssues: number
  lowStockCount: number
  outOfStockCount: number
}

export function useHouseholdDemoStore(currentUserId: string) {
  const [state, dispatch] = useReducer(reducer, undefined, createInitialDemoState)

  const addItem = useCallback((input: AddItemInput) => dispatch({ type: 'item_added', input, actorId: currentUserId }), [currentUserId])
  const updateItem = useCallback((itemId: string, input: AddItemInput) => dispatch({ type: 'item_updated', itemId, input, actorId: currentUserId }), [currentUserId])
  const archiveItem = useCallback((itemId: string) => dispatch({ type: 'item_archived', itemId, actorId: currentUserId }), [currentUserId])
  const adjustStock = useCallback((input: AdjustStockInput) => dispatch({ type: 'stock_adjusted', itemId: input.itemId, delta: input.delta, reason: input.reason, actorId: currentUserId }), [currentUserId])
  const submitRequest = useCallback((input: SubmitRequestInput) => dispatch({ type: 'request_submitted', input, actorId: currentUserId }), [currentUserId])
  const setRequestStatus = useCallback((requestId: string, status: DemoRequestStatus) => dispatch({ type: 'request_status_set', requestId, status, actorId: currentUserId }), [currentUserId])
  const reportIssue = useCallback((input: ReportIssueInput) => dispatch({ type: 'issue_reported', input, actorId: currentUserId }), [currentUserId])
  const assignIssue = useCallback((issueId: string, assigneeId: string) => dispatch({ type: 'issue_assigned', issueId, assigneeId, actorId: currentUserId }), [currentUserId])
  const setIssueStatus = useCallback((issueId: string, toStatus: DemoIssueStatus, note: string) => dispatch({ type: 'issue_status_set', issueId, toStatus, note, actorId: currentUserId }), [currentUserId])
  const departMember = useCallback((userId: string) => dispatch({ type: 'member_departed', userId, actorId: currentUserId }), [currentUserId])
  const recoverDepartedRecords = useCallback((userId: string) => dispatch({ type: 'departed_records_recovered', userId, actorId: currentUserId }), [currentUserId])
  const createShoppingList = useCallback((name: string) => dispatch({ type: 'shopping_list_created', name, actorId: currentUserId }), [currentUserId])
  const renameShoppingList = useCallback((listId: string, name: string) => dispatch({ type: 'shopping_list_updated', listId, name, actorId: currentUserId }), [currentUserId])
  const removeShoppingList = useCallback((listId: string) => dispatch({ type: 'shopping_list_removed', listId, actorId: currentUserId }), [currentUserId])
  const addShoppingItem = useCallback((listId: string, item: { name: string; quantity: number; unit: string; estimatedPriceSen: number | null; category: DemoCategory | null; notes: string }) => dispatch({ type: 'shopping_item_added', listId, item, actorId: currentUserId }), [currentUserId])
  const updateShoppingItem = useCallback((listId: string, itemId: string, patch: Partial<Pick<DemoShoppingItem, 'name' | 'quantity' | 'unit' | 'estimatedPriceSen' | 'category' | 'notes'>>) => dispatch({ type: 'shopping_item_updated', listId, itemId, patch, actorId: currentUserId }), [currentUserId])
  const removeShoppingItem = useCallback((listId: string, itemId: string) => dispatch({ type: 'shopping_item_removed', listId, itemId, actorId: currentUserId }), [currentUserId])
  const setShoppingItemStatus = useCallback((listId: string, itemId: string, status: DemoShoppingItemStatus) => dispatch({ type: 'shopping_item_status_set', listId, itemId, status, actorId: currentUserId }), [currentUserId])
  const toggleShoppingItemClaim = useCallback((listId: string, itemId: string) => dispatch({ type: 'shopping_item_claim_toggled', listId, itemId, actorId: currentUserId }), [currentUserId])
  const addFacility = useCallback((name: string, description: string) => dispatch({ type: 'facility_added', name, description, actorId: currentUserId }), [currentUserId])
  const updateFacility = useCallback((facilityId: string, name: string, description: string) => dispatch({ type: 'facility_updated', facilityId, name, description, actorId: currentUserId }), [currentUserId])
  const setFacilityAvailability = useCallback((facilityId: string, available: boolean) => dispatch({ type: 'facility_availability_set', facilityId, available, actorId: currentUserId }), [currentUserId])
  const createBooking = useCallback((facilityId: string, date: string, startHour: number, notes: string, excludeBookingId?: string) => dispatch({ type: 'booking_created', facilityId, date, startHour, notes, actorId: currentUserId, excludeBookingId }), [currentUserId])
  const updateBooking = useCallback((bookingId: string, date: string, startHour: number, notes: string) => dispatch({ type: 'booking_updated', bookingId, date, startHour, notes, actorId: currentUserId }), [currentUserId])
  const cancelBooking = useCallback((bookingId: string, reason: string, isAdmin?: boolean) => dispatch({ type: 'booking_cancelled', bookingId, reason, actorId: currentUserId, isAdmin }), [currentUserId])
  const createRule = useCallback((input: { title: string; text: string; category: DemoRuleCategory; priority: DemoRulePriority; effectiveDate: string; explanation: string }) => dispatch({ type: 'rule_created', input, actorId: currentUserId }), [currentUserId])
  const updateRule = useCallback((ruleId: string, input: { title: string; text: string; category: DemoRuleCategory; priority: DemoRulePriority; effectiveDate: string; explanation: string }) => dispatch({ type: 'rule_updated', ruleId, input, actorId: currentUserId }), [currentUserId])
  const archiveRule = useCallback((ruleId: string) => dispatch({ type: 'rule_archived', ruleId, actorId: currentUserId }), [currentUserId])
  const restoreRule = useCallback((ruleId: string) => dispatch({ type: 'rule_restored', ruleId, actorId: currentUserId }), [currentUserId])
  const acknowledgeRule = useCallback((ruleId: string) => dispatch({ type: 'rule_acknowledged', ruleId, actorId: currentUserId }), [currentUserId])

  const supplies = useMemo(() => state.items.filter((item) => item.trackStock), [state.items])
  const sharedItems = useMemo(() => state.items.filter((item) => !item.trackStock), [state.items])
  const pendingRequests = useMemo(() => state.requests.filter((request) => request.status === 'pending').length, [state.requests])
  const openIssues = useMemo(() => state.issues.filter((issue) => issue.status === 'open' || issue.status === 'in_progress').length, [state.issues])
  const lowStock = useMemo(() => supplies.filter((item) => deriveStockStatus(item.quantity, item.minimumStock) === 'low'), [supplies])
  const outOfStock = useMemo(() => supplies.filter((item) => deriveStockStatus(item.quantity, item.minimumStock) === 'out'), [supplies])

  const summary: DemoSummary = {
    totalItems: sharedItems.length,
    totalSupplies: supplies.length,
    pendingRequests,
    openIssues,
    lowStockCount: lowStock.length,
    outOfStockCount: outOfStock.length,
  }

  return {
    state,
    summary,
    actions: {
      addItem,
      updateItem,
      archiveItem,
      adjustStock,
      submitRequest,
      setRequestStatus,
      reportIssue,
      assignIssue,
      setIssueStatus,
      departMember,
      recoverDepartedRecords,
      createShoppingList,
      renameShoppingList,
      removeShoppingList,
      addShoppingItem,
      updateShoppingItem,
      removeShoppingItem,
      setShoppingItemStatus,
      toggleShoppingItemClaim,
      addFacility,
      updateFacility,
      setFacilityAvailability,
      createBooking,
      updateBooking,
      cancelBooking,
      createRule,
      updateRule,
      archiveRule,
      restoreRule,
      acknowledgeRule,
    },
  }
}

export type HouseholdDemoStore = ReturnType<typeof useHouseholdDemoStore>
