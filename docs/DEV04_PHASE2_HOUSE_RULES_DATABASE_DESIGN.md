# Developer 04 — Phase 2 Database Design: House Rules (H-13)

Status: PROPOSED — documentation only. **REVISED per Developer 01's "APPROVED WITH REQUIRED CHANGES" review (H-15).**
Companion to the r5 proposal and mapping doc §3D. Date: 2026-12-06.
**Includes the Part 3 acknowledgement-constraint correction** (§3 below).

---

## 1. Tables

### T1 — `house_rules`

| Column | Type / constraints |
|---|---|
| `id` | `uuid PK default gen_random_uuid()` |
| `household_id` | `uuid not null references public.households (id)` |
| `current_revision` | `integer not null default 1 check (current_revision >= 1)` |
| `archived_at` | `timestamptz null` |
| `archived_by` | `uuid null references public.profiles (id) on delete set null` + `archived_by_name text null` — **H-15 Correction B**: nullable + snapshot |
| `created_by` | `uuid not null references public.profiles (id)` |
| `created_at` / `updated_at` | `timestamptz not null default now()` (+ trigger) |

- `unique (id, household_id)` — composite-isolation anchor.

### T2 — `house_rule_revisions` (append-only)

| Column | Type / constraints |
|---|---|
| `rule_id` + `household_id` | **composite FK `(rule_id, household_id) → house_rules(id, household_id)`** |
| `revision` | `integer not null check (revision >= 1)` |
| `title` | `text not null check (char_length(btrim(title)) between 1 and 120)` |
| `text` | `text not null check (char_length(btrim(text)) between 1 and 2000)` |
| `category` | `text not null check (category in (7 approved values))` |
| `priority` | `text not null check (priority in ('normal','important'))` |
| `effective_date` | `date not null` |
| `explanation` | `text null check (char_length(explanation) <= 1000)` |
| `edited_by` | `uuid null references public.profiles (id) on delete set null` + `edited_by_name text not null` snapshot — **H-15 Correction B**: nullable + snapshot (account-deletion safe) |
| `edited_at` | `timestamptz not null default now()` |

- **PK `(rule_id, household_id, revision)`** — revision numbers unique per rule; the household id in the key keeps every revision row household-anchored.
- Append-only: no UPDATE/DELETE grants or policies.

### T3 — `rule_acknowledgements` (append-only per revision)

| Column | Type / constraints |
|---|---|
| `id` | `uuid PK default gen_random_uuid()` — **H-15 Correction B: surrogate primary key** (replaces the old natural `(rule_id, household_id, user_id, revision)` PK so account deletion can null the user reference without violating the key) |
| `rule_id` + `household_id` | **composite FK `(rule_id, household_id) → house_rules(id, household_id)`** |
| `revision` | `integer not null` — **composite FK `(rule_id, household_id, revision) → house_rule_revisions(rule_id, household_id, revision)`** |
| `user_id` | `uuid null references public.profiles (id) on delete set null` — **H-15 Correction B: nullable** so account deletion nulls the reference instead of blocking it |
| `user_name` | `text not null` — **immutable server-generated snapshot**, preserving attribution after account deletion |
| `acknowledged_at` | `timestamptz not null default now()` |

**Duplicate prevention — partial unique index (H-15 Correction B, corrected strategy):**
```
create unique index rule_acknowledgements_unique_member_revision
  on public.rule_acknowledgements (rule_id, household_id, user_id, revision)
  where user_id is not null;
```
This prevents duplicate acknowledgements for the same rule, user and revision
at the storage layer, while **allowing multiple rows per user across different
revisions** (history) and permitting rows where `user_id` was nulled by account
deletion (excluded by the partial predicate — those rows are pure history and
cannot collide).

**Idempotent concurrency**: two concurrent acknowledge attempts serialise on
the partial unique index — exactly one insert wins; the loser handles the
unique violation as an idempotent success (no duplicate row, no duplicate
activity).

