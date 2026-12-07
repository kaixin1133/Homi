# Developer 04 — Phase 1 Database Design Proposal (Household Resources) — REVISED

Status: REVISED PROPOSAL (r5) — Developer 01's post-H-01 decisions (r2), the r2/r3 review corrections, and the r4 consistency pass (executive-summary accuracy, qualified locking claims, uniform RPC lock-order wording, activity-action and availability-default reconciliation).
Awaiting explicit central approval before implementation.
Scope: Phase 1 only (shared items/inventory, supplies/stock, item requests,
issues, maintenance tracking, resolution history). Phase 2 (shopping lists,
facility bookings, house rules) is deliberately excluded.

Revision r2 changes from the first proposal:
- Composite-FK plan corrected: Core `households` is NOT modified; `UNIQUE (id, household_id)`
  is added to the FEATURE parent tables (`household_items`, `household_issues`).
- Request lifecycle split into two distinct, non-contradictory lifecycles:
  consumable fulfilment and asset borrowing.
- All issue history (including comments) is RPC-written; ordinary members have
  no direct INSERT on `issue_updates`.
- Historical attribution survives account deletion (nullable actor references +
  server-generated name snapshots); membership removal and self-leave are never blocked.
- Return restricted to the original requester (if still a member) or owner/admin.
- All business mutations — including item creation, request submission and
  issue reporting — are RPC-based so history records are atomic with the change.

Label key: **VERIFIED** = confirmed in the repository/deployed Core conventions;
**PROPOSED** = recommended future design; **NEEDS APPROVAL** = Developer 01 decision;
**NEEDS CLARIFICATION** = insufficient information to decide.

---

## Executive summary

PROPOSED: five new tables in the reserved `00030–00039` range, deployed in four
migrations where each table's RLS and least-privilege grants are created in the
SAME migration as the table (atomic security establishment). All tables are
household-scoped. Cross-household integrity uses composite foreign keys against
`UNIQUE (id, household_id)` constraints on the feature parent tables; the Core
`households` table is untouched (VERIFIED decision). Items are modelled with two
clearly separated quantity domains: `quantity` (owned/stock) for consumables and
`available_quantity` (units currently borrowable) for assets — consumables
fulfil (stock deducted once), assets borrow and return (availability deducted and
restored exactly once). Every business mutation is a SECURITY DEFINER RPC that
follows a consistent household-first locking order, revalidates membership, role,
household scope and record state, performs the state change and writes its
immutable history row in the same transaction. History tables are immutable to
ordinary clients. Actor references are nullable with server-generated name
snapshots so history stays attributable after account deletion, and nothing our
tables do can block membership removal or self-leave. Archival is admin-only and
refuses to strand pending requests or outstanding loans.

**Unresolved decisions for Developer 01** (full list in §16; summarised):
1. Issue-creation history event (none created in this design — confirm or approve a `reported` event).
2. Final category/action/update-type value sets; inclusion of pending-only request cancellation in Phase 1.
3. Departed-member recovery as one combined RPC vs per-record RPCs; whether `closed` issues can ever reopen.
4. Asset `available_quantity` semantics at creation and manual availability correction.
5. Name-snapshot policy (write-once vs refreshed; write-once recommended).
6. Commenting on `closed` issues.
7. Fuzzy (trigram) vs prefix item search.
8. Asset quantity correction RPC shape; no "force with write-off" variant (strictly refused below borrowed units).
9. Locking: sign-off on the household-first protocol, **and a decision on the VERIFIED direct-membership-DELETE race** — client-side self-leave/admin removal does NOT acquire the household lock, so it is not serialised against feature RPCs; the design mitigates with post-lock revalidation and departed-member recovery (§8.5) but cannot conclusively prevent the race without a Core privilege change (revoking direct DELETE in favour of `manage_household_member`).

---

## §2 Verified Core database conventions

All statements VERIFIED from `supabase/migrations/00001–00007`, `supabase/README.md`, `src/types/supabase.ts` unless labelled otherwise.

### 2.1 Core tables (do not recreate or modify)

| Table | Key verified facts |
|---|---|
| `profiles` | `id uuid PK → auth.users(id) on delete cascade`; `full_name` CHECK 1–120; `email extensions.citext`; `created_at`/`updated_at timestamptz not null default now()`; client INSERT disabled at privilege level (00005); rows created by `handle_new_user()` trigger. **Profile rows therefore disappear when an auth account is deleted** — relevant to §8.4. |
| `households` | `id uuid PK default gen_random_uuid()`; `name` CHECK 1–120; `created_by → profiles(id)`; timestamps as above. **NOT MODIFIED in this proposal** (Developer 01 decision). |
| `household_members` | `id uuid PK`; `household_id → households(id)`; `user_id → profiles(id)`; `role CHECK in ('owner','admin','member') default 'member'`; `unique (household_id, user_id)`; 00007 partial unique `household_one_owner (household_id) where role='owner'`. Members may delete their own row (self-leave) or admins may remove non-owners — VERIFIED via `household_members_delete_admin_or_self`. **No Core table references `household_members.user_id` with restrictive behaviour that we can affect; our feature tables will reference `profiles`, not `household_members`** — so our FK design cannot block membership removal or self-leave (§8.4). |
| `household_invitations` | code CHECK `^[A-Z0-9]{6,12}$`; `expires_at > created_at`; partial index on unused codes. |

### 2.2 Conventions every new object must follow

- **PKs**: `id uuid primary key default gen_random_uuid()`. VERIFIED.
- **Timestamps**: `timestamptz not null default now()`; display is app-side Asia/Kuala_Lumpur. VERIFIED.
- **`updated_at`**: the deployed `public.set_updated_at()` trigger function (00002) is reused by a `before update` trigger on mutable tables. VERIFIED.
- **RLS helpers** (00003; security definer, stable, `set search_path = ''`, execute granted to `authenticated`, revoked from `public`): `public.is_household_member(household uuid) returns boolean`; `public.is_household_admin(household uuid) returns boolean` (owner OR admin). New policies/RPCs call exactly these. VERIFIED signatures.
- **Table privileges** (00005 pattern): `revoke all on <table> from public, anon, authenticated`, then least-privilege (often column-level) grants to `authenticated`. VERIFIED.
- **RPC conventions** (00005/00006): plpgsql, `security definer`, `set search_path = ''`, `p_`-prefixed params, `auth.uid() is null → raise exception 'AUTHENTICATION_REQUIRED'`, named error codes (`raise exception 'ERROR_NAME' using errcode = '<pg code>', hint = '…'`), `select … for update` row locking, `revoke all on function … from public` + `grant execute … to authenticated`. VERIFIED. Error contracts are mirrored as TS unions in `src/types/database.ts` (`HouseholdRpc.errors`). VERIFIED.
- **RLS policy style**: `to authenticated`, helper-based `using`/`with check`, names `<table>_<action>_<scope>`. VERIFIED.

---

