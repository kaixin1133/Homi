> Historical proposal (revision 2, Developer 03). It is superseded for the current SQL implementation: migrations 00020–00023 now exist in `main` (not deployed). See [the current database contract](CHORES_CURRENT_DATABASE_CONTRACT.md); do not deploy from this proposal.

# Chores database design proposal (00020–00029) — revision 2

**Status: HISTORICAL DESIGN PROPOSAL.** The approved subset was implemented as migrations
00020–00023 (in `main`, not deployed); the current contract document is authoritative. This revision applied Developer 01's schema review
decisions (2026-12-06).

Inputs: Developer 01's review; the deployed Core migrations `supabase/migrations/00001–00007`.
Their helper signatures, lock pattern, grant pattern and error codes are reused here
unchanged. Client inputs are the implemented contract `src/chores/repository-types.ts`, the
pure operations `src/chores/operations.ts` and the engine `src/utils/chores/`.

Section map, against Developer 01's requested deliverables:

| Deliverable | Section |
|---|---|
| 1. Updated design proposal | §1–§3 |
| 2. Updated schema requirements | §3 (and `docs/CHORES_SCHEMA_REQUIREMENTS.md`) |
| 3. Updated repository contract | §9 (implemented in code) |
| 4. RPC signatures and permission matrix | §5, §6 |
| 5. Migration dependency diagram | §8 |
| 6. Occurrence lifecycle and concurrency | §4, §7 |
| 7. Branch and commit | supplied with the reply message |

---

## 1. Decisions applied from the review

| # | Decision | Where it lands |
|---|---|---|
| D1 | All members create and edit chore definitions. Owners/admins archive chores and reallocate **another member's** assignment. | §6 matrix; `getReallocationError` in `operations.ts` |
| D2 | Soft archive only. Archiving retires the chore's open assignments. | `chores.archived_at`, `chore_assignments.retired_date`, §5 `archive_chore` |
| D3 | One assignee per occurrence. | `chore_assignments.assignee_id` (single column) |
| D4 | Availability states: `pending / approved / rejected / withdrawn / revoked`. | `chore_availability.status`, §5 availability RPCs |
| D5 | Chore Exchange is excluded from 00020–00029. It stays session-local, and a separate proposal follows. | §2 out of scope; contract marks it SESSION-LOCAL ONLY |
| D6 | Completed assignments are immutable, and points are never awarded twice. | Guard trigger plus idempotent completion, §4 |
| D7 | `description` is nullable, max 500. | `chores.description` |
| D8 | The database generates the completion date in Asia/Kuala_Lumpur. | `complete_chore_assignment` takes no date parameter |
| D9 | `approval_status` is dropped. | Removed from schema and client type |
| D10 | No new Core unique constraint. Availability uses `(household_id, member_id) → household_members (household_id, user_id) ON DELETE CASCADE`. | §3.3 |
| D11 | Membership removal must never block self-leave or admin removal. Completed history is kept. Outstanding assignments are handled explicitly. | §3.4 |

Required design corrections:

| Correction | Where |
|---|---|
| Unconditional `UNIQUE (chore_id, due_date)` | §3.2 |
| One permanent record per occurrence | §4 |
| Reassignment updates the existing open record | §4; `upsertOccurrenceAssignment` |
| Explicit retired state | §3.2 `retired_date` |
| Household-first locking | §7.1 |
| Server-side recurrence and availability checks | §5.1 helpers |
| Stale-overwrite protection | §7.3 |
| Former-member handling and attribution | §3.4 |
| RLS and privileges created atomically with the tables | §8, 00020 |
| Windowed loading without incomplete totals | §7.4 |

## 2. Scope

In scope: chore definitions, occurrence assignments, completion, availability (Lifestyle
Mode), archive, and contribution totals.

**Out of scope:**
- **Chore Exchange (Module 09).** It has no table, RPC, or reserved number in this range, and
  remains session-local in the client.
- **A server-side allocation engine.** The suggestion stays a pure client computation. The
  server re-validates whatever assignment is applied (§5.1).
- **Hard delete** of any Chores row.