**History retention**: old-revision acknowledgements are never deleted; a
material rule edit bumps `current_revision` and old rows simply stop matching
the current-revision predicate.

**Append-only**: no UPDATE/DELETE grants or policies. Account deletion nulls
`user_id` via SET NULL; `user_name` and the acknowledgement fact survive.

---

## 2. RLS and privileges

| Table | SELECT | INSERT | UPDATE | DELETE |
|---|---|---|---|---|
| `house_rules` | member | none — `create_house_rule` RPC | none — `update_house_rule` / archive / restore RPCs | none |
| `house_rule_revisions` | member | none — `create_house_rule` / `update_house_rule` RPCs | none | none |
| `rule_acknowledgements` | member | none — `acknowledge_house_rule` RPC | none | none |

Admin gating for create/edit/archive/restore lives in the RPCs (role check);
members see everything. Acknowledge is member-only — admin status grants no
extra acknowledgement rights.

---

## 3. Acknowledgement constraint strategy — CORRECTED DESIGN

### 3.1 Requirement recap (VERIFIED against the demo)
One acknowledgement per member **per rule-revision**; duplicates for the same
(rule, user, revision) impossible; idempotent repeats; current-revision-only
acknowledgement; re-acknowledgement after material edits; historical
acknowledgements retained.

### 3.2 The r5/mapping-doc problem (concrete defect — corrected here)
The earlier mapping sketch proposed `PK (rule_id, user_id, revision)` **plus a
"partial unique index on the current revision"**. That partial-index idea was
flawed: a partial unique index can only reference columns of its own table, so
it cannot compare against `house_rules.current_revision` from another table
(explicitly ruled out by the task). It also left duplicate prevention partly
dependent on RPC logic alone.

### 3.3 Corrected strategy (PROPOSED)
1. **`rule_acknowledgements` partial unique index
   `(rule_id, household_id, user_id, revision) WHERE user_id is not null`**
   (backed by the surrogate PK from the H-15 Correction B redesign) makes
   duplicate acknowledgements for the same rule+user+revision **impossible at
   the storage layer** — a repeat insert raises a unique violation regardless
   of RPC timing or concurrency, while deleted-account rows (null user) never
   collide.
2. **The `revision` column is itself a composite FK to
   `house_rule_revisions (rule_id, household_id, revision)`**, so an
   acknowledgement can only reference a revision that genuinely exists **in the
   same household** (rule and revision both household-anchored) — cross-household
   and phantom-revision references are structurally impossible.
3. **The `acknowledge_house_rule` RPC re-verifies that the submitted/target
   revision equals `house_rules.current_revision` under lock** before inserting.
   A stale-revision acknowledgement (after a material edit) is refused with
   `REVISION_SUPERSEDED`, so members can only acknowledge the current revision.
4. **Idempotency under concurrency**: two concurrent acknowledge attempts for
   the same (rule, user, revision) serialise on the PK — exactly one insert
   wins; the loser catches the unique violation and returns the existing
   acknowledgement (idempotent success, no duplicate row, no duplicate
   activity).
5. **History retention**: the PK includes `revision`, so a member can hold
   acknowledgements for revision 1 **and** revision 2 simultaneously —
   material edits never delete prior acknowledgements; the per-revision map on
   the demo is modelled exactly.

### 3.4 Why this strategy is correct (rationale)
- **Enforcement at the right layer**: uniqueness of a fact (member acknowledged
  revision N) is a data invariant, so it belongs in a table constraint, not only
  RPC logic. The PK makes the invariant hold even under concurrent RPC calls,
  direct SQL by future roles, or RPC bugs.
- **Correct grain**: the fact is "user U acknowledged revision R of rule X in
  household H" — the PK is exactly that tuple, so no coarser key (e.g.
  `(rule, user)` only) can express "acknowledged rev 1 historically, then
  re-acknowledged rev 2", and no looser mechanism (app-level checks) survives
  concurrency.
