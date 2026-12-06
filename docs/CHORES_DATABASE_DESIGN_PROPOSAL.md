# Chores database design proposal (00020–00029)

**Status: DESIGN PROPOSAL ONLY.** Nothing here is created, deployed or executed. This document
is prepared for Developer 01's review and approval. No migration files exist for the chores
schema; the reserved range is 00020–00029.

Inputs reviewed: `docs/CHORES_SCHEMA_REQUIREMENTS.md` (Stage 3), the implemented
`src/chores/repository-types.ts`, `src/chores/operations.ts`,
`src/chores/sessionLocalChoresRepository.ts`, the Chores engine
(`src/utils/chores/`), and the deployed Core migrations
(`supabase/migrations/00001–00007`) whose security function signatures, RLS patterns,
grant/revoke conventions and error-code conventions this proposal reuses verbatim — no
function signature in this proposal is invented; every referenced Core object is listed in
`supabase/README.md` / the migrations themselves.

---

## 1. Requirements validation (implementation cross-check)

Every proposed element below was checked against the actual code; no existing business rule
is silently changed.

| Requirement (Stage 3 doc) | Implementation evidence | Verdict |
|---|---|---|
| Assignees are auth user ids, never membership ids | `ChoresMemberView.userId`; `ops.createChore` validates `state.members` (ids = userIds); test rejects a membership id as assignee | Confirmed — column must reference `profiles(id)` |
| Occurrence identity = (chore_id, due_date) | `WeekViewData` matches recorded assignments by `(choreId, dueDate)`; `applyAllocationToState` replaces the open assignment for that pair | Confirmed — partial unique index required |
| Completed history preserved | `applyAllocationToState` keeps completed rows; `history()` derives from them | Confirmed — no delete/update of completed rows |
| Points awarded exactly once at completion | `completeChoreInState` → `getAssignmentPoints` (recorded fact); duplicate completion rejected | Confirmed — NULL→date single transition |
| Only approved availability excludes | allocation `isUnavailable` requires `approved` and date range | Confirmed — `approved boolean` column + RPC approval gate |
| Points are integers | `getPointValueError` (integer, non-negative) | Confirmed — `integer check (>= 0)` |
| MYT date-only due dates | `ChoreDateOnly` "YYYY-MM-DD"; calendar math in `utils/chores/dates.ts` | Confirmed — SQL `date` columns; display stays client-side |
| Recurrence patterns | engine supports `one-time/daily/weekly/monthly`, rejects `custom` | Confirmed — enum check constraint (custom excluded) |
| Contribution summary derived | `buildContributionSummaries` from assignments | Confirmed — no summary table (see §2.4) |
| Client never trusts client-supplied scope | `ChoresRepository.matchesScope` semantics | Confirmed — RPCs re-check `auth.uid()` membership server-side |

**Repository-contract gaps found (client side, listed for Developer 01):**

1. **`deleteChore` is absent** from `ChoresRepository` and the UI. The engine has no
   delete rule at all. Delete semantics (soft-archived vs hard-delete vs open-assignments-only
   removal with history retention) is a product decision — see §7.
2. `ChoresChoreDraft.description` exists in the interface but `operations.ts` drops it
   (the `Chore` type has no description field; the form collects one and discards it).
   Decision needed: persist a description column or remove it from the form.
3. No availability mutation operations (`submit/approve/revoke`) exist in the repository —
   the engine only consumes availability. If the approval workflow is approved, the contract
   needs `submitAvailability` / `decideAvailability`.
4. `load()` has no member argument; the repository gets member views only via mutation
   calls. A Supabase repository will read members itself (RLS-gated), so this is a client
   refactor detail, not a schema issue.
5. No pagination/windowing in `load()` — a Supabase implementation should accept an
   optional date window (e.g. current ± N weeks) to bound assignment reads for long-lived
   households. Not schema-blocking.

---

## 2. Recommended schema

### 2.1 `public.chores` — chore definitions

```sql
create table public.chores (
  id                 uuid primary key default gen_random_uuid(),
  household_id       uuid not null references public.households (id),
  title              text not null check (char_length(btrim(title)) between 1 and 80),
  workload_points    integer not null check (workload_points >= 0),
  start_date         date not null,
  recurrence_pattern text not null
    check (recurrence_pattern in ('one-time','daily','weekly','monthly')),
  created_by         uuid not null references public.profiles (id),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index chores_household_idx on public.chores (household_id);
```

- Follows the Core conventions exactly (00001): uuid PK, `household_id` FK **without**
  `on delete cascade` (history preservation), timestamptz, indexed household scope.