---

## 3. Schema

All tables follow Core conventions:
- uuid primary keys and timestamptz audit columns;
- the `public.set_updated_at()` trigger from 00002;
- `household_id` indexed;
- no `on delete cascade` from `households`. This matches Core: `household_members` also has
  no cascade.

### 3.1 `public.chores`

```sql
create table public.chores (
  id                 uuid primary key default gen_random_uuid(),
  household_id       uuid not null references public.households (id),
  title              text not null check (char_length(btrim(title)) between 1 and 80),
  description        text check (description is null
                                 or char_length(btrim(description)) between 1 and 500),
  workload_points    integer not null check (workload_points >= 0),
  start_date         date not null,
  recurrence_pattern text not null
    check (recurrence_pattern in ('one-time','daily','weekly','monthly')),
  archived_at        timestamptz,
  archived_by        uuid references public.profiles (id),
  created_by         uuid not null references public.profiles (id),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint chores_id_household_uq unique (id, household_id),
  constraint chores_archive_pair_ck check ((archived_at is null) = (archived_by is null))
);
create index chores_household_idx on public.chores (household_id) where archived_at is null;
```

- `description`: stored trimmed; an empty value is stored as NULL. Max 500, matching
  `validateChoreForm`.
- `chores_id_household_uq` is on the **Chores** table, not Core. It is the target of the
  assignment composite FK.
- `custom` recurrence stays excluded, because the engine rejects it.
- Archive is one-way. No unarchive is proposed.

### 3.2 `public.chore_assignments` — one permanent record per occurrence

```sql
create table public.chore_assignments (
  id                 uuid primary key default gen_random_uuid(),
  household_id       uuid not null,
  chore_id           uuid not null,
  due_date           date not null,
  assignee_id        uuid references public.profiles (id),          -- null = unassigned (open only)
  workload_points    integer not null check (workload_points >= 0), -- snapshot, mutable while open
  source             text not null default 'manual' check (source in ('manual','automatic')),
  completed_date     date,                                          -- MYT, server-generated
  completed_at       timestamptz,
  credited_member_id uuid references public.profiles (id),          -- = assignee at completion
  retired_date       date,                                          -- MYT, set by archive
  created_by         uuid not null references public.profiles (id),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint chore_assignments_occurrence_uq unique (chore_id, due_date),
  constraint chore_assignments_chore_fk foreign key (chore_id, household_id)
    references public.chores (id, household_id),
  constraint chore_assignments_terminal_ck
    check (completed_date is null or retired_date is null),
  constraint chore_assignments_completion_ck
    check ((completed_date is null) = (completed_at is null)
       and (completed_date is null) = (credited_member_id is null)),
  constraint chore_assignments_completed_has_assignee_ck
    check (completed_date is null or assignee_id is not null)
);
create index chore_assignments_household_due_idx on public.chore_assignments (household_id, due_date);
create index chore_assignments_open_assignee_idx on public.chore_assignments (assignee_id, due_date)
  where completed_date is null and retired_date is null;
create index chore_assignments_completed_idx on public.chore_assignments (household_id, credited_member_id)
  where completed_date is not null;
```

- **Unconditional `UNIQUE (chore_id, due_date)`**: an occurrence has exactly one record for
  its whole life (§4). The earlier partial-unique design is withdrawn.
- **The state is derived** from the two terminal columns. These match `isAssignmentOpen()` in
  `src/types/chores.ts`:
  - open: `completed_date is null and retired_date is null`;
  - completed: `completed_date is not null`;
  - retired: `retired_date is not null`.
- **A composite FK** stops an assignment from pointing at another household's chore. There is
  no cascade, because chores are never hard-deleted.
- **`assignee_id` is nullable only while open.** NULL represents an occurrence that was
  assigned and later released, for example because the member left (§3.4). A completed row
  always has an assignee.
- **The `credited_member_id`** is fixed at completion. It equals `creditedMemberId` in the
  client and is the attribution used for contribution totals.

