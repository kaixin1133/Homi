# Developer 04 — Outstanding Technical Decisions Register (H-17 final)

Status: DOCUMENTATION for Developer 01. Date: 2026-12-06. Restructured by
H-17 after Developer 01's **APPROVED WITH REQUIRED CHANGES** review.

**Status legend** (three distinct states, applied consistently):

- **CONFIRMED** — Developer 01 has explicitly approved this decision as design.
- **APPLIED — PENDING VERIFICATION** — a required change from the review has
  been applied to the design documents; the change itself awaits Developer 01's
  verification during implementation/review.
- **OPEN** — undecided; no approval claimed; must not be assumed.

**P14 is DECIDED (not adopted for Phase 1).** All other decisions carry
CONFIRMED or APPLIED — PENDING VERIFICATION status per Developer 01's review.

---

## Phase 1 (Inventory, Requests, Issues/Maintenance)

### D1. Issue-creation history event — CONFIRMED
- **Decision**: `report_household_issue` writes no initial `issue_updates` event; attribution lives on the issue row.
- **Rationale**: the issue row already carries full server-captured attribution; an initial event would add one insert for no information gain.
- **Alternative rejected**: initial `reported` event row.
- **Status**: CONFIRMED. Implementation (Phase 1 RPC) awaits migration approval.

### D2. Category/action value sets; pending-only request cancellation — CONFIRMED (canonical values APPLIED — PENDING VERIFICATION)
- **Decision**: fixed CHECK value sets (`item_kind`, item categories, `IssueCategory`, request/action/update-type lists); `cancel_item_request` (pending-only, requester-only) included in Phase 1.
- **H-15 note**: item and issue **category value sets are now canonical** (Correction F): items `kitchen/cleaning/electronics/furniture/bathroom/other`; `IssueCategory` `plumbing/electrical/appliance/furniture/pest/internet/other`.
- **Status**: decision CONFIRMED; canonical values **APPLIED — PENDING VERIFICATION**.

### D3. Departed-member recovery shape; member resolution rights; reopen-after-close — CONFIRMED
- **Decision**: combined `recover_departed_member_records` RPC with per-record internals; issue transitions admin/owner-only; `closed` is terminal.
- **RPC counting note (H-17.2)**: recovery is ONE shared Phase 1 RPC — counted once in the 17-RPC Phase 1 total, allocated to the Inventory module count (13); it also unassigns Maintenance issues but is not counted again under Maintenance (4). Totals: 13 + 4 = 17 Phase 1; 17 + 19 = 36 overall.
- **Status**: CONFIRMED. Implementation awaits migration approval.

### D4. Asset availability at creation; manual availability correction — CONFIRMED
- **Decision**: RPC defaults `available_quantity = quantity` (lower initial value permitted); admin availability correction via the `availability_changed` action; totals via `correct_asset_quantity`.
- **Status**: CONFIRMED. Implementation awaits migration approval.

### D5. Name-snapshot policy — CONFIRMED (snapshots APPLIED — PENDING VERIFICATION)
- **Decision**: server-generated, write-once `*_name` snapshots (point-in-time attribution) on all Phase 1 and Phase 2 actor columns.
- **Status**: decision CONFIRMED; snapshots **APPLIED — PENDING VERIFICATION**.

### D6. Commenting on closed issues — CONFIRMED
- **Decision**: refused (`ISSUE_CLOSED`); history frozen after closure.
- **Status**: CONFIRMED. Implementation awaits migration approval.

### D7. Fuzzy vs prefix item-name search — CONFIRMED
- **Decision**: prefix `text_pattern_ops` index for Phase 1; trigram deferred.
- **Status**: CONFIRMED. Implementation awaits migration approval.

### D8. Asset quantity correction: force variant — CONFIRMED
- **Decision**: `correct_asset_quantity` strictly refuses totals below borrowed units (`QUANTITY_BELOW_BORROWED`); no force/write-off variant.
- **Status**: CONFIRMED. Implementation awaits migration approval.