- `recurrence_pattern` excludes `'custom'` — matching the engine's rejection; adding it
  later is additive.
- Title trim/length mirrors `validateChoreForm` (1–80 chars after trim).
- `description` is **omitted pending the product decision** (§1 gap 2 / §7). Adding a
  nullable column later is non-breaking.
- Composite FK note: a two-column `(household_id)` reference plus assignee checks is
  sufficient for `chores`; see 2.2 for the assignment table where the composite matters.

### 2.2 `public.chore_assignments` — occurrences and their assignees

```sql
create table public.chore_assignments (
  id              uuid primary key default gen_random_uuid(),
  household_id    uuid not null,
  chore_id        uuid not null,
  assignee_id     uuid not null references public.profiles (id),
  due_date        date not null,
  workload_points integer not null check (workload_points >= 0),
  completed_date  date,
  source          text not null default 'manual'
    check (source in ('manual','automatic')),
  approval_status text
    check (approval_status in ('pending','approved','rejected')),
  created_by      uuid not null references public.profiles (id),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint chore_assignments_chore_fk
    foreign key (chore_id, household_id)
    references public.chores (id, household_id) on update cascade
);
create unique index chore_assignments_open_occurrence_uq
  on public.chore_assignments (chore_id, due_date)
  where completed_date is null;
create index chore_assignments_household_idx
  on public.chore_assignments (household_id, due_date);
create index chore_assignments_assignee_idx
  on public.chore_assignments (assignee_id, due_date);
create index chore_assignments_completed_idx
  on public.chore_assignments (household_id, completed_date)
  where completed_date is not null;
```

**Why each decision:**

