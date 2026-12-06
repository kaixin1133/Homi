# Developer 04 — Core Integration Requirements (H-12)

Status: DOCUMENTATION for Developer 01. Date: 2026-12-06.
Confirmed Core baseline: `9277baf9615022c8cb7943deebb3758916d92284` (PR #6).
Core hardening: in progress, not yet verified/merged — Developer 04 builds
against `9277baf` as the working baseline.

---

## 1. Core hooks and household context consumed (VERIFIED in demo code)

Developer 04's demo code consumes only these shared interfaces:

| Interface | Source | Used for |
|---|---|---|
| `useAuth()` → `currentUser.id` | `src/auth` | Identity on every record (`created_by`, `added_by`, `booked_by`, `reported_by`, actors) |
| `useActiveHousehold()` → `activeHouseholdId`, `members`, `role`, `status`, `currentMembership` | `src/household` barrel | Household scoping, member pickers (assignment/claims/recovery), admin affordances |
| `getSupabase()` null-handling pattern | `src/services/supabase.ts` | The future service layer must reuse the null-safe pattern (`SUPABASE_CONFIG_ERROR`) |
| Design system | `src/components/ui` + tokens | All demo UI |

VERIFIED: the demo currently reads identity from `demoData.ts` only; when the
service layer lands it will consume the hooks above exclusively. `DEMO_MEMBERS`
mirrors the `SharedHouseholdMember` shape (`userId` ≠ `membershipId`,
household-scoped, `role`, no email).

## 2. Repository/service interfaces needed per module (PROPOSED)

All service functions follow the established `household.service.ts` pattern
(`requireClient()`, classified errors, explicit household scoping, generation-token
stale protection). Per module:

| Module | Service operations (summary) |
|---|---|
| A. Inventory | listItems, createItem, updateItem, archiveItem, adjustStock, listRequests, submitRequest, decideRequest, cancelRequest, fulfilRequest, borrowRequest, returnRequest, listItemActivity |
| B. Shopping | listShoppingLists, createList, renameList, removeList, addShoppingItem, updateShoppingItem, removeShoppingItem, setShoppingItemStatus, toggleShoppingItemClaim |
| C. Bookings | listFacilities, createBooking, rescheduleBooking, cancelBooking (own/admin), adminFacilityAdd/Edit, setFacilityAvailability, listBookings |
| D. Rules | listRules (active/archived), createRule, updateRule, archiveRule, restoreRule, acknowledgeRule, listRevisions |
| E. Maintenance | listIssues, reportIssue, addIssueComment, assignIssue, setIssueStatus, recoverDepartedMemberRecords, listItemUpdates |

Full signatures for Inventory/Requests/Issues are in r5 §14; Shopping/Bookings/
Rules signatures follow the same shape and will be formalised with their Phase 2
schema proposals.

## 3. Shared files requiring coordinated changes (NEEDS APPROVAL)

| File | Change | Owner |
|---|---|---|
| `src/types/database.ts` | Add row types for all feature tables (r5 §15 list + Phase 2 tables) | Developer 01 |
| `src/types/supabase.ts` | Extend the manual `Database` generic: 5 Phase 1 tables + 17 RPCs + Phase 2 tables/RPCs | Developer 01 |
| `src/routes/routes.tsx` | Replace `/household` placeholder with the production module routes | Developer 01 |
| `supabase/README.md` | Document migrations 00030–00039 (+ Phase 2 range if extended) | Developer 01 |
| `DEVELOPMENT_PROGRESS.md` | Status updates after each integration | Shared (coordinated) |
| `docs/SHARED_CONTRACTS.md` | Update the Developer 04 handover once schemas are approved | Developer 01 |
| Core membership deletion path (D9) | Optionally revoke direct `household_members` DELETE in favour of `manage_household_member` (race fix) | Developer 01 (Core) |

Not touched by Developer 04: `src/services/supabase.ts`, `src/auth/*`,
Core `src/household/*`, `src/components/ui`, global CSS, Finance/Chores.

## 4. Dependencies on the hardened Core baseline (VERIFIED)

- Current working baseline `9277baf` adds Core service functions
  (`changeMemberRole`, `removeMember`, `transferOwnership`) and
  dashboard/navigation routing — consumed indirectly via the shared context;
  no Developer 04 code depends on their internals.
- Developer 04 requires from the hardened Core, once merged:
  1. Stable `useActiveHousehold` contract (status model, switch semantics).
  2. The membership-administration RPCs used by recovery/admin flows.
  3. The D9 race decision (membership DELETE path) before the
     `booking_*`/`rule_*` RPC locking claims can be considered final.
- No Feature-04 migration may deploy before the hardened Core migrations it
  depends on (reservation range `00030–00039` remains Developer 04's).

## 5. Suggested PR scope (PROPOSED)

### PR 1 — Frontend integration (no database)
- Add `.env`-driven service layer implementing the interfaces in §2 against
  **approved** schema only (start with Phase 1 tables if Phase 2 is unapproved).
- Swap the demo adapter for the service layer behind the existing section
  components (they are data-source agnostic by design).
- Wire production routes via `routes.tsx` (Developer 01).
- Keep `/dev/household` demo previews intact for regression comparison.
- Tests: mocked-Supabase service suites mirroring the reducer suites.

### PR 2 — Database and persistence (after schema approval)
- Deploy approved migrations (Phase 1 `00030–00033`; Phase 2 `00040–00046` per the H-15 numbering) with Developer 01.
- Extend `types/database.ts` / `types/supabase.ts`.
- Enable live verification per module (requires `.env` credentials).
- Update `supabase/README.md`, `SHARED_CONTRACTS.md`, `DEVELOPMENT_PROGRESS.md`.
- Gate: RLS verification per table, RPC error-contract checks, and the
  cross-module integration suite re-run against the live client.

Both PRs require Developer 01's review; neither is implied by this document.
