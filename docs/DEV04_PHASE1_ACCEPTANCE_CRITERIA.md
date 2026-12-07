# Developer 04 — Phase 1 Workflow and Acceptance Criteria (Household Resources)

Status: PROPOSED — companion to `DEV04_PHASE1_DATABASE_DESIGN_PROPOSAL.md` (r5).
This document defines the user-facing workflows and acceptance criteria for Phase 1.
It is documentation only; no schema, RPC, service or UI changes are implied to exist yet.
Lifecycle names, statuses and permission boundaries follow the r5 proposal; where a
product decision is still open with Developer 01 it is marked **OPEN (§16.x)** and the
criteria here describe the currently proposed behaviour, not an approved decision.

Label key: **PROPOSED** = future behaviour pending approval/implementation;
**OPEN** = unresolved decision tracked in the design proposal §16.

---

## Feature 1 — Shared Items and Inventory

### Purpose and user workflow
Members register what the household owns (assets and consumables) so everyone can
see what exists, where it is, and whether it is usable. PROPOSED workflow: member
opens the Shared Items section → searches/filters → views a detail modal → adds or
edits items → admins archive obsolete items.

### Member actions (PROPOSED)
- View the active-item list; search by name/location; filter by category.
- View item details (description, category, location, kind, quantity/availability, added-by snapshot).
- Create an item (asset or consumable) via the create RPC.
- Edit display fields (name, description, category, location, condition) via the update RPC — NOT quantities.

### Admin/owner actions (PROPOSED)
- Everything members can do, plus: archive an item (refused while pending requests or outstanding loans exist).

### Input fields and validation rules (PROPOSED)
| Field | Rule |
|---|---|
| Name | required; trimmed 1–120 chars; unique among active items in the household (unique index; OPEN §16.2 on duplicate policy for consumables) |
| Description | optional; ≤ 2000 chars (UI cap; DB stores text) |
| Category | required; one of the approved value set (OPEN §16.2) |
| Location | optional; ≤ 120 chars |
| Item kind | required; `asset` or `consumable` |
| Quantity | required; integer ≥ 1 on create |
| Available quantity (asset) | RPC sets `= quantity` by default; lower initial value OPEN (§16.4) |
| Minimum stock (consumable) | integer ≥ 0; must be 0 for assets (`ITEM_KIND` CHECK) |

### Successful scenarios (PROPOSED)
1. Member creates an asset "Rice cooker" → item appears in the list with available = quantity; `item_created` activity written.
2. Member creates a consumable "Dish soap" quantity 3, minimum 2 → appears with derived stock status `in_stock`.
3. Member edits an asset's location → change saved; `item_updated` activity written.
4. Admin archives an item with no pending requests or loans → item leaves default lists, remains in history; `item_archived` activity written.

### Invalid-input scenarios (PROPOSED)
1. Empty name → validation error, no RPC call.
2. Name > 120 chars → rejected.
3. Missing category → rejected.
4. Duplicate active name in household → RPC error `DUPLICATE_ITEM_NAME`.
5. Negative or non-integer quantity → `INVALID_QUANTITY`.
6. Minimum stock set on an asset → `INVALID_MINIMUM_STOCK`.
7. Editing an archived item → `ITEM_ARCHIVED`.
8. Forging `created_by` → impossible (RPC derives identity); request fails.

### Empty and error states (PROPOSED)
- No items: empty state with "add first item" call to action.
- No filter matches: filtered-result empty state with reset.
- RPC/network error: error state with retry; classified error message; no partial list mutation.
- Supabase unconfigured: configuration-error state (shared `SUPABASE_CONFIG_ERROR` pattern).

### Permission restrictions (PROPOSED)
View/create/edit: any active household member. Archive: owner/admin only (`NOT_AUTHORISED` otherwise). Archived items: visible only through history views (excluded from default lists). All enforcement is DB-side; UI affordances are guidance only.

### Status transitions (PROPOSED)
Item states: `active` ⇄ (admin archive) `archived` (one-way in Phase 1; un-archiving OPEN §16.2). Availability and stock are computed values, not stored states.

### Activity/history requirements (PROPOSED)
`item_created`, `item_updated`, `item_archived` rows written inside the same RPC transaction as the change. History survives archival and is immutable to clients.