- **Referential correctness**: the revision FK (via the same composite
  household anchoring used throughout r5) ties each acknowledgement to a real
  revision in the same household — satisfying requirement 2 without any
  cross-table partial index.
- **No cross-table references**: unlike the rejected partial-index idea, both
  constraints use only columns of `rule_acknowledgements` plus a standard FK to
  the revisions table — portable, testable, and consistent with the r5
  composite-FK isolation pattern.

### 3.5 RPC: `acknowledge_house_rule(p_rule_id)` (PROPOSED)
- Actor: any active member (no admin requirement; admins gain nothing extra).
- Flow: household → rule lock → read `current_revision` → check existing ack →
  insert; on unique violation from a concurrent winner, return success
  (idempotent) without writing a second activity row.
- Writes: the acknowledgement row + one `rule_acknowledged` activity entry
  (only when an insert actually happened).
- Errors: `NOT_AUTHORISED` (departed/non-member), `RULE_NOT_FOUND`,
  `RULE_ARCHIVED`, `REVISION_SUPERSEDED` (ack raced with an edit).

---

## 4. RPC functions (PROPOSED — 5; activity rows written to the shared `household_activity` table per Correction E)

| Function | Actor | Key guards | History |
|---|---|---|---|
| `create_house_rule(p_household_id, p_title, p_text, p_category, p_priority, p_effective_date, p_explanation)` | Admin/owner | **`p_household_id` is an untrusted selector (H-15 Correction A):** lock the household, revalidate the actor's active admin/owner membership via `auth.uid()`; field validation; inserts rule (rev 1) + revision row | `rule_created` |
| `update_house_rule(p_rule_id, …)` | Admin/owner | Locks; not archived; changed-fields check; inserts new revision; prior acks untouched | `rule_updated` (re-ack note) |
| `archive_house_rule(p_rule_id)` | Admin/owner | Locks; not archived | `rule_archived` |
| `restore_house_rule(p_rule_id)` | Admin/owner | Locks; archived | `rule_restored` |
| `acknowledge_house_rule(p_rule_id)` | Active member | §3.5 (revision check + idempotent unique handling) | `rule_acknowledged` |

## 5. Concurrency

Household → rule → revision/acknowledgement lock order; edit-vs-acknowledge
races resolve via the `REVISION_SUPERSEDED` check after locks; concurrent
acknowledges resolve via the PK (§3.3.4).

## 6b. Indexes

- `house_rules (household_id)`; partial on `archived_at is null` for active lists.
- `house_rule_revisions (rule_id, household_id, revision)` — PK covers reads.
- `rule_acknowledgements (rule_id, household_id, user_id, revision)` — PK covers
  the per-member lookup; add `(household_id, user_id)` if a "my acknowledgements"
  feed is required.

## 6b. Activity/history persistence — CORRECTED (H-15 Correction E)

Phase 2 activity is persisted in the shared **`household_activity`** table
(design in `DEV04_PHASE2_FACILITY_BOOKINGS_DATABASE_DESIGN.md` §5b — one
append-only table for all Phase 2 modules, household-scoped, module-tagged,
written only by authorised SECURITY DEFINER RPCs inside the mutating
transaction). Rule events (`rule_created`, `rule_updated`, `rule_archived`,
`rule_restored`, `rule_acknowledged`) are `household_activity` rows tagged
`module = 'house_rules'`.

## 7. Migration placement — CORRECTED (H-15 Correction G)

Agreed numbering (H-15 Correction G, range `00040–00049`): `00044` house-rules tables + RLS/grants; `00045` rule RPCs.
`00046` (shared `household_activity`) must exist before any rule RPC that
writes activity. Depends on 00001, 00003 helpers, 00002 triggers.

PROPOSED in the Phase 2 sequence after Phase 1 (00030–00033); numbering awaits
P6 review. Depends on 00001, 00003 helpers, 00002 triggers.