**Guard trigger `chore_assignments_guard` (BEFORE UPDATE OR DELETE).** This is a second line
of defence, because clients have no write privileges anyway. It enforces:
- DELETE is always rejected (`42501`);
- `id`, `household_id`, `chore_id` and `created_by` are immutable;
- a row whose OLD state is completed or retired is fully immutable (`P0001`). This is D6:
  points can never be re-awarded or moved;
- `due_date` may change only while open, and only for a `one-time` chore. This mirrors the
  one-time reschedule rule in `updateChore`.

### 3.3 `public.chore_availability`

```sql
create table public.chore_availability (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null,
  member_id    uuid not null,                       -- AUTH user id
  start_date   date not null,
  end_date     date not null,
  mode         text check (mode in ('exam','assignment','semester-break','away','other')),
  reason       text check (reason is null or char_length(btrim(reason)) between 1 and 120),
  status       text not null default 'pending'
    check (status in ('pending','approved','rejected','withdrawn','revoked')),
  decided_by   uuid references public.profiles (id),
  decided_at   timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint chore_availability_member_fk foreign key (household_id, member_id)
    references public.household_members (household_id, user_id) on delete cascade,
  constraint chore_availability_dates_ck check (end_date >= start_date),
  constraint chore_availability_other_reason_ck check (mode is distinct from 'other' or reason is not null)
);
create index chore_availability_household_idx on public.chore_availability (household_id, status);
create index chore_availability_member_idx on public.chore_availability (member_id, start_date, end_date)
  where status = 'approved';
```

- **The FK is exactly as Developer 01 specified.** It references the **existing**
  `unique (household_id, user_id)` on `household_members` (00001), so no Core constraint is
  added. `ON DELETE CASCADE` means leaving removes the member's availability rows, and those
  rows never block removal.
- **`status` replaces the previous `approved boolean`.** Only `approved` rows affect
  assignment. The allowed transitions are listed in §5.3.
- **`mode` is new for review (Module 10, Student Lifestyle Mode).**
  - NULL is a legacy "time away" period and counts as excluded.
  - `exam` and `assignment` mean **reduced load**. The member stays eligible, and the client
    engine adds a flat +30 to their load score.
  - `semester-break`, `away` and `other` mean **excluded**.
  - `other` requires a reason. For the named modes the reason is an optional note.
- **Approval does not reassign existing open assignments.** It affects new assignment from
  then on. This is the current client behaviour.

### 3.4 Former members: leaving, removal and attribution

Self-leave and admin removal both run `public.manage_household_member(p_membership_id,
p_role, p_remove)`. That RPC deletes the `household_members` row while holding the household
lock. Chores must never make that delete fail. It must also leave no orphaned open work.

| Data | Behaviour on member removal | Mechanism |
|---|---|---|
| Availability rows | Deleted | FK `ON DELETE CASCADE` (D10) |
| Open assignments of the departing member | **Released**: `assignee_id := null`. The occurrence record stays, now open and unassigned, and appears in "Who's next / missed" for re-assignment. | `AFTER DELETE` trigger `household_members_release_chores` (below) |
| Completed assignments | Unchanged. `credited_member_id` keeps the attribution. | Guard trigger (completed rows are immutable) |
| Retired assignments | Unchanged | Guard trigger |
| Chores they created or archived | Unchanged. `created_by` and `archived_by` reference `profiles`, not memberships. | None needed |

**Trigger `household_members_release_chores`**: `AFTER DELETE ON public.household_members FOR
EACH ROW`, `security definer`, `set search_path = ''`. It runs:

```sql
update public.chore_assignments
   set assignee_id = null
 where household_id = old.household_id and assignee_id = old.user_id
   and completed_date is null and retired_date is null;
```

- **Locking:** it runs inside `manage_household_member`'s transaction, which already holds the
  household row lock. The lock order therefore stays household → assignments (§7.1).
- **It only updates rows**, so it cannot raise an FK error and cannot block the removal.
- **For review:** this attaches a trigger to a Core table but changes none of its constraints.
  It is the one Core-adjacent object in this proposal, and is flagged for explicit approval.
  The alternative is to add an explicit Chores call inside `manage_household_member`, which
  edits a Core RPC.