### Acceptance criteria (PROPOSED)
- AC-1.1 A member can create an asset and see it listed with correct availability.
- AC-1.2 A member can create a consumable and see derived stock status.
- AC-1.3 A member can edit display fields; the edit is recorded in activity.
- AC-1.4 A member cannot archive an item (no UI affordance; RPC rejects).
- AC-1.5 An admin can archive an item only when no pending requests/outstanding loans exist.
- AC-1.6 Archived items disappear from default lists but remain reachable in history.
- AC-1.7 Search and category filter return correct subsets; empty filters show empty states.
- AC-1.8 All writes clear/show errors without corrupting list state; state is keyed by `activeHouseholdId`.

### Test scenarios (PROPOSED)
- T-1.1 Create asset → appears; activity contains `item_created`.
- T-1.2 Create consumable with minimum stock → derived status correct.
- T-1.3 Duplicate name rejected with friendly error.
- T-1.4 Member archive attempt → `NOT_AUTHORISED`.
- T-1.5 Admin archive with pending request → `ITEM_OPEN_REQUESTS`.
- T-1.6 Admin archive with outstanding loan → `ITEM_LOAN_OUTSTANDING`.
- T-1.7 Search "vacuum" returns only matching items.
- T-1.8 Household switch clears item state (no stale list).

---

## Feature 2 — Supplies and Stock Tracking

### Purpose and user workflow
Track consumable stock levels and surface low/out-of-stock supplies. PROPOSED workflow: member opens Supplies → sees derived stock badges → adjusts quantity via restock/usage actions → admin monitors low-stock summary on the overview.

### Member actions (PROPOSED)
- View consumables with quantity, minimum stock, and derived status (`in_stock` / `low` / `out`).
- Adjust stock via `adjust_item_stock` (+ restock / − usage) with optional reason.
- Filter by stock status; search by name/location.

### Admin/owner actions (PROPOSED)
Same as members (no extra role needed for adjustments). Owner/admin additionally uses `correct_asset_quantity` — **assets only**, not supplies (§12.3 of the design proposal).

### Input fields and validation rules (PROPOSED)
| Field | Rule |
|---|---|
| Adjustment delta | non-zero integer; result must keep `quantity >= 0` (checked under item lock) |
| Reason | optional; ≤ 500 chars (recorded in the activity row) |

Derived stock status is NEVER stored or directly editable — any UI implying an editable status field is invalid.

### Successful scenarios (PROPOSED)
1. Member restocks dish soap +2 → quantity updates; status recomputes; `stock_adjusted` activity with delta +2.
2. Member records usage −1 → quantity decrements; status may become `low` or `out`.
3. Usage that would drive stock below zero → rejected `INSUFFICIENT_STOCK`; nothing changes.

### Invalid-input scenarios (PROPOSED)
1. Delta 0 or non-integer → rejected client-side and by `INVALID_QUANTITY_DELTA`.
2. Adjustment on an asset → `ITEM_NOT_STOCK_TRACKED`.
3. Adjustment on an archived item → `ITEM_ARCHIVED`.
4. Direct client UPDATE of quantity outside the RPC → impossible (no UPDATE grant).

### Empty and error states (PROPOSED)
- No tracked supplies: empty state explaining how to add one (enable consumable kind at creation).
- No status-filter matches: filtered empty state.
- RPC error: error state with retry; quantity list unchanged.

### Permission restrictions (PROPOSED)
Adjustments: any active member (RPC membership check). There are no admin-only stock actions for consumables.

### Status transitions (PROPOSED)
Derived only: `out` (quantity 0) → `low` (quantity ≤ minimum_stock) → `in_stock`; reversible purely by quantity changes. No stored status.

### Activity/history requirements (PROPOSED)
Every adjustment writes `stock_adjusted` with `quantity_delta` and reason in the same transaction.

### Acceptance criteria (PROPOSED)
- AC-2.1 Stock status is derived from quantity vs minimum and never directly editable.
- AC-2.2 Restock/usage updates quantity atomically and writes activity with the delta.
- AC-2.3 Stock can never go negative (RPC conditional update + CHECK).
- AC-2.4 Asset adjustments are rejected with a kind-specific error.
- AC-2.5 Status filters return the correct subset; counts on the overview match the list.
- AC-2.6 Concurrent adjustments serialise on the item lock; no lost updates.

