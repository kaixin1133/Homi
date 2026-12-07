# Developer 04 — Complete Database Design Handover (H-13)

Status: **APPROVED WITH REQUIRED CHANGES — changes applied (H-15); design
verification and contract alignment complete (H-15.1/H-16).** Awaiting
Developer 01's final review and implementation approval. Nothing is
implemented or deployed. Date: 2026-12-06. Migration numbering (agreed):
Phase 1 `00030–00033`; reserved `00034–00039`; Phase 2 `00040–00049`.

Documents in this handover:
1. `DEV04_PHASE1_DATABASE_DESIGN_PROPOSAL.md` (r5 + §13.1 addendum) — Inventory & Maintenance (Phase 1)
2. `DEV04_PHASE2_SHOPPING_LISTS_DATABASE_DESIGN.md` — Shopping Lists (Phase 2)
3. `DEV04_PHASE2_FACILITY_BOOKINGS_DATABASE_DESIGN.md` — Facility Bookings (Phase 2)
4. `DEV04_PHASE2_HOUSE_RULES_DATABASE_DESIGN.md` — House Rules (Phase 2, incl. acknowledgement correction)
5. `DEV04_OUTSTANDING_TECHNICAL_DECISIONS.md` — D1–D9, P1–P10 register
6. This handover
Supporting: `DEV04_DATABASE_PROPOSAL_COMPARISON.md`, `DEV04_FIVE_MODULE_DATABASE_MAPPING.md`, `DEV04_CORE_INTEGRATION_REQUIREMENTS.md`.

---

## 1. Five-module summary