## §5–6 Proposed schema (r2)

All PROPOSED unless labelled. CHECK value sets remain NEEDS APPROVAL unless Developer 01 fixed them (none were), so they are restated in §16.

### T1 — `household_items`

Purpose: shared household assets and consumable inventory in one table, split by
`item_kind` so the two lifecycles cannot be confused.

| Column | Type / constraints |
|---|---|
| `id` | `uuid PK default gen_random_uuid()` |
| `household_id` | `uuid not null references public.households (id)` — plain FK; **Core `households` untouched** (Developer 01 decision). Household integrity for child rows is carried by the composite key below. |
| `name` | `text not null check (char_length(btrim(name)) between 1 and 120)` |
| `description` | `text null` |
| `category` | `text not null check (category in ('kitchen','cleaning','electronics','furniture','bathroom','other'))` — canonical value set (H-13/P13 outcome: lowercase snake-safe enum, demo maps title-case labels for display) |
| `location` | `text null` |
| `item_kind` | `text not null check (item_kind in ('consumable','asset')) not null` — the lifecycle switch (r2) |
| `quantity` | `integer not null default 1 check (quantity >= 0)` — for `consumable`: owned stock; for `asset`: total owned units (not decremented by borrowing) |
| `available_quantity` | `integer not null default 1 check (available_quantity between 0 and quantity)` — **schema default is a placeholder only: every creation goes through the `create_household_item` RPC, which always sets `available_quantity = quantity` explicitly** (assets: all units borrowable initially unless the creator passes a lower value; consumables: always equal to `quantity`). For `asset`: units currently borrowable; for `consumable`: kept equal to `quantity` and never independently decremented (enforced by RPC + CHECK below). Rationale: borrowing reduces AVAILABILITY, not owned stock (Developer 01 decision). |
| `minimum_stock` | `integer not null default 0 check (minimum_stock >= 0)` — meaningful only for consumables |
| `track_stock` | **NOT A COLUMN — resolved (H-13/P13 review):** the r2 design dropped `track_stock` in favour of `item_kind`; the demo's `trackStock` flag is a client-side derived convenience (`item_kind === 'consumable'`). No stored column exists, eliminating the two-sources-of-truth contradiction. |
| `condition` | `text null check (char_length(condition) <= 120)` — free-text asset condition display (NEEDS APPROVAL, minor) |
| `created_by` | `uuid null references public.profiles (id) on delete set null` + `created_by_name text not null` snapshot — nullable per §8.4 (attribution survives account deletion); the snapshot is **not null** because the creator's profile always exists at write time |
| `archived_by` | `uuid null references public.profiles (id) on delete set null` + `archived_by_name text null` |
| `archived_at` | `timestamptz null` — soft delete; `null` = active |
| `created_at` / `updated_at` | `timestamptz not null default now()` (+ `set_updated_at` trigger) |

CHECKs:
- `item_kind = 'asset' implies minimum_stock = 0`
- `item_kind = 'consumable' implies available_quantity = quantity` (single stock domain)
- `available_quantity <= quantity`
- `archived_at is null or (archived_by is not null or archived_by_name is not null)`

Constraints for composite FKs (Developer 01 decision): `unique (id, household_id)` — created BEFORE dependent FKs (§6, migration 00030 ordering). Duplicate-name policy: PROPOSED unique index `unique (household_id, lower(btrim(name))) where archived_at is null` — NEEDS APPROVAL.

**Stock status: derived, never stored** — `'out' if quantity = 0; 'low' if quantity <= minimum_stock; else 'in_stock'` (consumables only). Assets have availability derived from `available_quantity > 0`.

Deletion: **no DELETE grant or policy** — archival only (admin/owner RPC).

### T2 — `item_requests`

Purpose: requests against an active item. TWO separate lifecycles by item kind (§12.1) — the r2 model, replacing the earlier single approve→return flow.

| Column | Type / constraints |
|---|---|
| `id` | `uuid PK default gen_random_uuid()` |
| `household_id` | `uuid not null` |
| `item_id` | `uuid not null` — **composite FK `(item_id, household_id) → household_items(id, household_id)`** (Developer 01 decision); cross-household item references structurally impossible |
| `requested_by` | `uuid null references public.profiles (id) on delete set null` + `requested_by_name text not null` snapshot — nullable per §8.4; snapshot keeps attribution |
| `quantity` | `integer not null default 1 check (quantity >= 1)` — units requested |
| `note` | `text null check (char_length(note) <= 500)` |
| `status` | `text not null default 'pending' check (status in ('pending','approved','rejected','cancelled','fulfilled','borrowed','returned'))` — lifecycle is constrained per item kind by the RPC state machine and by CHECK T2-C below |
| `requested_at` | `timestamptz not null default now()` |
| `decided_at` / `decided_by` | `timestamptz null` / `uuid null references profiles(id) on delete set null` + `decided_by_name text null` |
| `fulfilled_at` | `timestamptz null` — consumable completion (stock deducted here, once) |
| `borrowed_at` | `timestamptz null` — asset checkout (availability deducted here, once) |
| `returned_at` / `returned_by` | `timestamptz null` / `uuid null references profiles(id) on delete set null` + `returned_by_name text null` |
| `cancelled_at` | `timestamptz null` — requester withdrawal or admin rejection-of-pending |

CHECKs:
- T2-C (kind/status coherence, enforced declaratively where possible; the rest by RPC): a request row joins to its item, so full kind-checking needs a trigger or RPC discipline — PROPOSED trigger `item_requests_lifecycle_guard` (in 00032) rejecting UPDATE statements whose status transition is not in the allowed map AND whose item kind mismatches (e.g. `fulfilled` on an asset or `borrowed`/`returned` on a consumable). **Consumables cannot enter the return lifecycle** (Developer 01 requirement).
- `(decided_at is null) = (decided_by is null)`; same pairing for returned; `status = 'fulfilled' implies fulfilled_at is not null`; `status = 'borrowed' implies borrowed_at is not null and returned_at is null`; `status = 'returned' implies returned_at is not null`.
- Terminal states (`rejected`,`cancelled`,`fulfilled`,`returned`) are never re-entered — RPC status re-check under lock.

Deletion: none granted (history preserved).

### T3 — `item_activity` (append-only)

| Column | Type / constraints |
|---|---|
| `id` | `uuid PK default gen_random_uuid()` |
| `household_id` | `uuid not null` |
| `item_id` | `uuid not null` — **composite FK `(item_id, household_id) → household_items(id, household_id)`**. Items are never hard-deleted, so no cascade is needed and history survives archival. |
| `actor_id` | `uuid null references public.profiles (id) on delete set null` + `actor_name text not null` — server-generated snapshot (§8.4) |
| `action` | `text not null check (action in ('item_created','item_updated','stock_adjusted','availability_changed','item_archived','request_submitted','request_approved','request_rejected','request_cancelled','request_fulfilled','request_borrowed','request_returned','member_departure_recovered'))` — NEEDS APPROVAL (§16.2) |
| `quantity_delta` | `integer null check (quantity_delta between -1000000 and 1000000)` — stock/availability changes only |
| `note` | `text null check (char_length(note) <= 500)` |
| `created_at` | `timestamptz not null default now()` |