### Test scenarios (PROPOSED)
- T-2.1 +2 restock → status moves out → low → in_stock at the right thresholds.
- T-2.2 Usage to zero → status `out`.
- T-2.3 Over-draw rejected; state unchanged.
- T-2.4 Asset adjustment attempt → `ITEM_NOT_STOCK_TRACKED`.
- T-2.5 Two concurrent adjustments → final quantity equals sum of both (no lost update).
- T-2.6 Every adjustment produces exactly one activity row.

---

## Feature 3 — Shared Item Requests

### Purpose and user workflow
Members request items; admins decide; consumables are fulfilled (stock deducted once), assets are borrowed and returned (availability moved, restored once). PROPOSED — per the r5 split lifecycles (§12.1 of the design proposal).

### Member actions (PROPOSED)
- View requests (own and household-wide) with status badges; filter by status.
- Submit a request for an active item with quantity + note (`submit_item_request`).
- Cancel their OWN pending request (`cancel_item_request`, pending only; inclusion OPEN §16.2).
- Confirm the return of an asset they borrowed and are still members for (`return_item_request`).

### Admin/owner actions (PROPOSED)
- Approve / reject pending requests (`approve_item_request` / `reject_item_request`).
- Fulfil approved consumable requests (`fulfil_item_request` — stock deducted here, once).
- Mark approved asset requests as borrowed (`borrow_item_request` — availability deducted here, once).
- Confirm returns for any borrowed asset (including for departed requesters — see Feature 5 recovery).

### Input fields and validation rules (PROPOSED)
| Field | Rule |
|---|---|
| Item | required; must be an active item in the caller's household (composite FK + RPC revalidation) |
| Quantity | required; integer ≥ 1; ≤ available stock (consumable) or available quantity (asset) at submission — and revalidated at fulfilment/borrow time |
| Note | optional; ≤ 500 chars |

### Lifecycle (PROPOSED — authoritative; mirrors design §12.1)
Consumables: `pending → approved → fulfilled` (terminal), `pending → rejected`, `pending → cancelled`.
Assets: `pending → approved → borrowed → returned` (terminal), plus the same reject/cancel-from-pending paths.
Approval reserves nothing; fulfilment/borrowing revalidates availability transactionally. A consumable can never enter `borrowed`/`returned`; an asset can never enter `fulfilled`.

### Successful scenarios (PROPOSED)
1. Member requests 1 dish soap (stock 3) → `pending`; admin approves; admin fulfils → stock 2, request `fulfilled`, activity rows for submit/approve/fulfil.
2. Member requests the vacuum (asset) → approved → borrowed (available 0 of 1) → requester returns → available 1, request `returned`.
3. Requester cancels their own pending request → `cancelled` (if approved into Phase 1).

### Invalid-input scenarios (PROPOSED)
1. Requesting more than available → `REQUEST_QUANTITY_EXCEEDS_AVAILABILITY`.
2. Requesting an archived item → `ITEM_ARCHIVED`.
3. Fulfilling a request that is `pending` (not approved) → `REQUEST_NOT_OUTSTANDING`.
4. Fulfilling an asset request / borrowing a consumable request → `REQUEST_KIND_MISMATCH`.
5. Fulfilling with insufficient stock at fulfilment time (raced between approve and fulfil) → `INSUFFICIENT_STOCK` — approval reserved nothing.
6. Returning a request that is not `borrowed` → `REQUEST_NOT_OUTSTANDING`; second return attempt → same error (availability restored exactly once).
7. Non-requester, non-admin attempting return → `NOT_AUTHORISED`.
8. Cancelling someone else's request → `NOT_REQUEST_OWNER`.
9. Client-supplied `requested_by`/household ids → ignored/rejected; identity and scope derived server-side.

### Empty and error states (PROPOSED)
- No requests / no status matches: empty states.
- RPC errors: classified messages; list state unchanged on failure.

