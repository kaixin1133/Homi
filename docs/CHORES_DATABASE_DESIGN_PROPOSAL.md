# Chores database design proposal (00020–00029) — Revision 2.1, review corrections

**Status: DESIGN PROPOSAL ONLY.** Nothing here is created, deployed or executed, and no SQL
migration files exist for Chores. Chore Exchange is excluded from this range.

| | |
|---|---|
| Reviewed implementation (frozen) | `feature/chores-lifestyle-mode` @ `baa40a206aec7e3bd6c5e444ac279dc0b9afe7fd`, built on PR #7 (`fix/chores-core-9277baf` @ `f144073`) |
| This document | Docs-only branch `docs/chores-database-revision-2-final`, based on `baa40a2`. Revision 2.1 records review corrections only; implementation remains frozen. |
| Inputs | Developer 01's reviews of Revision 1 and Revision 2; deployed Core migrations `supabase/migrations/00001–00007` |

The client implementation referenced below is exactly the code at `baa40a2`. Wherever that
code does not yet meet a requirement, this document says **OUTSTANDING**. Those items are
collected in the register in §11.

Deliverable map:

| # | Deliverable | Section |
|---|---|---|
| 1 | Final clarified design proposal | §1–§8 |
| 2 | Updated schema requirements | `docs/CHORES_SCHEMA_REQUIREMENTS.md` |
| 3 | Final repository contract | §10 |
| 4 | RPC signatures and permission matrix | §5, §6 |
| 5 | Migration dependency and numbering diagram | §8 |
| 6 | Final decisions D1–D3 | §3.4 (D1), §3.6 (D2), §3.5 (D3) |
| 7 | Outstanding technical-decision register | §11 |
| 8 | Findings → fixes → regression tests | §12 |

Naming: **D1–D3** are the design decisions from Developer 01's Revision 2 review. Revision 2.1 clarifies their technical boundaries and records their status; database implementation remains separately gated. The earlier review decisions applied in Revision 2 are numbered **R1–R11**.

---

## 1. Review decisions applied (R1–R11)

| # | Decision | Where it lands |
|---|---|---|
| R1 | All members create and edit chore definitions. Owners/admins archive chores and reallocate **another member's** assignment. | §6 matrix; `getReallocationError` (`operations.ts` line 474) |
| R2 | Soft archive only. Archiving retires the chore's open assignments. | `chores.archived_at`, `chore_assignments.retired_date`, §5.4 |
| R3 | One assignee per occurrence. | `chore_assignments.assignee_id` |
| R4 | Availability states: `pending / approved / rejected / withdrawn / revoked`. | `chore_availability.status`, §5.3 |
| R5 | Chore Exchange is excluded from 00020–00029 and stays session-local. | §2 |
| R6 | Completed assignments are immutable, and points are never awarded twice. | Guard trigger (§3.2), §5.2 completion |
| R7 | `description` is nullable, max 500. | `chores.description` |
| R8 | The database generates the completion date in Asia/Kuala_Lumpur. | §7.4 |
| R9 | `approval_status` is dropped. | Removed |
| R10 | No new Core unique constraint. Availability uses `(household_id, member_id) → household_members (household_id, user_id) ON DELETE CASCADE`. | §3.3 |
| R11 | Membership removal never blocks leaving. Completed history is kept, and outstanding assignments are handled explicitly. | §3.4 (D1), §3.5 (D3) |

Design corrections from the Revision 1 review:

| Correction | Where |
|---|---|
| Unconditional `UNIQUE (chore_id, due_date)` | §3.2 |
| One permanent record per occurrence, updated in place on reassignment | §4 |
| Explicit retired state | §3.2 |
| Household-first locking | §7 |
| Server-side recurrence and availability checks | §5.1, §5.2 |
| Stale-overwrite protection | §7.3 |
| Former-member handling and attribution | §3.4, §3.5 |
| RLS and privileges created atomically with the tables | §8 |
| Windowed loading without incomplete totals | §7.5 |

Developer 01 accepted these in the Revision 2 review.

## 2. Scope

In scope: chore definitions, occurrence assignments, completion, availability (including
Lifestyle Mode), archive, and contribution totals.

**Out of scope:**
- Chore Exchange (Module 09): no table, RPC or migration number in this range.
- A server-side allocation engine: the suggestion stays a pure client computation, and the
  server re-validates whatever is applied.
- Hard delete of any Chores row.

---

## 3. Schema

Conventions follow Core:
- uuid primary keys and timestamptz audit columns;
- `public.set_updated_at()` triggers (00002 line 5);
- `household_id` indexed;
- no `on delete cascade` from `households`.

**Person columns** (`created_by`, `archived_by`, `assignee_id`, `credited_member_id`,
`decided_by`) store the auth user id **without a foreign key to `profiles`**. D3 (§3.5)
explains why; the deciding reason is that completed history must survive account deletion.
The only membership foreign key is the availability one specified in R10.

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
  archived_by        uuid,                 -- auth user id, no FK (D3)
  created_by         uuid not null,        -- auth user id, no FK (D3)
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint chores_id_household_uq unique (id, household_id),
  constraint chores_archive_pair_ck check ((archived_at is null) = (archived_by is null))
);
create index chores_household_idx on public.chores (household_id) where archived_at is null;
```

- `chores_id_household_uq` is a constraint on a **Chores** table, not on Core. It is the
  target of the assignment composite FK.
- Archive is one-way.

### 3.2 `public.chore_assignments` — one permanent record per occurrence

```sql
create table public.chore_assignments (
  id                 uuid primary key default gen_random_uuid(),
  household_id       uuid not null,
  chore_id           uuid not null,
  due_date           date not null,
  assignee_id        uuid,                                          -- null = unassigned (open only); no FK (D3)
  workload_points    integer not null check (workload_points >= 0),
  source             text not null default 'manual' check (source in ('manual','automatic')),
  completed_date     date,                                          -- MYT, server-generated (§7.4)
  completed_at       timestamptz,
  credited_member_id uuid,                                          -- attribution, fixed at completion; no FK (D3)
  retired_date       date,                                          -- MYT, set by archive
  created_by         uuid not null,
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
  constraint chore_assignments_completed_assignee_ck
    check (completed_date is null
       or (assignee_id is not null and credited_member_id = assignee_id))
);
create index chore_assignments_household_due_idx on public.chore_assignments (household_id, due_date);
create index chore_assignments_open_assignee_idx on public.chore_assignments (household_id, assignee_id)
  where completed_date is null and retired_date is null;
