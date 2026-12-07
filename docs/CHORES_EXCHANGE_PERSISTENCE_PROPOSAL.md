# Chore Exchange persistence proposal (C4, Module 09)

**Status: DESIGN PROPOSAL ONLY (Developer 03, 2026-12-07), revision 3.** No migration file,
manifest entry, bundle change, SQL execution or deployment is part of this document. The SQL
below is illustrative design text for review. Decisions E1–E6 were made by Developer 01
(2026-12-07). Developer 01 accepted the C4 architecture in principle after revision 2, subject
to the revision 3 corrections. Migration 00024 still needs a separate authorisation before it is
authored. The implementation plan is in
[CHORES_EXCHANGE_00024_IMPLEMENTATION_PLAN.md](CHORES_EXCHANGE_00024_IMPLEMENTATION_PLAN.md).

Revision 3 applies Developer 01's final review of `ff5f9ad`:
- C4-R1: §8.4 now matches §4.1. The guard enforces immutability and lifecycle transitions; the
  RPCs enforce authorisation, business rules and the atomic assignment transfer.
- C4-R2: test 19 now injects a genuine failure during the second assignment update. The
  exclusion-before-mutation check stays as a separate test (10).
- C4-R3: `get_chore_contribution_totals` is classified as a read that takes no lock (§8.1). The
  departure locking guarantee is limited to the supported Core removal operation (§4.2, §8.1).

Revision 2 applied Developer 01's review:
- the `updated_at` trigger is defined (§3);
- the wanted assignment's household is checked before any row lock (§5.2);
- the guard and RPC responsibilities are separated (§4.1);
- E1–E6 are recorded as decided (§1);
- the test plan is extended (§12).

- Base: `main` at `eb5cc6a`. The authoritative current schema is
  [CHORES_CURRENT_DATABASE_CONTRACT.md](CHORES_CURRENT_DATABASE_CONTRACT.md) and migrations
  00020–00023, which are authored but **not deployed**.
- Client contract persisted here: the Chore Exchange redesign in PR #14
  (`feature/chores-lifestyle-mode` at `e26c45a`): hand-over and two-way swap, stale-offer expiry,
  one pending exchange per assignment, excluded-mode checks at request and acceptance, retired
  assignments rejected. `main` still has the older hand-over-only client, so this proposal
  assumes PR #14 is merged first.
- Proposed migration number: **00024** (inside the reserved Chores range 00020–00029).
- Nothing in 00020–00023 is modified. All changes would be additive in 00024.

## 1. Decisions (Developer 01, 2026-12-07)

| ID | Question | Decision |
|---|---|---|
| E1 | New migration and one additive constraint on an existing table | **Approved.** 00024 adds `unique (id, household_id)` to `chore_assignments` so exchanges can use composite household foreign keys, the same pattern as `chores_id_household_uq`. The 00020 file is not edited. |
| E2 | Who can read exchange rows | **Participants only** (requester and target). Owners and admins get no extra read access to exchange rows (§9). |
| E3 | When stale offers become `expired` | **Approved: lazy.** Expired at acceptance (authoritative), and immediately when a participant leaves the household (§4.2). 00021–00023 are not changed. |
| E4 | Time-based expiry | **None.** Overdue open chores stay exchangeable, as in the client. |
| E5 | Target excluded at acceptance | **Refuse** with `ASSIGNEE_UNAVAILABLE`, roll back, and leave the offer **pending**. |
| E6 | "One pending exchange per assignment, on either side" | **Approved: household-lock-based**, on condition that every relevant write path follows the same locking protocol and the concurrency tests verify it. §8.1 lists every path. Two partial unique indexes back up the same-side cases (§8.2). |

## 2. Client behaviour being persisted

