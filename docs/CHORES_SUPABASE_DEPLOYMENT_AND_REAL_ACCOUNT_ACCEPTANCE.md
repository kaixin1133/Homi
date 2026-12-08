# Chores Supabase deployment, adapter activation and real-account acceptance

**Status:** Hosted Chores migration and catalogue verification completed; development adapter acceptance and production activation remain pending. The historical preflight below is retained as evidence, not current state.

## Hosted deployment checkpoint — 8 December 2026

PR #25 merged at `dc037657f4d8f12345d66881d5d1980fe59a9f53`; combined application and disposable PostgreSQL CI run 47958692089 passed. Fresh roles/public schema/public data exports were confirmed by Developer 01; restore was not tested.

- Chores 00020–00024 applied in source order in one guarded migration, ledger `20261208011116_homi_chores_00020_00024`. Post-deployment catalogue assertions passed: four RLS tables, reason-masking view, policies, grants, 14 business RPCs, internal helper restrictions, triggers and constraints. Household/Finance record counts preserved. Production adapter still session-local; real-account acceptance pending.
- Finance ACL hardening applied as `20261208011150_homi_finance_acl_hardening`; all seven tables retain RLS and excess TRUNCATE/REFERENCES/TRIGGER/MAINTAIN privileges removed from anon/authenticated/service_role. Payment direct client writes denied.
- Three payment RPC definitions extracted from 00015, retaining the existing eight-argument record signature via CREATE OR REPLACE, applied as `20261208011418_homi_finance_payment_rpc_reconciliation`. Catalogue verification passed for fixed search paths and authenticated-only execution; payer-only edit/delete and household locks present. No full 00014/00015 replay or full Finance parity claim; real-account transaction tests pending.
- Historical ledger adoption is still incomplete. Do not run db push or replay fresh-install SQL on hosted Homi. Finance and Chores production activation, Smart Scan and Google OAuth acceptance remain separate gates.


**Source baseline:** `main` at `837b223a52f15df915e3c186656d2c1e15b214da` (7 December 2026).

## 1. Current verified position

- Developer 03's Chores repository/service preparation (PR #17) and adapter integration corrections (PR #18) are merged into `main`.
- The current Chores adapter is deliberately **session-local by default**. The Supabase adapter can be selected only in a development build using `VITE_CHORES_SUPABASE_ADAPTER=1`; the flag is ignored in production builds.
- Migrations `00020`–`00024` are present in the repository but are listed as **not deployed** in `docs/DATABASE_MIGRATION_MANIFEST.json`. The database README also says they have not been executed on the hosted project and are not authorised for deployment.
- The Chores database corrections from the separate PR #12 review candidate were incorporated into the merged integration candidate in PR #13. The current main source includes the availability-reason-masking view, mandatory observed-assignee parameter, SQLSTATE `55000` for prerequisite-state conflicts, and availability revalidation on chore edits. PR #13 records local PostgreSQL 17.12 validation, including 22 concurrency schedules across the individual-migration and bundle databases.
- PR #18 CI records lint, typecheck, production build and 1,269/1,269 tests passing on its review head; post-merge CI was also recorded as passing in `DEVELOPMENT_PROGRESS.md`.
- These are **local/CI results**, not hosted Supabase acceptance. No hosted Chores deployment, Supabase dashboard verification, dev-adapter activation, or real-account Chores write test is recorded.

### Scope boundary

This plan covers only Chores migrations `00020`–`00024` and the Chores adapter. It does not authorise Finance migrations `00010`–`00013`, a fresh-install bundle replay, or separate Household Resources work such as migrations `00030`–`00031` from another recovery workspace. Those are separate release scopes and must not be mixed into this deployment.

## 1A. Latest read-only hosted preflight — 8 December 2026

Developer 01 performed a read-only inspection of the connected Supabase project named **Homi**.

Observed facts:

- Project status: `ACTIVE_HEALTHY`.
- PostgreSQL version: `17.12`.
- Project region: `ap-northeast-1`.
- The Supabase migration-list API returned an empty migration list.
- `to_regclass('supabase_migrations.schema_migrations')` returned NULL: the standard migration ledger relation is absent.
- The public schema currently contains the existing Core and Finance relations, but none of the Chores relations:
  - `public.chores`
  - `public.chore_assignments`
  - `public.chore_availability`
  - `public.chore_availability_visible`
  - `public.chore_exchanges`
- No SQL changes, DDL, DML, migration-ledger writes, adapter activation or account operations were performed during this inspection.

Interpretation:

- This is direct read-only evidence that the Chores schema is not currently present in the inspected hosted project.
- The missing migration ledger is a separate migration-history adoption issue. It does **not** prove that all historical SQL was never applied, and it does not authorise creating ledger rows or replaying the fresh-install bundle.
- The source files 00020–00024 still require the source-hash check, target confirmation, backup/restore-point confirmation and explicit deployment approval described in Gate 0.
- Until migration-history handling is explicitly resolved and deployment is approved, keep the Chores Supabase adapter disabled and retain the session-local default.

This observation supersedes any earlier assumption that the hosted Chores objects may already exist, but it does not waive any deployment gate.

## 2. Owners and gates

| Gate | Owner | Required result |
|---|---|---|
| Confirm exact source and target Supabase project | Developer 01 | Correct project/ref and release source confirmed |
| Read-only hosted preflight and migration-history inspection | Developer 01 | No conflicting or partially applied Chores objects; history state understood |
| Approve and execute migrations 00020–00024 | Developer 01 | Explicit approval, sequential deployment, no errors |
| Verify schema, RLS, privileges, RPCs and triggers in dashboard | Developer 01 | Read-only verification SQL passes; dashboard/catalogue evidence retained |
| Enable development-only adapter | Developer 01 | Approved non-production test session uses Supabase adapter |
| Execute Chores real-account acceptance matrix | Developer 03, supervised by Developer 01 | Every required test is PASS or has a documented defect/blocker |
| Final acceptance and any production-default decision | Developer 01 | Explicit sign-off; production remains session-local unless separately changed and approved |

Developer 03 may prepare test fixtures and execute the application-level Chores tests after the deployment and activation gates are opened. She must not deploy migrations, change the production adapter default, or alter shared authentication/routing without Developer 01 approval.

## 3. Gate 0 — source and deployment preflight

Before opening Supabase SQL Editor:

1. Confirm the repository is on the reviewed `main` commit and the five source files are exactly the intended release:
   - `supabase/migrations/00020_chores_schema.sql`
   - `supabase/migrations/00021_chores_rpc_core.sql`
   - `supabase/migrations/00022_chores_rpc_availability.sql`
   - `supabase/migrations/00023_chores_archive.sql`
   - `supabase/migrations/00024_chores_exchange.sql`
2. Read `docs/DATABASE_MIGRATION_MANIFEST.json` and verify the five Chores source hashes against the checked-out files. Do not edit the applied Core migration sources `00001`–`00007`.
3. In Supabase Dashboard, confirm the project name, project reference, organisation and environment. Do not infer the target project from a browser tab or a previously opened project.
4. Confirm a current backup/restore point is available and record who approved the deployment.
5. Run the existing read-only preflight and inspect the current catalogue before any DDL:
   - PostgreSQL version and required extensions;
   - existing Chores tables, view, constraints, triggers and functions;
   - whether any part of `00020`–`00024` already exists;
   - current migration-ledger availability and entries, if any.
6. The manifest currently has `historyReconciled: false`, and the Core migrations were manually deployed. Inspect the actual ledger, but do not invent ledger rows, run `migration repair`, or use `db push` as a substitute for the separate migration-history adoption approval.
7. If any Chores object already exists, a migration is partially applied, the target project is uncertain, or the live catalogue conflicts with the candidate, **stop**. Do not replay the migration or guess a repair.

Read-only ledger discovery:

```sql
select to_regclass('supabase_migrations.schema_migrations') as migration_ledger;
```

If the relation exists, inspect its rows using the actual column definitions. The absence of a ledger does not prove that no SQL was manually applied; compare the live catalogue and the recorded manual-deployment evidence.

## 4. Gate 1 — authorised deployment sequence

Only after Gate 0 passes and Developer 01 explicitly approves deployment:

1. Use Supabase SQL Editor against the confirmed project.
2. Apply the individual migration files in this exact order, checking each execution result before proceeding:
   1. `00020_chores_schema.sql`
   2. `00021_chores_rpc_core.sql`
   3. `00022_chores_rpc_availability.sql`
   4. `00023_chores_archive.sql`
   5. `00024_chores_exchange.sql`
3. Do **not** run `supabase/deploy_fresh_database.sql` on the existing managed project. It is a fresh-install/local-validation bundle and includes earlier migrations.
4. Do not apply Finance `00010`–`00013` or Household Resources `00030`–`00031` as part of this Chores task.
5. Do not run local bootstrap or behavioural-test SQL against the managed project. Files under `supabase/tests/` are for disposable local PostgreSQL only.
6. If one migration fails, stop immediately. Capture the exact error and migration filename. Do not run later migrations, blindly rerun the failed file, drop objects, or attempt a guessed rollback. Have Developer 01 review the actual transaction/catalogue state and prepare a forward correction if required.

The migration files are ordered dependencies. `00024` depends on the earlier Chores tables and RPC helpers and must not be applied first.

## 5. Gate 2 — hosted dashboard/catalogue verification

After all five migrations report successful execution, run the read-only script:

`supabase/chores_post_deployment_verify.sql`

It checks:

- the four Chores tables and their RLS-enabled state;
- the `chore_availability_visible` security-barrier view and its reason-masking definition;
- expected member/participant SELECT policies;
- no direct client DML privileges on Chores tables;
- availability SELECT through the view, not the base table;
- authenticated-only execution of business RPCs and no client execution of internal/trigger helpers;
- expected trigger names and key composite/unique constraints.

The script intentionally performs no INSERT, UPDATE, DELETE, DDL, migration-ledger write, or test-account creation. It does not replace the real-account tests below and does not prove PostgREST/GoTrue behaviour.

Also verify in the dashboard:

- Tables: `chores`, `chore_assignments`, `chore_availability`, `chore_exchanges`.
- View: `chore_availability_visible`.
- RLS is enabled on all four tables.
- The `chore_availability` base table has no authenticated SELECT grant; the safe view is readable by authenticated users.
- The exchange table is readable only under its participant RLS policy.
- No client role has direct INSERT/UPDATE/DELETE privileges on Chores tables.
- The RPC signatures and trigger definitions match the current source.
- No unexpected duplicate/old RPC overload remains.

Record the project reference, date/time (MYT), source commit, migration filenames, verification-script outcome and any discrepancies. Do not include credentials, JWTs, invitation codes, private emails or raw personal data in the report.

## 6. Gate 3 — development-only adapter activation

Only after Gate 2 passes:

1. Use a designated development/test Supabase project where available. If the intended hosted project is the only environment, Developer 01 must explicitly approve using isolated test households there.
2. Confirm the local `.env` uses the intended Supabase URL and public anon/publishable key. Never use or expose a service-role key in the frontend.
3. Set the local, Git-ignored development variable:
   `VITE_CHORES_SUPABASE_ADAPTER=1`
4. Restart the Vite development server because repository selection is evaluated at page load.
5. Sign in through the existing Auth provider and confirm the active-household provider is in its ready state before opening `/chores`.
6. Verify the Chores page shows repository loading, ready, and error/retry states correctly. Confirm data is scoped to the active household.
7. Confirm the production build still ignores this flag and continues to use the session-local repository.

**Important:** This is development-only activation. It does not switch the production Chores default to Supabase. A production-default change is a separate code review, release and approval gate.