create index chore_assignments_credit_idx on public.chore_assignments (household_id, credited_member_id)
  where completed_date is not null;
```

- **States** (these match `isAssignmentOpen()` in `src/types/chores.ts`):
  - open: both terminal columns are NULL;
  - completed: `completed_date` is set;
  - retired: `retired_date` is set.
- **`credited_member_id`** is the permanent attribution. Contribution totals group by it.
  `chore_assignments_completion_ck` keeps the completion timestamp/date/credit fields
  consistently populated; `chore_assignments_completed_assignee_ck` separately requires a
  non-null `assignee_id` and equality between `credited_member_id` and `assignee_id` on
  completed rows.

**Guard trigger `chore_assignments_guard` (BEFORE UPDATE OR DELETE).** It enforces:
- DELETE is rejected (`42501`);
- `id`, `household_id`, `chore_id` and `created_by` never change;
- a row whose OLD state is completed or retired cannot change at all (`P0001`);
- `due_date` may change only while open, and only for a `one-time` chore.

### 3.3 `public.chore_availability`

```sql
create table public.chore_availability (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null,
  member_id    uuid not null,                       -- auth user id
  start_date   date not null,
  end_date     date not null,
  mode         text check (mode in ('exam','assignment','semester-break','away','other')),
  reason       text check (reason is null or char_length(btrim(reason)) between 1 and 120),
  status       text not null default 'pending'
    check (status in ('pending','approved','rejected','withdrawn','revoked')),
  decided_by   uuid,                                -- no FK (D3)
  decided_at   timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint chore_availability_member_fk foreign key (household_id, member_id)
    references public.household_members (household_id, user_id) on delete cascade,
  constraint chore_availability_dates_ck check (end_date >= start_date),
  constraint chore_availability_other_reason_ck check (mode is distinct from 'other' or reason is not null)
);
create index chore_availability_household_idx on public.chore_availability (household_id, status);
create index chore_availability_member_idx on public.chore_availability (household_id, member_id, start_date, end_date)
  where status = 'approved';
