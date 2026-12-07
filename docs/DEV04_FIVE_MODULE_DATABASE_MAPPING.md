# Developer 04 — Five-Module Database Mapping (H-12)

Status: DOCUMENTATION for Developer 01's formal review. Date: 2026-12-06.
Range: `00030–00039` reserved. Label key: **VERIFIED** (in proposal r5 or demo
code), **PROPOSED**, **NEEDS APPROVAL**.

This document maps the five Developer 04 modules onto the database design in
`DEV04_PHASE1_DATABASE_DESIGN_PROPOSAL.md` (r5) and explicitly identifies
gaps where the five-table proposal does not cover a module.

---

## 1. Coverage summary

| Module | Covered by r5 proposal? | Gap |
|---|---|---|
| A. Shared Inventory Management | **YES** (fully) | — |
| B. Shared Shopping Lists | **NO** | New tables + RPCs required (§3B) |
| C. Facility Bookings | **NO** | New tables + constraints + RPCs required (§3C) |
| D. House Rules | **NO** | New tables + RPCs required (§3D) |
| E. Maintenance Reporting | **YES** (fully) | — |

The r5 proposal covers Inventory and Maintenance only. **Shopping Lists,
Facility Bookings and House Rules require additional database design** — this
is stated explicitly rather than assumed.

---

## 2. RPC function justification (all 17, function-by-function)

All 17 are **PROPOSED** in r5 §11; none is formally approved. Conventions
shared by every function (VERIFIED in r5, not restated per row): `SECURITY
DEFINER`, `search_path = ''`, `p_`-prefixed parameters, first-check
`AUTHENTICATION_REQUIRED`, household scope derived from locked rows,
`isActiveMember`-equivalent membership revalidation, fixed household → parent →
child lock order, state revalidation after locking, named error codes,
`revoke all from public` + `grant execute to authenticated`, and every mutation
writes its activity/history row in the same transaction.

| # | Function | Purpose / workflow | Actors | Household isolation | Transaction & locking | History | Failure handling | Assessment |
|---|---|---|---|---|---|---|---|---|
| 1 | `create_household_item` | Inventory: create asset/consumable | Member | Item bound to caller's household | Household → insert | `item_created` | `INVALID_ITEM_KIND/QUANTITY/MINIMUM_STOCK`, `DUPLICATE_ITEM_NAME` | Justified |
| 2 | `update_household_item` | Inventory: edit display fields | Member | Locked row's household | Household → item lock; archived refused | `item_updated` | `ITEM_NOT_FOUND/ARCHIVED` | Justified |
| 3 | `adjust_item_stock` | Inventory/supplies: stock ± delta | Member | Locked item's household | Locks; conditional `quantity + delta >= 0`; mirrors `available_quantity` | `stock_adjusted` + delta | `ITEM_NOT_STOCK_TRACKED`, `INSUFFICIENT_STOCK`, `INVALID_QUANTITY_DELTA` | Justified |
| 4 | `archive_household_item` | Inventory: soft-delete | Admin/owner | Locked item's household | Locks; refuses pending requests / outstanding loans | `item_archived` | `ITEM_OPEN_REQUESTS`, `ITEM_LOAN_OUTSTANDING`, `ITEM_ALREADY_ARCHIVED` | Justified |
| 5 | `submit_item_request` | Requests: submit | Member | Composite-FK item; availability check | Household → item lock; kind-aware max | `request_submitted` | `ITEM_ARCHIVED`, `REQUEST_QUANTITY_EXCEEDS_AVAILABILITY` | Justified |
| 6 | `approve_item_request` | Requests: pending → approved | Admin/owner | Request → item revalidated | Household → item → request locks | `request_approved` | `REQUEST_NOT_FOUND`, `REQUEST_ALREADY_RESOLVED` | Justified |
| 7 | `reject_item_request` | Requests: pending → rejected | Admin/owner | As #6 | Same locks | `request_rejected` | `REQUEST_ALREADY_RESOLVED` | Justified |
| 8 | `cancel_item_request` | Requests: requester cancels own pending | Requester | Requester revalidated | Same locks | `request_cancelled` | `NOT_REQUEST_OWNER`, `REQUEST_ALREADY_RESOLVED` | Justified; inclusion in Phase 1 NEEDS APPROVAL |
| 9 | `fulfil_item_request` | Consumable: approved → fulfilled, stock −qty once | Admin/owner | Kind + stock revalidated after locks | Locks; conditional decrement | `request_fulfilled` (delta) | `REQUEST_KIND_MISMATCH`, `REQUEST_NOT_OUTSTANDING`, `INSUFFICIENT_STOCK` | Justified |
| 10 | `borrow_item_request` | Asset: approved → borrowed, availability −qty once | Admin/owner | Kind + availability revalidated | Locks; conditional decrement | `request_borrowed` | `REQUEST_KIND_MISMATCH`, `INSUFFICIENT_AVAILABILITY` | Justified |
| 11 | `return_item_request` | Asset: borrowed → returned, availability +qty once | Requester-if-member or admin | Participant authority revalidated | Locks; status must be `borrowed` | `request_returned` | `NOT_AUTHORISED`, `REQUEST_NOT_OUTSTANDING`, `REQUEST_KIND_MISMATCH`, `INSUFFICIENT_RESTORE_CAPACITY` | Justified |
| 12 | `report_household_issue` | Issues: report | Member | Household lock; reporter derived server-side | Household lock; insert | (no initial update row — OPEN §16.1) | `INVALID_ISSUE_FIELDS` | Justified |
| 13 | `add_issue_comment` | Issues: comment (only comment write path) | Member | Author/derivation server-side | Household → issue lock | `commented` update row | `ISSUE_NOT_FOUND/CLOSED`, `NOTE_REQUIRED` | Justified |
| 14 | `assign_household_issue` | Issues: assign/unassign | Admin/owner | Assignee membership validated | Household → issue lock | `assigned` update row | `ASSIGNEE_NOT_A_MEMBER`, `ISSUE_CLOSED` | Justified |
| 15 | `set_issue_status` | Issues: lifecycle transitions | Admin/owner | Transition map enforced | Household → issue lock | `status_changed/resolved/closed` row | `INVALID_STATUS_TRANSITION`, `RESOLUTION_NOTE_REQUIRED` | Justified |
| 16 | `recover_departed_member_records` | Departure recovery (close requests, return loans, unassign issues) | Admin/owner | Target must be departed | Locks affected rows | `member_departure_recovered` + annotations | `MEMBER_STILL_ACTIVE`, `NOTHING_TO_RECOVER` | Justified; shape (combined vs per-record) NEEDS APPROVAL |
| 17 | `correct_asset_quantity` | Asset total correction preserving borrowed units | Owner/admin | Asset-only; both quantities move atomically | Household → item lock; r5 §12.3 math | `item_updated` | `QUANTITY_BELOW_BORROWED`, `ITEM_NOT_STOCK_TRACKED` | Justified |