## 7. Gate 4 — real-account test setup

Use dedicated, confirmed test accounts and test households. Do not use personal households or real household data. Developer 01 assigns the account aliases and roles after checking which existing test accounts are safe to reuse; do not assume previous Core A/B/C accounts are available or correctly assigned.

Minimum fixture:

- Household H1: owner O, admin A, member M.
- Household H2: owner X, used as the unrelated-household/outsider identity for H1.
- All accounts must be confirmed and able to sign in normally.
- Use separate browser profiles/sessions for concurrent-user tests; do not share a session cookie.
- Keep test data identifiable by a neutral test prefix, and record only aliases/UUID suffixes in the report.

Never paste passwords, confirmation links, access tokens, refresh tokens, service keys or private emails into chat, GitHub issues or test reports.

## 8. Gate 5 — real-account Chores acceptance matrix

Developer 03 runs the application-level cases with Developer 01 observing the Supabase project and approving any test that creates or changes hosted data.

| ID | Area | Action | Expected result |
|---|---|---|---|
| C01 | Authentication/scope | O, A, M and X sign in; open `/chores` under H1/H2 | Correct Auth identity and active household; no stale data from another session |
| C02 | Household isolation | X attempts to load H1 Chores; M switches H1/H2 where membership permits | No cross-household rows or mutations; switching clears/reloads scope |
| C03 | Chore CRUD | M creates and edits a valid chore; try blank/overlong title, invalid recurrence and invalid points | Valid changes persist; invalid inputs are rejected with safe feedback |
| C04 | Recurrence | Create one-time, daily, weekly and monthly chores | Occurrences follow the server recurrence contract; no duplicate occurrence rows |
| C05 | Assignment | Assign an unassigned occurrence; have O/A reassign another member's open occurrence; have M attempt unauthorised reassignment | Allowed operations persist; unauthorised reassignment is denied |
| C06 | Stale-write protection | Two sessions load the same chore/occurrence; session 1 changes it; session 2 submits using its earlier observed state | Session 2 receives a stale-write outcome; the newer server state is not overwritten |
| C07 | Lifestyle modes | Submit `exam`, `assignment`, `semester-break`, `away` and `other`; also exercise legacy NULL if supported by the test UI/fixture | Correct `p_mode` is persisted; `other` requires a reason; reason is visible only to requester and owner/admin |
| C08 | Availability lifecycle | M submits; A approves/rejects; M withdraws their own request; A revokes an approved request | Correct actor permissions and status transitions; no direct table write |
| C09 | Excluded/reduced modes | Attempt assignment/exchange on approved excluded periods and reduced-load periods | NULL/semester-break/away/other exclude; exam/assignment remain non-excluding reduced-load modes |
| C10 | Completion | Assigned member completes once; repeat completion and attempt another member's task | First completion succeeds; duplicate/unauthorised completion is rejected |
| C11 | Contribution totals | Refresh/reopen Team summary after completion | Earned points/counts come from `get_chore_contribution_totals`, not client-calculated completion claims |
| C12 | Member departure/history | Remove a test member with open and completed work and pending exchanges | Open work is released; pending exchanges expire; completed attribution/history remains |
| C13 | Archive | M attempts archive; O/A archives a chore with open and completed occurrences | Member denied; admin/owner archive succeeds; open rows retire and completed history remains |
| C14 | Exchange hand-over | M offers an open chore to another member; target accepts | Offer is accepted and the existing assignment row changes owner atomically |
| C15 | Exchange swap | M offers one chore and requests the target's open chore; target accepts | Both assignment owners change together; dates/points/row identities remain correct |
| C16 | Exchange reject/cancel | Target rejects; requester cancels a separate pending offer; wrong actors attempt either operation | Correct actor succeeds; wrong actor is denied; decided offers cannot be decided again |
| C17 | Exchange expiry | Change a captured chore/assignment fact after request, then accept | Offer becomes expired; no assignment moves; UI displays the expiry explanation |
| C18 | Exchange conflict | Try to place the same occurrence in overlapping pending offers | Conflicting offer is rejected; at most one pending exchange owns each occurrence |
| C19 | Direct-write denial | Confirm the client cannot insert/update/delete Chores tables directly | Client mutations use RPCs only; direct DML is denied |
| C20 | Error/retry behaviour | Cause a safe read failure (not a destructive write); use retry | Error is visible across Chores tabs; retry recovers; failed initial load does not permit mutations |
| C21 | Saved-but-refresh-failed | Exercise only in a controlled test where a successful RPC response is followed by a deliberately failed refresh | UI states that the change was saved but refresh failed; it must not invite a duplicate mutation |
| C22 | Former-member totals | Reopen contribution history after the member leaves | Former member is represented generically where profile RLS hides identity; historical earned points remain |