**Attribution display:** Core RLS (`profiles_select_own_or_housemate`, 00003) hides a former
member's profile from the remaining members. With the Supabase repository, the client will
label any `credited_member_id` that is not among current members as **"Former member"**.
The session-local fallback label today is "homi. member". The user id
is kept, and no name is copied into Chores tables.

### 3.5 Contribution totals: derived, no summary table

Totals are aggregates over completed rows, grouped by `credited_member_id`. There is no
second source of truth. §7.4 explains why windowed loading still produces complete totals.

---

## 4. Occurrence lifecycle

```
                 (no record)
                      │ create_chore with an assignee │ assign_chore_occurrence
                      ▼
              ┌──────────────┐  assign_chore_occurrence (same row, UPDATE)
              │     OPEN     │◄─────────────────────────────────────┐
              │ assignee or  │──────────────────────────────────────┘
              │ null         │  member leaves → assignee_id := null (same row)
              └──────┬───────┘
     complete_chore_ │            │ archive_chore
     assignment      ▼            ▼
              ┌──────────┐  ┌──────────┐
              │COMPLETED │  │ RETIRED  │   both terminal and immutable
              └──────────┘  └──────────┘
```

- **Records are created lazily.** A record appears on the first assignment of an occurrence.
  Occurrences with no record are computed by the recurrence engine as "unassigned".
- **"Create" is an upsert on the unique key.**
  `insert … on conflict (chore_id, due_date) do nothing`, then `select … for update` of that
  row. Two concurrent first-assignments therefore converge on one row.
- **Reassignment updates `assignee_id`, `workload_points` and `source`** on the existing open
  row. The id never changes. This is the client rule in `upsertOccurrenceAssignment`.
- **A terminal record is never reopened, reassigned or recreated.** If assigning would target
  a completed occurrence, the result is `P0003` ("already completed"). A retired occurrence
  gives `P0004` ("retired when its chore was archived").
- **Editing a chore** updates the chore row and its open rows' `workload_points`. The assignee
  changes only through the D1 permission rule. A one-time chore's open row also moves to the
  new date.

---

## 5. RPC signatures

Every RPC uses the Core pattern:
- `language plpgsql security definer set search_path = ''`;
- fully-qualified names;
- identity comes only from `auth.uid()`;
- `revoke all on function … from public, anon, authenticated;
  grant execute on function … to authenticated;`.

### 5.0 Error codes (same set Core already uses)

| Code | Meaning in Chores |
|---|---|
| `28000` | Not authenticated |
| `42501` | Not authorised: not a member, not admin for an admin action, not the owner of the request, or reassigning another member's chore without admin |
| `22023` | Invalid input: title, points, dates, recurrence mismatch, `other` without reason, assignee unavailable |
| `23503` | Assignee or member is not in this household |
| `P0001` | Stale write: the expected assignee doesn't match the current one |
| `P0002` | Not found: a chore, assignment or request, or one outside the caller's households |
| `P0003` | Already completed |
| `P0004` | Archived or retired, or the request is no longer in a state that allows the action |

### 5.1 Internal helpers (00021, not granted to clients)

| Function | Purpose |
|---|---|
| `chores_occurs_on(p_start date, p_pattern text, p_date date) returns boolean immutable` | Server-side recurrence check. The rules mirror `utils/chores/recurrence.ts`. `one-time`: `p_date = p_start`. `daily`: `p_date >= p_start`. `weekly`: the difference in days is a non-negative multiple of 7. `monthly`: same day of month, clamped to the month's length. |
| `chores_member_excluded_on(p_household uuid, p_member uuid, p_date date) returns boolean stable` | True when an **approved** availability row covers `p_date` and its mode is NULL, `semester-break`, `away` or `other`. Reduced-load modes return false. |
| `chores_lock_household(p_household uuid)` | `perform 1 from public.households where id = p_household for update;`. This is the Core statement, unchanged. Afterwards it re-checks `public.is_household_member(p_household)` (`42501` if false), so a member removed while the caller waited is refused. |

### 5.2 Core Chores RPCs (00021)