**Assessment outcome: no function is unnecessary, duplicated or incomplete.**
All 17 are required by the confirmed Phase 1 workflows. None duplicates
another; closest pairs (`fulfil` vs `borrow`, `approve` vs `reject`) are
kind-specific transitions per Developer 01's split-lifecycle decision.

**RPC allocation note (H-17.2):** `recover_departed_member_records` is ONE
shared Phase 1 RPC, counted exactly once in the overall total of 17. Its
module-level allocation is to **Shared Inventory** (module count 13) because
its primary domain is request/loan recovery; it ALSO unassigns Maintenance
issues, but it is **not** counted again under Maintenance (module count 4).
Module sums (13 + 4) therefore equal the Phase 1 total precisely.
**NEEDS APPROVAL**: the per-RPC error-code set, and the following refinements
identified during this mapping (recommendations, not silent changes):
- #13 `add_issue_comment`: whether commenting on closed issues is allowed
  (r5 currently refuses) — already in the decision register.
- #16 `recover_departed_member_records`: consider splitting into
  `recover_member_requests` / `recover_member_loans` / `unassign_member_issues`
  for narrower locks — recommended for Developer 01's review.

---

## 3. Five-module mapping matrix

### A. Shared Inventory Management — COVERED by r5

| Aspect | Design |
|---|---|
| Tables | `household_items`, `item_requests`, `item_activity` |
| RPCs | #1–#5, #8–#11, #16 (shared, allocated here), #17 — **13 allocated** |
| Reads | RLS SELECT: active/archived items, requests, activity (member) |
| Writes | RPC-only (no client INSERT/UPDATE/DELETE grants) |
| Auth rules | Member view/create/edit/stock; admin archive/approve/reject/fulfil/borrow; requester-or-admin return |
| Workflows | Consumable `pending→approved→fulfilled`; asset `pending→approved→borrowed→returned`; archive guards; departure recovery |
| History | `item_activity` append-only (RPC-written) |
| Isolation | Composite FKs; household-first locks; RLS on `household_id` |
| Missing | — |

### B. Shared Shopping Lists — NOT COVERED (PROPOSED, NEEDS APPROVAL)

Demo model (VERIFIED in `demoData.ts`): lists, items with
quantity/unit/estimated price (sen)/category/notes/added-by, statuses
needed/purchased/unavailable, claim/release, purchase attribution, per-list
progress and totals.

Proposed tables:
- `shopping_lists` (`id`, `household_id`, `name`, `created_by`, timestamps; UNIQUE `(household_id, lower(btrim(name)))`)
- `shopping_items` (`id`, `household_id`, `list_id`, `name`, `quantity`, `unit`, `estimated_price_sen int null`, `category`, `notes`, `status check in ('needed','purchased','unavailable')`, `added_by`, `claimed_by`, `purchased_by`, `purchased_at`, timestamps; composite FKs `(list_id, household_id)` and category-checked)
- `shopping_activity` or reuse of the shared activity table design

