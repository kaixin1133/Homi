# Developer 04 — Service & Repository Contracts, All Five Modules (H-14)

Status: **PROPOSED — awaiting Developer 01 review.** Interfaces only; no
Supabase queries, RPC calls or implementations exist. Data model:
the H-13 documents (`DEV04_PHASE1_DATABASE_DESIGN_PROPOSAL.md` r5 +
three Phase 2 designs). Date: 2026-12-06.

---

## 0. Shared contract foundations (apply to every module)

### 0.1 Identity and scoping rules (VERIFIED against Core + r5)

| Identifier | Meaning | Trust model |
|---|---|---|
| `userId` | `auth.users.id` = `profiles.id` | **Never accepted from the client as actor.** Every mutating service derives the actor from `useAuth().currentUser.id` server-side (RPC `auth.uid()`); supplied user ids are only honoured for *targets* (e.g. assignee) and are revalidated against active membership. |
| `membershipId` | `household_members.id` | Only used by Core membership administration (Developer 01). Feature services never accept or return it as an actor. |
| `householdId` | The active household | **Never trusted from the client.** Services take `activeHouseholdId` from `useActiveHousehold()` for cache-keying/list-scoping hints, but every server mutation derives household scope from the locked rows (r5 §11). A mismatched id yields `HOUSEHOLD_MISMATCH`. |

### 0.2 Context-gating contract

Every service function behaves identically with respect to context:

| Context state | Detecting layer | Service behaviour |
|---|---|---|
| `authLoading` / `status ∈ {auth-loading, loading, household-loading}` | UI layer (Core hook state) | Callers **must not invoke** services; hooks expose no data. Services throw `CONTEXT_NOT_READY` if invoked anyway (defensive). |
| `status === 'unauthenticated'` / no `currentUser` | Auth layer (Core `AuthProvider`, server-verified session) | Services throw `UNAUTHENTICATED` — distinct from `CONTEXT_NOT_READY`: the session itself is absent rather than merely pending. The server independently re-checks (`AUTHENTICATION_REQUIRED`); the client code is a fast path, never a security control. |
| `configMissing` | Bootstrap layer (`getSupabase() === null`) | Throw `CONFIG_MISSING` (Core `SUPABASE_CONFIG_ERROR` surfaced by callers). |
| `status === 'error' \| 'invalidated'` | Household layer (HouseholdProvider retrieval failure) | Throw `HOUSEHOLD_CONTEXT_FAILED`; no fetch is attempted. |
| `status === 'empty'` | Household layer (confirmed zero memberships) | Throw `HOUSEHOLD_CONTEXT_FAILED` (no household to scope to). |
| `status === 'ready'` | — | Normal execution scoped to `activeHouseholdId`. |

Layer responsibility: **auth absence** → `UNAUTHENTICATED` (AuthProvider); **still loading** → `CONTEXT_NOT_READY` (hook state); **household failed/empty** → `HOUSEHOLD_CONTEXT_FAILED` (HouseholdProvider); **config absent** → `CONFIG_MISSING` (bootstrap). All conditions are re-detected server-side — client codes route UI, they are not authorisation.

### 0.3 Stale-result prevention (generation tokens)

Each service keeps a monotonically increasing **generation counter** per
household/identity pair. On `activeHouseholdId` change or sign-out, the
generation increments; **any in-flight response whose generation no longer
matches is discarded before it reaches React state** (same pattern as the Core
`HouseholdProvider`). Reads also carry the requested household id and discard
results that return under a different active household. Consequences:
- No stale list is ever committed after a household switch.
- Mutations from a superseded generation are refused client-side
  (`STALE_GENERATION`) in addition to server-side revalidation.

### 0.4 Shared result model — typed rejections (H-14.1: Developer 01 recommendation applied)

Every service function is `async` and returns **`Promise<T>`**, rejecting with
a **typed `ServiceError`** on failure:

```ts
class ServiceError extends Error {
  constructor(
    public readonly code: ServiceErrorCode,   // stable string — see DEV04_SERVICE_ERROR_CONTRACTS.md
    message: string,                          // user-safe text; raw server errors never exposed
    public readonly ref?: string,             // optional entity ref for client-side state cleanup
  ) { super(message) }
}
```