### Permission restrictions (PROPOSED)
View/submit/cancel-own: any active member. Approve/reject/fulfil/borrow: owner/admin only. Return: original requester (if still a member) or owner/admin. No direct table INSERT/UPDATE on requests for anyone.

### Activity/history requirements (PROPOSED)
`request_submitted`, `request_approved`, `request_rejected`, `request_cancelled`, `request_fulfilled`, `request_borrowed`, `request_returned` — each written in the same transaction as its transition; immutable.

### Acceptance criteria (PROPOSED)
- AC-3.1 The two lifecycles are strictly separated by item kind; no cross-kind transition is possible.
- AC-3.2 Stock/availability changes happen exactly once per request, at fulfilment/borrow, and are restored exactly once at return.
- AC-3.3 Approval never changes quantities.
- AC-3.4 Fulfilment/borrow revalidates availability under lock; raced-shortage fails cleanly.
- AC-3.5 Only pending requests can be cancelled/rejected; only approved can be fulfilled/borrowed; only borrowed can be returned.
- AC-3.6 Duplicate fulfilment/borrow/return attempts fail without side effects.
- AC-3.7 All transitions write exactly one activity row each.
- AC-3.8 Requester and decider identities are server-derived and preserved (with name snapshots).

### Test scenarios (PROPOSED)
- T-3.1 Full consumable lifecycle → stock −1 exactly once; terminal `fulfilled`.
- T-3.2 Full asset lifecycle → availability out and back exactly once; terminal `returned`.
- T-3.3 Cross-kind attempts rejected (`REQUEST_KIND_MISMATCH`).
- T-3.4 Fulfil-after-raced-shortage → `INSUFFICIENT_STOCK`; request stays approved.
- T-3.5 Double return attempt → second fails; availability unchanged.
- T-3.6 Non-admin approve attempt → `NOT_AUTHORISED`.
- T-3.7 Cancel of non-pending → `REQUEST_ALREADY_RESOLVED`.
- T-3.8 Concurrent fulfilment of two approved requests for the last unit → exactly one succeeds.

---

## Feature 4 — Household Issues Reporting

### Purpose and user workflow
Members report broken/faulty household problems; admins triage (assign, progress) and resolve. PROPOSED workflow: member opens Issues → reports with title/description/category/priority → admin assigns and works the status ladder → reporter and household follow the history.

### Member actions (PROPOSED)
- View issues (all household issues; filter by status).
- Report an issue (`report_household_issue`) — status starts `open`, unassigned.
- Add comments via `add_issue_comment` (the only comment write path; no direct INSERT — Developer 01 decision).

### Admin/owner actions (PROPOSED)
- Assign/reassign/unassign a responsible member (`assign_household_issue`; assignee must hold active membership).
- Change status via `set_issue_status` (transition map in §12.2 of the design proposal).
- Resolve (with resolution summary/note) and close.

### Input fields and validation rules (PROPOSED)
| Field | Rule |
|---|---|
| Title | required; trimmed 1–120 chars |
| Description | required; 1–2000 chars |
| Category | required; approved value set (OPEN §16.2) |
| Priority | required; `low`/`medium`/`high`/`urgent` |
| Comment note | required, 1–1000 chars (`NOTE_REQUIRED` when blank) |
| Assignment | valid active member of the household or NULL (unassign) |

### Successful scenarios (PROPOSED)
1. Member reports "Kitchen tap leaking" (plumbing, high) → `open`; reporter attribution captured server-side.
2. Admin assigns Mei Ling → `assigned` history row; assignee validated as a current member.
3. Admin moves open → in_progress → resolved (resolution note) → closed; each step writes its history row.
4. Member comments on an open issue → `commented` row authored by them, derived server-side.

### Invalid-input scenarios (PROPOSED)
1. Blank/over-length title or description → validation error / `INVALID_ISSUE_FIELDS`.
2. Missing category/priority → rejected.
3. Assigning a non-member → `ASSIGNEE_NOT_A_MEMBER`.
4. Assigning to a closed issue → `ISSUE_CLOSED`.
5. Invalid transition (e.g. open → closed directly, resolved → open) → `INVALID_STATUS_TRANSITION`.
6. Resolving without a required resolution note → `RESOLUTION_NOTE_REQUIRED`.
7. Member attempting assignment/status change → `NOT_AUTHORISED`.
8. Commenting on a closed issue → `ISSUE_CLOSED` (OPEN §16.6 whether this should be allowed).