Proposed RPCs: `create_shopping_list`, `rename_shopping_list`, `remove_shopping_list`, `add_shopping_item`, `update_shopping_item`, `remove_shopping_item`, `set_shopping_item_status`, `toggle_shopping_item_claim` (8 — subject to the same justification pattern).

Integration rules (VERIFIED decisions): purchasing here **never** touches
`household_items` stock and creates **no** finance records.

Missing: everything above (tables, RPCs, RLS, activity integration).

### C. Facility Bookings — NOT COVERED (PROPOSED, NEEDS APPROVAL)

Demo model (VERIFIED): facilities with maintenance flag; 1-hour slots between
09:00–22:00; bookings with date/start-hour/member/notes; statuses
upcoming/completed/cancelled; cancellation reason + actor; overlap prevention;
past prevention; cancelled bookings never block.

Proposed tables:
- `facilities` (`id`, `household_id`, `name`, `description`, `available boolean`, timestamps; UNIQUE `(household_id, lower(btrim(name)))`)
- `facility_bookings` (`id`, `household_id`, `facility_id`, `booking_date date`, `start_hour int CHECK 9..21`, `booked_by`, `notes`, `status check in ('upcoming','completed','cancelled')`, `cancelled_by`, `cancellation_reason`, timestamps)
  - **Overlap prevention**: exclusion constraint using `tstzrange(start, start + interval '1 hour') &&` per facility for non-cancelled bookings — the r5-style database-level guarantee; a partial unique index `(facility_id, booking_date, start_hour) WHERE status <> 'cancelled'` is the simpler alternative (**NEEDS APPROVAL** on mechanism).
  - Past-date enforcement via CHECK against a definer function or RPC-only writes.

Proposed RPCs: `add_facility`, `update_facility`, `set_facility_availability`, `create_facility_booking`, `reschedule_facility_booking`, `cancel_facility_booking`, `admin_cancel_facility_booking` (7; the admin variant could fold into the cancel RPC with a role check — **NEEDS APPROVAL**).

Missing: everything above.

### D. House Rules — NOT COVERED (PROPOSED, NEEDS APPROVAL)

Demo model (VERIFIED): 7 fixed categories, normal/important priority, effective
date, explanation, revision history (append-only), archive/restore,
per-revision acknowledgements (member + revision + timestamp), re-acknowledgement
after material edits, duplicate-acknowledgement idempotency, read-receipt framing.

Proposed tables:
- `house_rules` (`id`, `household_id`, `current_revision int`, `archived_at`, `archived_by`, timestamps)
- `house_rule_revisions` (`rule_id`, `household_id`, `revision int`, `title`, `text`, `category`, `priority`, `effective_date`, `explanation`, `edited_by`, `edited_at`; PK `(rule_id, revision)`; composite FK — append-only)
- `rule_acknowledgements` (`rule_id`, `household_id`, `user_id`, `revision`, `acknowledged_at`; PK `(rule_id, user_id, revision)`; UNIQUE `(rule_id, user_id, current revision)` enforced via partial index or RPC idempotency)

Proposed RPCs: `create_house_rule`, `update_house_rule` (bumps revision, requires re-ack), `archive_house_rule`, `restore_house_rule`, `acknowledge_house_rule` (revision-checked, idempotent) (5).

Missing: everything above.

### E. Maintenance Reporting — COVERED by r5

| Aspect | Design |
|---|---|
| Tables | `household_issues`, `issue_updates` |
| RPCs | #12–#15 — **4 allocated**; #16 (`recover_departed_member_records`) is shared and counted once under Inventory, not here |
| Reads/Writes | RLS reads; RPC-only writes (comments too) |
| Auth rules | Member report/comment/view; admin assign/status/resolve/close |
| Workflows | `open → in_progress → resolved → closed`; reopen `resolved → in_progress`; skip path `open → resolved` |
| History | `issue_updates` append-only; reporter preserved with snapshots |
| Isolation | Composite FK to `household_issues(id, household_id)` |
| Missing | — |

---

## 4. Migration implications (PROPOSED, NEEDS APPROVAL)

The reserved range `00030–00039` currently plans five migrations (00030–00034)
for Inventory + Maintenance. Adding the three unmapped modules requires
additional migrations — options:

1. Fit inside `00035–00039` (five remaining numbers — tight but feasible:
   ~2 migrations for Shopping, 2 for Bookings, 1 for Rules).
2. Request an extended reservation from Developer 01 (e.g. `00040–00049`).

**Recommendation**: option 2 — keeps each module's tables/security/RPCs
cohesive and leaves room for review amendments. **NEEDS APPROVAL.**