- **Success** resolves with the documented payload (`T`).
- **Failure** rejects with `ServiceError` — callers `catch` and branch on
  `error.code` (see the client-handling contract in
  `DEV04_SERVICE_ERROR_CONTRACTS.md` §9).
- Defined-empty results (no lists, no items) resolve normally with `[]`/`null`
  — emptiness is not an error.
- Loading/empty/failure UI states are caller concerns per the mapping in the
  error contracts document.
- `STALE_GENERATION` is **never** surfaced as a user error: stale responses are
  silently discarded inside the service layer (§0.3) — callers simply never see
  them resolve.

Earlier drafts of this contract used an `ok`-discriminated result union; the
typed-rejection model supersedes it per Developer 01's recommendation.

### 0.5 Retry and idempotency contract (H-14.1 — uniform definitions)

Three outcome classes apply to every mutating operation:

1. **Idempotent success** — repeating the call returns `ok: true` with the
   unchanged entity and writes **no** new activity. Applies to: all
   set-based updates (`updateItem`, `renameList`, `updateFacility`), state
   already achieved (archive/restore/availability when unchanged), and the
   per-revision rule acknowledgement (PK-enforced idempotency).
2. **Idempotent refusal with a named error** — repeating the call fails with a
   stable code and **no** state change or activity row. Applies to all
   single-transition operations: `REQUEST_ALREADY_RESOLVED`,
   `REQUEST_NOT_OUTSTANDING` (covers double fulfil/return),
   `ITEM_ALREADY_ARCHIVED`, `RULE_ALREADY_ARCHIVED`, `RULE_NOT_ARCHIVED`,
   `BOOKING_NOT_UPCOMING` (covers double cancel), `ITEM_CLAIMED_BY_OTHER`,
   `REVISION_SUPERSEDED`. Clients treat these as terminal — **no automatic
   retry**.
3. **Non-idempotent operations** — each call creates a new fact and is
   deliberately **not** retry-safe: `createItem`, `createList`, `addItem`,
   `createBooking`, `submitRequest`, `reportIssue`, `createRule`, and the
   appending operations `adjustStock` / `addComment` (each call appends a
   delta/comment). Clients must never auto-retry on timeout without
   confirming the outcome (re-read, then act). Server-side, accidental
   duplicates are bounded only by validation guards — duplicate-name unique
   indexes exist for items/facilities/lists (r5/H-13) but **not** for
   bookings/requests/issues/rules, where repeated submissions are legitimate
   (**NEEDS APPROVAL** if broader idempotency keys are ever wanted).

Reads are always retry-safe. Concurrency correctness never depends on client
retry behaviour: server lock order, conditional updates, unique indexes and PK
constraints are the authoritative protection (VERIFIED vs r5/H-13).

### 0.5.1 Activity/history persistence dependency (H-14.1 — UNRESOLVED)

- Inventory + Maintenance: `item_activity` / `issue_updates` tables are
  defined in the r5 proposal — persistence is designed.
- **Shopping, Bookings, Rules: the H-13 designs do NOT define backing
  activity/history tables.** The demo keeps in-memory activity; whether Phase 2
  persists per-module activity tables, reuses a shared household activity
  table, or ships without persisted history is an **open database-design
  dependency** requiring Developer 01's decision (tracked as **P11** in
  `DEV04_OUTSTANDING_TECHNICAL_DECISIONS.md`). Until decided, the
  `list*Activity` contract reads for those modules are **conditional** and
  must not be implemented.

### 0.5.2 Bookings RPC count reconciliation (H-14.1)

H-13's Facility Bookings header says "PROPOSED — 7" but its own table lists
**six** RPCs; the seventh row is a dash placeholder recording that slot
completion (`upcoming → completed`) is derived on read and is explicitly
"not an RPC". Authoritative Bookings count: **6**; overall total: **36 RPCs**.
Flagged to Developer 01 for an H-13 correction — not silently changed.

### 0.5.3 Acknowledge contract detail (H-14.1)