| RPC | Returns | Behaviour |
|---|---|---|
| `create_chore(p_household_id uuid, p_title text, p_description text, p_workload_points integer, p_start_date date, p_recurrence_pattern text, p_assignee_id uuid default null)` | `uuid` (chore id) | Locks the household and validates the fields. If an assignee is given, it checks that they are a member (`23503`) and not excluded on `p_start_date` (`22023`). It inserts the chore and, when there is an assignee, the first occurrence row, in one transaction. |
| `update_chore(p_chore_id uuid, p_title text, p_description text, p_workload_points integer, p_start_date date, p_recurrence_pattern text, p_assignee_id uuid, p_expected_updated_at timestamptz)` | `void` | Resolves the household, locks it, then locks the chore. It refuses archived chores (`P0004`) and rejects `updated_at <> p_expected_updated_at` (`P0001`). For each open row whose assignee would change, it applies the D1 rule (`42501`). It updates the chore and the open rows (points and assignee; date only for one-time chores). Completed and retired rows are untouched. |
| `assign_chore_occurrence(p_chore_id uuid, p_due_date date, p_assignee_id uuid, p_source text, p_check_expected boolean, p_expected_assignee_id uuid)` | `uuid` (occurrence id) | **Serves both `assignOccurrence` and `applyAllocation`** (`p_source` is `'manual'` or `'automatic'`). It locks the household, then the chore, then the occurrence row (upsert, §4). Checks: the chore is active (`P0004`); `chores_occurs_on` (`22023`); the assignee is a member (`23503`) and not excluded (`22023`); the row is not terminal (`P0003`/`P0004`); then the stale check (§7.3) and the D1 rule. It updates the row in place. |
| `complete_chore_assignment(p_assignment_id uuid)` | `integer` (awarded points) | Locks the household, then the row. Only the assignee may complete (`42501`), and the chore must be active (`P0004`). **If the row is already completed it returns `P0003`, and no second award is possible.** Otherwise it sets `completed_date = (now() at time zone 'Asia/Kuala_Lumpur')::date`, `completed_at = now()` and `credited_member_id = assignee_id`, and returns `workload_points`. |
| `get_chore_contribution_totals(p_household_id uuid)` | `table (member_id uuid, completed_count integer, completed_points integer, outstanding_points integer)` | `stable`, member-only. Computes all-time totals regardless of any load window (§7.4). |

### 5.3 Availability RPCs (00022)

| RPC | Allowed transition | Who | Behaviour |
|---|---|---|---|
| `submit_availability(p_household_id uuid, p_start_date date, p_end_date date, p_mode text, p_reason text)` returns `uuid` | → `pending` | The member, for themselves only (`member_id := auth.uid()`) | Validates the dates, the mode, and that `other` has a reason (`22023`). |
| `decide_availability(p_availability_id uuid, p_approve boolean)` | `pending` → `approved` / `rejected` | Owner/admin (`is_household_admin`) | Any other state gives `P0004`. Sets `decided_by` and `decided_at`. |
| `withdraw_availability(p_availability_id uuid)` | `pending` / `approved` → `withdrawn` | The requesting member only | Idempotent when already `withdrawn`. `rejected` or `revoked` gives `P0004`. |
| `revoke_availability(p_availability_id uuid)` | `approved` → `revoked` | Owner/admin | Idempotent when already `revoked`. Any other state gives `P0004`. Sets `decided_by` and `decided_at`. |

### 5.4 Archive (00023)

| RPC | Returns | Behaviour |
|---|---|---|
| `archive_chore(p_chore_id uuid)` | `integer` (open rows retired) | Owner/admin only. Locks the household, then the chore. Idempotent: an already archived chore returns 0. Sets `archived_at` and `archived_by`, and sets `retired_date = MYT today` on every open row of the chore, in one transaction. Completed rows are untouched. |

**Not in this range:** any exchange RPC (D5) and any delete RPC (D2).

## 6. Permission matrix

