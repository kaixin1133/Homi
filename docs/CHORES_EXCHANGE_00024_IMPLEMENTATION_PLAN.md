# Migration 00024 implementation plan: Chore Exchange persistence (C4)

**Status: IMPLEMENTED, NOT DEPLOYED (Developer 03, 2026-12-07).** Gate 1 was approved by
Developer 01, and this plan is implemented on `feature/chores-exchange-persistence`. Migrations
00020–00023 are unchanged, 00024 is listed as not deployed, and nothing ran on Supabase. The
design is [CHORES_EXCHANGE_PERSISTENCE_PROPOSAL.md](CHORES_EXCHANGE_PERSISTENCE_PROPOSAL.md)
(revision 3, including Developer 01's corrections in `3981f7e`). Developer 01 accepted its architecture and decisions E1–E6. Section references
below (§n) point to that proposal.

Gates, in order. Each needs Developer 01's separate approval:
1. **This plan approved** → author the 00024 file and its tests on a new branch from `main`
   (§1 lists the files). Review as a draft PR; no deployment.
2. **00024 reviewed** → merge. 00024 joins 00020–00023 in the manifest's `notDeployed` list.
3. **Deployment authorised** → Developer 01 applies 00020–00024 in order on the hosted project.
   Never the fresh-install bundle.
4. **After deployment** → the Supabase `ChoresRepository` exchange methods (§11 of the proposal).

## 1. Files that would change at gate 1

| File | Change |
|---|---|
| `supabase/migrations/00024_chores_exchange.sql` | **New.** All objects in §2, in that order, in one migration, so the table never exists without RLS. |
| `supabase/tests/chores_exchange_behavioral_tests.sql` | **New.** Single-session cases B01–B22 (§7.1). One transaction, rolled back. The existing `chores_behavioral_tests.sql` is not edited. |
| `scripts/validate-postgresql.mjs` | Run the new behavioural file after `chores_behavioral_tests.sql`. Add multi-session cases R01–R17 (§7.2) and two helpers: `holdLocks` (superuser session holding `for update` locks while sleeping) and a `lock_timeout` probe. |
| `src/tests/migrations.test.ts` | Add `00024_chores_exchange.sql` to the migration list. Add a static describe block S01–S14 (§7.3). |
| `docs/DATABASE_MIGRATION_MANIFEST.json` | Add 00024 with its SHA-256 and list it under `notDeployed`. |
| `supabase/deploy_fresh_database.sql` | Regenerate with `node scripts/build-database-bundle.mjs`. Fresh-install and local testing only. |
| `supabase/README.md` | Add 00024 to the "Chores migrations — NOT deployed" table. |
| `DEVELOPMENT_PROGRESS.md` | Entry. |

Not touched: 00001–00023, Core RPCs, client code. The 00020 header comment says "Chore Exchange
is deliberately NOT part of 00020-00029". That was true when it was written. 00020 cannot be
edited, so the 00024 header records that Developer 01's decision E1 supersedes it.

## 2. Migration object inventory (file order)

| # | Object | Kind | Notes |
|---|---|---|---|
| 1 | `chore_assignments_id_household_uq` on `public.chore_assignments (id, household_id)` | unique constraint (`alter table … add constraint`) | E1. Additive. Same pattern as `chores_id_household_uq`. |
| 2 | `public.chore_exchanges` | table | Columns and constraints exactly as §3: `chore_exchanges_parties_ck`, `_distinct_ck`, `_swap_ck`, `_decision_ck`, `_offered_fk`, `_wanted_fk`. |
| 3 | `chore_exchanges_offered_pending_uq` | partial unique index `(offered_assignment_id) where status = 'pending'` | E6 backup, same side |
| 4 | `chore_exchanges_wanted_pending_uq` | partial unique index `(wanted_assignment_id) where status = 'pending'` | E6 backup, same side |
| 5 | `chore_exchanges_household_idx` | index `(household_id, status)` | |
| 6 | `chore_exchanges_target_pending_idx` | partial index `(household_id, target_member_id) where status = 'pending'` | |
| 7 | `public.chore_exchanges_guard()` | trigger function, `plpgsql`, `set search_path = ''`, **not** security definer (same as 00020 guards) | §4.2 |
| 8 | `chore_exchanges_guard_row` | `before update or delete … for each row` | Sorts before `_set_updated_at`, so it fires first |
| 9 | `chore_exchanges_set_updated_at` | `before update … for each row execute function public.set_updated_at()` | Core 00002 function |
| 10 | `public.chores_expire_departed_member_exchanges()` | trigger function, `security definer`, `set search_path = ''` | §4.2 |
| 11 | `household_members_expire_chore_exchanges` | `after delete on public.household_members … for each row` | Sorts before the D1 trigger `household_members_release_chores` |
| 12 | `public.request_chore_exchange(uuid, uuid, uuid)` | RPC | §3 below |
| 13 | `public.accept_chore_exchange(uuid)` | RPC | |
| 14 | `public.reject_chore_exchange(uuid)` | RPC | |
| 15 | `public.cancel_chore_exchange(uuid)` | RPC | |
| 16 | RLS enable + policy `chore_exchanges_select_participant` | RLS | §4 below |
| 17 | Revokes and grants | privileges | §4 below |

No new helper functions. 00024 reuses `chores_lock_household`, `chores_member_excluded_on` and
`chores_today_myt` from 00021, and `is_household_member` from 00003. No existing function or
trigger is replaced.

### 2.1 Guard trigger behaviour (`chore_exchanges_guard`)

In this order:
1. `tg_op = 'DELETE'` → `CHORE_EXCHANGE_DELETE_FORBIDDEN` (`42501`).
2. Any of `id`, `household_id`, `requester_id`, `target_member_id`, `offered_assignment_id`,
   `wanted_assignment_id`, `offered_due_date`, `offered_workload_points`, `wanted_due_date`,
   `wanted_workload_points`, `requested_date`, `created_at` changed (`is distinct from`) →
   `CHORE_EXCHANGE_IDENTITY_IMMUTABLE` (`42501`).
3. `old.status <> 'pending'` → `CHORE_EXCHANGE_DECIDED` (`55000`).
4. `new.status = 'pending'` → `CHORE_EXCHANGE_INVALID_TRANSITION` (`55000`).
5. `return new`.

`INSERT` is not guarded: only the RPC inserts, and the check constraints cover the row shape.
The guard enforces immutability and lifecycle only. Authorisation and business rules are the
RPCs' job (§4.1, §8.4).

### 2.2 Departure trigger behaviour (`chores_expire_departed_member_exchanges`)

1. `perform 1 from public.households where id = old.household_id for update;` This is a no-op
   under `manage_household_member`, which already holds the lock.
2. `update public.chore_exchanges set status = 'expired', decided_date =
   public.chores_today_myt(), decided_at = now() where household_id = old.household_id and
   status = 'pending' and (requester_id = old.user_id or target_member_id = old.user_id);`
3. `return null`. It raises nothing of its own.

The locking guarantee covers `manage_household_member` only, not privileged direct deletes
(§4.2 scope note).

## 3. RPC signatures

All four: `language plpgsql security definer set search_path = ''`. Identity comes from
`auth.uid()` only. The household is resolved from the row. The first lock is always
`public.chores_lock_household(v_household)`. Check order is exactly §5.2–§5.4.

```text
public.request_chore_exchange(
  p_offered_assignment_id uuid,
  p_target_member_id      uuid,
  p_wanted_assignment_id  uuid default null
) returns uuid                      -- new exchange id

public.accept_chore_exchange(p_exchange_id uuid) returns text   -- 'accepted' | 'expired'
public.reject_chore_exchange(p_exchange_id uuid) returns void
public.cancel_chore_exchange(p_exchange_id uuid) returns void
```

Implementation notes that the design leaves implicit:
- **Request, step 12:** the insert sits in a `begin … exception when unique_violation then raise
  exception 'EXCHANGE_CONFLICT' using errcode = '23505'; end` block. It is unreachable under the
  lock but kept as defence in depth.
- **Accept, step 3:** assignment rows are locked in one statement,
  `select … from public.chore_assignments where id in (offered, wanted) order by due_date, id
  for update`, then the exchange row `for update`.
- **Accept, step 7:** the offered row is updated first, then the wanted row. Test B19 depends on
  this order.
- **Accept, stale path:** set `expired` and return normally. No exception, so the expiry commits.
- **Requester membership** at acceptance: `exists (select 1 from public.household_members where
  household_id = v_household and user_id = v_exchange.requester_id)`.

## 4. RLS, privileges and grants

```sql
alter table public.chore_exchanges enable row level security;

create policy "chore_exchanges_select_participant" on public.chore_exchanges
  for select to authenticated
  using (public.is_household_member(household_id)
         and (requester_id = auth.uid() or target_member_id = auth.uid()));

revoke all on public.chore_exchanges from public, anon, authenticated;
grant select on public.chore_exchanges to authenticated;

revoke all on function public.chore_exchanges_guard() from public, anon, authenticated;
revoke all on function public.chores_expire_departed_member_exchanges() from public, anon, authenticated;
revoke all on function public.request_chore_exchange(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.accept_chore_exchange(uuid) from public, anon, authenticated;
revoke all on function public.reject_chore_exchange(uuid) from public, anon, authenticated;
revoke all on function public.cancel_chore_exchange(uuid) from public, anon, authenticated;

grant execute on function
  public.request_chore_exchange(uuid, uuid, uuid),
  public.accept_chore_exchange(uuid),
  public.reject_chore_exchange(uuid),
  public.cancel_chore_exchange(uuid)
to authenticated;
```

There is no insert, update or delete grant on `chore_exchanges` for any application role. The
`chore_assignments` privileges from 00020 (select only) are unchanged.

## 5. Error mapping

New names are marked ★. The others reuse existing 00021 names and codes.

| Name | SQLSTATE | Raised by | Client message |
|---|---|---|---|
| `AUTHENTICATION_REQUIRED` | `28000` | all RPCs | Sign in again |
| `NOT_AUTHORISED` | `42501` | lock helper (not a member); accept/reject (not target); cancel (not requester) | "Only the member this chore was offered to can decide." / "Only the member who sent this request can cancel it." |
| `NOT_ASSIGNEE` ★ | `42501` | request (caller not the offered row's assignee, including up-for-grabs) | "Only the member assigned this chore can offer it." |
| `INVALID_EXCHANGE` ★ | `22023` | request (null offered id or target) | "Choose a chore and a member." |
| `SELF_EXCHANGE` ★ | `22023` | request | "You cannot exchange a chore with yourself." |
| `WANTED_NOT_TARGETS` ★ | `22023` | request (swap) | "That chore is no longer assigned to them." |
| `ASSIGNEE_UNAVAILABLE` | `22023` | request; accept (rolls back, stays pending) | "`<name>` is unavailable on that date." / "…on the date of the requested chore." |
| `TARGET_NOT_A_MEMBER` ★ | `23503` | request | "That member is no longer in this household." |
| `EXCHANGE_CONFLICT` ★ | `23505` | request | "There is already an open exchange request for this chore." |
| `HOUSEHOLD_NOT_FOUND` | `P0002` | lock helper | "This household no longer exists." |
| `ASSIGNMENT_NOT_FOUND` | `P0002` | request (missing, or wanted in another household) | "That chore no longer exists." |
| `EXCHANGE_NOT_FOUND` ★ | `P0002` | accept, reject, cancel | "That exchange request no longer exists." |
| `ALREADY_COMPLETED` | `P0003` | request | "Completed chores cannot be exchanged." |
| `CHORE_ARCHIVED` | `55000` | request | "Archived chores cannot be exchanged." |
| `OCCURRENCE_RETIRED` | `55000` | request | "This chore occurrence is no longer active." |
| `EXCHANGE_NOT_PENDING` ★ | `55000` | accept, reject, cancel | "This exchange request was already decided." |
| `CHORE_EXCHANGE_DECIDED` ★ | `55000` | guard | Not client-reachable (no write privilege) |
| `CHORE_EXCHANGE_INVALID_TRANSITION` ★ | `55000` | guard | Not client-reachable |
| `CHORE_EXCHANGE_IDENTITY_IMMUTABLE` ★ | `42501` | guard | Not client-reachable |
| `CHORE_EXCHANGE_DELETE_FORBIDDEN` ★ | `42501` | guard | Not client-reachable |
| `accept` returns `'expired'` | (not an error) | accept, stale offer | "This offer is no longer valid." The repository re-fetches and reports success with the expired outcome. |

The client maps on the exception **message name**, as the Chores repository will for 00021–00023,
not on SQLSTATE alone, because several names share a code. Unknown names fall back to the
generic "Something went wrong, try again" with a re-fetch.

## 6. Order of work at gate 1

1. Branch from `main`.
2. Write 00024 in the §2 order.
3. Write the behavioural file and run it locally: bootstrap → 00001–00024 → Core, Chores and
   exchange behavioural files.
4. Add the races to `validate-postgresql.mjs` and run them.
5. Add the static tests.
6. Regenerate the bundle and update the manifest and README.
7. Verify with `npm run lint`, `npm run typecheck`, `npm run test`, `npm run build`,
   `node scripts/verify-preview-exclusion.mjs`, `node scripts/build-database-bundle.mjs --check`,
   `node scripts/validate-postgresql.mjs` and `git diff --check`.
8. Open a draft PR.

**Environment note:** `scripts/validate-postgresql.mjs` is Windows-specific today (`postgres.exe`
and a fixed `C:/Users/...` temp root). Developer 03 works on macOS. Either Developer 01 runs the
PostgreSQL validation, or a small portability change to the script is approved as part of
gate 1.

## 7. Executable test inventory

The "§12" column maps each test to the proposal's test plan.

### 7.1 Single-session behavioural: `supabase/tests/chores_exchange_behavioral_tests.sql`

These cases use the existing `pg_temp.chores_expect_error`, `chores_as` and `chores_check`
helpers. Role switches use `set local role authenticated` or `anon`, as in the existing file.
Fixture: households H1 and H2. H1 has owner O, admin A and members M1, M2 and M3. H2 has
member X. There are open, completed and retired assignments and an archived chore.

| ID | §12 | Case | Expected |
|---|---|---|---|
| B01 | 1 | M1 hands over to M2; M2 accepts | Returns `'accepted'`; the offered row's assignee is M2; due date, points, `source` and id unchanged; exchange `accepted` with `decided_*` set |
| B02 | 2 | M1 swaps with M2; M2 accepts | Both owners changed in one call |
| B03 | 3 | Reject, then reject again; cancel, then cancel again | Nothing moves; the second call → `EXCHANGE_NOT_PENDING` |
| B04 | 4 | Wrong caller: M3 accepts, rejects or cancels; the target cancels; the requester accepts | `NOT_AUTHORISED` |
| B05 | 4 | Non-member X calls each RPC on an H1 exchange | `NOT_AUTHORISED` (lock helper) |
| B06 | 4 | Up-for-grabs row offered; row assigned to someone else offered | `NOT_ASSIGNEE` |
| B07 | 5 | Self target; X (H2) as target; wanted row not the target's | `SELF_EXCHANGE`; `TARGET_NOT_A_MEMBER`; `WANTED_NOT_TARGETS` |
| B08 | 6 | Completed, retired or archived offered or wanted row at request | `ALREADY_COMPLETED`, `OCCURRENCE_RETIRED`, `CHORE_ARCHIVED` |
| B09 | 6, 8 | After request: complete, retire (archive), reassign, edit points, edit one-time due date | Accept returns `'expired'`; the row is committed as `expired`; no assignment moved. The requester-departed case expires through the departure trigger before acceptance (B14), so accept then gets `EXCHANGE_NOT_PENDING`. The "requester no longer a member" check in accept is defence in depth. |
| B10 | 7 | Same row offered twice; same row wanted twice; offered row then wanted by another request; wanted row then offered | `EXCHANGE_CONFLICT` in all four |
| B11 | 9 | Excluded modes at request: `semester-break`, `away`, `other` and legacy null for the target (offered date) and the requester (wanted date) | `ASSIGNEE_UNAVAILABLE` |
| B12 | 9 | Non-blocking: `exam`, `assignment`; pending, rejected, withdrawn and revoked periods | Request and accept succeed |
| B13 | 10 | **Exclusion before mutation**: exclusion approved after the request | Accept → `ASSIGNEE_UNAVAILABLE`; both rows keep owner and `updated_at`; offer pending |
| B14 | 11 | `manage_household_member` removes the target; separately removes the requester | Pending exchanges in both directions `expired`; removal succeeds; D1 releases open rows |
| B15 | 12 | As owner/superuser: update a decided row; change identity or a captured fact; set `pending → pending`; delete | `CHORE_EXCHANGE_DECIDED`, `_IDENTITY_IMMUTABLE`, `_INVALID_TRANSITION`, `_DELETE_FORBIDDEN` |
| B16 | 13 | RLS: requester and target see the row; O, A, M3 and X see nothing; `anon` → permission denied | As stated |
| B17 | 15 | Swap wanting an H2 assignment | `ASSIGNMENT_NOT_FOUND`; nothing inserted |
| B18 | 18 | As `authenticated` and `anon`: direct insert, update (including `status = 'accepted'`) and delete on `chore_exchanges` and `chore_assignments` | `42501` permission denied |
| B19 | 19 | **Fault injection on the second update.** Create a test-only schema `homi_test` with a trigger function. Attach it as a `before update` trigger on `chore_assignments`, firing when `new.id = wanted` and `assignee_id` changes. It checks that the offered row already has the target as assignee, then raises `TEST_FAULT_SECOND_UPDATE` (`P0001`). Otherwise it raises `TEST_FAULT_WRONG_ORDER`. Accept a valid swap. | `TEST_FAULT_SECOND_UPDATE`; both rows keep their original owners and `updated_at`; the exchange is `pending` with null `decided_*`; then the trigger and schema are dropped and the same swap is accepted successfully (all inside the rolled-back transaction) |
| B20 | 21 | Removal with exchanges between other members also pending | Only exchanges involving the departed member expire |
| B21 | — | Hand-over with a null wanted id; captured facts match the rows at request time; `requested_date = chores_today_myt()` | As stated |
| B22 | — | Constraint shape: direct owner insert with requester = target, or a swap with missing captured facts | Check-constraint violation (`23514`) |

### 7.2 Multi-session: `scripts/validate-postgresql.mjs`

These use `choresRace` (first session holds via `pg_sleep(1)`), plus the new helpers `holdLocks`,
a `lock_timeout = '200ms'` probe (R09, R10, R15) and a `pg_blocking_pids` / `pg_locks` wait check
(R12–R14, as in the proposal's test 22). Every case also asserts no `40P01`.

| ID | §12 | Race | Expected |
|---|---|---|---|
| R01 | 14 | Two requests for the same assignment | One inserts; the second gets `EXCHANGE_CONFLICT` |
| R02 | 17 | A offers X while B wants X; then the opposite order | Exactly one succeeds; the other gets `EXCHANGE_CONFLICT` |
| R03 | 14 | Accept vs cancel, both orders | The second gets `EXCHANGE_NOT_PENDING` |
| R04 | 14 | Accept vs `assign_chore_occurrence`, both orders | `'expired'` / `STALE_ASSIGNMENT` |
| R05 | 14 | Accept vs complete, both orders | `'expired'` / `NOT_AUTHORISED` |
| R06 | 14 | Accept vs `archive_chore`, both orders | `'expired'` / the row retired under its new assignee |
| R07 | 14, 21 | Accept vs `manage_household_member` removal, both orders | `EXCHANGE_NOT_PENDING` or `NOT_AUTHORISED` / D1 releases the new assignee's rows |
| R08 | 14 | Accept vs `decide_availability` (target away), both orders | `ASSIGNEE_UNAVAILABLE` and still pending / the approval does not move the chore |
| R09 | 15 | `holdLocks` holds H2's household row and the wanted row; an H1 request wanting that row runs with `lock_timeout` | `ASSIGNMENT_NOT_FOUND`, **not** `55P03` |
| R10 | 16 | Mirror of R09 (an H2 request wanting an H1 row), plus both cross-household requests started together | Both `ASSIGNMENT_NOT_FOUND`; no `55P03`, no `40P01` |
| R11 | 20 | Request committed; then accept, reject, cancel, stale expiry and departure expiry, each in a later committed transaction | `updated_at` > `created_at`; `created_at`, `requested_date` and captured facts unchanged |
| R12 | 22 | Each 00021–00023 write path holds the H1 lock in session 1; session 2 calls an exchange RPC | `pg_blocking_pids` of session 2 contains session 1, with a `pg_locks` wait on the household row; after release, session 2's expected outcome |
| R13 | 22 | Each exchange RPC holds the lock; session 2 calls `create_chore` | Session 2 blocked by session 1 (`pg_blocking_pids`); succeeds after release |
| R14 | 22 | `manage_household_member` removal holds the lock (sleep after the delete); session 2 calls an exchange RPC. Never a direct privileged DELETE | Session 2 blocked by session 1; after release, the exchange is already `expired` (`EXCHANGE_NOT_PENDING`) |
| R15 | 22, R3 | `holdLocks` holds the H1 household row; session 2 calls `get_chore_contribution_totals` with `lock_timeout` | Succeeds: a read path that takes no lock |
| R16 | 19 | Committed-data check after B19's scenario run as a real transaction: fault trigger installed, accept fails, session ends | A fresh session sees both original owners and a pending exchange |
| R17 | 14 | Two accepts of the same exchange (double click) | One `'accepted'`; the other `EXCHANGE_NOT_PENDING`; each assignment moved once |

### 7.3 Static: `src/tests/migrations.test.ts`, new describe block "Chores migration 00024 (static)"

| ID | Assertion |
|---|---|
| S01 | The migration list includes `00024_chores_exchange.sql`. 00020–00023 file hashes are unchanged (the existing manifest test). |
| S02 | `create table public.chore_exchanges (` and `alter table public.chore_exchanges enable row level security` are in the same file |
| S03 | The policy matches `chore_exchanges_select_participant … for select to authenticated … is_household_member(household_id) and (requester_id = auth.uid() or target_member_id = auth.uid())` |
| S04 | `revoke all on public.chore_exchanges from public, anon, authenticated;` and `grant select on public.chore_exchanges to authenticated;`; no `grant (insert|update|delete) … on public.chore` anywhere in 00020–00024 |
| S05 | The composite FKs `(offered_assignment_id, household_id)` and `(wanted_assignment_id, household_id)` reference `chore_assignments (id, household_id)`; `chore_assignments_id_household_uq` exists |
| S06 | Both partial unique indexes exist with `where status = 'pending'` |
| S07 | Every `create function` in 00024 has `set search_path = ''`. The four RPCs and the departure function are `security definer`; the guard is not |
| S08 | Each of the four RPC bodies calls `public.chores_lock_household(` before its first `for update` |
| S09 | In `request_chore_exchange`, the wanted-household check (`ASSIGNMENT_NOT_FOUND`) appears before the first `for update` on `chore_assignments` |
| S10 | In `accept_chore_exchange`, the offered-row update appears before the wanted-row update, and `'expired'` is returned, not raised |
| S11 | Revoke from `public, anon, authenticated` and grant execute to `authenticated` for exactly the four RPCs; trigger functions revoked |
| S12 | The trigger names `chore_exchanges_guard_row`, `chore_exchanges_set_updated_at` and `household_members_expire_chore_exchanges` exist, with alphabetical order guard < set_updated_at and expire < release |
| S13 | 00024 has no `create or replace` and no `drop` of any 00001–00023 object |
| S14 | The bundle contains 00024 after 00023 (`build-database-bundle.mjs --check`) |

## 8. Out of scope for 00024

- Changes to 00020–00023 or to Core.
- Eager expiry inside the existing RPCs.
- Time-based expiry.
- Notifications.
- Client Supabase integration (gate 4).
- Deployment (gate 3).