`acknowledgeRule`: one call per current revision; a repeat within the same
revision is **idempotent success** (PK-enforced, no duplicate activity). After
a material edit the same call returns `REVISION_SUPERSEDED` until the client
re-reads the new revision — this is the re-acknowledgement flow.

### 0.5.4 RuleCategory enum — OPEN

The canonical `RuleCategory` values are **OPEN** pending Developer 01 (demo
uses title-case labels; this contract's snake_case set is PROPOSED only).

All mutating calls map 1:1 onto the RPCs; each RPC's state-machine guards make
repeats safe: duplicate transitions, double fulfil/return/borrow, duplicate
acknowledgements and already-archived archives return
`ok: true` with the unchanged entity **or** the specific
`*_ALREADY_*`/`INVALID_TRANSITION` error — clients re-read after every mutation
via the documented `refresh*` operations. Concurrency relies on the server's
household → parent → child locking; clients never retry automatically more
than once on `BOOKING_SLOT_TAKEN`/`INSUFFICIENT_*` (user decides).

### 0.6 Activity/history behaviour

Every mutating operation surfaces its activity entry through the module's
`list*Activity` read after a successful `refresh*`; clients never construct
history locally. History entries always carry `actorId`, `actorName`,
`refId`, timestamp and the module-specific payload.

---


## 0.7 Definitive RPC → repository-operation mapping (H-14.1)

All 36 authoritative RPCs from the H-13/H-15 designs, mapped to their repository operation.
Module allocation: Phase 1 = 17 (Inventory 13 + Maintenance 4 — the shared
`recover_departed_member_records` is counted once, under Inventory, though it
also serves Maintenance unassignment); Phase 2 = 19 (Shopping 8 + Bookings 6 +
Rules 5).
(H-13's Bookings header said 7; H-15 Correction reconciled it to 6 — see the
Bookings reconciliation note below.)
Counts: **Inventory 13, Maintenance 4, Shopping 8, Bookings 6, Rules 5 = 36**
— see the reconciliation note below for the Bookings discrepancy.

**Discrepancy reconciled (no seventh RPC invented):** the H-13 Facility
Bookings document's header says "PROPOSED — 7" but its own table lists **six**
RPCs; the seventh row is a dash placeholder recording that slot completion
(`upcoming → completed`) is derived on read and is explicitly "not an RPC".
The authoritative Bookings RPC count is therefore **6**. The handover totals
should read 13 tables / **36 RPCs** pending an H-13 correction (flagged to
Developer 01, not silently changed).

| # | H-13 RPC | Repository operation | Module | Mapping |
|---|---|---|---|---|
| 1 | `create_household_item(p_household_id, …)` | `createItem(input & { householdId })` | Inventory | direct — `householdId` is an untrusted selector revalidated server-side |
| 2 | `update_household_item` | `updateItem` | Inventory | direct |
| 3 | `adjust_item_stock` | `adjustStock` | Inventory | direct |
| 4 | `archive_household_item` | `archiveItem` | Inventory | direct |
| 5 | `submit_item_request` | `submitRequest` | Inventory | direct |
| 6 | `approve_item_request` | `decideRequest(..., 'approve')` | Inventory | client abstraction over one RPC |
| 7 | `reject_item_request` | `decideRequest(..., 'reject')` | Inventory | client abstraction over one RPC |
| 8 | `cancel_item_request` | `cancelRequest` | Inventory | direct |
| 9 | `fulfil_item_request` | `fulfilRequest` | Inventory | direct |
| 10 | `borrow_item_request` | `borrowRequest` | Inventory | direct |
| 11 | `return_item_request` | `returnRequest` | Inventory | direct |
| 12 | `recover_departed_member_records` | `recoverDepartedMemberRecords` | Inventory (+ Issues unassign) | direct — **shared Phase 1 RPC, counted once (allocated to Inventory)** |
| 13 | `correct_asset_quantity` | `correctAssetQuantity` | Inventory | direct |
| 14 | `report_household_issue(p_household_id, …)` | `reportIssue(input & { householdId })` | Maintenance | direct — untrusted selector revalidated server-side |
| 15 | `add_issue_comment` | `addComment` | Maintenance | direct |
| 16 | `assign_household_issue` | `assignIssue` | Maintenance | direct |
| 17 | `set_issue_status` | `setIssueStatus` | Maintenance | direct |
| 18 | `create_shopping_list(p_household_id, p_name)` | `createList(scope & { name })` | Shopping | direct — untrusted selector revalidated server-side |
| 19 | `rename_shopping_list` | `renameList` | Shopping | direct |
| 20 | `remove_shopping_list` | `removeList` | Shopping | direct |
| 21 | `add_shopping_item` | `addItem` | Shopping | direct |
| 22 | `update_shopping_item` | `updateItem` | Shopping | direct |
| 23 | `remove_shopping_item` | `removeItem` | Shopping | direct |
| 24 | `set_shopping_item_status` | `setItemStatus` | Shopping | direct |
| 25 | `toggle_shopping_item_claim` | `toggleClaim` | Shopping | direct |
| 26 | `add_facility(p_household_id, p_name, p_description)` | `addFacility(scope & { name, description })` | Bookings | direct — untrusted selector revalidated server-side |
| 27 | `update_facility` | `updateFacility` | Bookings | direct |
| 28 | `set_facility_availability` | `setFacilityAvailability` | Bookings | direct |
| 29 | `create_facility_booking` | `createBooking` | Bookings | direct |
| 30 | `reschedule_facility_booking` | `rescheduleBooking` | Bookings | direct |
| 31 | `cancel_facility_booking` | `cancelBooking(..., asAdmin?)` | Bookings | direct (role branch inside RPC) |
| 32 | `create_house_rule(p_household_id, …)` | `createRule(scope & RuleInput)` | Rules | direct — untrusted selector revalidated server-side |
| 33 | `update_house_rule` | `updateRule` | Rules | direct |
| 34 | `archive_house_rule` | `archiveRule` | Rules | direct |
| 35 | `restore_house_rule` | `restoreRule` | Rules | direct |
| 36 | `acknowledge_house_rule` | `acknowledgeRule` | Rules | direct |

Read operations (`list*`, `get*`, `listRevisions`, `getRuleOverview`) are
direct RLS SELECTs, not RPCs, and are intentionally not in this table.
`decideRequest` (rows 6–7) is the only client-side abstraction: one repository
method selecting between two RPCs by a discriminator argument.

---

## 1. Shared Inventory Management

### Entities / DTOs (PROPOSED)

```ts
type InventoryKind = 'asset' | 'consumable'
type StockStatus = 'in_stock' | 'low' | 'out'   // derived, never stored

interface InventoryItem {
  id: string; householdId: string
  name: string; description: string | null
  // Canonical DB CHECK values (H-15 Correction F); the demo's title-case labels are display mappings
  category: InventoryCategory
// InventoryCategory = 'kitchen' | 'cleaning' | 'electronics' | 'furniture' | 'bathroom' | 'other'
// (canonical DB CHECK values per H-15 Correction F)
  itemKind: InventoryKind
  quantity: number                    // owned total
  availableQuantity: number           // assets only; = quantity for consumables
  minimumStock: number                // consumables only
  condition: string | null
  createdBy: { userId: string; name: string } | null   // nullable after account deletion
  archivedBy: { userId: string; name: string } | null
  archivedAt: string | null
  createdAt: string; updatedAt: string
}
interface CreateItemInput { name; description?; category; itemKind; quantity; availableQuantity?; minimumStock }
interface UpdateItemInput { name?; description?; category?; location?; condition? }  // no quantity fields

interface ItemRequest {
  id: string; householdId: string; itemId: string
  requestedBy: { userId: string; name: string }
  quantity: number
  note: string | null
  status: 'pending' | 'approved' | 'rejected' | 'cancelled' | 'fulfilled' | 'borrowed' | 'returned'
  requestedAt: string; decidedAt: string | null; decidedBy: { userId: string; name: string } | null
  fulfilledAt: string | null; borrowedAt: string | null
  returnedAt: string | null; returnedBy: { userId: string; name: string } | null
}
interface ItemActivity { id; itemId; householdId; actor: { userId; name } | null
  action: 'item_created'|'item_updated'|'stock_adjusted'|'availability_changed'|'item_archived'
        |'request_submitted'|'request_approved'|'request_rejected'|'request_cancelled'
        |'request_fulfilled'|'request_borrowed'|'request_returned'|'member_departure_recovered'
  quantityDelta: number | null; note: string | null; createdAt: string }
```

### Operations (repository: `InventoryRepository`)

| Operation | Signature | Returns / errors | Auth | Idempotency |
|---|---|---|---|---|
| listItems | `(scope, { kind?, category?, search?, includeArchived? })` | `InventoryItem[]` · `[]` when empty | member | read |
| getItem | `(scope, itemId)` | `InventoryItem \| null` | member | read |
| createItem | `(scope, CreateItemInput)` | `InventoryItem` | member | not idempotent (new row each call) |
| updateItem | `(scope, itemId, UpdateItemInput)` | `InventoryItem` | member | natural idempotent (set-based) |
| archiveItem | `(scope, itemId)` | `InventoryItem` | **admin/owner** | idempotent-refused: `ITEM_ALREADY_ARCHIVED` |
| adjustStock | `(scope, itemId, delta, note?)` | `InventoryItem` | member | not idempotent by design; `INSUFFICIENT_STOCK` on over-draw |
| correctAssetQuantity | `(scope, itemId, newQuantity)` | `InventoryItem` | **owner/admin** | idempotent for same value; `QUANTITY_BELOW_BORROWED` |
| listRequests | `(scope, { itemId?, status? })` | `ItemRequest[]` | member | read |
| submitRequest | `(scope, { itemId, quantity, note })` | `ItemRequest` | member | not idempotent (deliberate); `REQUEST_QUANTITY_EXCEEDS_AVAILABILITY` |
| decideRequest | `(scope, requestId, 'approve' \| 'reject')` | `ItemRequest` | **admin/owner** | idempotent-refused: `REQUEST_ALREADY_RESOLVED` |
| cancelRequest | `(scope, requestId)` | `ItemRequest` | requester only | idempotent-refused: `NOT_REQUEST_OWNER`, `REQUEST_ALREADY_RESOLVED` |
| fulfilRequest | `(scope, requestId)` | `ItemRequest` | **admin/owner** | single-transition: `REQUEST_NOT_OUTSTANDING`, `INSUFFICIENT_STOCK`, `REQUEST_KIND_MISMATCH` |
| borrowRequest | `(scope, requestId)` | `ItemRequest` | **admin/owner** | single-transition; `INSUFFICIENT_AVAILABILITY` |
| returnRequest | `(scope, requestId)` | `ItemRequest` | requester-if-member or admin | exactly-once restore: `REQUEST_NOT_OUTSTANDING` on repeat |
| listItemActivity | `(scope, itemId?)` | `ItemActivity[]` (chronological desc) | member | read |
| recoverDepartedMemberRecords | `(scope, memberUserId)` | `{ recovered: number }` | **admin/owner**; target must be departed | idempotent: `NOTHING_TO_RECOVER`, `MEMBER_STILL_ACTIVE` |

Departed members are refused by the server on all member-path operations
(`NOT_AUTHORISED`) — clients mirror this by hiding affordances for departed
requesters.

---

## 2. Shared Shopping Lists

### Entities / DTOs (PROPOSED)

```ts
type ShoppingItemStatus = 'needed' | 'purchased' | 'unavailable'
interface ShoppingList { id; householdId; name; createdBy: { userId; name }; createdAt; items?: ShoppingItem[] }
interface ShoppingItem {
  id; householdId; listId
  name: string; quantity: number; unit: string
  estimatedPriceSen: number | null        // integer sen
  category: InventoryCategory | null   // canonical lowercase values per H-15 Correction F
  notes: string | null
  addedBy: { userId: string; name: string }
  claimedBy: { userId: string; name: string } | null
  purchasedBy: { userId: string; name: string } | null; purchasedAt: string | null
  status: ShoppingItemStatus; createdAt: string
}
interface ShoppingListSummary { list; itemCount; purchasedCount; estimatedTotalSen: number | null }
```

### Operations (`ShoppingRepository`)

| Operation | Signature | Returns / errors | Auth | Notes |
|---|---|---|---|---|
| listLists | `(scope)` | `ShoppingListSummary[]` · `[]` | member | summaries include derived totals |
| createList | `(scope, { name })` | `ShoppingList` | member | `INVALID_LIST_NAME`; duplicate-name per index |
| renameList | `(scope, listId, { name })` | `ShoppingList` | member | `LIST_NOT_FOUND`, `INVALID_LIST_NAME` |
| removeList | `(scope, listId)` | `void` | member | confirmation dialog is a UI concern; removal recorded in activity |
| listItems | `(scope, listId, { status?, category? })` | `ShoppingItem[]` | member | `LIST_NOT_FOUND` |
| addItem | `(scope, listId, { name, quantity, unit, estimatedPriceSen?, category?, notes? })` | `ShoppingItem` | member (`NOT_AUTHORISED` if departed) | `INVALID_ITEM`, `LIST_NOT_FOUND` |
| updateItem | `(scope, listId, itemId, patch)` | `ShoppingItem` | member | status not editable here |
| removeItem | `(scope, listId, itemId)` | `void` | member | activity records removal |
| setItemStatus | `(scope, listId, itemId, status)` | `ShoppingItem` | member | purchase attributes buyer+time; reset clears them |
| toggleClaim | `(scope, listId, itemId)` | `ShoppingItem` | member | `ITEM_CLAIMED_BY_OTHER`, `ITEM_NOT_CLAIMABLE` (purchased) |

**Isolation rule (VERIFIED decision)**: `setItemStatus(...'purchased')` never
touches Inventory — no cross-repository call exists.

---

## 3. Facility Bookings

### Entities / DTOs (PROPOSED)

```ts
type BookingStatus = 'upcoming' | 'completed' | 'cancelled'
interface Facility { id; householdId; name; description: string | null
  available: boolean; createdBy: { userId: string; name: string }; createdAt }
interface FacilityBooking {
  id; householdId; facilityId
  bookingDate: string            // 'YYYY-MM-DD' local
  startHour: number              // 9..21; end = +1h derived
  bookedBy: { userId: string; name: string }
  notes: string | null
  status: BookingStatus
  cancelledBy: { userId: string; name: string } | null
  cancellationReason: string | null
  createdAt: string
}
```

### Operations (`BookingsRepository`)

| Operation | Signature | Returns / errors | Auth | Notes |
|---|---|---|---|---|
| listFacilities | `(scope)` | `Facility[]` | member | includes maintenance flag + upcoming counts |
| addFacility | `(scope, { name, description? })` | `Facility` | **admin/owner** | `NOT_AUTHORISED`, `INVALID_FACILITY` |
| updateFacility | `(scope, facilityId, { name, description? })` | `Facility` | **admin/owner** | `FACILITY_NOT_FOUND` |
| setFacilityAvailability | `(scope, facilityId, available)` | `Facility` | **admin/owner** | idempotent-refused if unchanged; `FACILITY_NOT_FOUND` |
| listBookings | `(scope, { facilityId?, dateFrom?, dateTo?, status? })` | `FacilityBooking[]` sorted by date+hour | member | visibility: all household bookings (P8 OPEN) |
| createBooking | `(scope, { facilityId, bookingDate, startHour, notes? })` | `FacilityBooking` | member; departed refused | `FACILITY_UNAVAILABLE`, `BOOKING_IN_PAST`, `INVALID_SLOT`, `BOOKING_SLOT_TAKEN` (overlap index backstop) |
| rescheduleBooking | `(scope, bookingId, { bookingDate, startHour, notes? })` | `FacilityBooking` | **own booking only** | overlap excludes self; `BOOKING_NOT_UPCOMING`, `NOT_AUTHORISED` |
| cancelBooking | `(scope, bookingId, { reason, asAdmin? })` | `FacilityBooking` | own, or **admin/owner** for any upcoming (`asAdmin: true`) | reason recorded; `REASON_REQUIRED` (admin on others); distinct activity type per actor |

Cancelled bookings never block: the server conflict check excludes them, so
re-booking a cancelled slot always succeeds.

---

## 4. House Rules

### Entities / DTOs (PROPOSED)

```ts
type RulePriority = 'normal' | 'important'
// OPEN (Developer 01): canonical enum values undecided — demo uses
// title-case labels; this snake_case set is PROPOSED only.
type RuleCategory = 'cleaning_hygiene' | 'kitchen_food' | 'noise_quiet_hours'
                  | 'shared_facilities' | 'guests_visitors' | 'safety_security'
                  | 'general_conduct'
interface RuleRevision {
  revision: number; title: string; text: string
  category: RuleCategory; priority: RulePriority
  effectiveDate: string; explanation: string | null
  editedBy: { userId: string; name: string }; editedAt: string
}
interface RuleAcknowledgement {
  userId: string; revision: number; acknowledgedAt: string
}
interface HouseRule {
  id; householdId; currentRevision
  revisions: RuleRevision[]                 // chronological, append-only
  acknowledgements: RuleAcknowledgement[]   // includes stale-revision history
  archivedAt: string | null; archivedBy: { userId: string; name: string } | null
  createdBy: { userId: string; name: string }; createdAt: string
}
interface RuleInput { title; text; category: RuleCategory; priority: RulePriority
  effectiveDate: string; explanation? }
interface RuleOverview { activeCount; importantCount; awaitingForMe: Rule[]
  memberProgress: Array<{ userId; name; acknowledgedCurrent: boolean }> }
```

### Operations (`RulesRepository`)

| Operation | Signature | Returns / errors | Auth | Notes |
|---|---|---|---|---|
| listRules | `(scope, { category?, search?, includeArchived? })` | `HouseRule[]` | member | search over title+text |
| getRuleOverview | `(scope)` | `RuleOverview` | member | derived, no stored totals |
| createRule | `(scope, RuleInput)` | `HouseRule` (revision 1) | **admin/owner** | `INVALID_RULE`, `NOT_AUTHORISED` |
| updateRule | `(scope, ruleId, RuleInput)` | `HouseRule` | **admin/owner** | archived → `RULE_ARCHIVED`; identical edit → no-op; **creates revision n+1 and marks prior acknowledgements stale** |
| archiveRule | `(scope, ruleId)` | `HouseRule` | **admin/owner** | idempotent-refused: `RULE_ALREADY_ARCHIVED` |
| restoreRule | `(scope, ruleId)` | `HouseRule` | **admin/owner** | `RULE_NOT_ARCHIVED` |
| acknowledgeRule | `(scope, ruleId)` | `HouseRule` | active member | **revision-checked server-side**: `REVISION_SUPERSEDED` if not current; **idempotent** — repeat returns success, no duplicate record/activity; `RULE_ARCHIVED` refuses |
| listRevisions | `(scope, ruleId)` | `RuleRevision[]` | member | full history incl. superseded |

Departed members cannot create/edit/acknowledge (`NOT_AUTHORISED`), matching
the cross-module integration suite.

---

## 5. Maintenance Reporting

### Entities / DTOs (PROPOSED)

```ts
type IssueStatus = 'open' | 'in_progress' | 'resolved' | 'closed'
type IssuePriority = 'low' | 'medium' | 'high' | 'urgent'
interface IssueUpdate { id; issueId; householdId
  author: { userId: string; name: string }
  action: 'assigned'|'status_changed'|'resolved'|'closed'|'reopened'|'commented'|'auto_unassigned'
  fromStatus: IssueStatus | null; toStatus: IssueStatus | null
  note: string | null; createdAt: string }
interface HouseholdIssue {
  id; householdId
  reportedBy: { userId: string; name: string }        // preserved, never reassigned
  title: string; description: string
  category: IssueCategory; priority: IssuePriority
  assignedTo: { userId: string; name: string } | null
  status: IssueStatus
  resolution: string | null
  resolvedAt: string | null; resolvedBy: { userId: string; name: string } | null
  closedAt: string | null; closedBy: { userId: string; name: string } | null
  createdAt: string; updatedAt: string
  updates?: IssueUpdate[]                              // detail queries only
}
```

### Operations (`MaintenanceRepository`)

| Operation | Signature | Returns / errors | Auth | Notes |
|---|---|---|---|---|
| listIssues | `(scope, { status?, assignedToMe? })` | `HouseholdIssue[]` (priority-sorted) | member | read |
| getIssue | `(scope, issueId)` | `HouseholdIssue` with `updates[]` | member | history ordered desc |
| reportIssue | `(scope, { title, description, category, priority })` | `HouseholdIssue` | member | reporter derived server-side; `INVALID_ISSUE_FIELDS` |
| addComment | `(scope, issueId, note)` | `IssueUpdate` | member | only comment path; `ISSUE_CLOSED` (D6 OPEN), `NOTE_REQUIRED` |
| assignIssue | `(scope, issueId, assigneeUserId \| null)` | `HouseholdIssue` | **admin/owner** | `ASSIGNEE_NOT_A_MEMBER`, `ISSUE_CLOSED`; null unassigns |
| setIssueStatus | `(scope, issueId, toStatus, note?)` | `HouseholdIssue` | **admin/owner** | transition map enforced; `RESOLUTION_NOTE_REQUIRED`, `INVALID_STATUS_TRANSITION` |
| — reopen | via `setIssueStatus(toStatus: 'in_progress')` from `resolved` | | admin/owner | `closed` is terminal |

Departed members: cannot report/comment; their outstanding records are
recovered through Inventory's `recoverDepartedMemberRecords` (unassign writes
an `auto_unassigned` update). Reporter identity is preserved forever.