### Empty and error states (PROPOSED)
- No issues / no filter matches: empty states.
- Error state with retry on RPC failure; history modal unchanged on failure.

### Permission restrictions (PROPOSED)
View/report/comment: any active member. Assign/status/resolve/close: owner/admin only (member resolution variant OPEN §16.3). Reporter identity is immutable.

### Status transitions (PROPOSED)
`open → in_progress → resolved → closed` (terminal); `open → resolved` skip path; `resolved → in_progress` reopen until closed. Every transition recorded (`from_status`/`to_status`).

### Activity/history requirements (PROPOSED)
All history (comments AND administrative events) lives in `issue_updates`, written only by RPCs; administrative event types only by admin RPCs; immutable to clients. No initial `reported` event exists (attribution on the issue row) — OPEN §16.1.

### Acceptance criteria (PROPOSED)
- AC-4.1 A member can report an issue that appears immediately with `open` status and correct attribution.
- AC-4.2 Only admins can assign/progress/resolve/close; members can comment and view.
- AC-4.3 Comment history and administrative history are complete, ordered, and immutable.
- AC-4.4 Invalid transitions are rejected without state changes.
- AC-4.5 Assignee must be an active household member at assignment time.
- AC-4.6 Status/timestamps stay consistent (resolved implies resolved_at; closed implies closed_at).

### Test scenarios (PROPOSED)
- T-4.1 Report → list + detail show `open`, reporter snapshot correct.
- T-4.2 Full admin lifecycle → four history rows in order with correct from/to statuses.
- T-4.3 Member assign attempt → `NOT_AUTHORISED`.
- T-4.4 Assign departed member → `ASSIGNEE_NOT_A_MEMBER`.
- T-4.5 Direct open→closed attempt → `INVALID_STATUS_TRANSITION`.
- T-4.6 Comment on closed issue → `ISSUE_CLOSED` (per current proposal; OPEN).
- T-4.7 Reopen resolved → in_progress works; closed is terminal.

---

## Feature 5 — Maintenance Tracking and Resolution History

### Purpose and user workflow
The operational view over issues: who is responsible, what priority/status each problem has, and the complete resolution trail. PROPOSED workflow: admin/overview opens Issues & Maintenance → triages by priority → works assignments → reviews resolution history per issue; household activity feed aggregates events.

### Member actions (PROPOSED)
- View the maintenance list (status filter, priority-sorted).
- View assigned responsibility per issue ("assigned to me" view).
- Read resolution notes and full status-change history.
- See activity-feed entries for issue events.

### Admin/owner actions (PROPOSED)
- Everything in Feature 4's admin set, plus departed-member recovery (`recover_departed_member_records`): reject/cancel the departed member's pending requests, administratively return their borrowed assets (availability restored exactly once, admin recorded as actor with `member_departure_recovered` activity), unassign their issues (`auto_unassigned` history row). Nothing is deleted (§8.5 of the design proposal).

### Input fields and validation rules (PROPOSED)
Recovery takes a departed member's user id; the RPC verifies the member is NOT active (`MEMBER_STILL_ACTIVE` otherwise). Other inputs as Feature 4.

### Successful scenarios (PROPOSED)
1. Admin filters `in_progress` and resolves the highest-priority issue with a note → status + history + activity update atomically.
2. Member leaves the household while assigned an open issue → admin runs recovery → issue shows unassigned with `auto_unassigned` history; reporter/assignee names remain visible via snapshots.
3. Departed member's borrowed asset → recovery returns it: availability restored exactly once, history annotated with the admin as actor.

### Invalid-input scenarios (PROPOSED)
1. Recovery on an active member → `MEMBER_STILL_ACTIVE`.
2. Recovery with nothing outstanding → `NOTHING_TO_RECOVER`.
3. Non-admin recovery → `NOT_AUTHORISED`.

### Empty and error states (PROPOSED)
- No issues in the selected status: empty state.
- Recovery with nothing to do: informative empty result, not an error surface.