### Test execution rules

- Use the application and normal authenticated accounts for real-account acceptance. Do not use a SQL Editor session running as `postgres` as proof of RLS.
- For cross-household tests, verify both that the outsider cannot read and that they cannot mutate the other household.
- Do not intentionally test service-role access as a substitute for an authenticated user.
- Do not manufacture an expired exchange by directly editing database rows. Use a supported application operation that changes one of the captured facts.
- If a test would require removing a test member, archiving a chore or changing a household role, confirm the fixture is disposable before executing it.
- For C21, use a controlled network/test harness. Do not interrupt a real user mutation or repeat a write merely to simulate a refresh failure.

## 9. Evidence and acceptance criteria

For every C01–C22 case, record:

- PASS / FAIL / BLOCKED / NOT RUN;
- test ID and account alias/role;
- household alias (H1/H2);
- timestamp in MYT;
- expected result and observed result;
- relevant safe error code/message;
- a sanitised screenshot only where it adds evidence.

Acceptance requires:

1. All critical isolation, permission, stale-write, completion, contribution and exchange tests pass.
2. Zero cross-household reads or writes.
3. No direct client DML succeeds.
4. All five Lifestyle Modes map correctly; legacy NULL semantics remain correct.
5. No duplicate completion, duplicate pending exchange or partial two-way swap.
6. Completed contribution history survives member departure.
7. Loading/error/retry and saved-but-refresh-failed messages are accurate.
8. The final app test suite, lint, typecheck and production build still pass after any code correction.
9. Developer 03 supplies a signed-off result table and Developer 01 records final acceptance.

A failed security or data-integrity test blocks activation/release. A UI-only issue may be fixed by Developer 03 and retested, but do not waive an isolation, authorisation or transaction failure.

## 10. Failure handling and rollback boundary

- Before deployment: stop if source hashes, target project, backup, ledger or catalogue checks do not match.
- During deployment: stop at the first SQL error. Preserve the error output and inspect transaction/catalogue state before any retry.
- After deployment: do not drop Chores tables or attempt a guessed reverse migration. Preserve data and prepare a reviewed forward-only correction.
- If dashboard verification fails, keep the Supabase adapter disabled.
- If real-account testing fails, disable the development opt-in, retain the session-local default, and investigate the failing case.
- Any cleanup of test accounts or test data is a separate operation requiring a fresh inventory and explicit approval. This plan does not perform cleanup.

## 11. Final sign-off

| Item | Status |
|---|---|
| PR #17 and PR #18 merged | PASS |
| Local SQL/behavioural/concurrency validation recorded | PASS (local disposable PostgreSQL only) |
| Hosted migrations 00020–00024 deployed | PENDING APPROVAL / NOT RUN |
| Hosted dashboard verification | NOT RUN |
| Development-only Supabase adapter activated | NOT RUN |
| Real-account Chores acceptance C01–C22 | NOT RUN |
| Production adapter default switched | NOT APPROVED; session-local remains default |
| Developer 01 final acceptance | PENDING |

**Next action:** Developer 01 performs Gate 0 read-only preflight and reviews the exact target project. Do not activate the adapter until Gates 1 and 2 have passed.