### D9. Locking protocol + direct-membership-DELETE race — protocol CONFIRMED / Core race fix OPEN
- **Decision**: household-first lock protocol (household → membership revalidation → parent → child, post-lock revalidation) is the Developer 04 standard.
- **Status**: protocol CONFIRMED. **OPEN sub-item (Developer 01, Core)**: whether Core revokes direct `household_members` DELETE in favour of `manage_household_member` to eliminate the client-DELETE race. Until decided, the race is mitigated by recovery (r5 §8.5) and does not block Phase 1 design.

---

## Phase 2 (Shopping Lists, Facility Bookings, House Rules)

### P1. Shopping schema set — CONFIRMED
- **Decision**: `shopping_lists` + `shopping_items` tables with the 8 proposed RPCs; prices in integer sen; purchasing never touches inventory.
- **Status**: CONFIRMED. Implementation awaits migration approval (`00040–00041`).

### P2. Booking overlap-prevention mechanism — CONFIRMED
- **Decision**: partial unique index `(facility_id, booking_date, start_hour) WHERE status <> 'cancelled'` (fixed 1-hour slots make this sufficient); exclusion constraint deferred until variable-length slots are approved.
- **Status**: CONFIRMED. Implementation awaits migration approval (`00042`).

### P3. Facility booking slot model — CONFIRMED
- **Decision**: fixed 1-hour slots, 09:00–22:00 Asia/Kuala_Lumpur.
- **Status**: CONFIRMED. Implementation awaits migration approval.

### P4. Admin booking cancellation — CONFIRMED (H-15 Correction D applied)
- **Decision**: one `cancel_facility_booking(p_booking_id, p_reason)` RPC; **actor and role derived server-side via `auth.uid()` + household membership — no `p_admin` flag** (H-15 Correction D applied); distinct activity types for own vs admin cancellation; reason required for admin cancellations of others' bookings; cancellation refused after slot start (H-15 Correction C).
- **Status**: CONFIRMED (including the applied H-15 corrections). Implementation awaits migration approval (`00043`).