### Permission restrictions (PROPOSED)
All maintenance administration: owner/admin. Recovery: owner/admin, target must be departed. History readable by all members; immutable for everyone.

### Status transitions (PROPOSED)
As Feature 4, plus recovery-driven transitions: pending **and approved** requests → rejected (recovery; no quantity involvement since approval reserves nothing), borrowed loan → returned (recovery; availability restored exactly once), assigned issue → unassigned (non-status event).

### Activity/history requirements (PROPOSED)
Recovery writes annotated history rows (`member_departure_recovered` activity; `auto_unassigned` issue update); original attributions untouched; snapshots preserve departed members' names.

### Acceptance criteria (PROPOSED)
- AC-5.1 The maintenance view reflects priority-sorted, status-filtered issues matching the detail records.
- AC-5.2 Resolution history shows every status change with actor, timestamp and note.
- AC-5.3 Departed-member recovery handles pending requests, approved requests, borrowed assets and assignments without deleting anything.
- AC-5.4 Recovered asset loans restore availability exactly once.
- AC-5.5 Recovery records the admin as actor and preserves the departed member's attribution snapshots.
- AC-5.6 Recovery on an active member is refused.

### Test scenarios (PROPOSED)
- T-5.1 Priority sort: urgent before high before medium before low.
- T-5.2 History completeness: N transitions → N rows + comments interleaved chronologically.
- T-5.3 Recovery of a departed borrower → availability restored once; `returned` with recovery annotation.
- T-5.4 Recovery of departed member's pending request → rejected with annotation.
- T-5.5 Recovery target still active → `MEMBER_STILL_ACTIVE`.
- T-5.6 Member attempts recovery → `NOT_AUTHORISED`.

---

## Cross-feature scenarios (PROPOSED)

| # | Scenario | Expected outcome (PROPOSED) |
|---|---|---|
| X-1 | Member requests a consumable item | Request `pending`; no quantity change yet (approval reserves nothing) |
| X-2 | Admin approves and fulfils that request | Approve: no quantity change. Fulfil: stock −requested exactly once; request `fulfilled`; three activity rows (submitted/approved/fulfilled) |
| X-3 | Member borrows an asset (via admin approve + borrow) | `available_quantity` −1 exactly once at borrow; owned quantity unchanged; request `borrowed` |
| X-4 | Member returns the asset | Availability +1 exactly once; request `returned`; actor = requester (if still a member) |
| X-5 | Two members attempt to borrow the last available unit | Household → item lock serialises them; first succeeds, second gets `INSUFFICIENT_AVAILABILITY`; no negative availability, no lost update |
| X-6 | Member reports a maintenance issue | Issue `open`, reporter snapshot captured; no initial history row (OPEN §16.1) |
| X-7 | Admin assigns and resolves that issue | Assignment validated against active membership; transitions recorded; resolution note stored; history complete |
| X-8 | Member leaves the household with pending requests and an assigned issue | Feature tables reference `profiles`, never `household_members`, so membership removal is not blocked by feature-table FKs; however the direct-membership-DELETE concurrency race remains OPEN (§16.9(b)) pending Developer 01's decision. History keeps snapshots; admin recovery closes the pending request, returns any borrowed asset (once), unassigns the issue — all annotated, nothing deleted |
| X-9 | Admin archives an item while a request references it | Archive refused (`ITEM_OPEN_REQUESTS`) while pending/borrowed states exist |
| X-10 | Account of a historic actor is deleted | Actor ids null out via SET NULL; `*_name` snapshots keep attribution; no rows are lost |

---

## Unresolved product decisions referenced here (all tracked in the design proposal §16)

- Issue-creation history event (none in this design) — OPEN §16.1.
- Request `cancelled` state inclusion; final value sets — OPEN §16.2.
- Recovery RPC shape; member issue-resolution rights; reopen-after-close — OPEN §16.3.
- Lower initial asset availability; manual availability correction — OPEN §16.4.
- Name-snapshot write-once policy — OPEN §16.5 (recommended).
- Commenting on closed issues — OPEN §16.6.
- Locking-protocol sign-off and the direct-membership-DELETE race decision — OPEN §16.9.

These acceptance criteria describe the currently PROPOSED behaviour; Developer 01's decisions may amend specific criteria before implementation.