| Rule | Client source (PR #14) |
|---|---|
| Only the current assignee of an **open** assignment of an **active** chore can offer it; up-for-grabs, completed, retired or archived chores cannot be offered | `requestExchange`, `getExchangeableAssignment` |
| Target is a current member other than the requester | `requestExchange` |
| Swap: the wanted assignment belongs to the target and is itself open and active | `requestExchange` |
| An assignment is in at most one pending exchange, as offered or wanted | `isInPendingExchange` |
| Target excluded on the offered due date → refused. Swap: requester excluded on the wanted due date → refused. Reduced-load modes never block | `getExchangeExclusionError` |
| Facts captured at request time: offered assignee, due date and points; for a swap, the wanted due date and points | `ChoreExchange` fields |
| Only the target accepts or rejects (passes); only the requester cancels; only `pending` can change | `decideExchange`, `cancelExchange` |
| On accept, if any captured fact changed, or the requester left, the offer becomes `expired` and nothing moves | `isExchangeStillValid` |
| On accept, both owners change in **one** transition; due dates, points and row ids are preserved | `decideExchange` |

## 3. Table

```sql
-- E1: additive; enables composite household FKs from chore_exchanges.
alter table public.chore_assignments
  add constraint chore_assignments_id_household_uq unique (id, household_id);

create table public.chore_exchanges (
  id                      uuid primary key default gen_random_uuid(),
  household_id            uuid not null references public.households (id),
  requester_id            uuid not null,  -- auth user id, no profile FK (D3)
  target_member_id        uuid not null,  -- auth user id, no profile FK (D3)
  offered_assignment_id   uuid not null,
  wanted_assignment_id    uuid,           -- null = hand-over, set = two-way swap
  status                  text not null default 'pending'
    check (status in ('pending', 'accepted', 'rejected', 'cancelled', 'expired')),
  -- Facts captured at request time (stale-offer detection).
  offered_due_date        date not null,
  offered_workload_points integer not null check (offered_workload_points >= 0),
  wanted_due_date         date,
  wanted_workload_points  integer check (wanted_workload_points >= 0),
  requested_date          date not null,  -- MYT calendar date
  decided_date            date,           -- MYT calendar date
  decided_at              timestamptz,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  constraint chore_exchanges_parties_ck check (requester_id <> target_member_id),
  constraint chore_exchanges_distinct_ck
    check (wanted_assignment_id is distinct from offered_assignment_id),
  constraint chore_exchanges_swap_ck
    check ((wanted_assignment_id is null) = (wanted_due_date is null)
       and (wanted_assignment_id is null) = (wanted_workload_points is null)),
  constraint chore_exchanges_decision_ck
    check ((status = 'pending') = (decided_at is null)
       and (decided_at is null) = (decided_date is null)),
  constraint chore_exchanges_offered_fk foreign key (offered_assignment_id, household_id)
    references public.chore_assignments (id, household_id),
  constraint chore_exchanges_wanted_fk foreign key (wanted_assignment_id, household_id)
    references public.chore_assignments (id, household_id)
);

-- Same-side duplicate prevention (E6). The RPC check is authoritative.
create unique index chore_exchanges_offered_pending_uq
  on public.chore_exchanges (offered_assignment_id) where status = 'pending';
create unique index chore_exchanges_wanted_pending_uq
  on public.chore_exchanges (wanted_assignment_id) where status = 'pending';
create index chore_exchanges_household_idx on public.chore_exchanges (household_id, status);
create index chore_exchanges_target_pending_idx
  on public.chore_exchanges (household_id, target_member_id) where status = 'pending';

-- updated_at maintenance (Core 00002 function), as for the 00020 tables.
-- Its name sorts after chore_exchanges_guard_row, so the guard fires first.
create trigger chore_exchanges_set_updated_at
  before update on public.chore_exchanges
  for each row execute function public.set_updated_at();
```

Relationships and notes:
- The composite foreign keys guarantee that both assignments belong to the exchange's
  household. With `MATCH SIMPLE`, a null `wanted_assignment_id` skips the second check, as
  intended for hand-overs.
- Assignments are never deleted (00020 guard), so the foreign keys never block anything and
  exchange history keeps resolving.
- `requester_id` is the assignee captured at request time; the client's `requestedAssigneeId`
  maps to it, so no separate column is needed.
- Person columns have no foreign key to `profiles` or `household_members`, so exchange history
  survives membership removal (D3).
- `updated_at` is maintained by the `chore_exchanges_set_updated_at` trigger above. Every status
  change (accept, reject, cancel, expire, departure expiry) therefore refreshes it.

## 4. Guard and departure triggers

### 4.1 Responsibilities: guard trigger vs RPCs

The guard trigger and the RPCs protect different things. The guard does **not** enforce the
RPC business rules.

| Concern | Enforced by |
|---|---|
| Rows are never deleted; identity and captured facts never change; decided rows are final; status only leaves `pending` | Guard trigger `chore_exchanges_guard` (every writer, including the table owner) |
| Who may perform each transition (requester, target) | RPCs only |
| Validity, stale-offer expiry and excluded-mode checks | RPCs only |
| Moving assignment ownership **in the same transaction** as `pending → accepted` | `accept_chore_exchange` only |
| Expiry on member departure | Departure trigger (§4.2) |

Because of this split, a privileged **direct** `update … set status = 'accepted'` would pass the
guard without moving either assignment, leaving the exchange marked accepted while ownership is
unchanged. The design prevents that as follows:
- Application roles (`anon`, `authenticated`) have no write privilege on `chore_exchanges` or
  `chore_assignments`, so every client write goes through the RPCs (§9).
- Privileged roles that bypass the RPCs (table owner, `service_role`, dashboard SQL) must not
  write these tables directly. This is an operational rule, the same one that already applies to
  `chore_assignments` completion in 00020–00023. It is not a guarantee from the guard.
- Optional hardening, **not** part of this proposal: the guard could accept a status change only
  when a transaction-local marker set by the exchange RPCs is present
  (`set_config('homi.chore_exchange_rpc', 'on', true)`). That would refuse direct status writes
  from privileged roles too, but it would make the guard depend on RPC internals. It is listed
  here for Developer 01's information only.

### 4.2 Triggers

**`chore_exchanges_guard`** (before update or delete; name sorts before `*_set_updated_at`):
- `DELETE` → `CHORE_EXCHANGE_DELETE_FORBIDDEN` (`42501`). No foreign-key cascade targets this
  table, so blocking delete is safe.
- Identity and captured facts are immutable: `id`, `household_id`, both person columns, both
  assignment ids, all captured facts, `requested_date`, `created_at` → `42501`.
- `old.status <> 'pending'` → `CHORE_EXCHANGE_DECIDED` (`55000`): decided rows are final.
- `new.status` must differ from `pending` on any update: the only legal transition is
  pending → accepted | rejected | cancelled | expired.

**`household_members_expire_chore_exchanges`** (after delete on `household_members`, security
definer, empty search path). It is a new trigger; the D1 trigger in 00020 is not modified.
- `perform 1 from public.households where id = old.household_id for update;` This is a no-op on
  the supported removal path, Core `manage_household_member` (00007), which locks the household
  before the membership row. That keeps the household-first order. Application roles have no
  direct `DELETE` on `household_members` (revoked in 00007), so this is the only removal path
  clients can use.
- **Scope of the locking guarantee:** the household-first guarantee covers removals made through
  `manage_household_member` only. A privileged direct `DELETE` on `household_members` (table
  owner, `service_role`, dashboard SQL) locks the membership row before the trigger takes the
  household lock. That is the reverse order, so deadlock freedom is not guaranteed for it. The
  trigger still expires the departed member's pending exchanges in the same transaction. Removing
  members through `manage_household_member` only is an operational rule, the same one that
  already applies to the D1 trigger in 00020.
- `update public.chore_exchanges set status = 'expired', decided_date = chores_today_myt(),
  decided_at = now() where household_id = old.household_id and status = 'pending' and
  (requester_id = old.user_id or target_member_id = old.user_id);`
- It raises nothing of its own and cannot block the removal. Its name sorts before
  `household_members_release_chores`, so it fires first. The order does not matter, because the
  two triggers touch different tables.

## 5. RPCs

All four: `security definer`, `set search_path = ''`, identity from `auth.uid()` only, household
resolved from the row (never from client input), `chores_lock_household()` first, then the lock
order in §8.1. `revoke all … from public, anon, authenticated`; `grant execute … to
authenticated`.

### 5.1 Signatures and permissions

| RPC | Returns | Who may call |
|---|---|---|
| `request_chore_exchange(p_offered_assignment_id uuid, p_target_member_id uuid, p_wanted_assignment_id uuid default null)` | `uuid` (exchange id) | Current assignee of the offered assignment (any role) |
| `accept_chore_exchange(p_exchange_id uuid)` | `text`: `'accepted'` or `'expired'` | Target only |
| `reject_chore_exchange(p_exchange_id uuid)` | `void` | Target only |
| `cancel_chore_exchange(p_exchange_id uuid)` | `void` | Requester only |

Owners and admins get no override on exchanges. They can still reassign any open assignment with
`assign_chore_occurrence` (00021); a pending offer on it then expires at acceptance.

### 5.2 `request_chore_exchange`, in check order

1. `auth.uid()` is null → `AUTHENTICATION_REQUIRED` (`28000`).
2. Null offered id or target → `INVALID_EXCHANGE` (`22023`).
3. Resolve the household from the offered assignment (plain read, no lock); none →
   `ASSIGNMENT_NOT_FOUND` (`P0002`).
4. `chores_lock_household(household)`: not found `P0002`; caller not a member → `42501`.
5. **Swap only, before any row lock:** read the wanted assignment's `household_id` with a plain
   read (no lock). Missing, or a household other than the offered one →
   `ASSIGNMENT_NOT_FOUND` (`P0002`), before either assignment row is locked. A request can
   therefore never lock a row in a household whose lock it does not hold. Without this, two
   concurrent requests whose assignments sit in each other's households could each hold one
   household lock and wait for a row in the other household: a deadlock. The composite foreign
   key (§3) would still reject a cross-household insert, but only after the locks were taken.
6. Lock the offered and (swap) wanted assignment rows `for update`, ordered by `(due_date, id)`.
   Both are now known to be in the locked household.
7. Offered row: completed → `ALREADY_COMPLETED` (`P0003`); retired → `OCCURRENCE_RETIRED`
   (`55000`); chore archived → `CHORE_ARCHIVED` (`55000`); `assignee_id` is not `auth.uid()`
   → `NOT_ASSIGNEE` (`42501`). This also refuses up-for-grabs rows.
8. Target is the caller → `SELF_EXCHANGE` (`22023`). Target not a current member of this
   household → `TARGET_NOT_A_MEMBER` (`23503`).
9. Swap only: the wanted row is not open, or its chore is archived → as in step 7. Assignee is
   not the target → `WANTED_NOT_TARGETS` (`22023`).
10. Either assignment is already in a pending exchange, on either side → `EXCHANGE_CONFLICT`
   (`23505`).
11. `chores_member_excluded_on(household, target, offered.due_date)` → `ASSIGNEE_UNAVAILABLE`
    (`22023`). Swap: `chores_member_excluded_on(household, auth.uid(), wanted.due_date)` →
    same code. Exam and Assignment (reduced load) never block; pending, rejected, withdrawn and
    revoked periods never block.
12. Insert with the captured facts and `requested_date = chores_today_myt()`. A unique
    violation from §3 is unreachable while the lock is held; if it happens, it surfaces as
    `EXCHANGE_CONFLICT` (`23505`).

### 5.3 `accept_chore_exchange`, in check order

1. `28000`, as above. Resolve the household from the exchange; none → `EXCHANGE_NOT_FOUND`
   (`P0002`).
2. `chores_lock_household(household)`. A target who has left gets `42501` here.
3. Lock the offered and wanted assignment rows `for update`, ordered by `(due_date, id)`, then the
   exchange row `for update`. Both assignments are guaranteed to be in the exchange's household
   by the composite foreign keys, so no lock outside the held household is taken.
4. Caller is not the target → `NOT_AUTHORISED` (`42501`). Status not `pending` →
   `EXCHANGE_NOT_PENDING` (`55000`).
5. **Validity (E3).** The offer is stale if any of these hold:
   - the requester is no longer a member;
   - the offered row is completed or retired, or its chore is archived;
   - the offered row's `assignee_id`, `due_date` or `workload_points` differs from the
     captured values;
   - swap only: the same checks on the wanted row, with `assignee_id` expected to be the target.

   If stale: set `status = 'expired'` and the decision columns, then **return `'expired'`
   normally**, so the expiry commits.
6. **Excluded mode (E5).** Target excluded on the offered due date, or (swap) requester
   excluded on the wanted due date → `ASSIGNEE_UNAVAILABLE` (`22023`). Everything rolls back
   and the offer stays pending.
7. `update chore_assignments set assignee_id = target where id = offered`. Swap: also
   `set assignee_id = requester where id = wanted`. Due dates, points, `source` and row ids
   are unchanged. The 00020 assignment guard permits these updates because both rows are open.
8. Set `status = 'accepted'` and the decision columns; return `'accepted'`.

### 5.4 `reject_chore_exchange` and `cancel_chore_exchange`

Lock the household, then the exchange row. Wrong caller → `42501`. Not pending → `55000`.
Then set `rejected` (target) or `cancelled` (requester) with the decision columns. No validity
or availability checks: passing or withdrawing an offer is always allowed while it is pending,
as in the client.

## 6. Expiry and stale-offer handling

| Event | Effect on a pending offer |
|---|---|
| Offered or wanted assignment reassigned (`assign_chore_occurrence`, `update_chore`) | Expires at acceptance (assignee no longer matches) |
| Points or the one-time due date edited (`update_chore`) | Expires at acceptance (captured facts differ) |
| Assignment completed (`complete_chore_assignment`) | Expires at acceptance (no longer open) |
| Chore archived (`archive_chore` retires open rows) | Expires at acceptance (retired, chore archived) |
| Requester or target leaves the household | Expired immediately by the departure trigger (§4.2) |
| Requester cancels / target passes | `cancelled` / `rejected` |
| Target excluded at acceptance | Not expired: refused, still pending (E5) |

Because 00021–00023 are unchanged, stale offers stay `pending` in the table until acceptance. The
client repository reads the participants' assignments, so it can flag "no longer valid" with the
same comparison as `isExchangeStillValid`, without a database write. Eager expiry inside those
RPCs would need a later migration that replaces them; that is out of scope.

## 7. Excluded-mode validation

- It reuses `public.chores_member_excluded_on` from 00021, so the exchange path and the
  assignment paths share one definition of "excluded". Approved `semester-break`, `away`,
  `other` or legacy (null) periods exclude; `exam` and `assignment` do not.
- It is checked at **request**, so no new offer is sent to a member who cannot take it, and
  again at **acceptance**, because a period may be approved in between.
- Availability decisions (00022) take the same household lock, so a decision and an acceptance
  cannot interleave: whichever commits first is visible to the other.

## 8. Concurrency, duplicate prevention, locking and rollback

### 8.1 Lock order

This extends the 00020 order with one final step:

1. `public.households` row (`for update`, via `chores_lock_household`)
2. membership re-check after the lock
3. `public.chores` rows (read only on exchange paths; archive holds the household lock anyway)
4. `public.chore_assignments` rows, ordered by `(due_date, id)`
5. `public.chore_availability` (read only)
6. `public.chore_exchanges` row

Writes in one household are serialised because every **write** path below takes the household
lock first (checked against `main` `eb5cc6a`). This is the condition attached to E6:

| Write path | Household lock first |
|---|---|
| 00021 `create_chore`, `update_chore`, `assign_chore_occurrence`, `complete_chore_assignment` | Yes, `chores_lock_household` |
| 00022 `submit_availability`, `decide_availability`, `withdraw_availability`, `revoke_availability` | Yes, `chores_lock_household` |
| 00023 `archive_chore` | Yes, `chores_lock_household` |
| 00020 D1 trigger `chores_release_departed_member` | Yes, when fired by Core `manage_household_member`, which already holds the lock (see the scope note below) |
| 00024 `request_`, `accept_`, `reject_`, `cancel_chore_exchange` | Yes, `chores_lock_household` |
| 00024 trigger `household_members_expire_chore_exchanges` | Yes, when fired by Core `manage_household_member`, which already holds the lock (see the scope note below) |

Read paths take **no** lock and are not part of the E6 condition:

| Read path | Behaviour |
|---|---|
| 00021 `get_chore_contribution_totals` | `stable` function: membership check with `is_household_member`, then one `select` over `chore_assignments`. It takes no household or row lock, so it cannot block or deadlock a writer. It sees only committed data, from one statement snapshot. |
| Direct `select` on `chores`, `chore_assignments`, `chore_exchanges` (RLS) and the `chore_availability_visible` view | Plain reads, no locks beyond the usual snapshot. |

No write path locks a row in a household whose lock it does not hold: §5.2 step 5 checks the
wanted assignment's household before locking it. So no exchange path can deadlock with another
Chores path, with a request in another household, or with a membership removal made through
`manage_household_member`. Any future write path on these tables must follow the same protocol.

**Scope note on membership departure:** the departure guarantees above apply to the supported
Core removal operation `manage_household_member`, the only path open to application roles. They
do not cover arbitrary privileged SQL that deletes `household_members` rows directly, which takes
the locks in the reverse order (§4.2).

### 8.2 Duplicate prevention

- **Same assignment offered twice:** the step 10 check runs under the lock, and
  `chore_exchanges_offered_pending_uq` backs it up.
- **Same assignment wanted twice:** the step 10 check, backed by `chore_exchanges_wanted_pending_uq`.
- **Offered in one pending exchange and wanted in another:** the step 10 check under the
  household lock only (E6). The concurrency tests in §12 verify it.
- **Double-click accept, reject or cancel:** the second call finds a non-pending row →
  `EXCHANGE_NOT_PENDING` (`55000`). Nothing moves twice.
- **Retry after a network failure:** the client re-fetches before offering a retry (the existing
  requirements contract). A repeated request for the same assignment returns
  `EXCHANGE_CONFLICT` instead of creating a duplicate.

### 8.3 Race schedules (two sessions, same household)

| Race | Outcome |
|---|---|
| Two requests for the same assignment | One inserts; the other gets `EXCHANGE_CONFLICT` |
| Accept vs cancel | First to lock wins; the other gets `EXCHANGE_NOT_PENDING` |
| Accept vs admin reassign | Reassign first → accept returns `'expired'`. Accept first → the reassign's `p_expected_assignee_id` no longer matches → `STALE_ASSIGNMENT` (00021) |
| Accept vs complete | Complete first → `'expired'`. Accept first → the original assignee's completion is refused with `NOT_AUTHORISED` (`42501`), because 00021 credits only the current assignee; the new assignee completes it |
| Accept vs archive | Archive first → `'expired'`. Accept first → archive retires the row under its new assignee |
| Accept vs member removal | Removal first → the trigger has already expired the offer (`EXCHANGE_NOT_PENDING`), or the departed target is refused with `42501`. Accept first → D1 releases the departed member's open rows as usual |
| Accept vs approval of the target's Away period | Approval first → `ASSIGNEE_UNAVAILABLE`, offer stays pending. Accept first → the approval does not move already-assigned chores (existing rule) |

### 8.4 Transactions and rollback

- Each RPC call is a single transaction (PostgREST). Any exception rolls back every change in
  that call. In particular, a swap can never move only one of its two assignments.
- Expiry is the only "failure" that must persist, so `accept_chore_exchange` **returns**
  `'expired'` instead of raising. The client treats it as a completed call with a not-moved
  outcome, which matches the client's `ok: true` with status `expired`.
- Responsibilities are split as in §4.1. The guard trigger enforces immutability and lifecycle
  transitions for every writer: no delete, identity and captured facts unchanged, decided rows
  final, status only leaves `pending`. The RPCs enforce authorisation, the business rules
  (validity, stale-offer expiry, excluded modes) and the atomic assignment transfer. The guard
  does not enforce the RPC rules. Clients have no write privilege on these tables, so every
  client write goes through the RPCs (§9). Privileged direct writes are excluded by the
  operational rule in §4.1.

## 9. RLS, household isolation and privileges

```sql
alter table public.chore_exchanges enable row level security;

create policy "chore_exchanges_select_participant" on public.chore_exchanges
  for select to authenticated
  using (public.is_household_member(household_id)
         and (requester_id = auth.uid() or target_member_id = auth.uid()));   -- E2

revoke all on public.chore_exchanges from public, anon, authenticated;
grant select on public.chore_exchanges to authenticated;
-- Trigger functions and RPC grants as in 00020-00023.
```

Household isolation comes from four layers:
- the composite foreign keys (both assignments are in the exchange's household);
- the wanted-assignment household check before locking (§5.2 step 5) and the target
  membership check (step 8);
- the household lock plus the membership re-check after the lock;
- RLS on reads.

A former member cannot read their old exchanges, which is the same behaviour as other
household-scoped rows. No reason or free-text column exists, so no privacy view is needed,
unlike `chore_availability_visible`.

## 10. Error contract

| Code | Name(s) | Client message (existing copy where available) |
|---|---|---|
| `28000` | `AUTHENTICATION_REQUIRED` | Sign in again |
| `42501` | `NOT_AUTHORISED`, `NOT_ASSIGNEE` | "Only the member assigned this chore can offer it." / "Only the member this chore was offered to can decide." |
| `22023` | `INVALID_EXCHANGE`, `SELF_EXCHANGE`, `WANTED_NOT_TARGETS`, `ASSIGNEE_UNAVAILABLE` | "You cannot exchange a chore with yourself." / "…is unavailable on that date." |
| `23503` | `TARGET_NOT_A_MEMBER` | "That member is no longer in this household." |
| `23505` | `EXCHANGE_CONFLICT` | "There is already an open exchange request for this chore." |
| `P0002` | `ASSIGNMENT_NOT_FOUND`, `EXCHANGE_NOT_FOUND` | "That chore no longer exists." / "That exchange request no longer exists." |
| `P0003` | `ALREADY_COMPLETED` | "Completed chores cannot be exchanged." |
| `55000` | `CHORE_ARCHIVED`, `OCCURRENCE_RETIRED`, `EXCHANGE_NOT_PENDING`, `CHORE_EXCHANGE_DECIDED` | "Archived chores cannot be exchanged." / "This exchange request was already decided." |

## 11. Client integration (after approval and deployment only)

| `ChoresRepository` method (PR #14) | Supabase call |
|---|---|
| `load` (exchanges) | `select` from `chore_exchanges` (RLS-filtered), mapped to `ChoreExchange`; `requestedAssigneeId` = `requester_id` |
| `requestExchange(scope, offeredId, targetId, _id, wantedId?)` | `rpc('request_chore_exchange', …)`; the server generates the id, so the client id argument is ignored |
| `acceptExchange` | `rpc('accept_chore_exchange')`; `'expired'` → success plus re-fetch |
| `rejectExchange` / `cancelExchange` | `rpc('reject_chore_exchange')` / `rpc('cancel_chore_exchange')` |

Every call re-fetches on success and on error, as for the other Chores RPCs. The pure
operations in `operations.ts` stay as the UI pre-check; the server remains authoritative.

## 12. Test plan (disposable PostgreSQL, rolled back)

Behavioural cases, in the style of `supabase/tests/chores_behavioral_tests.sql`:

1. Hand-over request and accept: the owner changes; due date, points and row id are unchanged.
2. Swap accept: both owners change in one transaction.
3. Reject and cancel: nothing moves; a second call → `55000`.
4. Wrong caller for each RPC → `42501`. Non-member → `42501`. Up-for-grabs offered → `42501`.
5. Self-exchange, target from another household, wanted chore not the target's → refused.
6. Completed, retired or archived offered or wanted rows → refused at request; at acceptance
   the offer expires.
7. Duplicate pending on the same side and across sides → `EXCHANGE_CONFLICT`.
8. Every stale fact (assignee, due date, points, row no longer open) → `'expired'`, committed.
   A departed requester's offer is already expired by the departure trigger (21), so accept
   returns `EXCHANGE_NOT_PENDING`. The membership check at acceptance is defence in depth.
9. Excluded modes (`semester-break`, `away`, `other`, legacy) refused at request and acceptance;
   `exam` and `assignment` allowed; pending, rejected, withdrawn and revoked periods ignored.
10. **Exclusion before mutation:** with an approved exclusion for the target on the offered date
    (and, separately, for the requester on the wanted date), `accept_chore_exchange` raises
    `ASSIGNEE_UNAVAILABLE` at §5.3 step 6, before any assignment update. Both assignments keep
    their owners and `updated_at`; the offer stays pending. This test does not exercise rollback
    of a partial update (see 19).
11. Departure trigger expires both directions and does not block `manage_household_member`.
12. Guard: direct update of a decided row, identity change and delete → refused, including
    for the table owner.
13. RLS (E2): participants read; owners, admins and other members read nothing; another
    household reads nothing; `anon` has no access.
14. Race schedules from §8.3, with two sessions.

Cases Developer 01 asked to be explicit:

15. **Cross-household exchange rejection:** a swap whose wanted assignment is in another
    household → `ASSIGNMENT_NOT_FOUND`; a target from another household → `TARGET_NOT_A_MEMBER`.
    Nothing is inserted. To prove that no row in the other household is locked, a second session
    first holds the other household's row and the wanted assignment row `for update`. The
    request then runs with `lock_timeout = '200ms'` and must fail with `ASSIGNMENT_NOT_FOUND`, not
    with a lock timeout (`55P03`).
16. **Concurrent cross-household request attempts:** session A requests in household H1 naming
    an assignment of H2; session B at the same time requests in H2 naming an assignment of H1.
    Both are refused without deadlock or lock wait (no `40P01`, finishes within the statement
    timeout).
17. **Cross-side duplicate prevention under concurrency:** session A offers assignment X while
    session B requests a swap that wants X. Exactly one succeeds; the other gets
    `EXCHANGE_CONFLICT`. Repeat with the sessions in the opposite order.
18. **Direct application-role write rejection:** as `authenticated` and `anon`, direct
    `insert`, `update` and `delete` on `chore_exchanges` and `chore_assignments` → permission
    denied (`42501`), including an attempt to set `status = 'accepted'`.
19. **Atomic two-way swap rollback (fault injection):** in the disposable database only, inside
    the rolled-back test transaction, attach a test-only `before update` trigger to
    `chore_assignments` that fires only for the **wanted** row's `assignee_id` change. It first
    confirms the offered row already has the target as assignee, which proves the first update
    has run, and then raises `TEST_FAULT_SECOND_UPDATE` (`P0001`). If the offered row is not yet
    updated, it raises a different message, so the test fails rather than passing for the wrong
    reason. Call `accept_chore_exchange` on a valid swap and expect `TEST_FAULT_SECOND_UPDATE`.
    Then check that both assignments keep their original owners and `updated_at`, the exchange
    is `pending` with null `decided_*` and unchanged `updated_at`, and no other row changed.
    Drop the test trigger before the next case. Test 10 stays as the separate
    exclusion-before-mutation check.
20. **Timestamp updates:** `updated_at` changes on accept, reject, cancel, expiry at acceptance
    and departure expiry; `created_at`, `requested_date` and the captured facts never change.
    `set_updated_at` uses `now()`, which is fixed for a whole transaction, so the request and the
    decision run as separate committed transactions in the multi-session harness. Inside one
    rolled-back transaction `updated_at` would equal `created_at`.
21. **Membership removal during pending exchanges:** remove the requester, then the target
    (via `manage_household_member`). Each pending exchange involving them is `expired`, with
    `decided_*` set; the removal itself succeeds; D1 still releases their open assignments;
    exchanges between other members are untouched.
22. **Locking protocol (E6 condition):** for each **write** path in §8.1, a second session's
    exchange RPC waits on the household lock while the first holds it. This is verified with
    `lock_timeout`: the exchange RPC fails with `55P03` while the first session holds the lock.
    For the read path `get_chore_contribution_totals`, the opposite holds: it completes while
    another session holds the household lock, and it takes no lock itself.

Plus static tests in `src/tests/migrations.test.ts` once a migration is approved: object
inventory, grants, RLS enabled, function search paths, lock-first ordering.

## 13. Out of scope

- No migration file, manifest or bundle change, SQL execution or deployment.
- No change to 00020–00023.
- Eager expiry inside the existing RPCs (E3 alternative).
- Time-based expiry (E4 alternative).
- Exchange notifications.
- Multi-chore bundles. An exchange is one chore, or one chore for one chore.
