# Developer 04 — Service Error Contracts (H-14)

Status: **PROPOSED — awaiting Developer 01 review.** Companion to
`DEV04_SERVICE_REPOSITORY_CONTRACTS.md`. Every error code maps to a named
condition in the H-13 database designs; nothing is invented beyond those
documents and the Core conventions (`AUTHENTICATION_REQUIRED`,
`NOT_AUTHORISED` …). Date: 2026-12-06.

---

## 1. Error shape

```ts
interface ServiceError {
  code: ServiceErrorCode     // stable string, never user-facing prose
  message: string            // user-safe text; raw server errors never exposed
}
type ServiceErrorCode =
  | ContextErrorCode | CommonErrorCode | InventoryErrorCode
  | ShoppingErrorCode | BookingErrorCode | RulesErrorCode | MaintenanceErrorCode
```

Client mapping rules (VERIFIED conventions from `household.errors.ts`):
- Each RPC's named exception is mapped 1:1 to a code; the `hint` becomes the
  user-safe message.
- Unknown/undeclared server errors collapse to `QUERY_FAILED` — codes are
  never fabricated client-side.
- PostgREST/unique-violation signals from the DB backstops (e.g. the booking
  overlap index) are translated to their documented RPC error code
  (`BOOKING_SLOT_TAKEN`), not surfaced raw.

---

## 2. Context errors (thrown before any network call)

Layer responsibility: each code is emitted by the layer that detects the
condition; all conditions are independently re-detected server-side — client
codes route UI and are never a security control.

| Code | Detecting layer | Condition | User-safe message (EN) |
|---|---|---|---|
| `CONFIG_MISSING` | Bootstrap | Supabase env absent (`getSupabase() === null`) | Core `SUPABASE_CONFIG_ERROR` text |
| `UNAUTHENTICATED` | Auth layer (Core `AuthProvider`) | No session / no `currentUser` — the session itself is absent | "Please sign in." |
| `CONTEXT_NOT_READY` | UI/hook layer | Called while auth or household context is still loading | "One moment — still loading your household." |
| `HOUSEHOLD_CONTEXT_FAILED` | Household layer (HouseholdProvider) | Retrieval errored / invalidated / confirmed empty | "Household information is unavailable — retry from the household switcher." |
| `STALE_GENERATION` | Service layer | Response returned after a household/identity switch — **H-14.1: never surfaced**; stale responses are silently discarded inside the service layer and callers simply never observe them resolve | (silent — discarded; not user-facing) |
| `HOUSEHOLD_MISMATCH` | Server (RPC) | Row's household ≠ active household after validation | "This record belongs to a different household." |

## 3. Common errors (all modules)

| Code | Condition | Message |
|---|---|---|
| `AUTHENTICATION_REQUIRED` | No session server-side | "Please sign in again." |
| `NOT_AUTHORISED` | Role/participant check failed (incl. departed members) | "You don't have permission to do that." |
| `QUERY_FAILED` | Unmapped server failure | "Something went wrong — try again." |
| `NOT_FOUND` | Row invisible (RLS) or absent | "This record no longer exists." |

## 4. Inventory (Shared Items, Supplies, Requests)

| Code | RPC / condition |
|---|---|
| `INVALID_ITEM` | create/update: name/quantity validation failed |
| `INVALID_ITEM_KIND` | create: `item_kind` outside ('asset','consumable') — canonical per H-15 Correction F |
| `INVALID_QUANTITY_DELTA` | adjust: non-integer/out-of-range delta |
| `INVALID_MINIMUM_STOCK` | minimum stock set on asset / above quantity |
| `DUPLICATE_ITEM_NAME` | duplicate active name in household |
| `ITEM_NOT_FOUND` | item invisible or absent |
| `ITEM_ARCHIVED` | edit/stock/request against archived item |
| `ITEM_NOT_STOCK_TRACKED` | stock adjustment on an asset |
| `INSUFFICIENT_STOCK` | fulfilment/adjustment exceeding stock |
| `ITEM_OPEN_REQUESTS` | archive with pending requests |
| `ITEM_LOAN_OUTSTANDING` | archive with borrowed loan |
| `ITEM_ALREADY_ARCHIVED` | repeat archive |
| `REQUEST_NOT_FOUND` | request invisible/absent |
| `REQUEST_ALREADY_RESOLVED` | transition from a non-pending/non-actionable state (also covers duplicate approve/reject) |
| `REQUEST_NOT_OUTSTANDING` | fulfil/borrow/return from the wrong state (covers double fulfil/return) |
| `REQUEST_KIND_MISMATCH` | fulfil on asset / borrow or return on consumable |
| `REQUEST_QUANTITY_EXCEEDS_AVAILABILITY` | submit over stock/availability |
| `INSUFFICIENT_AVAILABILITY` | borrow raced past availability |
| `INSUFFICIENT_RESTORE_CAPACITY` | return would exceed owned total |
| `QUANTITY_BELOW_BORROWED` | correction below borrowed units |
| `NOT_REQUEST_OWNER` | cancel of someone else's request |
| `MEMBER_STILL_ACTIVE` | recovery target still a member |
| `NOTHING_TO_RECOVER` | recovery with no outstanding records |
| `INVALID_QUANTITY` | non-integer/negative quantity on create/correct |