**No UPDATE/DELETE grants or policies; no INSERT grant either — every history row is written inside the authorising RPC.** Ordinary clients cannot forge or omit history.

### T4 — `household_issues`

| Column | Type / constraints |
|---|---|
| `id` | `uuid PK default gen_random_uuid()` |
| `household_id` | `uuid not null references public.households (id)` |
| `reported_by` | `uuid null references public.profiles (id) on delete set null` + `reported_by_name text not null` — original reporter preserved (snapshot); nullable per §8.4 |
| `title` | `text not null check (char_length(btrim(title)) between 1 and 120)` |
| `description` | `text not null check (char_length(btrim(description)) between 1 and 2000)` |
| `category` | `text not null check (category in ('plumbing','electrical','appliance','furniture','pest','internet','other'))` — **`IssueCategory`** canonical type (matches the demo's `ISSUE_CATEGORIES` and the H-14 contract enum) |
| `priority` | `text not null default 'medium' check (priority in ('low','medium','high','urgent'))` |
| `assigned_to` | `uuid null references public.profiles (id) on delete set null` + `assigned_to_name text null` — **SET NULL means a departed member's assignment self-clears to `unassigned` without blocking self-leave** (VERIFIED-compatible: FK targets `profiles(id)` PK; only nullable columns may use SET NULL, which this is). Admins additionally get a recovery RPC for pending work (§8.5). |
| `status` | `text not null default 'open' check (status in ('open','in_progress','resolved','closed'))` |
| `resolution` | `text null check (char_length(resolution) <= 1000)` |
| `resolved_at` / `resolved_by` | `timestamptz null` / `uuid null → profiles(id) on delete set null` + `resolved_by_name text null` |
| `closed_at` / `closed_by` | `timestamptz null` / `uuid null → profiles(id) on delete set null` + `closed_by_name text null` |
| `created_at` / `updated_at` | `timestamptz not null default now()` (+ trigger) |

CHECKs: status/timestamp consistency as in r1 (`resolved`/`closed` imply `resolved_at not null`; `closed` implies `closed_at not null`; pairing CHECKs for all `_by` columns). No DELETE grant.

### T5 — `issue_updates` (append-only)

| Column | Type / constraints |
|---|---|
| `id` | `uuid PK default gen_random_uuid()` |
| `household_id` | `uuid not null` |
| `issue_id` | `uuid not null` — **composite FK `(issue_id, household_id) → household_issues(id, household_id)`** (Developer 01 decision) |
| `author_id` | `uuid null references public.profiles (id) on delete set null` + `author_name text not null` |
| `update_type` | `text not null check (update_type in ('commented','assigned','status_changed','resolved','closed','reopened','auto_unassigned'))` — NEEDS APPROVAL |
| `from_status` / `to_status` | `text null check (…)` — paired |
| `note` | `text null check (char_length(note) <= 1000)` |
| `created_at` | `timestamptz not null default now()` |

CHECKs: `(from_status is null) = (to_status is null)`; `update_type = 'commented' implies from_status is null and to_status is null`; administrative types (`assigned`,`status_changed`,`resolved`,`closed`,`reopened`,`auto_unassigned`) imply `from_status is not null or update_type in ('assigned','auto_unassigned')`.

**Ordinary members have NO direct INSERT on `issue_updates`** (Developer 01 decision) — no INSERT grant, no INSERT policy. Every row (comments included) is written by an RPC that derives `author_id = auth.uid()`, `author_name` from `profiles`, `household_id` from the locked issue row, `created_at = now()`, and the `update_type` from the operation performed — the client supplies only the note text and target issue. Administrative event types are generated only by admin-authorised RPCs. History is immutable to ordinary clients (no UPDATE/DELETE grants).

**Issue-creation history — UNDECIDED (§16.1):** whether `report_household_issue` also writes an initial `issue_updates` event (e.g. type `reported`) is an open approval question. The r2 design **does not** create one: the issue row itself carries full attribution (`reported_by`, `reported_by_name`, `created_at`), no migration or RPC in this proposal creates an implicit initial history event, and the reporter's identity is captured server-side at insert time. If Developer 01 approves an initial event, it is one additional insert inside `report_household_issue`'s transaction and does not change the migration plan.

---

## §6 Relational integrity summary (r2)

- **PKs**: all `uuid default gen_random_uuid()`. PROPOSED.
- **Composite-FK plan (Developer 01 decisions, r2)**:
  - `household_items.household_id → public.households(id)` and `household_issues.household_id → public.households(id)` — plain FKs; **Core `households` NOT modified**.
  - `UNIQUE (id, household_id)` added to `household_items` and `household_issues` (the feature parent tables only).
  - `item_requests(item_id, household_id) → household_items(id, household_id)`; `item_activity(item_id, household_id) → household_items(id, household_id)`; `issue_updates(issue_id, household_id) → household_issues(id, household_id)` — composite FKs.
  - Ordering: unique constraints on parent tables are created in the same migration as the parents (00030/00031) BEFORE the dependent FKs, satisfying dependency order.
- **User-reference validation**: identity columns are never accepted from clients. `auth.uid()` supplies the actor inside RPCs; snapshots (`*_name`) are read from `profiles` server-side at write time. Assignees are validated to hold an active `household_members` row in the same household (locking/reading membership inside the RPC).
- **Cross-household identifiers rejected**: composite FKs make foreign item/issue references impossible at the constraint level; RPCs additionally re-derive `household_id` from the locked parent row and reject a mismatched client-supplied household (`HOUSEHOLD_MISMATCH` error class, PROPOSED).
- **Deletion behaviour**: no DELETE grants on any of the five tables; parents referenced by children are never hard-deleted (archival only), so child FKs never dangle and no cascade is required anywhere in the feature tables.

---

## §7 Index design (unchanged from r1 except `track_stock` removal)

All PROPOSED; r1 rationale stands. Adjustments: the low-stock partial index now applies to consumables only (`where item_kind = 'consumable' and minimum_stock > 0`); asset availability uses `available_quantity`:

| Index | Serves |
|---|---|
| `household_items (household_id) where archived_at is null` | active-item lists |
| `household_items (household_id, category)` | category browsing |
| `household_items (household_id, lower(btrim(name)) text_pattern_ops)` | name search (prefix; trigram deferred — NEEDS CLARIFICATION) |
| `household_items (household_id, minimum_stock, quantity) where item_kind = 'consumable'` | low-stock dashboard |
| `item_requests (household_id, status)` | pending lists / counts |
| `item_requests (item_id, household_id)` | per-item history + composite-FK support |
| `item_requests (requested_by)` | "my requests" |
| `item_activity (item_id, household_id, created_at desc)` | item history |
| `item_activity (household_id, created_at desc)` | household feed |
| `household_issues (household_id, status)` | status-filtered issue lists |
| `household_issues (assigned_to) where assigned_to is not null` | "assigned to me" |
| `issue_updates (issue_id, household_id, created_at)` | issue detail history |
| `issue_updates (household_id, created_at desc)` | feed participation |

---

## §8 Historical record preservation (r2)

### 8.1 Archival vs deletion
Items are archived (`archived_at`), never deleted; `item_activity`, `item_requests`, `issue_updates` and `household_issues` have no DELETE path. Archived items drop out of default lists (partial indexes) but remain fully queryable for history.

### 8.2 Membership removal / self-leave (VERIFIED-compatible, r2)
Our tables reference `public.profiles`, **never** `household_members`. Deleting a membership row therefore cannot be blocked by any feature-table FK — self-leave and admin removal always succeed. History rows keep their snapshots; `assigned_to` clears to NULL via `ON DELETE SET NULL` **when the profile row itself is deleted**; for mere membership removal the profile survives, so `assigned_to` keeps pointing at the (now non-member) profile — display names still resolve via `public_profiles`, and the UI shows the departed member as "no longer a member". PROPOSED: no automatic rewrite of history on membership removal.

### 8.3 On-delete behaviour of feature columns
`ON DELETE SET NULL` is **verified mechanically compatible** for the nullable actor columns: the referenced key is `profiles(id)` (a PK), and SET NULL requires a nullable referencing column — every actor column in T1–T5 is nullable. It is NOT compatible with NOT NULL columns, which is why every actor identity is paired with a NOT NULL `*_name` snapshot that carries attribution when the id nulls out.

### 8.4 Account deletion
VERIFIED: deleting an auth user cascades to their `profiles` row. With r2's nullable-actor design, all feature rows survive with ids set NULL and snapshots intact — nothing blocks account deletion, and no historical request, activity record, issue report or resolution history is lost. Attribution degrades gracefully from (id + name) to (name only). This follows Developer 01's decision to prefer nullable actor references + server-generated name snapshots.

### 8.5 Departed-member recovery (Developer 01 decision — exact behaviour, r3)

PROPOSED admin RPC `recover_departed_member_records(p_member_user_id)` (whether one combined RPC or per-record RPCs remains §16.3), executed by an owner/admin after verifying the target user has **no active membership row** in the household. Per record class:

- **Pending requests by the departed member** → transitioned to `rejected` (or `cancelled` if that state is approved) with `decided_by = auth.uid()` (the recovering admin), a recovery note, and a `request_rejected`/`request_cancelled` activity row whose `actor_id`/`actor_name` record the **admin**; the original `requested_by`/`requested_by_name` on the request row are untouched, so the departed member's attribution is preserved.
- **Approved (not yet fulfilled/borrowed) requests** → same rejection path as pending: an approved request that its requester can no longer collect is administratively closed (`rejected` + recovery note). Stock/availability were never deducted (approval reserves nothing), so no quantity restoration is involved.
- **Borrowed assets associated with the departed member** → administratively confirmed as returned: `available_quantity` restored **exactly once** (single `borrowed → returned` transition under the §11 lock protocol), `returned_by = auth.uid()` (the admin — distinguished from an ordinary requester-confirmed return by the recovery note and a `member_departure_recovered` activity row), `returned_by_name` snapshotted server-side. The departed member's requester attribution on the request row is preserved.
- **Issues assigned to the departed member** → `assigned_to` set to NULL by the admin with an `auto_unassigned` update row (author = the recovering admin, snapshot preserved); the issue stays open for reassignment. `ON DELETE SET NULL` (§8.3) also self-clears the column if the profile row is later deleted, but the explicit RPC path documents the event in history, which a silent FK effect cannot.

In every case the administrative recovery is recorded with the admin as the acting actor and the departed member's identity preserved in the original attribution fields. Ordinary requester-confirmed returns remain a separate path (§11 RPC 11) and never apply to departed members (they fail the active-membership revalidation). Nothing is deleted; history is annotated, not erased.

---

## §9 Authorisation matrix (r2 — updated rows only; all else as r1)

| Action | Member | Admin | Owner | Enforcement |
|---|---|---|---|---|
| Add issue comments | ✓ | ✓ | ✓ | **DB-enforced via `add_issue_comment` RPC** (no direct INSERT on `issue_updates`) — r2 change |
| Confirm item return | requester-if-still-member ✓ · others ✗ | ✓ | ✓ | DB-enforced by `return_item_request` RPC: participant check = requester still holds active membership, or caller is owner/admin — r2 change |
| Fulfil consumable request | ✗ | ✓ | ✓ | DB-enforced (`fulfil_item_request`) — r2 addition |
| Borrow asset | ✗ | ✓ | ✓ (approve still admin) | DB-enforced (`borrow_item_request`) — r2 addition |
| Departed-member recovery | ✗ | ✓ | ✓ | DB-enforced (`recover_departed_member_records`) — r2 addition |

All other rows of the r1 matrix carry over unchanged (member may view/create/edit items, adjust stock via RPC, request, report issues, view history; admin/owner-only: archive, approve/reject, assignment, status administration, resolve, close).

---

## §10 RLS and table privileges (r2 — material changes)

All PROPOSED. RLS enabled on all five tables **in the same migration that creates each table** (Developer 01 decision: security established atomically with creation — no window where an unguarded table exists). Grant pattern as Core: revoke-all then least-privilege.

| Table | SELECT | INSERT | UPDATE | DELETE |
|---|---|---|---|---|
| `household_items` | member (RLS) | **none** — `create_item` RPC only (r2 change: atomic history) | **none** — `update_item` / `adjust_item_stock` / `archive_item` / state RPCs only (r2 change: quantity can never be edited around the stock RPC) | none |
| `item_requests` | member | **none** — `submit_item_request` RPC only (r2 change) | none — transitions via RPCs | none |
| `item_activity` | member | none — RPC-only | none | none |
| `household_issues` | member | **none** — `report_issue` RPC only (r2 change) | none — `assign_issue` / `set_issue_status` RPCs | none |
| `issue_updates` | member | **none — including comments** (`add_issue_comment` RPC) | none | none |

Consequence: **no ordinary client can bypass any stock/availability/state mutation or forge/omit any history row** — every write path is an RPC. Direct-table attack surface is reduced to SELECT only. Privileges and RLS are created in one transaction per migration (00030–00033), so a partially secured state never exists on disk.

---

## §11 SECURITY DEFINER RPC design (r2 — full set)

All PROPOSED, following VERIFIED Core conventions (plpgsql, definer, `search_path = ''`, `p_` params, auth-first check, named errors, `for update` locks, grant boilerplate). Implementations not written.

**Locking protocol (r4 — reconciled against the VERIFIED Core code, including membership-removal paths)**:

VERIFIED Core locking behaviour (from `00005_security_corrections.sql` and the **final deployed definitions in `00007_database_recovery.sql`**, which supersede 00005's function bodies):
- **Household lock acquired first**: `transfer_ownership` (both 00005 and 00007 versions: `perform 1 from public.households … for update` before any membership read), `create_household_invitation` (locks household, then nothing else contentious), `manage_household_member` (locks household, then the membership row — admin removal / role change). `accept_household_invitation` (00007) locks the household row then the invitation row.
- **Membership deletion paths that do NOT acquire the household lock**: direct client DELETE on `household_members` (self-leave via own-row delete, or admin removal via the DELETE privilege granted in 00005) passes only through RLS (`can_delete_member`) and acquires **no household lock**. These operations are therefore NOT serialised against the household lock.

PROPOSED protocol for all feature RPCs (one consistent order):
1. Lock the **household row** (`select 1 from public.households where id = <derived household id> for update`) — the same first step as every lock-taking Core RPC (`transfer_ownership`, `manage_household_member`, `create_household_invitation`, `accept_household_invitation`), so feature RPCs serialise against all Core RPC-level membership mutations at the household lock.
2. Revalidate the caller's **active membership/role** (read of `household_members`).
3. Lock **parent business rows** (`household_items` / `household_issues`) then **child rows** (`item_requests`) in parent-before-child order.
4. Revalidate state: item kind, request status, item availability/quantity, household scope, and the request↔item relationship are re-checked **after all locks are acquired**.

For RPCs invoked with only a child id (`p_request_id`): first identify the parent item id + household id by a plain SELECT of the request row (unlocked, preliminary read), acquire locks in the prescribed order (household → item → request), then **re-read and revalidate the request row** — its `item_id`, `household_id`, current status and the item's kind/availability — discarding the preliminary values. If the request row changed between the preliminary read and the lock, the re-read values govern and validation may legitimately fail (`REQUEST_NOT_FOUND` / `REQUEST_ALREADY_RESOLVED` / `HOUSEHOLD_MISMATCH`).

**Known limitation — concurrent direct membership DELETE (r4, NEEDS Developer 01 DECISION)**: a client-side self-leave or admin removal deletes a membership row without taking the household lock, so it can commit concurrently with a feature RPC that has already passed step 2. A feature RPC could therefore act on behalf of a member whose membership is being removed in the same instant. Mitigations already in the design: every state mutation revalidates the *target* participant's membership where it matters (return requires requester-if-still-member; assignment validates the assignee), and departed-member recovery (§8.5) cleans up any record a departed member left behind. What the household lock alone cannot prevent is a narrowly raced caller acting a few milliseconds after their own deletion committed. **Developer 01 must decide** (§16.9): (a) accept the narrow race with recovery as the backstop, or (b) route all membership deletion through `manage_household_member` (which household-locks) by removing the direct DELETE privilege — a Core privilege change outside Developer 04's range. This proposal does not modify Core code.

Deadlock statement (r5): the protocol is **consistent within all feature RPCs** (single household → parent → child order) and matches the household-first step of every VERIFIED Core RPC that takes locks (`transfer_ownership`, `manage_household_member`, `create_household_invitation`, `accept_household_invitation`). It is **not claimed to be deadlock-free with Core membership operations as a whole**: direct client DELETE of memberships (self-leave / admin removal) does not acquire the household lock (VERIFIED, RLS-only path), so the household lock does not serialise feature RPCs against that race — the documented limitation and Developer 01 decision in §16.9(b) apply.

| # | Function | Inputs → returns | Actor requirement | Validation & transaction behaviour | Expected errors |
|---|---|---|---|---|---|
| 1 | `create_household_item` | **`p_household_id uuid` (untrusted selector — see §11.1),** `p_name, p_description, p_category, p_location, p_item_kind, p_quantity, p_available_quantity?, p_minimum_stock, p_condition?` → `uuid` (new item id) | member | Validates kind/quantity semantics (asset: `available_quantity` ≤ `quantity`, default = `quantity`; consumable: `available_quantity = quantity`, `minimum_stock` allowed); inserts item; writes `item_created` activity — same transaction | `AUTHENTICATION_REQUIRED`, `NOT_AUTHORISED`, `INVALID_ITEM_KIND`, `INVALID_QUANTITY`, `INVALID_MINIMUM_STOCK`, `DUPLICATE_ITEM_NAME` |
| 2 | `update_household_item` | `p_item_id, p_name?, p_description?, p_category?, p_location?, p_condition?` → `void` | member | Locks household → item (§11 order), revalidates after locking; rejects archived (`ITEM_ARCHIVED`); identity/quantity columns not editable here; `item_updated` activity row | `…`, `ITEM_NOT_FOUND`, `ITEM_ARCHIVED` |
| 3 | `adjust_item_stock` | `p_item_id, p_delta, p_note?` → `void` | member | Locks household → item (§11 order), revalidates after locking; consumable only (`ITEM_NOT_STOCK_TRACKED` for assets); `quantity + p_delta >= 0` under lock; mirrors `available_quantity`; `stock_adjusted` activity with delta | `…`, `ITEM_NOT_FOUND`, `ITEM_ARCHIVED`, `ITEM_NOT_STOCK_TRACKED`, `INVALID_QUANTITY_DELTA`, `INSUFFICIENT_STOCK` |
| 4 | `archive_household_item` | `p_item_id` → `void` | admin/owner | Locks household → item (§11 order), revalidates after locking; refuses if any `pending` request exists or any `borrowed` loan is outstanding (`ITEM_OPEN_REQUESTS` / `ITEM_LOAN_OUTSTANDING`); sets archived fields; `item_archived` activity. **Archiving can never strand loans or pending requests.** | `…`, `NOT_AUTHORISED`, `ITEM_NOT_FOUND`, `ITEM_ALREADY_ARCHIVED`, `ITEM_OPEN_REQUESTS`, `ITEM_LOAN_OUTSTANDING` |
| 5 | `submit_item_request` | `p_item_id, p_quantity, p_note?` → `uuid` | member | Locks household → item (§11 order), revalidates after locking; active only; consumable: requested ≤ stock; asset: requested ≤ `available_quantity`; inserts request (pending); `request_submitted` activity | `…`, `ITEM_NOT_FOUND`, `ITEM_ARCHIVED`, `REQUEST_QUANTITY_EXCEEDS_AVAILABILITY` |
| 6 | `approve_item_request` | `p_request_id` → `void` | admin/owner | Locks per §11 protocol (household → item → request; the request's parent item is identified by preliminary unlocked read, then revalidated after locking); approval does NOT reserve stock or availability (MVP decision); sets approved + decider fields; `request_approved` activity | `…`, `REQUEST_NOT_FOUND`, `REQUEST_ALREADY_RESOLVED`, `ITEM_ARCHIVED` |
| 7 | `reject_item_request` | `p_request_id, p_note?` → `void` | admin/owner | Locks household → item → request per §11 (child identified by preliminary unlocked read, revalidated after locking); pending only; sets rejected; `request_rejected` activity | `…`, `REQUEST_ALREADY_RESOLVED` |
| 8 | `cancel_item_request` | `p_request_id` → `void` | requester only | **Pending-only cancellation** (r3): locks household → item → request per §11 (child identified by preliminary unlocked read, revalidated after locking), revalidates requester identity and status after locking; sets cancelled + timestamp; `request_cancelled` activity. Cancelling an `approved`/`borrowed` request is NOT part of the design — if that policy is ever adopted it requires an explicit state transition in §12.1 (unresolved, §16.2). NEEDS APPROVAL to include cancellation in Phase 1 at all. | `…`, `NOT_REQUEST_OWNER`, `REQUEST_ALREADY_RESOLVED` |
| 9 | `fulfil_item_request` | `p_request_id` → `void` | admin/owner | **Consumables only, and the request MUST be in `approved` state** (`REQUEST_NOT_OUTSTANDING` otherwise — `pending` is not fulfilable). Locks per §11 protocol (household → item → request), then revalidates item kind, request status, item active state, household scope and `quantity >= requested quantity` **after the locks are acquired**; decrements stock exactly once; sets fulfilled + timestamp; `request_fulfilled` activity with negative delta. Concurrent fulfilments serialize on the item lock; a second call re-reads status ≠ approved and fails. Negative stock impossible (conditional decrement re-checked under lock). Duplicate fulfilment impossible (single approved→fulfilled transition). | `…`, `REQUEST_NOT_OUTSTANDING`, `REQUEST_KIND_MISMATCH`, `INSUFFICIENT_STOCK`, `ITEM_ARCHIVED` |
| 10 | `borrow_item_request` | `p_request_id` → `void` | admin/owner | **Assets only, and the request MUST be in `approved` state.** Locks per §11 protocol, then revalidates item kind, request status, household scope and `available_quantity >= requested quantity` after the locks are acquired; decrements `available_quantity` (NOT owned `quantity`) exactly once; sets borrowed + timestamp; `request_borrowed` activity. Duplicate borrowing impossible (single approved→borrowed transition). | `…`, `REQUEST_NOT_OUTSTANDING`, `REQUEST_KIND_MISMATCH`, `INSUFFICIENT_AVAILABILITY`, `ITEM_ARCHIVED` |
| 11 | `return_item_request` | `p_request_id` → `void` | **requester-if-still-member or owner/admin** (r2 permission) | Locks per §11 protocol (household → item → request), then revalidates after locking: request status MUST be `borrowed` (validates the item is currently borrowed via that request), asset kind, household scope, and the caller's participant authority (requester still holds active membership, or caller is owner/admin). Restores `available_quantity` exactly once; sets returned + `returned_by = auth.uid()`; `request_returned` activity. Repeated attempts fail on the status re-check under lock — stock can never be restored twice. A departed requester cannot self-return; owner/admin or the recovery RPC handles it (§8.5). | `…`, `NOT_AUTHORISED`, `REQUEST_NOT_OUTSTANDING`, `REQUEST_KIND_MISMATCH`, `INSUFFICIENT_RESTORE_CAPACITY` (guard against restoring beyond `quantity`) |
| 12 | `report_household_issue` | `p_title, p_description, p_category, p_priority` → `uuid` | member | Locks household (§11 step 1; no existing parent row to lock — the issue is the new parent), revalidates membership after locking; inserts issue (open, unassigned); `reported`-style initial row NOT written (reporter fields on the issue row carry attribution) — optional `issue_updates` initial row NEEDS APPROVAL (§16.1); keeps reporter identity server-side | `…`, `INVALID_ISSUE_FIELDS` |
| 13 | `add_issue_comment` | `p_issue_id, p_note` → `uuid` (update id) | member | Locks household → issue (§11 order), revalidates membership and issue state after locking (open-state only? — NEEDS APPROVAL: commenting on closed issues, §16.6); derives author id/name, household scope, timestamp, `update_type='commented'` server-side; inserts the history row — the ONLY write path to comments (Developer 01 decision) | `…`, `ISSUE_NOT_FOUND`, `ISSUE_CLOSED`, `NOTE_REQUIRED` |
| 14 | `assign_household_issue` | `p_issue_id, p_assignee_user_id or null` → `void` | admin/owner | Locks household → issue (§11 order), revalidates after locking; not closed; validates assignee's active membership (or NULL to unassign); sets `assigned_to`; writes `assigned` (or `auto_unassigned` on null?) update row — same transaction | `…`, `ISSUE_NOT_FOUND`, `ISSUE_CLOSED`, `ASSIGNEE_NOT_A_MEMBER` |
| 15 | `set_issue_status` | `p_issue_id, p_to_status, p_note?` → `void` | admin/owner | Locks household → issue (§11 order), revalidates after locking; validates transition map (§12.2); sets status + resolved/closed fields consistently; writes the `status_changed`/`resolved`/`closed` update row atomically | `…`, `INVALID_STATUS_TRANSITION`, `RESOLUTION_NOTE_REQUIRED` |
| 16 | `recover_departed_member_records` | `p_member_user_id` → `void` | admin/owner | Scans (locked) the departed member's outstanding pending requests and borrowed loans and unassigned-pending issue assignments within the household; applies §8.5 recovery transitions; writes annotated history rows. Whether this is one RPC or per-record RPCs NEEDS APPROVAL (§16.3). | `…`, `NOT_AUTHORISED`, `MEMBER_STILL_ACTIVE`, `NOTHING_TO_RECOVER` |
| 17 | `correct_asset_quantity` | `p_item_id uuid, p_new_quantity integer` → `void` | **owner/admin only** | Locks per §11 protocol (household → item) and revalidates item state after locking; **assets only** (`ITEM_NOT_STOCK_TRACKED` for consumables); computes per §12.3: `borrowed_units = quantity - available_quantity`, `new_available = p_new_quantity - borrowed_units`; requires `p_new_quantity >= borrowed_units`, `new_available >= 0`, `new_available <= p_new_quantity`; updates **both** quantities atomically in the same statement; writes an `item_updated` activity record in the same transaction (using the already-proposed `item_updated` action — no new `quantity_corrected` action is added to the CHECK list) | `AUTHENTICATION_REQUIRED`, `NOT_AUTHORISED`, `ITEM_NOT_FOUND`, `ITEM_ARCHIVED`, `ITEM_NOT_STOCK_TRACKED`, `INVALID_QUANTITY` (negative/non-integer), `QUANTITY_BELOW_BORROWED` |

Common conventions: only `auth.uid()` is trusted for identity; every RPC revalidates active membership, role where required, household scope and current record state under lock; mutations and history commit or roll back together.

---

### §11.1 Root-level creation RPCs — household selector correction (H-15 Correction A)

Root-level creation RPCs have no parent row to derive household scope from.
For these, the signature gains **`p_household_id uuid`**:

- `create_household_item(p_household_id, …)`
- `report_household_issue(p_household_id, …)`
- `submit_item_request` keeps `p_item_id` only (household derived from the item row) — unchanged.

`p_household_id` is an **untrusted household selector**, never an authority:
1. Lock the household row: `select … from public.households where id = p_household_id for update` (unknown id → `HOUSEHOLD_NOT_FOUND`).
2. Revalidate the actor's active membership on that household (departed/non-member → `NOT_AUTHORISED`).
3. Derive the actor via `auth.uid()`; every stored actor column comes from it.
4. All subsequently touched rows (items, issues) carry `household_id = p_household_id`, and the composite-FK/unique anchors keep child rows household-bound.

Applies in Phase 1 to `create_household_item` and `report_household_issue`; the same rule is adopted by the Phase 2 root-level RPCs (`create_shopping_list`, `add_facility`) in their design documents.

---

## §12 Lifecycle and transaction safety (r2 — split lifecycles)

### 12.1 Request lifecycles (r2 — replaces the single r1 flow; old contradictory descriptions removed)

**Consumables** (no return operation — Developer 01 decision):
```
pending ──approve(admin)──▶ approved ──fulfil(admin, deducts stock ONCE)──▶ fulfilled (terminal)
pending ──reject(admin)──▶ rejected (terminal)
pending ──cancel(requester)──▶ cancelled (terminal)   [NEEDS APPROVAL]
```
Approval does NOT deduct or reserve stock; fulfilment revalidates availability transactionally and deducts exactly once.

**Borrowable assets**:
```
pending ──approve(admin)──▶ approved ──borrow(admin, availability −1)──▶ borrowed ──return(requester-if-member | admin, availability +1 ONCE)──▶ returned (terminal)
pending ──reject(admin)──▶ rejected (terminal)
pending ──cancel(requester)──▶ cancelled (terminal)   [NEEDS APPROVAL]
```
Borrowing reduces `available_quantity` only — owned `quantity` never changes. Returning restores availability exactly once, guarded by the borrowed-state re-check under lock. A request's status transitions are constrained to the lifecycle of its item's kind by the `item_requests_lifecycle_guard` trigger + RPC checks — **a consumable can never enter `borrowed`/`returned`, and an asset can never enter `fulfilled`.**

### 12.2 Issue lifecycle (unchanged from r1)
```
open ──▶ in_progress ──▶ resolved ──▶ closed (terminal)
open ──▶ resolved (skip path)
resolved ──▶ in_progress (reopen, until closed)
```
Admin/owner for all transitions (member-resolution variant remains NEEDS APPROVAL); every transition writes its `issue_updates` row in the same transaction.

### 12.3 Asset quantity correction (r4)

PROPOSED RPC `correct_asset_quantity(p_item_id, p_new_quantity)` (owner/admin only — a correction of the owned-total, distinct from ordinary item editing): locks the item under the §11 protocol and revalidates state after locking, then computes both new values **atomically from the locked row** (r4 replaces the r3 clamping description, which was incorrect):

```
borrowed_units        = quantity - available_quantity          -- derived from the locked row
new_available_quantity = p_new_quantity - borrowed_units
```

Required (all checked under the item lock, before any write):
- `p_new_quantity >= borrowed_units` — else reject with `QUANTITY_BELOW_BORROWED`
- `new_available_quantity >= 0` — implied by the previous condition, checked explicitly
- `new_available_quantity <= p_new_quantity` — structurally true since `borrowed_units >= 0`, checked explicitly

Both `quantity` and `available_quantity` are then updated together in the same statement/transaction — **`available_quantity` is never left unchanged when the total changes**. The number of units out on loan (`borrowed_units`) is preserved exactly; correction changes the owned total and slides availability by the same delta. The `available_quantity between 0 and quantity` table CHECK remains the declarative backstop.

Examples (existing total 5, available 3, borrowed 2):

| New total | Computation | Result |
|---|---|---|
| 6 | `new_available = 6 − 2 = 4` | accept: quantity 6, available 4 |
| 4 | `new_available = 4 − 2 = 2` | accept: quantity 4, available 2 |
| 1 | `1 < borrowed_units (2)` | **reject `QUANTITY_BELOW_BORROWED`** — nothing written |

An `item_updated` activity row (with a correction note; the already-proposed action set is reused — no new `quantity_corrected` action) is written in the same transaction.

### 12.4 Concurrency safety (r2, updated lock references)
- **Household-first locking order** everywhere (§11) — one consistent household → parent → child order matching the lock-taking Core RPCs; **not deadlock-free against direct membership DELETE**, which does not take the household lock (§11 limitation, §16.9).
- **Negative stock/availability**: conditional updates re-evaluated under the item lock (`quantity >= p_qty` / `available_quantity >= p_qty`), plus table CHECKs as backstops.
- **Duplicate fulfilment / borrowing / returning**: status re-read under lock after acquisition; second caller sees a non-actionable status and fails. Restores beyond `quantity` are guarded by `INSUFFICIENT_RESTORE_CAPACITY` and the `available_quantity <= quantity` CHECK.
- **Lost updates / inconsistent state**: state change + history rows + counterfactual checks live in one transaction.
- **Concurrent borrowing**: two borrowers serialize on the item row; the second sees insufficient availability and fails cleanly.
- None of this relies on frontend validation.

---

## §13 Migration plan (00030–00039, r2)

VERIFIED: migrations 00001–00007 exist; range 00030–00039 reserved for Household resources and empty. PROPOSED — RLS/grants now travel with table creation (Developer 01 decision):

| # | Filename (proposed) | Purpose / objects | Dependencies | Security changes | Rollback |
|---|---|---|---|---|---|
| 00030 | `00030_household_item_tables.sql` | **All three item-domain tables in dependency-safe order (r3 correction — `item_activity` was missing as a created table in r2's plan):** 1. `household_items` (+ `unique (id, household_id)`); 2. `item_requests` (+ composite FK → the unique pair created moments earlier in the same file); 3. `item_activity` (+ **its own composite FK `(item_id, household_id) → household_items(id, household_id)`**). Each table's CHECKs, indexes, **RLS policies and least-privilege grants are created in the same migration, immediately after that table** — no unguarded table exists at any point. | 00001, 00003 helpers | RLS + privileges (atomic with creation) | drop tables/policies/grants |
| 00031 | `00031_household_issue_tables.sql` | `household_issues` (+ `unique (id, household_id)`), then `issue_updates` (+ composite FK), CHECKs + indexes; **RLS + grants in the same file, per table** | 00030 conventions, 00001, 00003 | RLS + privileges (atomic) | drop tables/policies/grants |
| 00032 | `00032_household_resource_triggers.sql` | `set_updated_at` triggers; `item_requests_lifecycle_guard` trigger (kind/status coherence) | 00030, 00031, 00002 | trigger-level guards | drop triggers |
| 00033 | `00033_household_resource_rpcs.sql` | The **seventeen** SECURITY DEFINER RPCs (§11) + execute grants/revoke-all. **Runs last — every table an RPC writes to exists from 00030/00031, so no RPC precedes its target table.** | 00030–00032 | new functions + grants | drop functions |

00034–00039 remain **reserved** for review amendments. **Agreed Phase 2 numbering: `00040–00049`** (H-15 Correction G).

### §13.1 Phase 2 migration outlook (H-13 addendum; numbering per H-15 Correction G — PROPOSED, not approved)

Phase 2 modules (Shopping Lists, Facility Bookings, House Rules) each follow the
same pattern: tables + RLS/grants per migration, RPCs last. Their full designs
live in the Phase 2 documents. Dependency-safe sequence in the agreed range:

- `00040`: shopping tables (lists → items with composite FK) + RLS/grants; `00041`: shopping RPCs.
- `00042`: `facilities` + `facility_bookings` (+ overlap unique index) + RLS/grants; `00043`: facility RPCs.
- `00044`: `house_rules` + `house_rule_revisions` + `rule_acknowledgements` (surrogate PK per the H-15 Correction B acknowledgement design) + RLS/grants; `00045`: rule RPCs.
- `00046`: shared `household_activity` table + RLS/grants + activity-writing helpers (H-15 Correction E) — depends on all prior modules.

`00047–00049` remain spare. No Phase 2 migration is approved or created by this
document; all designs remain PROPOSED.

---

## §14 Client repository and service contracts (r2 — updated operations)

Pattern unchanged from r1 (VERIFIED `household.service.ts` style, `useAuth()`/`useActiveHousehold()`, `status === 'ready'` gating, generation-token stale protection, classified errors). Operation list updated to the RPC-only write model:

```ts
listItems(householdId, { kind?, category?, search?, includeArchived? }): Promise<ItemRecord[]>
createItem(householdId, input: CreateItemInput): Promise<ItemRecord>        // RPC create_household_item
updateItem(householdId, itemId, input: UpdateItemInput): Promise<void>      // RPC update_household_item
archiveItem(householdId, itemId): Promise<void>                             // RPC
adjustStock(householdId, itemId, delta, note?): Promise<void>               // RPC
listRequests(householdId, { status? }): Promise<RequestRecord[]>
submitRequest(householdId, itemId, quantity, note?): Promise<RequestRecord> // RPC
decideRequest(householdId, requestId, 'approve' | 'reject', note?): Promise<void> // RPC
cancelRequest(householdId, requestId): Promise<void>                        // RPC — pending-only; exposed to the UI only for the requester's own pending requests (matches cancel_item_request)
fulfilRequest(householdId, requestId): Promise<void>                        // RPC (consumable)
borrowRequest(householdId, requestId): Promise<void>                        // RPC (asset)
returnRequest(householdId, requestId): Promise<void>                        // RPC (asset)
listIssues(householdId, { status? }): Promise<IssueRecord[]>
reportIssue(householdId, input: CreateIssueInput): Promise<IssueRecord>     // RPC
addIssueComment(householdId, issueId, note): Promise<void>                  // RPC
assignIssue(householdId, issueId, assigneeUserId | null): Promise<void>     // RPC
setIssueStatus(householdId, issueId, toStatus, note?): Promise<void>        // RPC
recoverDepartedMemberRecords(householdId, memberUserId): Promise<void>      // RPC
correctAssetQuantity(householdId, itemId, newQuantity): Promise<void>       // RPC — owner/admin only; asset-only quantity correction (§12.3)
listItemActivity(householdId, itemId?): Promise<ActivityRecord[]>
```

Everything else from r1 §14 stands (household scoping, identity, error classification, refresh behaviour, switching/stale protection, demo-adapter swap in the H-02 UI).

---

## §15 Shared-file integration proposal

Unchanged from r1 (all NEEDS APPROVAL, none modified): `src/types/database.ts` (row types incl. name-snapshot fields), `src/types/supabase.ts` (five tables + **seventeen** RPC signatures), `src/routes/routes.tsx` (production `/household` wiring), `supabase/README.md` (migration docs), `DEVELOPMENT_PROGRESS.md`, `docs/SHARED_CONTRACTS.md`. Not touched: `src/services/supabase.ts`, `src/auth/`, `src/household/` Core files, `src/components/ui/`, global CSS, Finance/Chores, package files, deployed migrations, the nested untracked `Homi/` directory.

---

## §16 Unresolved decisions for Developer 01 (r3)

1. **NEEDS APPROVAL** — Issue-creation history: no initial `issue_updates` event is created by `report_household_issue` in this design (attribution lives on the issue row). Confirm, or approve an initial `reported` event.
2. **NEEDS APPROVAL** — final category / issue-category / action / update-type value sets; whether `cancel_item_request` (pending-only) is included in Phase 1. Cancellation of `approved`/`borrowed` requests is NOT designed — if that policy is wanted it requires a new approved transition (§12.1).
3. **NEEDS APPROVAL** — departed-member recovery as one combined RPC vs per-record RPCs; can a `closed` issue ever be reopened?
4. **NEEDS APPROVAL** — asset `available_quantity` at creation: the create RPC explicitly sets `available_quantity = quantity` for a new asset (creator may pass a lower value); whether a lower initial value should be permitted at all, and whether admins may later manually correct availability (`availability_changed` action exists for this).
5. **NEEDS APPROVAL** — name-snapshot policy: write-once vs refreshed on profile change (write-once preserves point-in-time attribution — recommended; all `*_name` snapshots in this design are server-generated, never client-supplied).
6. **NEEDS CLARIFICATION** — whether commenting on `closed` issues should be allowed (`add_issue_comment` currently proposed to refuse).
7. **NEEDS CLARIFICATION** — fuzzy (trigram) item search for Phase 1 vs prefix search.
8. **NEEDS APPROVAL** — asset quantity correction (§12.3): confirm `correct_asset_quantity` RPC shape, and whether a "force with write-off" variant for totals below borrowed units should ever exist (currently: strictly refused).
9. **NEEDS APPROVAL / NEEDS DECISION** — locking: (a) the household-first locking protocol (§11) is consistent across all feature RPCs and matches the VERIFIED Core RPCs (`transfer_ownership`, `manage_household_member`, `create_household_invitation`, `accept_household_invitation` all household-lock first) — treat as final only with Developer 01 sign-off; (b) **direct client DELETE of memberships (self-leave / admin removal) does NOT acquire the household lock** (VERIFIED: RLS-only path), creating a narrow race with feature-RPC membership revalidation that recovery (§8.5) only partially mitigates. Developer 01 must choose: accept the race with recovery as backstop, or route all membership deletion through `manage_household_member` by revoking the direct DELETE privilege (Core privilege change, outside Developer 04's range).