```

- **The FK is exactly as R10 specifies.** It references the existing
  `unique (household_id, user_id)` on `household_members` (00001 line 62), with columns in the
  same order (household_id at line 57, user_id at line 58).
- **Only `approved` rows affect assignment.** Mode semantics are covered in §3.6 (D2).

### 3.4 D1 — Member departure: AFTER DELETE trigger with caller-enforced lock order

**Decision:** use an `AFTER DELETE` trigger on `public.household_members` to release the
departing member's open assignments. The trigger centralises the Chores cleanup, but it does
**not** establish household-first lock ordering by itself. Every authorised caller that deletes
a membership must acquire the affected household lock **before** the DELETE.

| Data | On membership removal | Mechanism |
|---|---|---|
| Open assignments of the departing member | Released: `assignee_id := null`. The occurrence record stays, open and unassigned. | Trigger `household_members_release_chores` |
| Availability rows | Deleted | FK `ON DELETE CASCADE` (R10) |
| Completed and retired assignments | Unchanged. `credited_member_id` keeps the attribution. | Guard trigger; the release trigger never touches terminal rows |
| Chores they created or archived | Unchanged | No FK on person columns (D3) |

**Concurrency and deletion-path requirements:**

1. **The caller must lock first.**
   - Core's `manage_household_member` (00007 lines 107–121) reads the household id, locks
     `households … FOR UPDATE` (line 114), locks the membership row (line 115), and then
     deletes it (line 119). This is the required order.
   - An `AFTER DELETE` trigger fires after the DELETE has already acquired the membership-row
     lock. Therefore, the trigger's own
     `perform 1 from public.households where id = old.household_id for update` is only a
     re-acquisition for a caller that has already locked the household. It **cannot** repair an
     arbitrary caller that deletes the membership first and only then obtains the household
     lock.
   - Core currently revokes direct client DELETE privileges; the supported removal path is the
     Core RPC. Any future Core account-deletion flow, service-role operation or maintenance
     script that deletes memberships must follow the same protocol.
   - If one operation removes memberships from multiple households, it must first collect the
     affected household ids without locking membership rows, lock all corresponding household
     rows in a deterministic ascending UUID order, and only then delete the membership rows.
     All of this must occur in the same transaction.

2. **Deadlock freedom is conditional on that protocol.**
   - Every Chores write locks the household before locking `chores`,
     `chore_assignments` or `chore_availability` (§7.1).
   - When a compliant membership-removal path already holds the household lock before it
     locks/deletes the membership row, Chores writes in that household cannot concurrently
     hold assignment-row locks while waiting for the household lock. They either finish first
     or wait at the household lock.
   - The same household-first rule must be followed by every Core membership-deletion path.
     A privileged path that deletes a membership before locking its household is outside this
     guarantee and can deadlock with another Core operation that follows household-first
     locking. Such a path is not permitted.
   - Plain SELECTs and RLS reads take no row locks.

3. **The trigger does not block an ordinary membership removal.**
   - It updates only open assignment rows, setting `assignee_id` to NULL. The guard trigger
     permits this change on open rows.
   - `chore_assignments` has no FK to `household_members` or `profiles`, so releasing an
     assignment cannot fail due to a person FK.
   - Availability rows are leaf rows deleted by the existing FK cascade.
   - The trigger raises no application exception of its own. Infrastructure failures such as
     statement timeout or transaction cancellation can still abort the enclosing transaction.

4. **Interaction with the existing Core owner trigger:** the deferred
   `household_owner_required` trigger (00007 lines 33–34) checks ownership at commit. The
   release trigger does not write `household_members`, so the two are independent. Owners
   cannot be removed through this path (`LAST_OWNER`, 00007 line 117).

5. **Visibility:** membership removal and release commit together, so readers cannot observe a
   committed state in which a removed member still holds open assignments.

**Why the trigger remains the preferred design:** it centralises cleanup for every authorised
membership DELETE without redefining the deployed Core RPC. The trigger is not a substitute
for the caller's lock protocol; future deletion paths must implement that protocol explicitly.

### 3.5 D3 — Account deletion: preserve history; no profile FKs on Chores person columns

**Facts from Core:**
- `profiles.id` references `auth.users(id) ON DELETE CASCADE` (00001 line 24). Deleting an
  auth user deletes their profile.
- `household_members.user_id` references `profiles(id)` with no cascade (00001 line 58).
  A profile therefore cannot be deleted while the user still has memberships. A future
  account-deletion flow must remove or transfer those memberships first. Each membership
  deletion fires D1, releasing open assignments and cascading availability.
- **This does not make whole-application account deletion possible by itself.** Core migration
  00001 also defines non-null `households.created_by → profiles.id` and
  `household_invitations.created_by → profiles.id`, with no `ON DELETE` action. Those
  references can still block profile deletion after memberships have been removed. A future
  Core account-deletion policy must explicitly transfer or otherwise resolve these references
  (and audit any other Core profile foreign keys) before deleting the profile.

**What remains in Chores after account deletion:** completed and retired rows, plus chores
created or archived by that user, retain the deleted user's id. Options for Chores person
columns:

| Option | Effect on account deletion | Effect on history | Verdict |
|---|---|---|---|
| FK to `profiles`, no action / RESTRICT | Blocks deletion | Kept | ✘ Chores would add an account-deletion blocker |
| FK `ON DELETE CASCADE` | Allows the Chores reference to cascade | Silently deletes completed history | ✘ Contradicts the history-preservation requirement |
| FK `ON DELETE SET NULL` | Blocked in practice: SET NULL updates completed rows, which the immutability guard rejects | Merges deleted users into one NULL bucket | ✘ Conflicts with R6 |
| **No FK; store the auth user id as plain uuid** | Adds no Chores-side blocker; Core references still require a separate policy | Kept, with per-person attribution intact | ✔ |

**Chores strategy:**
- **Columns without a profile FK:** `assignee_id`, `credited_member_id`, `created_by`,
  `archived_by` and `decided_by`.
- **Write-time integrity:** clients have no direct write privileges (§8). Every Chores write
  RPC validates that a person is a current household member where required. D1 releases open
  assignments when membership ends.
- **History:**
  - Completed rows keep `credited_member_id` and remain included in household totals
    (`get_chore_contribution_totals`).
  - No name is copied into Chores tables.
  - When the profile is absent or not visible under Core RLS
    (`profiles_select_own_or_housemate`, 00003 line 63), the client displays
    **"Former member"**.
- **Privacy:** Chores retains only the opaque user UUID, not a copied name or email. If Core
  later requires full erasure of historical attribution, that needs a separate explicit
  anonymisation policy; it is not proposed here.

**Scope boundary:** D3 guarantees only that the proposed Chores schema does not add foreign-key
blockers or erase Chores history. It does **not** certify that the existing Core schema already
supports end-to-end account deletion. That requires a separate Core decision for
`households.created_by`, `household_invitations.created_by` and any other profile references.

### 3.6 D2 — Student Lifestyle Mode and the `+30` reduced-load adjustment

**Behaviour** (`src/utils/chores/lifestyle.ts`, `src/utils/chores/allocation.ts`):

| Mode | Effect | Allocation behaviour | Reason |
|---|---|---|---|
| Exam | Reduced | Still eligible; `+30` added to load score | Optional note |
| Assignment | Reduced | Still eligible; `+30` added to load score | Optional note |
| Semester break | Excluded | Not eligible for chores due in the period | Optional note |
| Away (Internship / Away) | Excluded | Not eligible | Optional note |
| Other | Excluded | Not eligible | **Required** |
| NULL (legacy period) | Excluded | Not eligible | Optional |

Rules shared by every mode:
- Only **approved** periods apply. Pending, rejected, withdrawn and revoked periods have no
  effect.
- A period applies when it covers the chore's **due date** (inclusive). Several overlapping
  reduced periods apply `+30` once, not per period.
- If an excluded period and a reduced period both cover the date, exclusion wins.

**Load score:**

```
load score = completed points + outstanding points
           + same-chore recency penalty (+20 if assigned this chore within 7 days)
           + reduced-load penalty      (+30 while an approved Exam/Assignment period covers the due date)