| Module | Phase | Tables (count) | Table list | RPCs | Status |
|---|---|---|---|---|---|
| Shared Inventory (items, requests, activity) | **1** | 3 | `household_items`, `item_requests`, `item_activity` | 13 (create/update/adjust/archive/submit/approve/reject/cancel/fulfil/borrow/return/recover/correct — **includes the shared `recover_departed_member_records` RPC, allocated to this module's count**) | PROPOSED (r5) |
| Maintenance Reporting (issues, updates) | **1** | 2 | `household_issues`, `issue_updates` | 4 (report/comment/assign/status — `recover_departed_member_records` is a **shared RPC counted once, under Inventory**; it also unassigns this module's issues) | PROPOSED (r5) |
| Shared Shopping Lists | 2 | 2 | `shopping_lists`, `shopping_items` | 8 | PROPOSED (new) |
| Facility Bookings | 2 | 2 | `facilities`, `facility_bookings` | 6 | PROPOSED (new) |
| House Rules | 2 | 3 | `house_rules`, `house_rule_revisions`, `rule_acknowledgements` | 5 | PROPOSED (new; acknowledgement strategy corrected) |
| **Total** | | **13 tables** | | **36 RPCs** (Phase 1: 17 = 13 + 4; Phase 2: 19 = 8 + 6 + 5) | |

Phase 1 = **17 RPCs** (13 item-domain incl. `correct_asset_quantity` + 4
issue-domain; exact justification in the mapping doc §2). **Note on
`recover_departed_member_records`: it is ONE shared RPC — counted once, in the
Phase 1 total, and allocated to the Inventory module's count of 13. It serves
both modules (closes requests AND unassigns issues), but is NOT counted again
under Maintenance (4 RPCs). Phase 2 = 19 RPCs (Shopping 8 + Bookings 6 +
Rules 5 — H-14.1 reconciled the Bookings count to 6; slot completion is
read-derived). Total **36**. Module sums (13 + 4 + 8 + 6 + 5) equal the
total exactly because recovery is counted once.

## 2. Table inventory (13 tables)

All tables: UUID PKs, `timestamptz` timestamps, `household_id` household
anchoring, composite FKs `(child_id, household_id) → parent(id, household_id)`
for cross-household isolation, RLS enabled at creation, least-privilege grants
(SELECT-only for clients), all mutations via SECURITY DEFINER RPCs with the
household → parent → child locking order, and activity/history rows written
inside the mutating transaction.

House rules additionally: revision-history pattern with
`(rule_id, household_id, revision)` PK on `house_rule_revisions`, and
acknowledgements in `rule_acknowledgements` using a **surrogate `id` primary
key** with a **nullable `user_id` reference (`ON DELETE SET NULL`) plus an
immutable server-generated `user_name` snapshot**, a **composite FK from
`(rule_id, household_id, revision)` to the revisions table**, and a
**partial unique index `(rule_id, household_id, user_id, revision)
WHERE user_id IS NOT NULL`** preventing duplicate acknowledgements while
allowing history to survive account deletion (corrected strategy — see
Phase 2 House Rules doc §1/§3).

## 3. RPC inventory

**Phase 1 (17)**: `create_household_item`, `update_household_item`,
`adjust_item_stock`, `archive_household_item`, `submit_item_request`,
`approve_item_request`, `reject_item_request`, `cancel_item_request`,
`fulfil_item_request`, `borrow_item_request`, `return_item_request`,
`report_household_issue`, `add_issue_comment`, `assign_household_issue`,
`set_issue_status`, `recover_departed_member_records`, `correct_asset_quantity`.

**Phase 2 (19)**: Shopping 8 (`create_shopping_list`, `rename_shopping_list`,
`remove_shopping_list`, `add_shopping_item`, `update_shopping_item`,
`remove_shopping_item`, `set_shopping_item_status`, `toggle_shopping_item_claim`);
Bookings 6 (`add_facility`, `update_facility`, `set_facility_availability`,
`create_facility_booking`, `reschedule_facility_booking`,
`cancel_facility_booking` — admin path via server-derived role check);
Rules 5 (`create_house_rule`, `update_house_rule`, `archive_house_rule`,
`restore_house_rule`, `acknowledge_house_rule`).

Every RPC: authorisation (actor + role where applicable), household isolation
derived from locked rows, transaction boundary = one mutation + its history,
post-lock state revalidation, named error contracts. Function-by-function
justification: mapping doc §2 (Phase 1) and each Phase 2 document §3.

## 4. Authorisation and security

- Members: view everything in their household; create shopping items,
  bookings, issue reports, comments; acknowledge rules; claim/release;
  adjust stock; cancel/reschedule own records.
- Admin/owner: archive/restore items and rules, approve/reject/fulfil/borrow
  requests, assign and progress issues, recover departed members, correct
  asset quantities, manage facilities and availability, admin-cancel bookings.
- RLS: SELECT-only client grants everywhere; RPC-only writes; departed and
  non-members refused by shared membership revalidation.
- Acknowledgements are read receipts, never legal agreement or enforcement.

## 5. Concurrency

Fixed household → parent → child locking order across all RPCs; post-lock
state revalidation; conditional quantity updates (no negative stock,
`QUANTITY_BELOW_BORROWED` refusal); partial unique overlap index for bookings
(P2); PK-based idempotent acknowledgements (corrected strategy, P9);
status-machine guards make duplicate transitions impossible.

## 6. Migration dependencies

Phase 1: `00030` (item tables + security), `00031` (issue tables + security),
`00032` (triggers), `00033` (17 RPCs) — order guaranteed (RPCs last).
Phase 2 (H-15 Correction G numbering): `00040` (shopping tables + security),
`00041` (shopping RPCs), `00042` (facility tables + security),
`00043` (facility RPCs), `00044` (house-rules tables + security),
`00045` (house-rules RPCs), `00046` (shared `household_activity`) — each
tables+security then RPCs; depends on 00001/00002/00003 Core objects, the
hardened Core baseline, and `00046` existing before any Phase 2 RPC that
writes activity. `00034–00039` reserved; `00047–00049` spare.

## 7. Decision status (see `DEV04_OUTSTANDING_TECHNICAL_DECISIONS.md` for the full register)

**CONFIRMED** (Developer 01 review): D1 (no issue-creation history event),
D3 (recovery shape / admin-only transitions / closed terminal), D4 (availability
semantics), D6 (no comments on closed issues), D7 (prefix search), D8 (no force
correction), D9 protocol (household-first locking), P1 (shopping schema),
P2 (overlap index), P3 (1-hour slots), P4 (server-derived cancellation role —
no `p_admin`), P6/P10 (migration numbering `00030–00033` / `00034–00039` /
`00040–00049`), P11 (shared `household_activity`), P12 (Bookings = 6 RPCs).

**APPLIED — PENDING VERIFICATION** (required changes from the review, applied
to the design documents in H-15 and verified consistent in H-15.1/H-16; the
changes themselves await Developer 01's verification):
D2 canonical category values (`IssueCategory` defined), D5 name snapshots,
P5/P9 House Rules acknowledgement surrogate-PK storage, P7 `completed`
derivation in Asia/Kuala_Lumpur, P8 booking visibility, P13 canonical enums.

**DECIDED (Developer 01 final handoff)**: P14 — Phase 1 does **not** adopt
`household_activity`; `item_activity` (Inventory) and `issue_updates`
(Maintenance) are retained; `household_activity` serves Shopping Lists, Facility
Bookings and House Rules only; a unified feed may be considered later without
restructuring Phase 1. **OPEN (Core)**: D9 sub-item — membership-DELETE race
fix, owned by Developer 01.

No decision beyond the applied review corrections is claimed as approved.

## 7b. H-15.1/H-16 requirement matrix (final verification)

| Developer 01 requirement | Document § implementing it | Result | Remaining dependency |
|---|---|---|---|
| `p_household_id` as untrusted selector on root-level creation RPCs with lock + membership validation | Phase 1 §11.1 + RPC table rows 1/14; Shopping §3 (`create_shopping_list`); Bookings §3 (`add_facility`); Rules §4 (`create_house_rule`) | **PASS** (H-15.1 fixed `add_facility`/`create_house_rule` which lacked it) | none |
| Nullable actor references, SET NULL, immutable snapshots, corrected CHECKs | Shopping §1; Bookings §1 (`booked_by`/`cancelled_by`); Rules §1 (`edited_by`/`archived_by`) | **PASS** | none |
| Acknowledgement history survives account deletion | House Rules §1/§3 (surrogate PK, nullable user + snapshot, partial unique index `WHERE user_id IS NOT NULL`) | **PASS** | none |
| Booking time logic in Asia/Kuala_Lumpur | Bookings §1 (`booking_date`, status), §3 (create/reschedule/cancel guards) | **PASS** | none |
| No `p_admin` on `cancel_facility_booking` | Bookings §3 (server-derived role; distinct activity types) | **PASS** | none |
| Shared `household_activity`: schema, RLS, privileges, append-only, RPC-only writes | Bookings §5b (full table design); referenced by Shopping §5b + Rules §6b | **PASS** | P14 DECIDED: Phase 1 keeps dedicated tables |
| Phase 1 canonical categories, `IssueCategory`, `track_stock` resolution, RPC names, error codes | Phase 1 §5 (`category` CHECKs, `IssueCategory`, `track_stock` resolution), §11 (17 RPC signatures), error contracts doc | **PASS** | none |
| Migration numbering `00030–00033` / `00034–00039` / `00040–00049` | Phase 1 §13/§13.1; all Phase 2 docs' migration sections; Core integration §PR2 | **PASS** | none |
| Service contracts aligned to revised designs (36 RPCs, activity DTOs, typed rejections, `INVALID_ITEM_KIND`, context-layer split) | `DEV04_SERVICE_REPOSITORY_CONTRACTS.md` §0.4/0.5/0.7/5b + module tables; `DEV04_SERVICE_ERROR_CONTRACTS.md` §2–§10 | **PASS** | P11–P13 decisions OPEN |

**No FAIL entries remain.** The only OPEN items are the decision-register
entries listed in §7 above.

## 8. Demo ↔ database correspondence

Every design supports the existing demo workflows (VERIFIED against
`src/dev/household/` — the demo store's actions map one-to-one onto the
proposed RPCs). The demo remains local-fiction; no production integration is
claimed or implemented.
