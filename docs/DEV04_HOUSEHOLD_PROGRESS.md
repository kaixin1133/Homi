# Developer 04 — Household Resources Progress

Owner: Developer 04 (Household Resources). This file is Developer 04-owned; shared
documentation (`DEVELOPMENT_PROGRESS.md`, `SHARED_CONTRACTS.md`, `supabase/README.md`)
is not modified without Integration Lead approval.

## H-02 — Household Resources frontend foundation (2026-12-06)

### What was implemented

The complete Household Resources **frontend** inside the isolated development
preview at `/dev/household` (DEV-gated lazy route, fictional demo data only,
no Supabase calls, no database integration):

1. **Overview** — summary cards (shared items, supplies, pending requests,
   open issues), attention alerts (out-of-stock / low-stock / pending
   requests), section navigation cards, recent activity (5 latest), urgent &
   high-priority issue list.
2. **Shared Items** — search, category filter, add/edit modal with validation,
   remove with confirmation, item detail modal, availability badge.
3. **Supplies & stock** — consumables list with DERIVED stock status
   (`in_stock`/`low`/`out` from quantity vs minimum stock — never stored or
   edited), status filter, search, restock/usage adjustments via confirm modal
   with optional reason (floored at zero).
4. **Requests** — new-request modal (item + note, validated), status filter,
   pending/approved/rejected/returned badges, approve/reject/return actions in
   local state, request detail modal. No stock deduction or approval
   transactions (await approved RPCs).
5. **Issues & Maintenance** — report-issue modal (title/description/category/
   priority, validated), status filter, priority-sorted list, assign/reassign
   modal, status transitions (open → in_progress → resolved → closed),
   resolution note on resolve, detail modal with status-change history.
6. **Activity History** — chronological feed of all demo events with
   type filter and empty states.

### Files created

- `src/dev/household/demoData.ts` — fictional demo data, types, `deriveStockStatus`.
- `src/dev/household/useHouseholdDemoStore.ts` — local reducer store (demo
  adapter shaped like the future service layer), memoised summary selectors.
- `src/dev/household/formValidation.ts` — pure form validators (item, request, issue).
- `src/dev/household/displayMeta.ts` — status metadata maps + relative date formatter.
- `src/dev/household/display.tsx` — badge components (`StockStatusBadge`,
  `RequestStatusBadge`, `IssueStatusBadge`, `IssuePriorityBadge`), `MemberName`, `Field`.
- `src/dev/household/sections/OverviewSection.tsx`
- `src/dev/household/sections/SharedItemsSection.tsx`
- `src/dev/household/sections/SuppliesSection.tsx`
- `src/dev/household/sections/RequestsSection.tsx`
- `src/dev/household/sections/IssuesSection.tsx`
- `src/dev/household/sections/ActivityHistorySection.tsx`
- `src/tests/household-preview.test.tsx` — validation, stock derivation, reducer, data invariants.
- `src/tests/household-preview-ui.test.tsx` — render/interaction tests through the real route tree (fetch stubbed to fail on any network call).
- `docs/DEV04_HOUSEHOLD_PROGRESS.md` — this file.

### Files modified

- `src/dev/previews/HouseholdPreview.tsx` — replaced the placeholder with the
  preview shell (header, section nav, routes, catch-all redirect). Only my
  owned preview entry; devRoutes.tsx untouched.
- `src/dev/previewFeatures.ts` — household status row updated (per preview ownership rules).

### Verification (actual results)

| Check | Result |
|---|---|
| `npm run lint` | PASS — 0 errors |
| `npm run typecheck` | PASS |
| `npm run test` | **PASS — 576/576 tests across 40 files** (42 new: 23 logic + 19 UI) |
| `npm run build` | PASS — 2291 modules |
| `node scripts/verify-preview-exclusion.mjs` | **PASS** — no dev modules in production chunks |

### Functional vs demo-only

Functional (local state): search, filters, modals, form validation, stock
adjustments, request approve/reject/return, issue assign/status transitions,
activity logging. **Everything is fictional preview data in local state**;
no action persists anywhere and nothing reaches Supabase.

### Remaining dependencies for production integration

1. Approved feature schema (00030–00039 reserved; H-01 proposal pending central review).
2. `src/types/supabase.ts` Database shapes for the new tables (Core-owned).
3. Row types in `src/types/database.ts` (shared contract file).
4. `src/routes/routes.tsx` wiring of the production `/household` pages (Core-owned).
5. `.env` credentials for any live verification (absent on this machine).
6. Facility booking / shopping list / house rules remain OUT of scope pending
   Integration Lead confirmation (H-01 scope clarification).