---

## 5b. Activity retrieval contracts (H-14.1 alignment)

```ts
/** Shared activity entry — Phase 2 modules read from household_activity. */
interface ActivityEntry {
  id: string
  householdId: string
  module: 'shopping' | 'facility_bookings' | 'house_rules'
  entityType: string                  // e.g. 'shopping_item', 'facility_booking', 'house_rule'
  entityId: string
  action: string                      // typed event identifier (e.g. 'booking_created')
  actor: { userId: string | null; name: string }   // nullable userId (account deletion); immutable name snapshot
  payload: Record<string, unknown>
  createdAt: string
}
```

| Module | Activity read operation | Backing store (per H-13/H-15) |
|---|---|---|
| Inventory | `listItemActivity(scope, itemId?)` | **Phase 1 `item_activity` table** (dedicated, RPC-written) |
| Maintenance | `listIssueUpdates(scope, issueId)` | **Phase 1 `issue_updates` table** (dedicated, RPC-written) |
| Shopping | `listShoppingActivity(scope, { entityType?, entityId? })` | **Phase 2 shared `household_activity`** (`module = 'shopping'`) |
| Bookings | `listBookingActivity(scope, { facilityId? })` | **Phase 2 shared `household_activity`** (`module = 'facility_bookings'`) |
| House Rules | `listRuleActivity(scope)` | **Phase 2 shared `household_activity`** (`module = 'house_rules'`) |

All five read contracts are consistent (same sort order desc, same actor DTO,
same `ServiceResult` envelope); only the backing store differs, exactly as the
designs specify. Whether Phase 1 activity migrates onto `household_activity`
remains **OPEN (P14)**.

## 6. Cross-cutting guarantees recap (all PROPOSED)

1. **Identity**: server-derived `userId` everywhere; client-supplied actor ids ignored; `membershipId` never used by these services.
2. **Scoping**: `householdId` derived from locked rows; composite-FK isolation.
3. **Staleness**: generation tokens per §0.3 discard cross-household results.
4. **Context gating**: §0.2 mapping; no fetch during loading/unavailable contexts.
5. **Admin vs member**: every admin-only operation lists its role requirement and mirrors a hidden UI affordance — enforcement is server-side.
6. **History**: written server-side in the same transaction; clients only read.
7. **No cross-module side effects**: shopping purchases ≠ inventory; bookings ≠ finance; acknowledgements ≠ enforcement.

**All interfaces PROPOSED — awaiting Developer 01 review. No implementation exists.**
