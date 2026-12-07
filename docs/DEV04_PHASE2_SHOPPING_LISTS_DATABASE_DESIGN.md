# Developer 04 — Phase 2 Database Design: Shared Shopping Lists (H-13)

Status: PROPOSED — documentation only, awaiting Developer 01's formal review.
Nothing is approved or implemented. Companion to
`DEV04_PHASE1_DATABASE_DESIGN_PROPOSAL.md` (r5) and
`DEV04_FIVE_MODULE_DATABASE_MAPPING.md` §3B. Date: 2026-12-06.

This design supports the existing demo workflows (VERIFIED in
`src/dev/household/sections/ShoppingSection.tsx` + `useHouseholdDemoStore.ts`).

---

## 1. Tables

### T1 — `shopping_lists`

| Column | Type / constraints |
|---|---|
| `id` | `uuid PK default gen_random_uuid()` |
| `household_id` | `uuid not null references public.households (id)` |
| `name` | `text not null check (char_length(btrim(name)) between 1 and 120)` |
| `created_by` | `uuid not null references public.profiles (id)` |
| `created_at` / `updated_at` | `timestamptz not null default now()` (+ `set_updated_at` trigger) |

- `unique (id, household_id)` — composite-isolation anchor for child rows.
- Duplicate-name policy: `unique (household_id, lower(btrim(name)))` — PROPOSED, NEEDS APPROVAL.

### T2 — `shopping_items`

| Column | Type / constraints |
|---|---|
| `id` | `uuid PK default gen_random_uuid()` |
| `household_id` | `uuid not null` |
| `list_id` | `uuid not null` — **composite FK `(list_id, household_id) → shopping_lists(id, household_id)`** |
| `name` | `text not null check (char_length(btrim(name)) between 1 and 120)` |
| `quantity` | `integer not null default 1 check (quantity >= 1)` |
| `unit` | `text not null default 'pieces' check (char_length(btrim(unit)) between 1 and 40)` |
| `estimated_price_sen` | `integer null check (estimated_price_sen >= 0)` — integer sen, never floating-point |
| `category` | `text null check (category in (approved set or null))` — **NEEDS APPROVAL** on value set |
| `notes` | `text null check (char_length(notes) <= 500)` |
| `status` | `text not null default 'needed' check (status in ('needed','purchased','unavailable'))` |
| `added_by` | `uuid null references public.profiles (id) on delete set null` + `added_by_name text not null` snapshot — **H-15 Correction B**: nullable so account deletion cannot violate constraints; snapshot preserves attribution |
| `claimed_by` | `uuid null references public.profiles (id) on delete set null` + `claimed_by_name text null` — **H-15 Correction B**: nullable + snapshot (account-deletion safe) |
| `purchased_by` | `uuid null references public.profiles (id) on delete set null` + `purchased_by_name text null` — **H-15 Correction B**: nullable + snapshot |
| `purchased_at` | `timestamptz null` |
| `created_at` | `timestamptz not null default now()` |

CHECKs — **corrected per H-15 Correction B** so account deletion (SET NULL of `purchased_by`) cannot violate them:
- `status = 'purchased' implies purchased_at is not null` (server-generated timestamp, never deleted)
- purchased-by attribution is deliberately NOT CHECK-enforced — it may be null (account deleted) while the purchase stands, with the immutable snapshot preserving the name
- `status <> 'purchased' implies purchased_at is null and purchased_by is null`

Claim validity on needed items is enforced by the RPC (a CHECK would need a trigger to inspect sibling status; the RPC is the simpler correct guard).

No `updated_at`/archive: purchased/unavailable states are the record's outcome; removal is a recorded activity event (demo parity).

---

## 2. RLS and privileges

RLS enabled on both tables **in the same migration as creation**.

| Table | SELECT | INSERT | UPDATE | DELETE |
|---|---|---|---|---|
| `shopping_lists` | `is_household_member(household_id)` | none — `create_shopping_list` RPC | none — `rename_shopping_list` RPC | none — `remove_shopping_list` RPC |
| `shopping_items` | `is_household_member(household_id)` | none — `add_shopping_item` RPC | none — `update_shopping_item` / status RPCs | none — `remove_shopping_item` RPC |