- **Partial unique index, not a plain unique constraint** (explicit evaluation per the
  brief): a plain `unique (chore_id, due_date)` would allow only ONE row per occurrence
  forever — once that occurrence is completed, no future re-opened occurrence on the same
  date could exist, and the client rule ("replace the OPEN assignment, keep completed
  history") would be unenforceable. The partial index
  `where completed_date is null` enforces exactly the client's invariant: **at most one
  open assignment per (chore, occurrence date)** while allowing unlimited completed
  history for the same pair. `applyAllocationToState` and the week view's
  `(choreId, dueDate)` matching both rely on this semantics.
- **Composite foreign key `(chore_id, household_id)` → `chores (id, household_id)`**:
  guarantees an assignment can never reference a chore from a different household
  (household filtering alone is insufficient — AGENTS.md rule). This **requires a
  referenced unique constraint on `chores`**: add
  `constraint chores_id_household_uq unique (id, household_id)`.
  A plain FK on `chore_id` alone cannot enforce household consistency.
- **`assignee_id references profiles(id)`** (auth user id), NOT `household_members(id)` —
  matching the client identity rule. Valid-assignee-membership is enforced by the RPCs
  (insert-time check against `household_members`), because a plain FK to
  `household_members(id)` would not prevent assignment to a *former* member after they
  leave, and would bind the data to membership ids the client never uses.
- **`completed_date date`** (MYT calendar date, matching the client's date-only model);
  NULL = open. The single NULL→value transition is enforced by the completion RPC under
  row lock. Direct `update` grants on this column are NOT given to clients (§4).
- **`workload_points` copied at assignment time** (snapshot semantics, matching
  `ChoreAssignment.workloadPoints` and the engine's "points from the recorded fact").
- **`source`/`approval_status`** mirror `ChoreAssignment`'s optional fields; reserved,
  default null.
- `created_by`/`updated_at` follow Core conventions; the `set_updated_at()` trigger
  (00002) is attached.
- **No `on delete cascade`** from `chores` — deleting a chore with history is a product
  decision (§7); with no cascade, an attempted delete fails loudly with FK violations
  unless an explicit archive design is approved.

### 2.3 `public.chore_availability` — member availability periods

```sql
create table public.chore_availability (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households (id),
  member_id     uuid not null references public.profiles (id),
  start_date    date not null,
  end_date      date not null,
  approved      boolean not null default false,
  mode          text
    check (mode in ('exam','assignment','semester-break','away','other')),
  reason        text check (char_length(btrim(coalesce(reason,''))) <= 120),
  decided_by    uuid references public.profiles (id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint chore_availability_dates_ck check (end_date >= start_date),
  constraint chore_availability_member_fk
    foreign key (member_id, household_id)
    references public.household_members (user_id, household_id)
);
create index chore_availability_household_idx
  on public.chore_availability (household_id);
create index chore_availability_member_idx
  on public.chore_availability (member_id, start_date, end_date);
```

- `member_id` is the **auth user id**; the composite FK `(member_id, household_id)` →
  `household_members (user_id, household_id)` guarantees the availability row's member
  actually belongs to that household. **This requires adding a referenced unique
  constraint `household_members (user_id, household_id)`** — note the existing unique is
  `(household_id, user_id)`; adding a second unique index on the reversed column order is
  additive and non-breaking, and is needed because the composite FK column order must
  match the referenced unique's leading column order.
- `approved` default false (pending) matches the engine's "pending never affects
  allocation"; `decided_by` records the admin decision (auditable).
- End ≥ start mirrors the engine's availability validation.
- **`mode` (Module 10 — Student Lifestyle Mode, added 2026-12-06):** nullable; NULL = legacy
  time-away period (excluded). `exam`/`assignment` = reduced load (member stays eligible; the
  client-side engine adds a flat integer penalty, default 30, to their load score);
  `semester-break`/`away`/`other` = excluded. "Normal" is the absence of a period. `other`
  covers situations outside the named modes and **requires a non-blank `reason`** (enforce in
  `submit_availability`; for the named modes `reason` is an optional note). The effect mapping
  lives client-side in `src/utils/chores/lifestyle.ts`; the server only needs to store and
  validate the value. **Server-side impact:** `apply_chore_allocation`'s availability check
  must block only excluded-effect periods (NULL, `semester-break`, `away`, `other`), not
  `exam`/`assignment`.

### 2.4 Contribution history — DERIVED, no table

`buildContributionSummaries`/`history()` derive everything from completed assignments.
A materialised summary is **not justified** at this scale: household-scoped aggregation
over (at most) thousands of rows with a partial index on completed rows is trivial for
Postgres; a summary table would introduce a second source of truth and a new
synchronisation bug class (atomicity requirements in §4.3 of the requirements doc exist
precisely to avoid that). Revisit only with measured performance evidence.

### 2.5 Additional tables — none needed

Chore Exchange (Module 09) is explicitly out of scope and reserved. `chore_exchanges`
would belong to its own proposal. No other table is justified by the current
implementation.

**Client contract update (2026-12-06), input for that future proposal:** the client now
supports two exchange kinds. A *hand-over* (offered assignment only) and a *swap* (offered
assignment + `target_assignment_id`, one of the target's open assignments). Statuses:
`pending | accepted | rejected | cancelled | expired`. `expired` is recorded when the target
accepts but either assignment no longer matches the facts captured at request time (assignee,
due date, points; open; active chore). Acceptance must swap both owners in one transaction.
An assignment may be part of at most one pending exchange on either side (partial unique
indexes on `requester_assignment_id` and `target_assignment_id` where `status = 'pending'`).
Passing (`rejected`) is always allowed while pending.

---

## 3. RPC design (SECURITY DEFINER, following 00005/00007 patterns exactly)

All RPCs: `language plpgsql security definer set search_path = ''`, fully-qualified names,
`auth.uid()` identity (never client-supplied), errcodes matching the existing contract
(`28000` AUTHENTICATION_REQUIRED, `22023` invalid input, `42501` NOT_AUTHORISED,
`23505` duplicates, `P0002` not found), then
`revoke all … from public, anon, authenticated; grant execute … to authenticated;`.

| RPC | Signature | Purpose / transaction boundary |
|---|---|---|
| `create_chore` | `(p_household_id uuid, p_title text, p_workload_points int, p_start_date date, p_recurrence_pattern text, p_assignee_id uuid, p_description text default null)` → uuid | Validates member caller + assignee membership + all fields (same rules as form/ops); inserts chore + first assignment atomically; returns chore id |
| `update_chore` | `(p_chore_id uuid, p_title, p_workload_points, p_start_date, p_recurrence_pattern, p_assignee_id uuid, p_description)` → void | Locks the chore row (`for update`); updates the chore and its **open** assignments only; completed assignments immutable; re-validates assignee membership |
| `apply_chore_allocation` | `(p_chore_id uuid, p_due_date date, p_assignee_id uuid)` → uuid | The allocation **apply** step (the suggestion math stays client-side — it is pure and derived from data the client already has). Locks the occurrence: deletes/replaces the open assignment for `(chore_id, p_due_date)` inside the same transaction, relying on the partial unique index for concurrency; validates assignee membership + approved-availability state |
| `complete_chore_assignment` | `(p_assignment_id uuid, p_completion_date date)` → int | **Idempotent exactly-once completion.** `select … for update` on the assignment; if `completed_date is not null` → return the already-awarded points with no change; else set completion and return the awarded points. Points are always the row's `workload_points` — there is no separate points table to update, so "atomic contribution-point update" reduces to this single-row transaction (the derived summary recomputes consistently by construction) |
| `delete_chore` | *(proposed, pending decision)* `(p_chore_id uuid, p_mode text)` → void | See §7 — semantics undecided; included here so the migration range can reserve room |
| `submit_availability` | `(p_household_id uuid, p_start_date, p_end_date, p_reason text, p_mode text default null)` → uuid | Member submits their own request (`member_id = auth.uid()` enforced); stored `approved = false` |
| `decide_availability` | `(p_availability_id uuid, p_approved boolean)` → void | Admin/owner only (`is_household_admin`); sets `approved` + `decided_by` |

**Allocation concurrency:** the engine itself stays client-side (deterministic, derived
from current snapshot). Two clients may compute different suggestions concurrently; the
server-side `apply_chore_allocation` is the serialisation point — the second apply
replaces the first's open assignment (exactly the UI's existing "replace open occurrence"
semantics), so the last validated write wins, which matches the product behaviour
(any admin can re-run allocation). No server-side engine duplication.

**Direct-write bypass prevention:** clients receive **no** table-level
`insert/update/delete` grants on `chore_assignments` (select only). All writes go through
the RPCs, so completion/allocation/contribution rules cannot be bypassed. On
`chores`: select only. On `chore_availability`: select only. This mirrors 00007's
"privileges are the boundary" hardening (household tables are select-only to
`authenticated`; mutations are RPC-only).

---

## 4. RLS design (reusing Core patterns verbatim)

Policies follow 00003's shape — `to authenticated`, helper-function-based:

```sql
create policy "chores_select_member" on public.chores for select to authenticated
  using (public.is_household_member(household_id));

create policy "chore_assignments_select_member" on public.chore_assignments for select
  to authenticated using (public.is_household_member(household_id));

create policy "chore_availability_select_member" on public.chore_availability for select
  to authenticated using (public.is_household_member(household_id));
```

- No insert/update/delete policies at all: with no grants, those statements fail at the
  privilege level even before RLS — defence in depth, matching the hardened household
  tables. All mutation authority lives in the SECURITY DEFINER RPCs, which perform their
  own `auth.uid()` + membership checks.
- Verified Core function signatures used: `public.is_household_member(uuid)`,
  `public.is_household_admin(uuid)` — exactly as created in 00003 (unchanged since);
  grants per 00007 lines 146.
- Owner/admin vs member distinction exists only inside the RPCs that need it
  (`decide_availability`, and edit/delete if the product decision gates them).

---

## 5. Migration plan (00020–00029, sequential, reviewable)

Nothing below is created. Each migration is self-contained, ordered by dependency, and
includes verification steps. The split follows Core's granularity (tables → triggers →
RLS → RPC hardening) so any step can be reviewed/rejected independently.

### 00020_chores_tables.sql
- **Purpose:** `chores`, `chore_assignments`, `chore_availability` tables + columns +
  checks + plain indexes + partial unique index + composite FKs.
- **Dependencies:** 00001 (households, profiles, household_members), 00002
  (set_updated_at).
- **Includes:** `alter table public.chores add constraint chores_id_household_uq unique
  (id, household_id)` (required by the composite FK); `alter table
  public.household_members add constraint household_members_user_household_uq unique
  (user_id, household_id)` (required by availability's composite FK — additive; the
  existing `(household_id, user_id)` unique stays).
- **Verify:** `\d` output shows constraints; inserting two open assignments for the same
  `(chore_id, due_date)` fails; a completed + open pair for the same pair succeeds;
  cross-household composite FK insert fails.

### 00021_chores_rls.sql
- **Purpose:** enable RLS on all three tables; the three select policies (§4);
  grant/revoke per the 00007 pattern (select only to authenticated).
- **Dependencies:** 00020, 00003 (helper functions).
- **Verify:** as a member of household A, `select` returns only household A's rows; as
  anon nothing; `insert/update/delete` fail with privilege errors (not RLS errors — the
  boundary is privileges).

### 00022_chores_rpc_core.sql
- **Purpose:** `create_chore`, `update_chore`, `apply_chore_allocation`,
  `complete_chore_assignment` + grants.
- **Dependencies:** 00020, 00021; reuses 00003 helpers.
- **Verify:** unauthenticated call → AUTHENTICATION_REQUIRED; non-member caller →
  NOT_AUTHORISED; duplicate completion returns the same points without a second award
  (assert `workload_points` unchanged and `updated_at` untouched on second call);
  concurrent `apply_chore_allocation` on one occurrence leaves exactly one open row
  (run two transactions in parallel); completed rows unchanged by `update_chore`.

### 00023_chores_rpc_availability.sql
- **Purpose:** `submit_availability`, `decide_availability` + grants.
- **Dependencies:** 00020–00022.
- **Verify:** member can submit only for themselves; another member's id in the arg is
  rejected; `decide_availability` as plain member → NOT_AUTHORISED; approved period then
  excludes the member in a client-side allocation suggestion (integration check).

### 00024_chores_rpc_delete.sql *(gated on the §7 decision)*
- **Purpose:** `delete_chore` with the approved semantics (e.g. soft-archived
  `archived_at timestamptz` column + filtering, or delete-open-keep-completed, or
  admin-only hard delete). Skipped/delayed if no decision.
- **Dependencies:** 00020–00022.

### 00025–00029 — reserved buffer
- For corrections, index tuning based on real query plans, the `description` column if
  approved, and any Chore Exchange (Module 09) prerequisites that must share the range.
  Deliberately kept free so fixes never need out-of-range numbers.

**Deployment note (per AGENTS.md):** migrations are authored, reviewed, then deployed
manually by Developer 01 with dashboard verification; `supabase/README.md` must be updated
with each applied migration. This proposal claims nothing about deployment.

---

## 6. Concurrency & stale-response design (client contract recap)

Already implemented client-side and preserved: scope-keyed state, synchronous reset on
household/user switch, generation + localRevision guards, optimistic mutation rejected
when the repository scope changed. The server contract this proposal adds: stable error
codes on every failure path, idempotent completion, occurrence uniqueness, and
last-validated-write-wins on allocation apply — so the client's retry/refetch behaviour
(Stage 3 §4 of the requirements doc) has well-defined server semantics.

---

## 7. Open decisions for Developer 01

1. **Who can create/edit chores?** Proposal assumes any household member may create and
   edit (current UI affordance). Alternative: admin/owner only. Affects 00022's role
   checks only.
2. **Who can delete chores, and what does delete mean?** (a) soft archive
   (`archived_at`), (b) delete open assignments + keep completed history, (c) admin-only
   hard delete with FK blocking when history exists, (d) no delete at all. The client
   contract needs `deleteChore` added whichever way (§1 gap 1).
3. **Single or multiple assignees per occurrence?** Proposal enforces single
   (partial unique on `(chore_id, due_date)` where open). Shared chores would need a
   different key and a new engine rule — not proposed.
4. **Availability approval workflow:** member-submits + admin-approves is proposed
   (matches the engine's approved-only exclusion and the UI's pending example). Confirm,
   including whether members may revoke their own approved periods.
5. **Chore Exchange scope (Module 09):** excluded; confirm it stays out of 00020–00029.
6. **Completed-assignment immutability:** assumed immutable (only `completed_date`
   transitions once via RPC). Confirm no "un-complete" operation is ever needed.
7. **`description` field:** the form collects it but the domain drops it. Either add a
   nullable `description text` column to `chores` (+ RPC params) or remove the form field
   to stop collecting data we discard.
8. **Date windowing on `load()`:** should the repository contract gain an optional
   occurrence window (bounding reads for long-lived households)? Client refactor, not
   schema, but best settled alongside.
9. **`approval_status` on assignments:** currently a dormant client-side field
   ("future use"). Ship the column as proposed (nullable, unused) or drop it until the
   approval workflow is specified?

## 8. Risks, assumptions, unresolved questions

- **Assumption:** the allocation *suggestion* stays client-side (pure, derived). If
  Developer 01 wants server-side allocation (e.g. to prevent stale-snapshot suggestions),
  a `suggest_allocation` RPC duplicating the engine in SQL is a significant addition —
  flagged, not proposed.
- **Risk:** the reversed unique index on `household_members (user_id, household_id)`
  adds a second unique constraint to a Core table. It is additive and non-breaking, but
  it does touch a Core table's constraint set — called out explicitly for approval.
- **Risk:** `complete_chore_assignment` takes `p_completion_date` from the client
  (matching the client's MYT "today"). A malicious client could back/forward-date
  completions within their own household. Impact is limited (points come from
  `workload_points`, not the date; only the "overdue vs on-time" display changes). If
  unacceptable, the RPC can pin `current_date` at UTC+8 server-side — decision needed.
- **Assumption:** no household is ever large enough to need assignment pagination
  server-side; revisit with evidence.
- **Unresolved:** none blocking beyond §7.