## 5. Shopping Lists

| Code | RPC / condition |
|---|---|
| `INVALID_LIST_NAME` | empty/oversized/duplicate list name |
| `LIST_NOT_FOUND` | list invisible/absent |
| `INVALID_ITEM` | item field validation failed |
| `ITEM_NOT_FOUND` | item invisible/absent |
| `INVALID_STATUS` | status outside needed/purchased/unavailable |
| `ITEM_NOT_CLAIMABLE` | claim attempt on purchased/unavailable item |
| `ITEM_CLAIMED_BY_OTHER` | claim while another member holds it |

## 6. Facility Bookings

RPC count note (H-14.1): the authoritative Bookings RPC set is **6**
(`add_facility`, `update_facility`, `set_facility_availability`,
`create_facility_booking`, `reschedule_facility_booking`,
`cancel_facility_booking`) — H-13's "7" header over-counts; slot completion is
derived on read. Flagged for an H-13 correction.

| Code | RPC / condition |
|---|---|
| `INVALID_FACILITY` | facility name/description validation failed |
| `FACILITY_NOT_FOUND` | facility invisible/absent |
| `FACILITY_UNAVAILABLE` | booking against a maintenance-locked facility |
| `BOOKING_IN_PAST` | date before the server's current date |
| `INVALID_SLOT` | start hour outside 09:00–21:00 |
| `BOOKING_SLOT_TAKEN` | overlap (unique index or pre-check) |
| `BOOKING_NOT_UPCOMING` | reschedule/cancel of non-upcoming booking (covers double cancel) |
| `REASON_REQUIRED` | admin cancellation without a reason |

## 7. House Rules

OPEN (Developer 01): the canonical `RuleCategory` enum values are undecided;
error codes below are enum-independent.

| Code | RPC / condition |
|---|---|
| `INVALID_RULE` | create/update field validation failed |
| `RULE_NOT_FOUND` | rule invisible/absent |
| `RULE_ARCHIVED` | edit/acknowledge against archived rule |
| `RULE_ALREADY_ARCHIVED` | repeat archive |
| `RULE_NOT_ARCHIVED` | restore of an active rule |
| `REVISION_SUPERSEDED` | acknowledgement raced a material edit (client re-reads and re-prompts) |

## 8. Maintenance Reporting

| Code | RPC / condition |
|---|---|
| `INVALID_ISSUE_FIELDS` | report validation failed |
| `ISSUE_NOT_FOUND` | issue invisible/absent |
| `ISSUE_CLOSED` | comment/assign/status change on a closed issue |
| `ASSIGNEE_NOT_A_MEMBER` | assignment of a departed/non-member user |
| `INVALID_STATUS_TRANSITION` | transition outside the lifecycle map |
| `RESOLUTION_NOTE_REQUIRED` | resolve without a note |
| `NOTE_REQUIRED` | empty comment |

## 9. Client handling contract

| Error class | UI behaviour |
|---|---|
| `*_NOT_FOUND` (any) | Remove the record from local state; show empty state |
| `*_ALREADY_*`, `REQUEST_NOT_OUTSTANDING`, duplicate ack | Refresh via `refresh*`; show "already done" feedback (idempotent success path) |
| `INSUFFICIENT_*`, `QUANTITY_BELOW_BORROWED`, `BOOKING_SLOT_TAKEN` | Inline validation-style message; state unchanged |
| `NOT_AUTHORISED`, `NOT_REQUEST_OWNER`, `MEMBER_STILL_ACTIVE` | Hide the affordance; toast the message |
| `UNAUTHENTICATED` | Auth-layer state: redirect to sign-in (distinct from loading) |
| `CONTEXT_*`, `CONFIG_MISSING` | Route-level configuration/loading state, not a toast |
| `QUERY_FAILED` | Error state with retry (`STALE_GENERATION` is never surfaced — discarded silently per §2) |

## 10. Retry-safety classification (H-14.1)

| Class | Codes / operations | Client contract |
|---|---|---|
| **Idempotent success** | repeat set-based updates; repeat per-revision acknowledgement; availability/archive/restore when already in state | `ok: true`, entity unchanged, no new activity — safe to repeat |
| **Idempotent refusal** | `REQUEST_ALREADY_RESOLVED`, `REQUEST_NOT_OUTSTANDING`, `ITEM_ALREADY_ARCHIVED`, `RULE_ALREADY_ARCHIVED`, `RULE_NOT_ARCHIVED`, `BOOKING_NOT_UPCOMING`, `ITEM_CLAIMED_BY_OTHER`, `REVISION_SUPERSEDED`, all validation `INVALID_*` | terminal — refresh state, show message, never auto-retry |
| **Non-idempotent** | `createItem`, `createList`, `addItem`, `createBooking`, `submitRequest`, `reportIssue`, `createRule`, `adjustStock`, `addComment` | never auto-retry on timeout; confirm outcome by re-read first |

All codes are **PROPOSED** pending Developer 01's review of the RPC error
contracts; no code exists in the application.