### P5. House-rules revision + acknowledgement schema — APPLIED — PENDING VERIFICATION
- **Decision**: `house_rules` / `house_rule_revisions` / `rule_acknowledgements` with **surrogate `id` PK**, nullable `user_id` (`ON DELETE SET NULL`) + immutable `user_name` snapshot, **partial unique index `(rule_id, household_id, user_id, revision) WHERE user_id is not null`**, composite revision FK to `house_rule_revisions`, RPC current-revision check with idempotent unique-violation handling.
- **Why this strategy is correct**: uniqueness of the fact "user U acknowledged revision R of rule X in household H" is enforced at the storage layer and survives concurrency; the revision FK anchors every acknowledgement to a real same-household revision; the surrogate PK allows account deletion to null the user reference without violating constraints; the partial predicate excludes deleted-account rows from uniqueness while their snapshots remain as history.
- **Status**: **APPLIED — PENDING VERIFICATION** (applied in `DEV04_PHASE2_HOUSE_RULES_DATABASE_DESIGN.md` §1/§3 per the review's required change).

### P6. Migration numbering — CONFIRMED (H-15 Correction G applied)
- **Decision**: Phase 1 `00030–00033`; reserved `00034–00039`; Phase 2 `00040–00049` (Shopping `00040–00041`, Bookings `00042–00043`, Rules `00044–00045`, shared activity `00046`, spare `00047–00049`).
- **Status**: CONFIRMED; applied consistently across all design documents.

### P7. Booking `completed` derivation — APPLIED — PENDING VERIFICATION (H-15 Correction C)
- **Decision**: `completed` is **not persisted**; it is derived on read when the one-hour slot has ended in Asia/Kuala_Lumpur. Creation refuses slots that have already started; reschedule/cancel are refused after start.
- **Status**: **APPLIED — PENDING VERIFICATION** (status CHECK and RPC guards updated in the Bookings design).

### P8. Booking visibility — APPLIED — PENDING VERIFICATION
- **Decision**: members see all household bookings (transparency model matches the demo).
- **Status**: **APPLIED — PENDING VERIFICATION** (documented in the Bookings design RLS section).

### P9. House-rules acknowledgement storage — APPLIED — PENDING VERIFICATION
- **Decision**: as P5 — surrogate PK, nullable user + snapshot, partial unique index, revision FK, idempotent RPC.
- **Status**: **APPLIED — PENDING VERIFICATION**.

### P10. Phase 2 migration numbering — CONFIRMED (H-15 Correction G)
- **Decision**: reservation extended to `00040–00049` as itemised under P6.
- **Status**: CONFIRMED; applied consistently.

### P11. Phase 2 activity/history persistence — CONFIRMED (H-15 Correction E)
- **Decision**: one shared append-only `household_activity` table (household-scoped, module-tagged, typed actions, nullable actor + immutable snapshot, jsonb payload) written only by authorised SECURITY DEFINER RPCs inside the mutating transaction; designed in the Bookings design §5b; migration `00046`.
- **Status**: CONFIRMED. Implementation awaits migration approval.

### P12. Bookings RPC count — CONFIRMED (H-14.1/H-15 Correction D)
- **Decision**: Bookings has **6** RPCs; slot completion is read-derived and is not an RPC. H-13's "7" header over-counted. `cancel_facility_booking` carries no `p_admin` flag.
- **Status**: CONFIRMED; applied in the Bookings design and the service-contract mapping.

### P13. Canonical category enums — APPLIED — PENDING VERIFICATION
- **Decision**: canonical lowercase DB value sets — items `kitchen/cleaning/electronics/furniture/bathroom/other`; `IssueCategory` `plumbing/electrical/appliance/furniture/pest/internet/other`; House Rules categories and demo title-case labels remain display mappings.
- **Status**: **APPLIED — PENDING VERIFICATION** (Phase 1 CHECKs updated; canonical values reflected in the service contracts).

---

## Separately OPEN

### P14. Phase 1 activity migration onto `household_activity` — **DECIDED (Developer 01, final review handoff)**
- **Decision required**: whether Phase 1's `item_activity` / `issue_updates` migrate to the shared `household_activity` table or keep their dedicated tables.
- **Decision**: **Do NOT adopt `household_activity` for Phase 1 at this stage.** Retain `item_activity` for Inventory and `issue_updates` for Maintenance; `household_activity` serves Shopping Lists, Facility Bookings and House Rules only. A unified activity feed may be considered in the future without restructuring Phase 1 or duplicating history records.
- **Status**: **DECIDED — not adopted for Phase 1.** Recorded per Developer 01's explicit final instruction.

### D9 (sub-item). Core membership-DELETE race fix — OPEN (Core, Developer 01)
- **Decision required**: revoke direct `household_members` DELETE in favour of `manage_household_member` (Core privilege change) to eliminate the client-DELETE race.
- **Status**: **OPEN** — Core change owned by Developer 01; does not block Phase 1 design.

---

## Summary

| Status | Decisions |
|---|---|
| CONFIRMED | D1, D3–D4, D6–D9 (protocol), P1–P4, P6, P10–P12 |
| APPLIED — PENDING VERIFICATION | D2 (canonical values), D5 (snapshots), P5/P9 (acknowledgement storage), P7 (completed derivation), P8 (booking visibility), P13 (canonical enums) |
| DECIDED (not adopted for Phase 1) | P14 — Phase 1 keeps `item_activity`/`issue_updates`; `household_activity` serves Phase 2 modules only (Developer 01 final handoff) |
| OPEN | D9 sub-item (Core membership-DELETE race fix — Core, Developer 01) |

All design documents remain **PROPOSED / awaiting Developer 01's final review
and implementation approval**. No decision beyond the applied review
corrections has been claimed as approved.