Grant pattern: `revoke all from public, anon, authenticated` then `grant select to authenticated` only. All mutations are RPC-written; history rows are RPC-written too, so no client can forge or bypass them.

---

## 3. RPC functions (PROPOSED — 8; activity rows written to the shared `household_activity` table per Correction E)

| Function | Purpose | Actor | Guards (after household → parent → item locks) | History | Errors |
|---|---|---|---|---|---|
| `create_shopping_list(p_household_id, p_name)` | Create list | Member | **`p_household_id` is an untrusted selector** (H-15 Correction A): lock the household, revalidate active membership via `auth.uid()`; duplicate-name index | `shopping_list_created` | `HOUSEHOLD_NOT_FOUND`, `NOT_AUTHORISED`, `INVALID_LIST_NAME` |
| `rename_shopping_list(p_list_id, p_name)` | Rename | Member | Lock; non-empty; changed | `shopping_list_updated` | `LIST_NOT_FOUND`, `INVALID_LIST_NAME` |
| `remove_shopping_list(p_list_id)` | Remove list + items | Member | Lock | `shopping_list_removed` | `LIST_NOT_FOUND` |
| `add_shopping_item(p_list_id, p_name, p_quantity, p_unit, p_price_sen, p_category, p_notes)` | Add item | Member | List active; name/qty valid; price ≥ 0 | `shopping_item_added` | `LIST_NOT_FOUND`, `INVALID_ITEM` |
| `update_shopping_item(p_list_id, p_item_id, …)` | Edit fields | Member | Locks; valid values; no status change here | `shopping_item_updated` | `ITEM_NOT_FOUND`, `INVALID_ITEM` |
| `remove_shopping_item(p_list_id, p_item_id)` | Remove item | Member | Locks | `shopping_item_removed` | `ITEM_NOT_FOUND` |
| `set_shopping_item_status(p_list_id, p_item_id, p_status)` | Mark purchased / needed / unavailable | Member | Locks; purchasing sets buyer+time, un-purchasing clears; status change clears claim on purchase | `shopping_item_status_changed` | `ITEM_NOT_FOUND`, `INVALID_STATUS` |
| `toggle_shopping_item_claim(p_list_id, p_item_id)` | Claim/release | Member | Needed status only; free or own claim | `shopping_item_claimed` / `shopping_item_released` | `ITEM_NOT_FOUND`, `ITEM_NOT_CLAIMABLE`, `ITEM_CLAIMED_BY_OTHER` |

Departed members are refused by the shared membership revalidation in every RPC.

---

## 4. Concurrency

Household → list → item lock order; status transitions revalidated after locking; claim toggle re-checks the claim holder under lock, so simultaneous claims resolve to exactly one winner. Purchases are idempotent per state (repeat `set … 'purchased'` on a purchased item is a no-op via the changed-check).

## 5. Indexes

- `shopping_lists (household_id)`
- `shopping_items (household_id)`; `shopping_items (list_id, household_id)` (composite FK support + per-list reads)
- Partial: `shopping_items (household_id, status)` is unnecessary — list-scoped reads dominate; skip (documented per r5 §7 discipline).

## 5b. Activity/history persistence — CORRECTED (H-15 Correction E)

The H-14 contract's unresolved dependency is resolved: Phase 2 activity is
persisted in the shared **`household_activity`** table (design in
`DEV04_PHASE2_FACILITY_BOOKINGS_DATABASE_DESIGN.md` §5 — one append-only table
for all Phase 2 modules, household-scoped, module-tagged, written only by
authorised SECURITY DEFINER RPCs inside the mutating transaction). The
shopping RPCs write their `shopping_*` events there instead of a per-module
table.

## 6. Migration placement — CORRECTED (H-15 Correction G)

Agreed numbering (H-15 Correction G, range `00040–00049`): `00040` shopping tables + RLS/grants; `00041` shopping RPCs.
Depends on 00001, 00003 helpers, 00002 triggers; `00046`
(`household_activity`) must exist before any shopping RPC that writes
activity.

## 7. Cross-module integrity

Purchasing a shopping item **never** touches `household_items` stock and
creates **no** finance records — no cross-table dispatch exists in the design.
VERIFIED consistent with the demo reducer and H-09 audit.