| Action | Member | Owner/admin | Notes |
|---|---|---|---|
| Read chores, occurrences, availability, totals | ✔ | ✔ | RLS `is_household_member(household_id)` |
| Create a chore | ✔ | ✔ | D1 |
| Edit a chore definition | ✔ | ✔ | Archived chores refused |
| Assign an unassigned occurrence (to anyone eligible) | ✔ | ✔ | |
| Reassign **their own** open assignment | ✔ | ✔ | |
| Reassign **another member's** open assignment (edit, assign or allocation) | ✘ | ✔ | D1 |
| Complete an assignment | Assignee only | Assignee only | No completing on someone else's behalf |
| Archive a chore (retires open rows) | ✘ | ✔ | D2 |
| Submit their own availability | ✔ | ✔ | |
| Approve or reject a pending request | ✘ | ✔ | |
| Withdraw their own pending or approved request | ✔ | ✔ | |
| Revoke an approved request | ✘ | ✔ | |
| Insert, update or delete any Chores table directly | ✘ | ✘ | No grants (§8, 00020) |
| Delete any Chores row | ✘ | ✘ | Not offered at all |

---

## 7. Concurrency

### 7.1 Household-first lock order

Every mutating RPC (and the leave trigger, through `manage_household_member`) takes its locks
in this order:

1. `public.households` row, `for update`. This is the Core statement used by the membership
   RPCs.
2. The membership re-check, after the lock.
3. `public.chores` row, `for update`.
4. `public.chore_assignments` row(s) for that chore, `for update`, ordered by `due_date`.
5. `public.chore_availability` row, `for update` (availability RPCs take only steps 1, 2
   and 5).

The `household_id` used in step 1 is read from the target row without a lock. That is safe
because `household_id` is immutable (guard trigger). Because every path locks the household
first:
- membership changes and Chores writes in the same household are serialised;
- deadlock between them is impossible;
- a removal can never race an assignment to the departing member.

Households are small, so per-household serialisation costs nothing measurable.

### 7.2 Concurrent writes, case by case

| Race | Outcome |
|---|---|
| Two first-assignments of the same occurrence | The unique key plus `on conflict do nothing` leaves one row. The second caller then hits the stale check, because it expected no assignee but sees one, and gets `P0001`. |
| Two completions or a retried completion | The row lock means the first wins and the second gets `P0003`. Points are awarded once. |
| Completion vs archive | They are serialised by the household lock. Whichever commits first decides: completed or retired. The terminal check constraint makes both impossible together. |
| Assignment vs the assignee leaving | Serialised by the household lock. Either the assignment commits and the leave trigger then releases it, or the leave commits and the assignment fails the membership check (`23503`). |
| Assignment vs approval of the assignee's exclusion | Serialised by the household lock. Assignment re-checks `chores_member_excluded_on` after locking. |

### 7.3 Stale-overwrite protection

- **Occurrences** use the **expected assignee**. The client sends the assignee it saw when the
  dialog opened (`expectedAssigneeId`; `null` means it saw the occurrence unassigned).
  `assign_chore_occurrence` compares this with the locked row and rejects a mismatch with
  `P0001`. The client then refetches. This is implemented now in the session-local repository
  and the UI (assign dialog, allocation suggestion).
- **Chore definitions** use `p_expected_updated_at`, the `updated_at` the client loaded.
  `ChoresSnapshot` already carries chore rows. The Supabase repository will pass this value
  when it is built, after the Core baseline, without changing the UI flow.
- **Completion and availability transitions** are guarded by their state machines (§5.3,
  §4): an action against a moved state fails with `P0003` or `P0004`.

### 7.4 Windowed loading without incomplete totals

- The session-local repository loads everything, so its totals are complete.
- The Supabase repository will load occurrences only within a date window, for example
  current week ±N weeks.
- Fairness inputs and the contribution screen will then read
  **`get_chore_contribution_totals`**, which aggregates all-time and ignores the window.
- They will never sum the windowed rows.
- History lists page separately.

The client change is confined to the repository: `ChoresSnapshot` gains the totals.

---

## 8. Migration plan and dependency diagram

Each file is self-contained. RLS and privileges are created **in the same file and
transaction** as their tables, so no table ever exists without RLS.