```

The lowest score is chosen. Ties go to the member who has gone longest without the chore,
then to the lowest member id.

**Why `+30`:**
- **It is a lighter load, not an exclusion.** The member should be picked only when everyone
  else is clearly ahead of them. A flat additive penalty does that predictably. A multiplier
  would do nothing for a member at 0 points, which is exactly the student who most needs
  protection.
- **It is sized to the chore scale.** Workload points in the demo and form range from 5 to 40,
  and typical chores are 10–20. So `+30` means "count this member as if they had already done
  about two typical chores". Near-ties and moderate gaps go to someone else, but a member who
  is far behind everyone else is still chosen. That keeps workloads fair over a long exam
  season.
- **It is stronger than the recency penalty.** At `+30` versus `+20`, an Exam-mode member who
  hasn't done the chore yields to a housemate who did it in the last 7 days.
- **It is transparent and configurable.** The explanation text names the penalty ("their
  approved lighter-load mode added 30 points"). `reducedLoadPenaltyPoints` is configurable and
  validated as a non-negative integer. No fractional arithmetic is used.
- **It isn't persisted.** It is a client-side allocation input. The server stores and validates
  `mode` and enforces only **exclusion** when an assignment is applied
  (`chores_member_excluded_on`, §5.1). Reduced-load members can always be assigned manually.

**Expected behaviour and coverage** (`src/tests/chores-lifestyle.test.ts` unless noted; all ✓
at `baa40a2`):

| Expected behaviour | Test |
|---|---|
| Five modes offered; "Normal" means no request | *offers the four Module 10 modes plus Other ("Normal" = no request)* |
| Only Other requires a reason | *requires a reason only for Other*; *requires a reason for Other but keeps the note optional for named modes* |
| Effect mapping, including Other → excluded | *maps Exam/Assignment to reduced and Semester break/Away to excluded* (asserts all five) |
| Legacy period counts as excluded | *treats legacy periods without a mode as excluded* |
| Pending, revoked and out-of-range periods ignored; end date inclusive | *ignores pending, revoked and out-of-range periods* |
| Exam member at 0 vs housemate at 20: housemate chosen (30 > 20) | *keeps a member on an approved Exam mode eligible but adds the reduced-load penalty* |
| Assignment member at 0 vs housemate at 100: Exam member still chosen (30 < 100) | *still assigns the Exam-mode member when they remain the fairest choice* |
| Semester break / Away members not eligible | *excludes a member on an approved Semester break or Away mode* |
| No penalty outside the period | *does not apply the penalty when the due date is outside the period* |
| Configurable penalty; invalid value rejected | *honours a configured penalty and rejects an invalid one* |
| Unknown mode rejected | *rejects an unknown mode on input*; *rejects an invalid mode* |
| Manual assignment allowed in Exam, blocked in Away | *allows manual assignment during an approved Exam mode but blocks it during Away* |
| UI shows "Lighter load" and keeps the member eligible | `chores-ui.test.tsx`: *keeps members on an approved Exam mode eligible and shows the Lighter load badge* |

**Coverage gaps (OUTSTANDING, register items T2 and T3):**
- No `allocateChore` test asserts **Other** exclusion end-to-end. It is covered only at the
  effect-mapping level.
- No test covers overlapping reduced and excluded periods on the same date.

---

## 4. Occurrence lifecycle

```
                 (no record)
                      │ create_chore with an assignee │ assign_chore_occurrence
                      ▼
              ┌──────────────┐  assign_chore_occurrence (same row, UPDATE)
              │     OPEN     │◄─────────────────────────────────────┐
              │ assignee or  │──────────────────────────────────────┘
              │ null         │  member leaves (D1) → assignee_id := null (same row)
              └──────┬───────┘
     complete_chore_ │            │ archive_chore
     assignment      ▼            ▼
              ┌──────────┐  ┌──────────┐
              │COMPLETED │  │ RETIRED  │   both terminal and immutable
              └──────────┘  └──────────┘
