# Developer 04 — All Five Modules Integration Audit (H-09)

Status: COMPLETE — audit of the five Developer 04 modules after H-06 (shopping),
H-07 (facility bookings) and H-08 (house rules), against the H-04 acceptance
criteria and database proposal r5. Audit date: 2026-12-06.

Label key: **VERIFIED** = confirmed in source/tests/browser during this audit;
**PROPOSED** = future design; **NEEDS APPROVAL** = Developer 01 decision.

---

## 1. Result summary

| Audit area | Result |
|---|---|
| Source inspection (reducer, sections, demo state, routing, tests) | PASS |
| All five modules accessible through `/dev/household` | PASS (9 sections verified) |
| Single demo household + member identities | PASS |
| Departed-member restrictions | PASS (1 defect found and fixed — see §4) |
| Admin-only controls protected by reducer rules | PASS (demo-level; see limitations) |
| Activity history covers all five modules | PASS (reducer + UI filters verified) |
| No state loss/corruption across module switches | PASS (browser + reducer tests) |
| Shopping purchases never change inventory | PASS (byte-identical state assertion) |
| Bookings create no Finance transactions | PASS (no cross-module dispatches) |
| Rule acknowledgements tied to correct revision | PASS (stale acks kept as history) |
| Inventory archive + request recovery correct | PASS |
| Maintenance assignment/resolution/reopen correct | PASS |
| No duplicate IDs or cross-module collisions | PASS (uniqueness assertion) |
| Production `/household` exposes no demo records | PASS (preview-exclusion check) |
| Security boundaries (no Supabase/secrets/core changes) | PASS |
| Full automated suite | PASS — 669/669 across 44 files |

## 2. Source inspection (VERIFIED)

- Demo feature code lives exclusively under `src/dev/household/` (store,
  demo data, display helpers, 9 section components) and `src/dev/previews/`
  (entry + routing). Routing: 9 sections under the DEV-gated `/dev/household/*`
  branch in `src/dev/previews/HouseholdPreview.tsx`; production router
  untouched (`/household` still renders the Core placeholder).
- One `useReducer` store (`useHouseholdDemoStore`) holds all five modules in a
  single `DemoState` — no split stores, no cross-module imports of feature
  state.
- Member identity comes solely from `demoData.ts` (`DEMO_MEMBERS`,
  `DEMO_CURRENT_USER_ID`, `isDemoMemberActive` + `state.departedUserIds`).
- Reducer is pure after the H-04.6/`member_departed` fixes; all guards
  (archived items, departed members, overlap, note-required, revision
  idempotency) verified by dedicated suites.

## 3. Integration checks (VERIFIED via `household-integration-crossmodule.test.tsx`)

New integration suite (10 tests) covers:
- Single household/member namespace across all five modules.
- Global ID uniqueness across every collection.
- Departed-member restrictions in shopping, bookings, rules.
- Shopping purchases never mutate inventory/bookings/rules (byte-identical).
- Bookings never mutate other modules.
- Rule acknowledgements stay revision-consistent across edits.
- Inventory archive + departed-member recovery still work.
- Maintenance lifecycle unaffected by other modules.
- Activity history contains events from all five modules.
- Single-state architecture (no split stores).

## 4. Defect found and fixed during this audit

- **FIXED (medium severity)**: `shopping_item_added` was missing the
  departed-member guard — a departed member could add shopping items (inconsistent
  with requests/rules/booking guards). Fixed in `useHouseholdDemoStore.ts`
  (`isActiveMember(state, actorId)` guard added) and covered by the new
  integration test.

## 5. Security and architecture boundaries (VERIFIED)

- No `getSupabase`/`fetch`/`XMLHttpRequest` references under `src/dev/household/`
  (grep-verified); the dev-preview test stub fails the suite on any network call.
- No secrets or service-role keys anywhere in demo code; `.env` never touched.
- `git diff` against HEAD shows zero changes to `src/auth`, `src/household`
  (Core), `src/routes`, `src/services` — Core providers, routing and typed
  client untouched.
- No Finance or Chores files modified.
- Demo data is fictional, local-only, and excluded from production chunks
  (`verify-preview-exclusion` PASS).

## 6. Browser verification (this audit)

All five modules verified at `/dev/household` (360×720 and desktop widths
across the audit sessions): Overview, Shared Items, Supplies, Requests,
Issues & Maintenance, Activity History, Shopping Lists, Facility Booking,
House Rules each render their seeded content and actions. State persistence
across in-SPA module switching confirmed (booking survives a round trip through
Shopping Lists). Environment limitation (VERIFIED, pre-existing): the in-app
browser intermittently swallows click events on some pages (documented in
DEVELOPMENT_PROGRESS.md); direct-URL navigation and a fresh tab worked around
it, and all click-dependent flows are additionally covered by jsdom tests.

## 7. Verification results (this audit)

lint PASS · typecheck PASS · build PASS (2291 modules) ·
preview-exclusion PASS · full suite **669/669 across 44 files** (659 + 10 new).

## 8. Remaining limitations / NEEDS APPROVAL

- Demo admin affordances are owner-based; production role rules await r5 §16
  decisions (member resolution rights, recovery RPC shape, snapshot policy).
- Production schema (00030–00039 proposal) awaits central review; no Supabase
  integration is implied by any demo code.
- jsdom cancel-dialog confirm-click event was flaky (environment quirk);
  dispatch covered by reducer tests and browser verification in H-04.