| File | Contents |
|---|---|
| **00020_chores_schema.sql** | <ul><li>The three tables, their constraints and indexes, and `set_updated_at` triggers.</li><li>The `chore_assignments_guard` trigger.</li><li>The `household_members_release_chores` trigger.</li><li>`alter table … enable row level security` and the three member-select policies.</li><li>`revoke all on … from public, anon, authenticated; grant select on … to authenticated;`.</li></ul> |
| **00021_chores_rpc_core.sql** | <ul><li>Helpers §5.1.</li><li>`create_chore`, `update_chore`, `assign_chore_occurrence`, `complete_chore_assignment` and `get_chore_contribution_totals`, with grants.</li></ul> |
| **00022_chores_rpc_availability.sql** | `submit_availability`, `decide_availability`, `withdraw_availability` and `revoke_availability`, with grants. |
| **00023_chores_archive.sql** | `archive_chore`, with grants. |
| **00024–00029** | Reserved for corrections. **No exchange migration.** |

```
 Core (deployed, unchanged)
 ┌──────────────────────────────────────────────────────────────┐
 │ 00001 profiles, households, household_members                │
 │       (unique (household_id, user_id))                       │
 │ 00002 set_updated_at()                                       │
 │ 00003 is_household_member(uuid), is_household_admin(uuid)    │
 │ 00005/00007 manage_household_member(), grant/revoke pattern  │
 └───────────────┬──────────────────────────────────────────────┘
                 ▼
        00020_chores_schema  (tables + RLS + privileges + triggers)
                 │
                 ▼
        00021_chores_rpc_core  (helpers + core RPCs)
           │              │
           ▼              ▼
 00022_availability   00023_archive
 (uses 00021 lock      (uses 00021 lock
  helper)               helper)
                 ┆
        00024–00029 reserved (no exchange)
```

Verification per file, to be written with the SQL:
- **00020:** a cross-household FK insert fails; a second `(chore_id, due_date)` row fails;
  UPDATE or DELETE of a completed row fails; deleting a membership succeeds, releases that
  member's open rows, and cascades their availability; direct client INSERT fails on
  privileges.
- **00021:**
  - Not authenticated gives `28000`; not a member gives `42501`.
  - A second completion gives `P0003` and the points are unchanged.
  - Two parallel assigns leave one row, and the loser gets `P0001`.
  - A member reassigning another member's row gets `42501`.
  - A recurrence mismatch gives `22023`.
  - An excluded assignee gives `22023`.
- **00022:** every allowed transition, plus a rejected example of each disallowed one.
- **00023:** archive retires open rows, leaves completed rows unchanged, and is idempotent.

Deployment stays with Developer 01 (manual, with dashboard verification), and
`supabase/README.md` is updated per applied file.

## 9. Repository contract (implemented in code)

`src/chores/repository-types.ts` now states these rules, and the session-local repository
enforces them (covered by `src/tests/chores-repository.test.ts`):
- one permanent record per occurrence, and reassignment updates it in place;
- `completeChore(scope, assignmentId)` takes no date;
- `assignOccurrence` and `applyAllocation` accept `expectedAssigneeId`;
- `archiveChore` retires open assignments (`retiredDate`);
- `withdrawAvailability` (owner) and `revokeAvailability` (admin) replace the old single
  "revoke";
- `ChoresScope.canManage` is UI guidance only, and the server derives authority itself;
- exchange methods are marked **SESSION-LOCAL ONLY**.

Supabase repository integration waits for the hardened Core baseline.

## 10. Open points for approval

1. **`household_members_release_chores` trigger** on a Core table (§3.4). Approve it, or
   choose the RPC-edit alternative.
2. **`mode` column and its effect mapping** (Module 10, new since the first review, §3.3).
3. **Account deletion:** `profiles` references `auth.users on delete cascade`, and Chores
   references `profiles` without an action, so deleting an account with Chores history would
   fail. Core has no account-deletion flow today. If one is added, decide between
   `on delete set null` (shown as "Former member") and restricting the deletion.