```

- **Records are created lazily** on the first assignment, by upsert on the unique key. Two
  concurrent first-assignments converge on one row.
- **Reassignment updates the open row in place.** The id never changes.
- **Terminal rows are never reopened or recreated.** Assigning to a completed occurrence gives
  `P0003`; to a retired one, `P0004`.
- **Editing a chore** updates its open rows' points. The assignee changes only under R1, and
  only to an assignee who isn't excluded on that row's due date (§5.2). A one-time chore's
  open row moves to the new date.

---

## 5. RPC signatures

Every RPC uses the Core pattern:
- `language plpgsql security definer set search_path = ''`;
- fully-qualified names;
- identity comes only from `auth.uid()`;
- `revoke all on function … from public, anon, authenticated; grant execute … to
  authenticated;` (00007 line 146 pattern).

### 5.0 Error codes

| Code | Meaning in Chores |
|---|---|
| `28000` | Not authenticated |
| `42501` | Not a member (after the lock), not admin for an admin action, not the owner of the request, or reallocating another member's chore without admin |
| `22023` | Invalid input: field rules, a date that isn't a recurrence occurrence, `other` without a reason, assignee excluded on the date |
| `23503` | Assignee or member is not in this household |
| `P0001` | Stale write: expected assignee or `updated_at` mismatch |
| `P0002` | Not found |
| `P0003` | Already completed |
| `P0004` | Archived or retired, or the request is not in a state that allows the action |

### 5.1 Internal helpers (00021, no execute grant)

| Function | Purpose |
|---|---|
| `chores_lock_household(p_household uuid) returns void` | Household-first lock plus membership re-check (SQL in §7.1) |
| `chores_occurs_on(p_start date, p_pattern text, p_date date) returns boolean immutable` | Mirrors `utils/chores/recurrence.ts`: one-time, daily, weekly (multiples of 7 days), monthly (same day, clamped to month length) |
| `chores_member_excluded_on(p_household uuid, p_member uuid, p_date date) returns boolean stable` | True when an approved period covers `p_date` with mode NULL, `semester-break`, `away` or `other` |
| `chores_today_myt() returns date stable` | `(now() at time zone 'Asia/Kuala_Lumpur')::date` (§7.4) |

### 5.2 Core Chores RPCs (00021)

| RPC | Returns | Behaviour |
|---|---|---|
| `create_chore(p_household_id uuid, p_title text, p_description text, p_workload_points integer, p_start_date date, p_recurrence_pattern text, p_assignee_id uuid default null)` | `uuid` | Lock and re-check, then validate the fields. If there is an assignee, they must be a member (`23503`) and **not excluded on `p_start_date`** (`22023`). Inserts the chore and, if there is an assignee, the first occurrence row. |
| `update_chore(p_chore_id uuid, p_title text, p_description text, p_workload_points integer, p_start_date date, p_recurrence_pattern text, p_assignee_id uuid, p_expected_updated_at timestamptz)` | `void` | Lock, re-check, then lock the chore. Archived → `P0004`; `updated_at` mismatch → `P0001`. For each open row whose assignee would change: the R1 rule (`42501`), assignee membership (`23503`) and **exclusion on that row's due date** (`22023`). Updates the chore and its open rows only. |
| `assign_chore_occurrence(p_chore_id uuid, p_due_date date, p_assignee_id uuid, p_source text, p_check_expected boolean, p_expected_assignee_id uuid)` | `uuid` | Serves both `assignOccurrence` and `applyAllocation`. Full pseudocode in §7.3. |
| `complete_chore_assignment(p_assignment_id uuid)` | `integer` | Assignee only. Second call → `P0003`. Server MYT date. Pseudocode in §7.4. |
| `get_chore_contribution_totals(p_household_id uuid)` | `table (member_id uuid, completed_count integer, completed_points integer, outstanding_points integer)` | `stable`, member-only. All-time totals grouped by `credited_member_id` (completed) and `assignee_id` (open). **Includes former members** (D3). |

### 5.3 Availability RPCs (00022)

| RPC | Transition | Who |
|---|---|---|
| `submit_availability(p_household_id uuid, p_start_date date, p_end_date date, p_mode text, p_reason text) returns uuid` | → `pending` | The member, for themselves (`member_id := auth.uid()`). Validates dates, mode and the Other-reason rule (`22023`). |
| `decide_availability(p_availability_id uuid, p_approve boolean) returns void` | `pending` → `approved` / `rejected` | Owner/admin. Other states → `P0004`. |
| `withdraw_availability(p_availability_id uuid) returns void` | `pending` / `approved` → `withdrawn` | The requesting member. Idempotent when already withdrawn. |
| `revoke_availability(p_availability_id uuid) returns void` | `approved` → `revoked` | Owner/admin. Idempotent when already revoked. |

Every availability RPC follows lock order step 1 → membership re-check → availability row.
Approving a period never reassigns existing open rows; it affects later assignments.

### 5.4 Archive (00023)

| RPC | Returns | Behaviour |
|---|---|---|
| `archive_chore(p_chore_id uuid)` | `integer` (rows retired) | Owner/admin. Lock, re-check, then lock the chore and its open rows. Idempotent (already archived → 0). Sets `archived_at`/`archived_by` and `retired_date = chores_today_myt()` on the open rows. |

**Not in this range:** any exchange RPC (R5) and any delete RPC (R2).

## 6. Permission matrix

| Action | Member | Owner/admin | Enforced by |
|---|---|---|---|
| Read chores, occurrences, availability, totals (including former members' history) | ✔ | ✔ | RLS `is_household_member(household_id)` (00003 line 15) |
| Create a chore | ✔ | ✔ | `create_chore` |
| Edit a chore definition | ✔ | ✔ | `update_chore` (archived chores refused) |
| Assign an unassigned occurrence to an eligible member | ✔ | ✔ | `assign_chore_occurrence` |
| Reassign their own open assignment | ✔ | ✔ | same |
| Reassign another member's open assignment (edit, assign or allocation) | ✘ | ✔ | R1 rule in `update_chore` / `assign_chore_occurrence` |
| Complete an assignment | Assignee only | Assignee only | `complete_chore_assignment` |
| Archive a chore | ✘ | ✔ | `archive_chore` |
| Submit their own availability | ✔ | ✔ | `submit_availability` |
| Approve or reject a pending request | ✘ | ✔ | `decide_availability` (`is_household_admin`, 00003 line 31) |
| Withdraw their own pending or approved request | ✔ | ✔ | `withdraw_availability` |
| Revoke an approved request | ✘ | ✔ | `revoke_availability` |
| Direct INSERT / UPDATE / DELETE on Chores tables | ✘ | ✘ | No grants (§8, same as 00007 lines 125–127) |
| Delete any Chores row | ✘ | ✘ | Not offered; the guard trigger rejects DELETE |

---

## 7. Concurrency, revalidation and proposed SQL (review only, not a migration)

### 7.1 Household-first lock and membership revalidation

```sql
create function public.chores_lock_household(p_household uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  -- Same statement as Core (00007 lines 45, 70, 84, 99, 114).
  perform 1 from public.households where id = p_household for update;
  if not found then
    raise exception 'HOUSEHOLD_NOT_FOUND' using errcode = 'P0002';
  end if;
  -- Re-check AFTER the lock (00003 helper, auth.uid()-based).
  if not public.is_household_member(p_household) then
    raise exception 'NOT_AUTHORISED' using errcode = '42501';
  end if;
end $$;
revoke all on function public.chores_lock_household(uuid) from public, anon, authenticated;
```

**Why the re-check after the lock is reliable.** Under READ COMMITTED, each PL/pgSQL
statement takes a new snapshot. A removal that committed while this transaction waited for the
lock is therefore visible to `is_household_member`, and the caller is refused with `42501`.

**Lock order, used by every write path:**
1. `households` (`for update`)
2. membership re-check
3. `chores` (`for update`)
4. `chore_assignments`, ordered by `due_date` (`for update`)
5. `chore_availability` (`for update`)

The `household_id` used in step 1 is read from the target row without a lock. That is safe
because `household_id` never changes (guard trigger).

### 7.2 D1 trigger

```sql
create function public.chores_release_departed_member()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- The caller must lock the household BEFORE deleting the membership row.
  -- Inside manage_household_member (00007 line 114), this only re-acquires that lock.
  -- This AFTER DELETE trigger cannot repair a caller that locked the membership first.
  perform 1 from public.households where id = old.household_id for update;

  update public.chore_assignments
     set assignee_id = null                      -- release; occurrence record is kept
   where household_id   = old.household_id
     and assignee_id    = old.user_id
     and completed_date is null                  -- completed history untouched
     and retired_date   is null;                 -- retired rows untouched
  return null;                                   -- AFTER trigger
end $$;
revoke all on function public.chores_release_departed_member() from public, anon, authenticated;

create trigger household_members_release_chores
  after delete on public.household_members
  for each row execute function public.chores_release_departed_member();
```

### 7.3 Assignment, stale-write protection and server-side revalidation

```sql
-- assign_chore_occurrence(p_chore_id, p_due_date, p_assignee_id, p_source,
--                         p_check_expected boolean, p_expected_assignee_id uuid) returns uuid
if auth.uid() is null then raise 28000;
select household_id into v_hh from public.chores where id = p_chore_id;   -- immutable column
if v_hh is null then raise P0002;
perform public.chores_lock_household(v_hh);                              -- steps 1–2
select * into c from public.chores where id = p_chore_id for update;      -- step 3
if c.archived_at is not null then raise P0004 'CHORE_ARCHIVED';
if not public.chores_occurs_on(c.start_date, c.recurrence_pattern, p_due_date) then raise 22023;
if not exists (select 1 from public.household_members
               where household_id = v_hh and user_id = p_assignee_id) then raise 23503;
if public.chores_member_excluded_on(v_hh, p_assignee_id, p_due_date) then raise 22023;

select * into a from public.chore_assignments                            -- step 4
 where chore_id = c.id and due_date = p_due_date for update;
v_current := case when found then a.assignee_id else null end;
if found and a.completed_date is not null then raise P0003 'ALREADY_COMPLETED';
if found and a.retired_date   is not null then raise P0004 'OCCURRENCE_RETIRED';
if p_check_expected and v_current is distinct from p_expected_assignee_id then raise P0001 'STALE';
if v_current is not null and v_current <> p_assignee_id and v_current <> auth.uid()
   and not public.is_household_admin(v_hh) then raise 42501;              -- R1

if found then
  update public.chore_assignments
     set assignee_id = p_assignee_id, workload_points = c.workload_points, source = p_source
   where id = a.id;                                   -- same record, same id
  return a.id;
else
  insert into public.chore_assignments
    (household_id, chore_id, due_date, assignee_id, workload_points, source, created_by)
  values (v_hh, c.id, p_due_date, p_assignee_id, c.workload_points, p_source, auth.uid())
  on conflict (chore_id, due_date) do nothing        -- unconditional UNIQUE
  returning id into v_id;
  if v_id is null then raise P0001 'STALE';          -- defensive; household lock prevents it
  return v_id;
end if;
```

`p_check_expected` distinguishes "no expectation" (client `expectedAssigneeId` undefined) from
"I saw it unassigned" (`null`).

### 7.4 Completion and the MYT date

```sql
-- complete_chore_assignment(p_assignment_id uuid) returns integer
if auth.uid() is null then raise 28000;
select household_id into v_hh from public.chore_assignments where id = p_assignment_id;
if v_hh is null then raise P0002;
perform public.chores_lock_household(v_hh);
select archived_at into v_archived from public.chores
 where id = (select chore_id from public.chore_assignments where id = p_assignment_id)
 for share;                                                               -- step 3 before step 4
select * into a from public.chore_assignments where id = p_assignment_id for update;
if a.completed_date is not null then raise P0003 'ALREADY_COMPLETED';     -- never awards twice
if a.retired_date is not null or v_archived is not null then raise P0004;
if a.assignee_id is distinct from auth.uid() then raise 42501;            -- assignee only

update public.chore_assignments
   set completed_date     = public.chores_today_myt(),  -- (now() at time zone 'Asia/Kuala_Lumpur')::date
       completed_at       = now(),
       credited_member_id = a.assignee_id
 where id = a.id;
return a.workload_points;
```

- **The date doesn't depend on the session time zone.** `now()` is a timestamptz, `at time
  zone 'Asia/Kuala_Lumpur'` converts it to MYT local time, and `::date` keeps the calendar
  day.
- **The two completion fields agree,** because `now()` is fixed for the transaction.
- **No date is accepted from the client.**
- **Example:** 2026-12-06 23:30 MYT (15:30 UTC) is recorded as `2026-12-06`.

### 7.5 Concurrent operations

| Race | Outcome |
|---|---|
| Two first-assignments of one occurrence | One row. The loser fails the stale check (`P0001`). |
| Two completions, or a retried completion | The first wins; the second gets `P0003`. Points are awarded once. |
| Completion vs archive | Serialised by the household lock; the terminal check constraint makes both impossible together. |
| Assignment vs departure | Serialised. Either the assignment commits and D1 then releases it, or the departure commits and the assignment fails `23503`. |
| Assignment or edit vs approval of the assignee's exclusion | Serialised. The write re-checks `chores_member_excluded_on` after locking. |
| Edit vs edit | Serialised. The second gets `P0001` (`updated_at`). |

**Windowed loading:**
- The session-local repository loads everything.
- The Supabase repository will load occurrences in a date window.
- Fairness inputs and the contribution screen will use `get_chore_contribution_totals`, which
  is all-time and ignores the window. They will never sum the windowed rows.

---

## 8. Migration plan, numbering and dependency diagram

RLS and privileges are created **in the same file and transaction** as their tables.

| File | Contents |
|---|---|
| **00020_chores_schema.sql** | <ul><li>The three tables, their constraints and indexes, and `set_updated_at` triggers.</li><li>The `chore_assignments_guard` trigger.</li><li>The D1 function and trigger.</li><li>RLS enabled plus three member-select policies.</li><li>`revoke all … from public, anon, authenticated; grant select … to authenticated`.</li></ul> |
| **00021_chores_rpc_core.sql** | <ul><li>Helpers (§5.1).</li><li>`create_chore`, `update_chore`, `assign_chore_occurrence`, `complete_chore_assignment` and `get_chore_contribution_totals`, with grants.</li></ul> |
| **00022_chores_rpc_availability.sql** | The four availability RPCs, with grants |
| **00023_chores_archive.sql** | `archive_chore`, with grants |
| **00024–00029** | Reserved for corrections. **No exchange migration.** |

```
 Core (deployed, unchanged)
 ┌───────────────────────────────────────────────────────────────────┐
 │ 00001 profiles, households, household_members                     │
 │       (unique (household_id, user_id), line 62)                   │
 │ 00002 set_updated_at()                                            │
 │ 00003 is_household_member(uuid), is_household_admin(uuid)         │
 │ 00007 manage_household_member(), lock pattern, privilege boundary │
 └───────────────┬───────────────────────────────────────────────────┘
                 ▼
        00020_chores_schema  (tables + guard + D1 trigger + RLS + privileges)
                 ▼
        00021_chores_rpc_core  (helpers + core RPCs)
           │              │
           ▼              ▼
 00022_availability   00023_archive
                 ┆
        00024–00029 reserved (no exchange)
```

Verification to be written with the SQL:
- **00020:**
  - A cross-household FK insert fails.
  - A duplicate `(chore_id, due_date)` fails.
  - UPDATE or DELETE of a completed row fails.
  - A completed row with a NULL `assignee_id`, or with `credited_member_id` different from
    `assignee_id`, is rejected by the completion integrity constraint.
  - A membership delete through a caller that acquired the household lock first succeeds,
    releases that member's open rows, cascades their availability, and leaves completed rows
    unchanged.
  - A direct client INSERT fails on privileges.
- **00021:**
  - `28000` and `42501` paths.
  - A second completion gives `P0003`.
  - Parallel assigns leave one row, and the loser gets `P0001`.
  - Cross-member reassignment without admin gives `42501`.
  - Recurrence mismatch and excluded assignee both give `22023`, including in
    `create_chore` / `update_chore`.
  - Totals include a removed member.
- **00022:** every allowed transition, plus a rejected example of each disallowed one.
- **00023:** archive retires open rows, leaves completed rows unchanged, and is idempotent.
- **Concurrency script:** a removal running in parallel with an assignment and a completion in
  the same household finishes without deadlock.

## 9. Implementation considerations requested by Developer 01

| Requirement | Server design | Client implementation at `baa40a2` | Regression tests (✓ at `baa40a2`) | Status |
|---|---|---|---|---|
| **Former-member contribution history stays accessible** | Kept by D1/D3; RLS lets members read it; totals RPC includes former members | `history()` (`operations.ts` line 154) and `contributionRows()` (line 144) **drop** entries whose member isn't current | None | **OUTSTANDING (C1):** show "Former member" rows at Supabase integration |
| **Household/user switching prevents stale async mutations** | Server re-checks membership after the lock (§7.1) | `useHouseholdChoresState.ts`: scope captured per call, `reconcileIfCurrent` (line 177), repository `matchesScope` | *a stale mutation from the previous household cannot write into the current state*; *switching households remounts the view with fresh (empty) state*; *rejects mutations for a different household scope (isolation)*; *rejects mutations before any load (no scope yet)* | Implemented |
| **Availability revalidated on create, edit and assignment** | `create_chore`, `update_chore` and `assign_chore_occurrence` all call `chores_member_excluded_on` (§5.2) | Assignment and allocation check it (`operations.ts` lines 664, 741). **`createChore` and `updateChore` do not.** | *rejects assignment dates outside recurrence and approved unavailable members*; *allows manual assignment during an approved Exam mode but blocks it during Away* | Assignment implemented. **OUTSTANDING (C2):** create/edit client check plus tests. |
| **A successful mutation stays distinguishable from a later refresh failure** | RPC success is final; the client refreshes separately | `persistMutation` / `reconcileIfCurrent` (lines 190–201) return `{ ok: false }` when the refresh fails **after** a successful write. A committed write would be reported as a failure, and retrying a create could duplicate it. With session-local storage the refresh cannot fail, so there is no user impact today. | None | **OUTSTANDING (C3):** separate result (e.g. `{ ok: true, refreshFailed: true }`) plus a test, before Supabase integration |
| **Exchange acceptance revalidates assignment and availability** | Excluded from 00020–00029 (R5) | `isExchangeStillValid` (line 921) re-checks both assignments' assignee, due date, points, open state and active chore; requester membership is checked. **Availability is not checked.** | *rejects acceptance after the offered assignment changed*; two-way swap tests | Assignment part implemented. **OUTSTANDING (C4):** availability check plus test; required in the future exchange proposal. |

## 10. Final repository contract

**Current contract:** `src/chores/repository-types.ts` at `baa40a2` (frozen). Its rules:
- one permanent record per occurrence, updated in place;
- `completeChore(scope, assignmentId)` takes no date;
- `assignOccurrence` and `applyAllocation` accept `expectedAssigneeId`;
- `archiveChore` retires open assignments;
- `withdrawAvailability` (owner of the request) and `revokeAvailability` (admin);
- `ChoresScope.canManage` is UI guidance only;
- exchange methods are SESSION-LOCAL ONLY.

**Additions planned for the Supabase repository.** No code changes now; these are listed so
the contract is final:

| Addition | Reason | Register |
|---|---|---|
| `load(scope, members, window?)` plus `ChoresSnapshot.contributionTotals` | Windowed loading with complete totals (§7.5) | C5 |
| `updateChore(…, expectedUpdatedAt)` and `Chore.updatedAt` | Stale protection for definitions | C6 |
| A mutation result that separates "committed" from "refresh failed" | §9, C3 | C3 |
| Former-member entries in `history()` / contribution rows | §9, C1 | C1 |

## 11. Outstanding technical-decision register

| ID | Item | Type | Status | Owner / next step |
|---|---|---|---|---|
| D1 | Member departure: AFTER DELETE trigger with caller-enforced household-first lock (§3.4) | Decision | Design direction accepted; every delete path must lock household(s) before membership rows. Final migration approval remains separate. | Developer 01 |
| D2 | Lifestyle Mode semantics and `+30` (§3.6) | Decision | Design accepted; T2/T3 regression tests remain open. Final migration approval remains separate. | Developer 01 / Developer 03 |
| D3 | No profile FK on Chores person columns; preserve history (§3.5) | Decision | Accepted for Chores schema only; end-to-end account deletion still requires a separate Core policy. | Developer 01 |
| C1 | Former-member history hidden in client | Implementation | OUTSTANDING | Developer 03, at integration |
| C2 | Create/edit availability check (client) | Implementation | OUTSTANDING | Developer 03, at integration |
| C3 | Committed vs refresh-failed result | Implementation | OUTSTANDING | Developer 03, before integration |
| C4 | Exchange acceptance availability check | Implementation | OUTSTANDING (session-local; future exchange proposal) | Developer 03 |
| C5 | Windowed `load` plus totals | Contract | Planned | Developer 03, at integration |
| C6 | `expectedUpdatedAt` on chore edit | Contract | Planned | Developer 03, at integration |
| T1 | Whitespace: blank line at the end of `src/components/chores/ui/chores.css` (from PR #7) | Tech debt | Open; not fixed, to keep the reviewed commits unchanged | Developer 03, when authorised |
| T2 | No `allocateChore` test for Other exclusion | Test gap | Open | Developer 03 |
| T3 | No test for overlapping reduced and excluded periods | Test gap | Open | Developer 03 |
| T4 | Production bundle size (§13) | Tech debt | Investigated; route-level code splitting recommended before release | Developer 01 (routes) and Developer 03 |
| V1 | Manual browser test of PR #7 commit; hosted Supabase; multi-device concurrency | Verification | Not performed | After authorisation |

## 12. Findings → fixes → regression tests

### 12.1 PR #7: the nine original findings (`f144073`, all ✓, 531/531)

| # | Finding | Fix | Regression test |
|---|---|---|---|
| 1 | Completed occurrences could be reassigned | Assignment refuses completed occurrences | *rejects invalid dates, non-members, and completed occurrences at assignment boundary* |
| 2 | Assignment didn't check recurrence date, membership or approved availability | Validated in operations | *rejects assignment dates outside recurrence and approved unavailable members* |
| 3 | Anyone could complete in production | Assignee only | *requires the assigned member and keeps the original completion beneficiary* |
| 4 | Credit could move after completion | `creditedMemberId` fixed at completion | same as #3 |
| 5 | Archive permission not enforced; missing authority allowed | Owner/admin required in operation and repository; missing authority denied | *blocks archive at the operation boundary for non-admin scope*; *denies repository archive when caller supplies no owner/admin authority* |
| 6 | Week view showed archived chores | Excluded | *excludes archived chores from Week view even when historical assignments remain* |
| 7 | Stale exchange acceptance | Request-time facts saved and compared | *rejects acceptance after the offered assignment changed* |
| 8 | Availability-first action left members uninitialised | Repository initialises members | *initializes member views on an availability-first mutation* |
| 9 | Changes not awaited; stale results; silent failures | Awaited, scope-checked, errors shown | *shows repository failure feedback for create, edit, archive, and completion*; *a stale mutation from the previous household cannot write into the current state* |
| + | Injected repository exception | Converted to a failed result | *reports an injected repository exception as a failed mutation result* |

### 12.2 Revision 1 review corrections (`baa40a2`, all ✓, 560/560)

All tests below are in `chores-repository.test.ts` unless noted.

| Correction | Test |
|---|---|
| Member can't reallocate another member's assignment | *a plain member cannot reassign another member's open assignment*; *editing a chore cannot move another member's open assignments without authority* |
| Admin reallocation updates the same record | *an owner/admin can reassign it, and the same record is updated* |
| Unassigned or own assignment allowed for any member | *any member may assign an unassigned occurrence or their own assignment* |
| Stale write refused | *a stale request (assignee changed since it was seen) is refused* |
| Terminal occurrences never recreated or reassigned | *completed and retired occurrences are never recreated or reassigned* |
| Archive retires open rows and keeps history | *archives a chore: open assignments retired, completed history preserved*; *repeated archive requests are safe no-ops (state not corrupted)* |
| Points once | *awards points exactly once and rejects duplicate completion*; `chores-ui.test.tsx`: *completes a chore from the row checkbox and awards points once* |
| Withdraw and revoke states | *only the owning member can withdraw; withdrawn no longer excludes*; *only an owner/admin can revoke, and only an approved request*; `chores-ui.test.tsx`: *demo behaviour: approve/reject and revoke flows through the panel* |

## 13. Verification and technical debt

**Verification at `baa40a2`** (macOS arm64, Node v26.14.0, Vitest 5.1.2):

| Check | Command | Result |
|---|---|---|
| Unit tests | `npm run test` | 560/560 passed, 32 files |
| ESLint | `npm run lint` | pass |
| TypeScript | `npm run typecheck` | pass |
| Production build | `npm run build` | pass |
| Dev preview exclusion | `node scripts/verify-preview-exclusion.mjs` | pass |
| Migration bundle | `node scripts/build-database-bundle.mjs --check` | pass |
| Whitespace | `git diff --check 9277baf HEAD` | 1 item: T1 |

**Bundle-size investigation (T4).** Measured with `vite build` on clean checkouts of each
commit. No implementation was changed.

| Commit | Without `.env.local` (Supabase unconfigured) | With `.env.local` (Supabase configured) |
|---|---|---|
| Core `main` `9277baf` | 399.40 kB (gzip 121.35) | 607.85 kB (gzip 174.44) |
| PR #7 `f144073` | 499.60 kB (gzip 145.19) | 708.01 kB (gzip 198.32) |
| `ac22b74` (Lifestyle + exchange) | 505.82 kB (gzip 146.93) | — |
| `baa40a2` | 508.57 kB (gzip 147.65) | 717.03 kB (gzip 200.81) |

Findings:
- **The 717 kB figure is the configured build.** With Supabase URL and key present, the
  Supabase client stays in the bundle, adding about 208 kB (about 53 kB gzip). Without them,
  Vite removes it as dead code. The earlier PR #7 figure (499.55 kB) was an unconfigured
  build, so the two numbers weren't comparable.
- **Like for like (configured):**
  - Core alone is 608 kB, already over Vite's 500 kB warning.
  - Chores adds about 100 kB (+24 kB gzip) in PR #7.
  - Lifestyle Mode plus the review changes add about 9 kB (+2.5 kB gzip).
- **Recommendation before production release:** route-level code splitting (`React.lazy` for
  `ChoresPage` and the other feature pages in `src/routes/routes.tsx`), so `/chores` loads on
  demand. `routes.tsx` is a Core file, so this needs Developer 01's agreement. It is not part
  of this documentation change.
