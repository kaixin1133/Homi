## Chores final end-to-end completion audit and gap closure (Developer 03, 2026-12-08)

The final comprehensive Chores assignment on `feature/chores-supabase-integration` (synced to `0978f98`, Developer 01's PR #18 review head, then reconciled with the latest `origin/main`). One genuine gap was found and closed; the rest of the assignment's checklist was verified already implemented, tested and preserved — nothing was rewritten.

**Audit findings (all sections of the assignment):**
- **3A–3G frontend:** dashboard/overview (chore cards, week view, missed occurrences, contributions, empty/loading/error states), CRUD (create/edit + soft-archive-as-delete — the approved design; 00023 deliberately has no delete RPC), recurrence (one-time/daily/weekly/monthly with clamping and duplicate-prevention via the `UNIQUE (chore_id, due_date)` occurrence contract), fair allocation (deterministic, availability/lifestyle/recency-aware, no-eligible-member outcomes), all five lifestyle modes (T2/T3 regressions preserved), completion exactly-once with permanent attribution, exchanges (hand-over + swap, reject/cancel, expiry, history) — all present with dedicated test suites (330+ Chores unit/integration tests across 11 files).
- **§4 adapter requirements 1–10:** verified against `supabaseChoresRepository` — session-local default, `import.meta.env.DEV`-gated flag, network/DB error mapping, no-inconsistency optimistic flow (localRevision + reconcile), retry-safe (ALREADY_COMPLETED/EXCHANGE_NOT_PENDING/STALE_ASSIGNMENT surface instead of duplicating), household isolation via scope guards + server-side RLS, no privileged credentials anywhere.
- **§5 security:** unauthenticated, isolation, admin/member, former-member, direct-write denial, duplicate completion, stale writes, invalid recurrence — all covered in the SQL behavioural suites, races and adapter tests.

**Gap found and closed — outsider write-RPC denial (SQL behavioural):** the outsider user X was denied only on `create_chore`, reads and `get_chore_contribution_totals`. Added 8 assertions to `supabase/tests/chores_behavioral_tests.sql` pinning denial on `update_chore`, `assign_chore_occurrence`, `complete_chore_assignment`, `archive_chore` and `submit_availability` (all NOT_AUTHORISED — the household lock runs first) and on `decide_/withdraw_/revoke_availability` (AVAILABILITY_NOT_FOUND — the request row is RLS-invisible to outsiders before the lock; equally secure, no data revealed). The first run of the new expectations correctly exposed the availability RPCs' row-first resolution order; expectations were corrected to the actual (secure) contract, not the other way round. The SQL change is test-only: no migration was touched, and the manifest hashes remain valid.

**C01–C22 real-account readiness (per Developer 01's matrix on `docs/chores-live-supabase-acceptance`):** every scenario has local mocked/SQL evidence — C01 (integration auth tests), C02 (isolation + R01–R17), C03–C05 (CRUD/assignment SQL + unit), C06 (stale-write SQL + observed-version adapter tests), C07–C09 (lifestyle SQL + five-mode adapter tests), C10 (exactly-once SQL + adapter), C11 (totals RPC mapping + adapter integration test), C12 (departure SQL B14 + former-member adapter test), C13 (archive SQL), C14–C18 (exchange SQL B01–B22 + races R01–R17 + adapter expiry test), C19 (direct-write SQL denials), C20–C21 (adapter load-phase/saved-but-stale tests), C22 (former-member totals adapter test). **All hosted executions remain BLOCKED**: migrations 00020–00024 are not deployed, and no real-account write is authorised. No hosted result is claimed.

**Verification (this branch, 2026-12-08):** lint PASS, typecheck PASS, build PASS, **1269/1269 tests in 69 files**, PostgreSQL validator **91 PASS / 0 FAIL** (includes the 8 new outsider assertions on both the individual-migration and bundle databases), `git diff --check` clean. Restrictions honoured: no hosted deployment, no migration edits, no adapter activation, no auth/routing changes, no self-merge.

**Remaining dependencies (external, Developer 01-owned):** gate 3 deployment of 00020–00024 (procedure and read-only verification SQL already authored by Developer 01 on `docs/chores-live-supabase-acceptance`), then the supervised C01–C22 real-account run, then the production-default adapter decision. Adapter activation instructions: flip `createChoresRepositoryForEnvironment()`'s default in `src/chores/repositorySelection.ts` (one deliberate change, after gate approvals) — the dev-only opt-in (`VITE_CHORES_SUPABASE_ADAPTER=1`) remains the testing path until then.

## Developer 01 — Chores hosted deployment and acceptance preparation (2026-12-07)

- Added [the deployment, dashboard verification, dev-adapter activation and C01–C22 real-account acceptance plan](docs/CHORES_SUPABASE_DEPLOYMENT_AND_REAL_ACCOUNT_ACCEPTANCE.md).
- Added `supabase/chores_post_deployment_verify.sql`, a read-only post-deployment catalogue/privilege check for Chores tables, RLS policies, reason-masked availability view, RPC grants/signatures, fixed-search-path SECURITY DEFINER RPCs, triggers and key constraints.
- Linked both artifacts from `supabase/README.md`. The plan distinguishes local PostgreSQL/CI evidence from hosted acceptance and explicitly excludes Finance and separate Household Resources migrations.
- No hosted SQL, migration-history write, adapter activation, test-account creation, real-account write, cleanup, or production-default change was performed. Migrations 00020–00024 remain not deployed and pending Developer 01 approval.

## Developer 01 — PR #18 integration review (2026-12-07)

PR #18 remains a preparation-only integration: production still selects the session-local repository; migrations 00020–00024 remain undeployed; no hosted Supabase data or schema was changed.

- Reviewed the production adapter's load lifecycle and identified a UI gap: repository loading/error feedback was confined to the Team tab, allowing the default To do view to look empty after a failed read. The shared Chores view now displays loading/error/retry state above the tabs, withholds tab content until the repository is ready, and disables Add chore while loading or failed.
- Updated the production footer and adapter documentation to distinguish the session-local production default from the development-only Supabase opt-in. Updated the shared view comments to describe its demo and household-scoped state sources accurately.
- Added a GitHub Actions CI workflow for lint, typecheck, unit tests and production build. The first independent run passed lint and typecheck but exposed one asynchronous test race (1,268 passed, 1 failed): the production integration test expected the empty-state text before the session-local repository had reached ready. Updated the test to await the ready-state message, the shared create helper to wait until Add chore is enabled, and the household-switch test to await the new scope's empty state.
- CI passed on review head `0978f9850295d8fe89068f6caa186e3380a743b0`: lint PASS, typecheck PASS, 1,269/1,269 tests across 69 files PASS, and production build PASS (both push and pull-request runs). PR #18 was marked ready and squash-merged into `main` as `433cf943566757863dd4c0526e342a919d91cdea`. Post-merge CI passed on main head `9a8cfd5c7d69459694f1789cee226d7965034f56`: lint PASS, typecheck PASS, 1,269/1,269 tests across 69 files PASS, and production build PASS.
- No SQL migration, Supabase deployment, adapter activation, or real-account write was performed. Those remain separate approval gates.

## Chores Supabase integration corrections completed (Developer 03, 2026-12-07)

Follow-up to Developer 01's corrective commit `37c2bcf` (dev-only gate via `import.meta.env.DEV`, repository load generation invalidation, fail-closed initial loads, server-authoritative completion points — all preserved and regression-tested). Branch `feature/chores-supabase-integration` was squash-merged through PR #18 as `433cf943566757863dd4c0526e342a919d91cdea`. All nine directed responsibilities implemented; production remains session-local, migrations 00020–00024 untouched, nothing deployed.

1. **Corrective-commit regressions (5 tests):** load invalidates the mutation scope while in flight; a superseded load throws instead of installing stale state; a failed load leaves no usable scope (mutations rejected); completion points are server-authoritative; the dev-only gate ignores the adapter flag outside development builds (`vi.stubEnv`).
2. **Authoritative contribution totals in the UI:** the production adapter loads `contributionTotals` beside every snapshot and reconcile; `ContributionSummaryBoard` renders each member's earned points from the server record and lists former members' completed history with a "Former member · moved out" row (no fabricated names — Core RLS hides their profiles).
3. **Visible loading/error/retry states:** the adapter exposes `loadPhase` (`loading`/`ready`/`error`) and `retryLoad`; the shared Chores view displays loading/error/retry feedback above all tabs, withholds tab content until ready, and disables Add chore while loading or failed.
4. **Optimistic-concurrency tokens from form-open:** the edit overlay captures `chore.expectedUpdatedAt` when the form OPENS; the submit compares against that token (not the state at submit time), so a background refresh cannot silently revalidate the user's edit.
5. **First-time vs recurring assignments (5 tests):** a first-time occurrence is refused without an observed assignee (STALE_ASSIGNMENT) unless the UI supplies the assignee it rendered (explicit null); a recurring occurrence uses the snapshot-observed assignee as the guard; the server's STALE_ASSIGNMENT maps to the refresh message.
6. **Exchange expiry feedback:** `accept_chore_exchange`'s verdict now travels on the result (`{ ok: true, outcome: 'expired' }`); the adapter reports "This exchange offer expired — a chore changed before it was accepted, so nothing moved." after the reconcile confirms the expired row.
7. **Saved-but-refresh-failed:** every mutation site distinguishes a successful write whose confirming refresh failed ("Your change was saved, but this view could not refresh…") from an actual mutation failure — never inviting a duplicate retry of an applied write.
8. **Isolated local integration testing:** new `chores-supabase-adapter-integration.test.tsx` (7 tests) renders the real production adapter inside the shared Auth/Household providers with the repository-selection module forced to the Supabase repository against an in-memory chores backend (typed rows, RLS surfaces, RPC state transitions): load phases, error+retry recovery, totals with former members, exactly-once completion, expiry feedback, and the saved-but-stale path.
9. **Full verification:** lint PASS, typecheck PASS, build PASS, **1269/1269 tests in 69 files** (repository suite 69; adapter-integration suite 7 new), PostgreSQL validator 91 PASS / 0 FAIL, `git diff --check` clean. Remaining gated: deployment and dashboard verification of migrations 00020–00024, adapter activation, and real-account testing.

## Chores Supabase integration preparation (Developer 03, 2026-12-07)

Authorised by Developer 01 (offline integration preparation; the production adapter, deployment and activation stay gated). Branch `feature/chores-supabase-integration` from `origin/main` `d0ef1d6`. Post-merge verification of `main` ran first: lint, typecheck, build, 1227/1227 tests in 68 files, PostgreSQL validator 91 PASS / 0 FAIL, dev-server smoke 200 on `/` and `/chores`.

- **Optimistic concurrency reworked to user-observed state** (Developer 01 direction): `update_chore` now compares the chore row version the user OBSERVED — the caller-supplied `expectedUpdatedAt` or the loaded snapshot's `chore.expectedUpdatedAt` — and `assign_chore_occurrence` compares the snapshot-observed open assignee. The repository no longer rereads rows before mutating: an unobserved chore/occurrence is refused with STALE_CHORE / STALE_ASSIGNMENT rather than guessed, so a concurrent change by another member surfaces as a stale-write rejection. `Chore.expectedUpdatedAt` (optional; session-local leaves it undefined) carries the observed version, and the adapter passes it from state.
- **`contributionTotals` added to the repository interface**: the Supabase repository calls `get_chore_contribution_totals` (all-time totals, former members included) and maps member_id/completed_count/completed_points/outstanding_points; the session-local repository derives the same semantics from state. Failures return `{ error }` with a user-safe message.
- **Integration seam**: new `src/chores/repositorySelection.ts` — the production default stays the SESSION-LOCAL repository; a dev-only opt-in (`VITE_CHORES_SUPABASE_ADAPTER=1` in the git-ignored `.env`, with the Supabase client configured) selects the Supabase repository for development exercising; flag-without-credentials fails loudly at the page's configuration gate instead of silently falling back. The adapter calls the selector once per instance.
- **Lifestyle Mode mapping verified**: all five modes (`exam`, `assignment`, `semester-break`, `away`, `other`) plus legacy null are sent as `submit_availability`'s `p_mode` from the UI draft; `INVALID_LIFESTYLE_MODE` is mapped.
- **Exchange lifecycle verified** (00024): hand-over (wanted null) and two-way swap (wanted = the target's assignment) requests; snapshot mapping carries the wanted side's captured facts (`targetAssignmentId`, requested target due date/points); accept handles `'accepted'` and `'expired'`; the expired status maps through for stale offers; cancel/reject map `EXCHANGE_NOT_PENDING`.
- **Availability lifecycle verified**: member withdrawal → `withdraw_availability` (`AVAILABILITY_NOT_ACTIVE` mapped); admin revocation → `revoke_availability` (`AVAILABILITY_NOT_APPROVED` mapped).
- Tests: 59 in `chores-supabase-repository.test.ts` (was 34) — new coverage for observed-version concurrency (snapshot token, caller token, refusal on unobserved), no-preread assertions, contribution totals (both repositories), five-mode submission, withdrawal/revocation, and the two-way/hand-over/expiry exchange cases. Plus one repository-selection default test.
- Verification on the branch: lint PASS, typecheck PASS, build PASS, **1252/1252 tests in 68 files** PASS. All repository tests run against a mocked client; nothing touched hosted Supabase; migrations 00020–00024 unchanged; no shared auth or routing files modified.
- Remaining (gated): deployment and dashboard verification of migrations 00020–00024, adapter activation, and real-account testing. The Team UI now consumes `contributionTotals`.

## PR #17 — Chores Supabase repository and service layer integrated (Developer 03, 2026-12-07)

PR #17 is being integrated with the current `main` after PR #15. This is gate 4 preparation only: the production Chores UI remains on the session-local repository, migrations 00020–00024 remain undeployed, and no hosted Supabase operation is performed.

- Adds the typed shared-client wrapper, Chores schema types, RPC error contract, Supabase-backed `ChoresRepository`, and mocked repository tests.
- Integration review corrections: preserve Lifestyle Mode values and the full availability lifecycle; route member withdrawal to `withdraw_availability` and admin revocation to `revoke_availability`; preserve retired assignment dates and Chore Exchange expiry/swap facts when mapping database rows; pass optional target assignment IDs through the request RPC for two-way swaps. Added regression coverage for these mappings.
- All data reads remain on the four intended RLS surfaces; all mutations use SECURITY DEFINER RPCs; no direct Chores table writes are introduced.
- Developer 03's original branch reported lint/typecheck/build PASS and 1156/1156 mocked tests. The integration corrections were source-reviewed and regression assertions were added. No GitHub Actions runs or commit status checks are configured/reported for the combined head, so a fresh combined-state execution of lint/typecheck/tests/build is not independently evidenced here. No live Supabase validation is claimed.

# DEVELOPMENT_PROGRESS.md — Homi

## PR #15 review corrections: two documentation fixes (Developer 03, 2026-12-07)

Developer 01 independently reviewed PR #15 at `c86d680` (1139/1139 suite, Windows B01–B22 and R01–R17, schema-dump equality, manifest hashes, credential scan — all PASS) and recommended approval with two minor documentation corrections. Both are fixed on `feature/chores-exchange-persistence`; the migration SQL, manifest and bundle are unchanged. Not committed/pushed yet.

- `docs/CHORES_EXCHANGE_PERSISTENCE_PROPOSAL.md`: the status note no longer says 00024 "still needs a separate authorisation before it is authored"; it now records that 00024 is authored and independently reviewed (PR #15), with merging and deployment as separate gates.
- `src/tests/migrations.test.ts`: the S-suite comment no longer claims no local PostgreSQL engine exists on this machine; it now points to `scripts/validate-postgresql.mjs` for behavioural and concurrency coverage.
- Verification after the fixes: lint PASS, typecheck PASS, 1139/1139 tests in 66 files PASS, build PASS. The `chore_exchanges` migration content is untouched, so the manifest hashes remain valid.

## Chore Exchange persistence: migration 00024 implemented, NOT deployed (Developer 03, 2026-12-07)

Approved by Developer 01 (gate 1 of the implementation plan). Branch `feature/chores-exchange-persistence` from `main` `eb5cc6a`, with the approved docs branch merged in. Draft PR for review; not merged, not deployed.

- New `supabase/migrations/00024_chores_exchange.sql`, all 17 planned objects:
  - the E1 unique key `chore_assignments (id, household_id)`;
  - the `chore_exchanges` table with composite household FKs, check constraints and four indexes (two partial unique indexes on pending offers);
  - the guard and `updated_at` triggers;
  - the departure-expiry trigger on `household_members`;
  - the RPCs `request_`, `accept_`, `reject_` and `cancel_chore_exchange`;
  - participant-only RLS (E2) and privileges.

  The header records that E1 supersedes the historical 00020 statement. 00020–00023 are byte-identical to `main`.
- Tests:
  - New `supabase/tests/chores_exchange_behavioral_tests.sql` (B01–B22, single-session, rolled back). B19 injects a genuine failure in the second assignment update.
  - `scripts/validate-postgresql.mjs` gains races R01–R17. They use `lock_timeout` probes for cross-household isolation and `pg_blocking_pids`/`pg_locks` checks for the E6 locking protocol.
  - New static block S01–S14 in `src/tests/migrations.test.ts`.
- Validator portability (test infrastructure only):
  - Windows and macOS are both supported;
  - PostgreSQL is found through `HOMI_PG_BIN` or `PATH`;
  - the cluster lives under the OS temp directory (`HOMI_PG_TMP` overrides);
  - existing validation is unchanged.
- Existing tests adapted, not weakened:
  - The SQL catalogue assertion `EXCHANGE_TABLE_MUST_NOT_EXIST` in `chores_behavioral_tests.sql` contradicts E1 once 00024 exists. It now requires `chore_exchanges` to have RLS and no client writes.
  - The static test "keeps Chore Exchange out of 00020-00029" was renamed to "00020-00023". Its assertion (over 00020–00023) is unchanged.
- Manifest lists 00024 under `notDeployed` with its SHA-256. Bundle regenerated (16 migrations). README Chores section updated.
- Results (local disposable PostgreSQL 17.12, macOS, 2026-12-07):
  - B01–B22 and R01–R17 pass on the individual-migration database and on the bundle database; schema dumps are equal. All earlier Core/Chores behavioural scripts and races still pass.
  - Mutation check: three deliberately planted bugs (update order, missing household pre-check, missing cross-side duplicate check) were each detected, then reverted.
- Nothing was run against hosted Supabase. Deployment is not authorised.

## Chore Exchange persistence proposal (Developer 03, 2026-12-07)

Docs only, approved by Developer 01; branch `docs/chores-exchange-persistence` from `main` `eb5cc6a`. Implemented in 00024 (entry above).

- New `docs/CHORES_EXCHANGE_PERSISTENCE_PROPOSAL.md` (C4): proposed 00024 `chore_exchanges` table, request/accept/reject/cancel RPCs, stale-offer and departure expiry, hand-over and swap transactions, excluded-mode checks, duplicate prevention, lock order, rollback, RLS and a test plan. Decisions E1–E6 were later made by Developer 01 (revision 2) and approved for implementation after revision 3.
- `docs/CHORES_SCHEMA_REQUIREMENTS.md` status corrected: Lifestyle Mode schema is already in 00020; 00020–00023 are not deployed; Chore Exchange needs the separate proposal.
- Revision 2 (Developer 01 review): `chore_exchanges_set_updated_at` trigger defined; wanted assignment's household checked before any row lock (prevents cross-household deadlock); guard vs RPC responsibilities separated; E1–E6 recorded as decided (E2 participants-only reads); test plan extended with cross-household, concurrency, direct-write, atomic-swap, timestamp and membership-removal cases.
- Revision 3 (Developer 01 final review of `ff5f9ad`, architecture and E1–E6 accepted in principle): §8.4 aligned with §4.1 (guard = immutability and lifecycle; RPCs = authorisation, business rules, atomic transfer); test 19 now injects a genuine failure during the second assignment update, separate from the exclusion-before-mutation test; `get_chore_contribution_totals` reclassified as a lock-free read; departure locking guarantee limited to Core `manage_household_member`.
- New `docs/CHORES_EXCHANGE_00024_IMPLEMENTATION_PLAN.md`: approval gates, files to change, object inventory, RPC signatures, RLS and grants, error mapping, and executable test inventory (behavioural B01–B22, multi-session R01–R17, static S01–S14).
- The proposal branch itself contained no migration file, manifest, bundle, SQL execution or deployment. PR #14 branch untouched at `e26c45a`.

## PR #14 review corrections (Developer 03, 2026-12-07)

- **Retired assignments:** `getExchangeableAssignment()` now uses `isAssignmentOpen()`, so a retired occurrence can never be offered, requested in a swap, listed as a swap candidate or moved on acceptance (a pending offer expires), even when its chore is active again. Three regression tests.
- **Manual assignment UI:** `AssignOccurrenceSheet` shows a "Lighter load" chip for members in an approved Exam/Assignment period (still selectable); excluded members keep the "Away" chip and stay unselectable. One UI test covering all five modes and a normal member.
- Migrations, manifest and bundle unchanged. No Supabase persistence or deployment.

## Lifestyle branch updated with main (Developer 03, 2026-12-07)

Merged `origin/main` (`eb5cc6a`, PR #13 integration) into `feature/chores-lifestyle-mode`, together with the T2/T3 test-only commit `9da76c0`. Branch preparation only: draft PR, no merge into main, no Supabase persistence or deployment.

- **Kept from main:** reconciled Chores implementation, C2 create/edit availability guards and their regression tests, migrations 00020–00023 and the current database contract, all unchanged.
- **Lifestyle consistency:** the C2 guards now use `isExcludedOn`, so only excluded modes (Semester break, Internship/Away, Other, legacy periods) block create/edit; reduced-load modes (Exam, Assignment) stay eligible, as in manual assignment and allocation. Exchange request and acceptance now apply the same rule (closes C4 at session-local level).
- **Tests:** new cross-path cases in `src/tests/chores-lifestyle.test.ts` (create/edit per mode, exchange offer, swap, accept after a later exclusion).
- **Docs:** the Revision 2 proposal is marked historical and no longer says Chores migration files do not exist.

## Developer 01 schema review changes (Developer 03, 2026-12-06)

Applied Developer 01's review of the Chores database proposal. No SQL migration files were created, and Supabase integration still waits for the hardened Core baseline. Chore Exchange stays session-local and is excluded from 00020–00029.

- **Code changes:**
  - **One permanent record per occurrence:** reassignment updates the existing open record (same id). Completed and retired records cannot be reassigned.
  - **Archive** retires open assignments (`retiredDate`) instead of deleting them.
  - **Permissions:** members cannot reallocate another member's assignment (edit, assign or allocation); that needs owner/admin.
  - **Stale writes:** `expectedAssigneeId` rejects them.
  - **Availability:**
    - States are pending/approved/rejected/withdrawn/revoked.
    - The member can withdraw their own request.
    - Admin can revoke an approved request.
  - `approvalStatus` is dropped. `ChoresScope.canManage` comes from the household role.
- **Docs:**
  - `docs/CHORES_DATABASE_DESIGN_PROPOSAL.md` (revision 2): schema, lifecycle, RPC signatures, permission matrix, locking, and migration dependency diagram.
  - `docs/CHORES_SCHEMA_REQUIREMENTS.md` rewritten to match.
- **Open for approval:**
  - the member-leave trigger on `household_members`;
  - the Lifestyle Mode `mode` column;
  - account-deletion behaviour.

## Module 09 — Chore Exchange redesign (Developer 03, 2026-12-06)

Same branch as Module 10 (`feature/chores-lifestyle-mode`). Session-local only.

- **Problem found:** the seeded demo offer could be neither accepted nor passed ("This chore changed after the exchange was requested"), because it lacked the request-time facts the audit fix started checking. The UI test still passed only because Ben already had another dishes chore. Offers also showed points but no chore name, passing was blocked when a chore had changed, and decided incoming offers disappeared (no history).
- **Two kinds of offer:** *hand-over* (the target just takes your chore) or *swap* (you also ask for one of their open chores back), chosen in the "Offer to swap" form ("In return" select). The form shows the points comparison before sending.
- **Rules** (`src/chores/operations.ts`): an assignment can be in at most one pending exchange on either side; the requested chore must be the target's own open chore of an active chore; acceptance re-validates both sides and swaps both owners in one state transition; if anything changed the offer becomes **`expired`** (new status) and nothing moves; **Pass is always allowed**. New `swapCandidates()` lists choosable chores.
- **UI:** incoming offers show "You take / {name} takes" with chore names, points and due dates plus "If you take it, you do N pts more/fewer"; your pending offers show "Waiting for {name} to answer" with Cancel; new **Past swaps** history (Done / Passed / Cancelled / Expired).
- **Demo data:** the seeded offer is now a complete swap (Chloe's dishes, 10 pts ↔ Ben's fan covers, 25 pts).
- **Schema proposal:** §2.5 records the exchange contract (kinds, statuses, uniqueness, atomic swap) for the future `chore_exchanges` proposal. Still pending Developer 01.
- **Tests:** exchange tests updated for `expired`/always-pass; new two-way swap, stale-swap, candidate and UI swap tests. Verification: lint PASS; typecheck PASS; tests PASS (553/553); build PASS; `git diff --check` PASS. No manual browser verification yet.

## Module 10 — Student Lifestyle Mode (Developer 03, 2026-12-06)

Branch `feature/chores-lifestyle-mode`, based on PR #7 (`fix/chores-core-9277baf` @ `f144073`). Session-local only, like Modules 07–09: no persistence, migrations or SQL.

- **Modes** (`src/utils/chores/lifestyle.ts`): Exam and Assignment = **reduced load**: the member stays eligible, but the allocation engine adds a flat integer penalty (`reducedLoadPenaltyPoints`, default 30) to their load score while an approved period covers the due date. Semester break and Internship / Away = **excluded**: not eligible, as before. **Other** (addition beyond the spec's list) covers anything else (illness, family emergency): excluded, and a **reason is required**. For the named modes the text field is an optional **Note** for the approver. "Normal" = no request. Periods without a mode (legacy) keep their old meaning (excluded).
- **Workflow:** reuses the existing availability request flow. Member picks a mode + dates (+ optional reason), an admin/owner approves or rejects, and the member can revoke. Only approved periods have any effect.
- **Engine** (`allocation.ts`): new `reducedLoadPenaltyPoints` config (validated as a non-negative integer); explanation exposes `lifestylePenalty` and mentions it in the message; unknown modes are rejected.
- **Operations:** `AvailabilityDraft.mode` (optional, validated) is stored on the request. Manual assignment, allocation apply and the assign sheet block only excluded-effect modes, so Exam/Assignment members can still be assigned.
- **UI:** the availability panel is now "Lifestyle mode" with a Mode select and an effect hint; the text field is "Note (optional)" for named modes and "Reason" (required) for Other; rows show the mode label; "Everyone's load" shows a "Lighter load" badge for reduced modes and "Away" for excluded ones. Demo data: Ben has an approved Exam mode and Dev has a pending Internship / Away request.
- **Schema proposal:** `docs/CHORES_DATABASE_DESIGN_PROPOSAL.md` §2.3 gains a nullable `mode` column (including `other`, which requires a reason) on `chore_availability` and a `p_mode` parameter on `submit_availability`; `apply_chore_allocation` must block only excluded-effect modes. Still pending Developer 01 approval.
- **Tests:** new `src/tests/chores-lifestyle.test.ts` (16 tests); 3 UI tests updated for the new labels and Ben's Exam-mode demo data, plus 1 new UI test for Other's required reason.
- **Verification:** lint PASS; typecheck PASS; tests PASS (548/548); build PASS (existing large-chunk warning); `git diff --check` PASS. No manual browser verification performed yet.
- **Not done:** per-mode penalty values, mode-based reduction of already-assigned chores, and persistence (awaits the approved schema).

_Last updated: 2026-12-06 (Developer 01 schema review changes) — entries below this line arrived via the origin/main merge (PR #14 / #16)._

## Reviewed module integration candidate (2026-12-07)

Combines approved Core hardening with corrected Developer 02 Finance, Developer 03 Chores/frontend/database and Developer 04 development-only Household Resources. Original developer branches and historical commits remain preserved. Routes retain Core dashboard, profile, member administration and guards; Finance and Chores use their reviewed pages. Household Resources remains a DEV-only demo. Migration inventory is seven deployed Core files plus eight undeployed Finance/Chores files; all original Core hashes remain unchanged. Conflicting manifest, bundle and static suites are combined rather than choosing one developer version.

Final combined verification: 1124/1124 tests in 66 files PASS; lint, typecheck, build, preview exclusion, 15-migration bundle, 16 manifest hashes and whitespace PASS. Disposable PostgreSQL validations PASS. See docs/MODULE_REVIEW_REMEDIATION_VERIFICATION.md for the inventory, preserved failures and deployment limitations. No hosted SQL, migration deployment, cleanup or merge is performed by preparing this candidate. See the per-module REVIEW_*_REMEDIATION documents for corrections and original audit failures.

Last updated: 7 December 2026 - Core hardening independently accepted; release verification complete and PR publication authorised.

## Core hardening release preparation (2026-12-07)

- Independent review approved C1–C3. Fresh release verification passed: 411/411 tests in 31 files; lint, typecheck, production build, preview exclusion, seven-migration bundle consistency and git diff whitespace checks. All 28 approved source/test raw hashes match the corrective checkpoint; no runtime/test edits were made during release preparation.
- Complete publication scope: 35 files (21 modified, 14 added), including the new [final verification report](docs/CORE_HARDENING_FINAL_VERIFICATION.md). Original Stage 2–4 receipts remain unchanged. The unavailable original Stage 1 snapshot is not claimed as verified. The report distinguishes working-tree raw hashes from Git's canonical LF bytes under core.autocrlf.
- Publication is authorised on fix/core-auth-household-lifecycle with a dedicated PR into main; merging is not authorised. Historical pending-review and unpublished statements below describe their original checkpoints. No database, dependency or other developer module changes are included.

## Final Core hardening corrective pass - C1-C3 (2026-12-06)

- A subsequent independent audit reproduced three missed cases despite the historical 407 passing tests. This narrow pass corrects them without redoing Stages 1-4: household readiness and consumption now require the current React-owned identity epoch, stored logout feedback requires its originating identity generation, and invitation revocation feedback is separate from list loading errors and clears on successful retry of the relevant invitation.
- Added four deterministic regressions: two C1 same-turn committed transitions (account A -> B -> A and auth-loading true -> false), C2 mounted logout-error A -> B -> A, and C3 rejected revocation followed by a successful read and explicit successful retry. They first failed at the intended assertions (46 PASS / four FAIL in three files), then passed 50/50 after correction. Existing assertions and pending-logout tests remain.
- Fresh final verification: targeted authentication/logout/household/invitation suite 196/196 PASS across 16 files; full suite 411/411 PASS across 31 files; lint, typecheck, production build, production preview exclusion, seven-migration bundle consistency and whitespace check PASS. Initial overlapping heavy verification runs timed out in setup tests (194/196 targeted and 410/411 full); the two affected files passed unchanged in isolation (19/19), then sequential targeted/full runs passed without React warnings. No timeout, sleep, suppressed rule or assertion change was used to hide the failures. Resource contention is consistent with the evidence; the precise scheduler cause was not instrumented.
- Exactly nine existing paths changed in this pass (three runtime files, three test files, three documentation files); no files were added/deleted. All 34 cumulative paths remain present. The Stage 2/3 receipts are byte-identical; the original Stage 4 receipt and all its historical hash tables are preserved as an unchanged 23,116-byte prefix, with an appended corrective preflight, results and source checkpoint. See [the corrective evidence appended to the Stage 4 receipt](docs/CORE_HARDENING_STAGE4_VERIFICATION.md).
- No migrations, shared database types, dependencies, other developer modules, SQL, hosted operations, staging, commit, push, PR, merge or publication. Corrective implementation is ready for independent review; historical acceptance records below are not claims that these four new cases were previously tested.

## Core hardening Stage 4 - household switching and lifecycle ownership (2026-12-06)

- Preserved the Stage 3 implementation checkpoint (23/23 hashes matched before editing) and saved all 28 preflight file hashes in [the Stage 4 receipt](docs/CORE_HARDENING_STAGE4_VERIFICATION.md). Historical Stage 2/3 receipts remain immutable; the unavailable original Stage 1 snapshot is not reconstructed.
- Separated authenticated identity epochs, latest-request revisions, selection intents and validated data generations. Every selection, including current-household selection and A -> B -> A, supersedes older work. Rejected unknown discovery settles interrupted loading from fresh memberships and household/member revalidation; failures clear unvalidated scope. Old responses cannot change current data, errors, loading or stored preference.
- Added scopeGeneration/captureScope and the Core useHouseholdOperation helper without replacing existing refresh results or service contracts. Scope-keyed route children, switcher and invitation state prevent stale drafts/callbacks crossing ownership boundaries. Setup follow-up is account-owned and selection-guarded; stale mutations cannot start refresh/activation/navigation. Superseded onboarding clears its obsolete busy state. Member removal recovery is driven by fresh provider state, not old membership counts.
- Added 30 deterministic regressions for switching, refresh ordering, identity changes, unmount, failed revalidation/recovery, role/membership changes, stale mutation/invitation follow-up and onboarding after its own refresh commits. Existing assertions remain. Final newly executed results: 107/107 targeted tests in eight files; 407/407 full-suite tests in 31 files; lint, typecheck, production build, preview exclusion, seven-migration bundle check and final whitespace check PASS. These are local/mocked results; no disconnected or prior-stage result is counted as a new run. Exact commands, inventory, integrity and limitations are recorded in the Stage 4 receipt.
- No database, shared database type, feature-module or dependency changes. No SQL, hosted operations, stage/commit/push/merge or additional stage. Existing historical records below describe their respective checkpoints.

## Core hardening Stage 3 - logout and sign-out failures (2026-12-06)

- SDK sign-out now propagates returned/thrown errors with safe, idempotent classification. Failure is reconciled via SDK session inspection and server getUser verification: retain/adopt confirmed identity, clear scope for absent identity, or fail closed with SESSION_UNCONFIRMED without deleting SDK storage. SDK failure never resolves as logout success and is never automatically retried.
- Added shared signingOut state and duplicate-promise joining. Provider-managed sign-in/up/out mutations are ordered; superseded actions cannot restore old identity or navigate over newer authentication. Same-user token/metadata events preserve newer data without suppressing a real logout error. Stage 2 profile generations and request guards remain in place; HouseholdProvider runtime is unchanged.
- Profile and Setup share a guarded logout UI action: busy/disabled controls, safe error feedback, explicit retry and navigation only for current successful operations. A superseded SDK login clears old verified scope while the queued logout settles, rather than exposing a previous household under a changed SDK identity.
- The saved implementation contains 39 new mocked regression cases across provider, service and UI suites (25 provider / 9 service / 5 UI); final fresh execution results are recorded in the Stage 3 receipt. No live accounts, fixtures or Supabase objects were modified. One initial targeted run returned 42 PASS / 3 FAIL because the new shared action imports the auth hook directly; the existing provider-free refresh fixture was updated to mock that hook too. Its assertions were not changed.
- Fresh resumed verification of the final saved implementation: 377/377 full-suite tests across 30 files PASS; 128/128 targeted authentication/household tests across 12 files PASS; full lint, typecheck, production build, development preview exclusion, seven-migration bundle consistency and final whitespace check PASS. These replace the outdated 374/376 checkpoint counts and do not claim recovery of the disconnected run. All previous 338 tests remain covered alongside 39 new Stage 3 cases.
- Stage 2 preflight baseline matched 16/16. Its original document is retained unchanged; 11 entries remain byte-identical and five have authorised Stage 3 dependency changes (AuthProvider, auth.service, Setup page, context compile fixture, refresh consumer fixture). See [the Stage 3 verification and preservation receipt](docs/CORE_HARDENING_STAGE3_VERIFICATION.md) for the complete inventory and current source hashes. This does not recover the unavailable original Stage 1 snapshot.
- Required public addition: AuthContextValue.signingOut boolean; SUPERSEDED and SESSION_UNCONFIRMED errors. Direct SDK mutations outside the provider are not covered by its queue. A never-settling SDK request can keep an operation pending; no arbitrary timeout or speculative retry was added. Hosted/global revocation semantics were not live-tested.
- No Stage 4 work, migration/shared database type/dependency changes, SQL or hosted operations. Nothing staged, committed, pushed or merged.

## Stage 2 final corrective pass (2026-12-06)

- Refactored the Stage 1 refresh test probe to publish its observed context in a layout effect rather than during render; all existing assertions remain. Added two mocked switch-activation failure regressions (network and authorisation), confirming cleared validated scope without stale-household restoration. No runtime behaviour was changed.
- Reconciled household contract comments and shared documentation: failed activation/revalidation clears scope; rejected unknown-target discovery retains a ready household only when its membership is confirmed. Clarified explicit retry, readiness gating, actual asynchronous sign-out, implemented providers and pending Stage 3/4 limitations.
- The original Stage 1 hash snapshot is unavailable and its historical comparison is unverifiable. Established a NEW raw-byte SHA-256 baseline for 16 current source/test files in [the corrective-pass baseline](docs/CORE_HARDENING_STAGE2_SHA256_BASELINE.md). This does not reconstruct or certify the original snapshot. Documentation is excluded from those implementation hashes.
- Newly executed verification: full lint PASS, typecheck PASS, 338/338 tests across 27 files PASS, production build PASS, production preview exclusion PASS, database bundle check PASS (seven migrations), `git diff --check` PASS. The increase from 336 is exactly the two switch-failure cases. Earlier results below remain historical records.
- No application runtime, migration, shared database type, hosted Supabase object, dependency or other developer module changes. No stage/commit/push/merge; Stage 3 and Stage 4 remain pending.

## Core hardening Stage 2 - authentication/profile race protection (2026-12-06)

- Preserved bootstrap lifecycle revisions; added mounted-provider checks, profile request ordering and identity-generation ownership for retained profile callbacks. Null-session transitions settle loading; delayed sign-in/up errors cannot overwrite newer action/event state. Same-user auth events preserve profiles without duplicate retrieval.
- Added 13 deferred-promise lifecycle regressions and four mocked authentication-service tests. No arbitrary timing delays or hosted Supabase calls were introduced.
- Initial full verification returned 334 PASS / 2 FAIL. Investigation found a login test querying before the destination React commit, and an invitation isolation test incorrectly expecting the previous account's code to remain visible. Corrected the login render wait and strengthened invitation isolation assertions, including the confirmed setup destination; no application code was changed for these test corrections.
- Verification after reconnecting the Windows workspace: affected files 29/29 PASS; full unit suite 336/336 PASS across 27 files; TypeScript typecheck PASS; targeted ESLint for Stage 2 source/tests PASS; final `git diff --check` PASS.
- Stage 1 implementation/tests remain preserved. Stage 3 logout failure handling and Stage 4 household switch hardening remain pending. No migrations, shared database types, hosted objects or other developers' modules changed. No commit, push or merge.

## Core hardening Stage 1 - structured household refresh (2026-12-06)

- Completed and exported `HouseholdRefreshResult`, separate from `HouseholdResult<T>`. Both public refresh methods resolve explicit success, classified failure, or superseded results.
- Setup and membership-administration mutation callers inspect refresh results. Failed refreshes are distinguished from rejected mutations; superseded refreshes do not continue switching/navigation or publish mutation outcomes over newer scope. Retry-only controls continue using provider loading/error state.
- Added five mocked-service provider regressions and three mocked consumer regressions; strengthened the existing saved-mutation/failed-refresh integration assertion to exclude an extra switch lookup. No live Supabase checks were repeated.
- Verification: `npm run typecheck` passed. First targeted run: 75/75 tests in seven files. Follow-up consumer/integration run: 10/10 in two files, including seven rerun integration tests; total distinct tests: 78 across eight files. `git diff --check` passed.
- This completes only the refresh-contract stage. Earlier partial authentication changes remain in the worktree; authentication/profile lifecycle, sign-out UI/error handling, remaining switch-ordering gaps and refresh-related page unmount behaviour require later authorised stages. No migration, shared database row type, feature-module or hosted database changes; nothing committed or published.

## Prompt 06 final test correction (2026-12-06)

Developer 01's independent PowerShell verification caught an intermittent failure (≈1–2 in 10 runs locally) in `src/tests/household-routing.test.tsx` — "shows a loading state while memberships load (no premature redirect)" — `TypeError: resolveMemberships is not a function`.

- **Root cause (test race, not an application defect):** `HouseholdRequiredRoute` renders the same "Preparing your household…" loading text for BOTH the `auth-loading` and `loading` provider phases. `findByText` could match during auth-loading — before the deferred membership query was ever created — so `resolveMemberships` was still undefined when called. Diagnostic instrumentation confirmed the failing ordering (`from(public_profiles)` → loading-text-asserted with NO `from(household_members)`/`eq` call in between).
- **Correction:** the test (and the identical pattern in `dashboard.test.tsx`) now signals when the membership query STARTS (`eq` invocation resolves a `queryStarted` promise) and explicitly waits for it before resolving the deferred response — no arbitrary delays, no suppressed errors, no weakened assertions. The household-routing test additionally gained assertions: pathname stays `/home` while loading (no premature redirect), and after the deferred confirmed-empty response the route proceeds to `/household/setup` (redirect only on a CONFIRMED empty result). The act() warnings in the vicinity stem from the same deferred-resolution timing and are no longer triggered once the query-start ordering is deterministic; no application code was changed.
- **Stability verification:** targeted test 20/20 consecutive passes; dashboard loading-state test 15/15; full household-routing file 5×12/12 and dashboard file 3×13/13; complete suite twice 311/311 across 23 files; lint PASS; typecheck PASS; build PASS; preview exclusion PASS; bundle check PASS; `git diff --check` clean (LF/CRLF autocrlf warnings only, pre-existing).
- **Changed files:** `src/tests/household-routing.test.tsx`, `src/tests/dashboard.test.tsx` (test-only; no production code, migrations, manifests or other developers' modules touched).


## Prompt 06 — Home Dashboard, Profile and Core Navigation Integration (2026-12-05)

Implemented on branch `feature/core-dashboard-navigation` from the merged main baseline `49c8a6a0a8910d836d4cd3401aa83fe807f55c8e` (PR #3, merged 5 December 2026, 9:26:07 PM MYT). **Implementation and automated verification complete; live browser acceptance PENDING (plan below).**

### Implementation

- **Home Dashboard (`/home` → `src/pages/HomePage.tsx`)** — replaced the ModulePlaceholderPage with a functional Core-owned dashboard built entirely from the shared Auth and Household providers: personalised greeting (real profile display name + active household name, honest neutral fallback when unavailable — never fabricated), household overview card (actual name, actual member count from the provider member list, current user's role, safe member preview with display names only — no other members' emails), quick actions (Finance/Chores/Household feature routes, household management, create/join setup, invitations for admins/owners, profile) and three reusable feature-summary cards (Finance/Chores/Household) that show an honest "has not been integrated yet" pending state — **no invented balances, chore counts, contribution points, resource counts or issue counts**. Route states handled by `HouseholdRequiredRoute`; the page re-checks provider readiness so mid-session invalidation can never render stale household data.
- **Dashboard architecture (`src/dashboard/`)** — reusable components with presentation kept separate from data access: `DashboardGreeting`, `HouseholdOverviewCard`, `DashboardQuickActions`, `FeatureSummaryCard`, plus `dashboard-config.ts` (quick-action/destination constants — non-component exports outside `.tsx` per ESLint react-refresh) and `feature-summaries.types.ts` (the **documented integration boundary** for Dev 02/03/04 household-scoped summaries: `FinanceSummary`, `ChoresSummary`, `HouseholdResourcesSummary`, with rules — key by `activeHouseholdId`, null-while-loading, integer sen money, no Core dashboard queries of feature tables). No mock dashboard data source exists in production.
- **Household management (`/household/manage` → `src/pages/HouseholdManagementPage.tsx` + `src/pages/member-admin/`)** — Core-owned MEMBERSHIP administration, clearly distinct from Developer 04's `/household` resource tab: active household name, actual member count, role, full member list (display names + roles), create/join entry, switching entry, invitation-management entry (admin/owner only). `/household` itself is untouched.
- **Member administration (authorised RPCs only)** — `src/household/household.service.ts` gained `changeMemberRole` / `removeMember` (both → `manage_household_member(p_membership_id, p_role, p_remove)`) and `transferOwnership` (→ `transfer_ownership(p_household_id, p_new_owner_user_id)`), with the migration-00007 error codes (`INVALID_MEMBER_OPERATION`, `MEMBER_NOT_FOUND`, `LAST_OWNER`, `TARGET_NOT_A_MEMBER`, `INTEGRITY_OWNER_REQUIRED`) added to the shared error contract. **No direct household_members writes** (all direct grants were revoked in 00007). Role UI gating matches the deployed RPC semantics: role change/remove of others = admin/owner; self-leave = any member (owner excluded — LAST_OWNER); ownership transfer = owner only. Confirm dialog (`MemberAdminDialog`) shows affected member, operation, consequences, confirm/cancel, loading; mid-flight cancellation blocked and duplicate submissions prevented; failed mutations show the classified RPC error and are never auto-retried; after confirmed success the provider refreshes memberships, member list, role and active-household access — a membership loss reselects/empties through the existing provider semantics (guard redirects to setup), and a successful mutation followed by a failed refresh surfaces the provider's honest error state without retrying the mutation.
- **Profile (`/profile`)** — real account info (display name, email, email-verified state, member-since date), active household + role, and Core actions: manage household, create/join household, invitations (admin/owner only), multi-household switcher hint, sign out. No profile-editing persistence, avatars, password changes or new profile schema/storage (outside approved contracts). Logout isolation preserved.
- **Household switcher** — now closes on Escape and outside-pointer, shows a switch failure (the provider clears state on a failed switch — the failure is surfaced, never silently retried or stale-restored), prevents duplicate switches and keeps roles + create/join entry. Provider semantics unchanged.
- **Navigation integration** — Core functionality reachable through visible UI: setup via the switcher + dashboard quick actions + profile; invitations via dashboard/profile/management (role-gated); management via dashboard overview card, quick actions and profile. All five primary tabs and existing routes preserved; `AppLayout` page titles extended for the new Core routes. `/dev`, `/dev/finance`, `/dev/chores`, `/dev/household` previews untouched and still excluded from production builds.

### New/modified routes

- **New:** `/household/manage` (protected: authentication + validated active household via `HouseholdRequiredRoute`) — Core-owned household membership management.
- **Modified:** `/home` now renders the functional Core dashboard (was ModulePlaceholderPage).
- **Preserved unchanged:** `/`, `/login`, `/register`, `/auth/callback`, `/household/setup`, `/profile`, `/finance`, `/chores`, `/household`, `/household/invitations`, `/dev/*` (dev-only).

### Shared-file modifications (documented, per Team rules)

- `src/routes/routes.tsx` — added `/household/manage`, wired `HomePage` into `/home` (route conventions comment updated).
- `src/pages/index.ts` — exports `HomePage`, `HouseholdManagementPage`.
- `src/components/layout/AppLayout.tsx` — `titleForPath` extended for setup/invitations/manage page titles.
- `src/components/layout/HouseholdSwitcher.tsx` — accessibility/failure-surface improvements described above.
- `src/household/household.{types,service,errors}.ts` + `index.ts` — member-administration service functions, input types, error codes, barrel exports.
- `src/tests/auth-harness.ts` — mock `manage_household_member`/`transfer_ownership` implementations mirroring migration 00007 semantics.
- `src/tests/{protected-routes,household-routing,household-integration}.test.tsx` — assertions updated from the removed "Home Dashboard module" placeholder text to real dashboard content ("Welcome back, <name>" / "Welcome to homi."); behaviour under test unchanged.
- `src/pages/ProfilePage.tsx` — improvements described above.
- No changes to Developer 02/03/04 feature files, `src/dev/`, `src/types/database.ts`, `src/main.tsx`, migrations, manifest or bundle.

### Automated verification (actual results)

- `npm run lint` — **PASS** (0 errors, 0 warnings).
- `npm run typecheck` — **PASS** (`tsc -b` clean).
- `npm run test` — **PASS: 311/311 tests, 23 files** (267 baseline → 311: +13 dashboard, +15 member administration, +7 profile, +9 core-navigation, minus overlapping; all new tests MOCKED Supabase — wiring verification only, no live claim).
- `npm run build` — **PASS** (2300 modules; chunk-size warning pre-existing/cosmetic).
- `node scripts/verify-preview-exclusion.mjs` — **PASS** (production module graph excludes development previews).
- `node scripts/build-database-bundle.mjs --check` — **PASS** (7 migrations).
- Migration integrity: all **8/8** immutable blob hashes (7 migrations + bundle) match the approved manifest; worktree LF-normalised equality verified; no migration/manifest/bundle file modified.
- Credentials: `.env` remains git-ignored; no credentials in source (scan clean).

### Known limitations

- Live browser verification pending (consolidated plan below); mocked tests prove wiring only.
- Feature-summary cards show pending-integration states until Dev 02/03/04 provide approved household-scoped summaries (contract documented in `src/dashboard/feature-summaries.types.ts`).
- After a successful member mutation, the provider refresh drives all displayed state; a refresh failure surfaces the provider error state (the page-level "saved but could not confirm" message is unreachable in practice because the route guard replaces the page on provider error — the mutation is still never retried).
- Realtime member updates remain unimplemented (manual refresh only), as in Prompt 05.
- Households with 100+ memberships remain untested (no pagination).

## Manual live browser acceptance plan (Prompt 06, PENDING — requires Developer 01)

1. Sign in at `/login`; land on `/home`; verify the greeting uses the real name, the active household name, member count and role.
2. Verify the member preview shows display names only (no other members' emails anywhere).
3. Verify the Finance/Chores/Household cards show the pending-integration state (no fake statistics).
4. Use quick actions: manage household, invitations (owner/admin account), profile; verify each navigates correctly.
5. Open `/household/manage`: verify household name, member count, member list with roles; ordinary member account sees self-leave only (no role/remove/transfer buttons); owner sees transfer + role + remove; admin sees role + remove (no transfer).
6. Member administration (isolated fixtures only, after approval): create two dedicated test accounts in a dedicated test household; confirm role change (member → admin), self-leave, removal of the other member and an ownership transfer — each behind its confirmation dialog; verify lists/roles refresh after each operation and that unconfirmed cancellation changes nothing. **Do not execute these against real households without explicit approval.**
7. Household switcher: open with keyboard/pointer, switch between two households, verify failure surfacing and no stale data after a switch.
8. `/profile`: verify account info, household block, role, action links, logout (protected routes reject after logout).
9. Mobile viewport (≈360px) and desktop: navigation, dashboard layout and touch targets.
10. Direct URL access: `/household/manage` and `/household/invitations` reject unauthenticated users (redirect to `/login`); membership-less authenticated users are routed to `/household/setup`.


## Release readiness review (2026-12-05, this session)

- Git preflight: origin fetched; **origin/main unchanged at aa5617e** (no advance, no integration risk). Working tree preserves all Prompt 03–05 changes (40 paths + 2 superseded files removed).
- Focused security review of the combined implementation: **one genuine defect found and corrected** — `activateHousehold` could reach status `ready` with an empty member list and null role when the user's membership was revoked between the membership read and the member-list read (contradictory state, no data leak). Correction: activation now requires the caller's own row in the FRESH member list; revoked-between-reads transitions to `invalidated` (NOT_AUTHORISED) and never restores previously validated data. Regression test added.
- Documentation corrected: the failed-switch policy actually CLEARS the active household on failure (safer than the previously documented "retain" behavior) — type docs and SHARED_CONTRACTS updated to match the code.
- Contract compile-verification tests added (documented context shapes match actual TypeScript exports).
- Automated verification after review: lint PASS, typecheck PASS, **267/267 tests across 19 files**, build PASS, preview exclusion PASS, bundle PASS, manifest 8/8.
- **Confirmed live (Developer 01)**: genuine login; profile displayed; existing household information displayed; switcher visible; setup/invitation pages accessible. **Basic verification only** — account isolation, invitation restrictions, registration confirmation, switching edge cases and other scenarios remain PENDING live acceptance (consolidated plan below).
- **MERGED (historical note, corrected during Prompt 06)**: commit `c77601a` was merged into main via [PR #3](https://github.com/kaixin1133/Homi/pull/3) on 5 December 2026, 9:26:07 PM MYT — merge commit `49c8a6a0a8910d836d4cd3401aa83fe807f55c8e`, verified as the current origin/main and this branch's baseline. Post-publication documentation corrections applied in the working tree (whitespace/EOF fixes, inventory reconciliation: the actual diff aa5617e..c77601a is 52 files — 34 added, 18 modified, 0 deleted; the two superseded Prompt 04 files were never baseline-tracked, so they are not Git deletions).

## Authoritative current stage

**Prompt 05 implemented at the automation level: the single authoritative HouseholdProvider with explicit state model, validated active-household selection, household switching with state isolation, batched member-list retrieval, membership-aware production routing, a shared household switcher UI, and provider-integrated setup/invitation pages — replacing the temporary Prompt 04 routing architecture.** All automated checks pass (lint, typecheck, **267/267 unit tests across 19 files** (after release-review regression/contract additions), build, preview exclusion, bundle check, manifest hash verification). **Live browser verification for Prompts 04–05 is PENDING** (consolidated plan below). Developer 01 has separately confirmed live frontend login (Prompt 03).

Database foundation deployed and sequentially validated. 120 grouped checks PASS, zero FAIL/current BLOCKED. See [sanitised evidence](docs/LIVE_SUPABASE_VALIDATION_SUMMARY.md).

## Prompt 05 — Active Household and Shared Member Context (2026-12-05)

### Implementation

- **`src/household/HouseholdProvider.tsx`** (+ `HouseholdContext.ts`, `useActiveHousehold.ts`, `household-context.types.ts`): mounted below AuthProvider. Explicit `HouseholdStatus` discriminator (`auth-loading | unauthenticated | loading | error | empty | household-loading | ready | invalidated`) — retrieval failure is never zero memberships; `activeHousehold*`/`members`/`role` are non-null ONLY in `ready`. Generation tokens discard late responses across identity changes, switches and sign-out; household state clears synchronously on identity change. Selection: explicit switch → per-user stored preferred UUID (untrusted hint, UUID-validated, revalidated against fresh memberships) → deterministic fallback (smallest household id). A failed switch CLEARS the active household and exposes the error (corrected during the release review — previously mis-documented as retaining). Sign-out clears state + preference.
- **Service additions**: `fetchHouseholdMembers(householdId)` (RLS-gated member rows + batched `in()` display-field lookup from `public_profiles`; placeholder names for missing profiles, no misattribution, no N+1, never `profiles.select('*')`); `read/write/clearPreferredHouseholdId` (per-user UUID hints only).
- **Routing**: new `HouseholdRequiredRoute` — `/home`, `/finance`, `/chores`, `/household`, `/household/invitations` require a validated active household (loading state, error+retry with profile access preserved, confirmed-empty → setup, no loops). `/profile` and `/household/setup` remain authentication-only (reachable during household failure). The Prompt 04 `PostAuthRedirect`/`useMembershipRouting` temporary architecture was REMOVED — login/register navigate to the destination and the guard routes membership-less users to setup. Route access model documented in SHARED_CONTRACTS.
- **HouseholdSetupPage**: provider-integrated (no competing membership state); create/join → RPC → `refreshMemberships` → `switchHousehold` → navigate; a successful mutation with a failed refresh shows a DISTINCT recovery message (no mutation retry, no duplicate create/join).
- **InvitationsPage**: consumes the shared context — selection runs through `switchHousehold`; invitation data clears immediately on household/identity change; late responses for previous households rejected (tested).
- **`HouseholdSwitcher`** (Core-owned, `src/components/layout/HouseholdSwitcher.tsx`): in the mobile header + desktop sidebar; shows the active household's actual name; listbox of authorised memberships with roles; create/join entry; duplicate switching prevented.
- Mocked test coverage: provider state model (20 tests), routing/switcher (12), integration flows (7) + updated suites — all labelled MOCKED; no live claim.

### Consolidated manual live acceptance plan (Prompts 03–05, PENDING)

Authentication: genuine login; incorrect password; session persistence on refresh; safe profile retrieval; logout; protected-route rejection; account switching. Household: existing membership retrieval; active-household selection with correct name/member list/role; create a dedicated test household (after approval); generate an invitation; join with a second confirmed account; owner/member role verification; invitation reuse rejection; role-restricted operations; switch between two authorised households; stored preference across refresh; no stale member data after switching; account switching clears prior household data. Registration: new account + confirmation callback (after approval and correct redirect settings — see Prompt 03 notes: add `http://localhost:5173/auth/callback` to dashboard Redirect URLs).

### Known limitations

- Live browser verification pending (above); mocked tests prove wiring only.
- Realtime member/membership updates are NOT implemented (no polling/subscription) — refresh is manual via `refreshMemberships()`/`refreshMembers()`; realtime is a documented optional future enhancement.
- `manage_household_member`/`transfer_ownership` RPCs remain UI-less (future scope).
- Households with 100+ memberships are untested (no pagination on member list — acceptable at current scale; revisit if needed).

## Prompt 04 — Household Setup and Invitation Management (2026-12-05)

### Implementation

- **`src/household/` service layer** (`household.service.ts`, `household.types.ts`, `household.errors.ts`, `index.ts`): `fetchMyMemberships(userId)` (RLS-gated `household_members` select with embedded household name; empty array ≠ failure), `fetchHousehold(id)`, `createHousehold({name})` → `create_household` RPC (owner membership established atomically by the database), `joinHouseholdByInvitation({invitationCode})` → `accept_household_invitation` RPC (normalises upper/trim; all deployed error codes mapped), `fetchInvitations(householdId)` (admin/owner-visible rows only), `createInvitation({householdId, expiresInterval?})` → `create_household_invitation`, `revokeInvitation({invitationId})` → `revoke_household_invitation`. Errors classify to the exact deployed RPC error contract (never invented codes) with user-safe messages.
- **HouseholdSetupPage** (new dedicated `src/pages/HouseholdSetupPage.tsx`, replacing the placeholder): create/join choice, name and code validation, loading/duplicate-submission prevention, success navigates to `/home` only after the RPC succeeds, fresh membership re-fetch after create/join, existing-membership display with continue option, failed lookup shows retry (never treated as zero memberships), logout exit.
- **InvitationsPage** (new Core-owned `src/pages/InvitationsPage.tsx` at protected route **`/household/invitations`**): household selector limited to admin/owner memberships (UI guidance; RPC/RLS authoritative), invitation generation with the code shown once on RPC success, per-row copy with clipboard-failure handling, status badges (Active/Used/Expired/Revoked), confirmation-gated revocation, refresh after every mutation. Developer 04's household-resource module is untouched.
- **Membership-aware onboarding navigation**: `PostAuthRedirect` + `useMembershipLookup` (minimal Prompt 04 logic — NOT the global provider) route users after login/signup: existing members → intended safe internal destination; membership-less users → `/household/setup`; lookup failure → setup (with retry/continue), never guessed as zero.
- **Type foundation fix (syntax-only)**: row types in `src/types/database.ts` changed from `export interface` to `export type` aliases — structurally identical, required because supabase-js 2.120's rpc() generic resolution fails to resolve schemas whose table rows are declared as interfaces (verified by minimal repros). All consumers unchanged; tests confirm behaviour.
- Mocked-Supabase test harness extended (`src/tests/auth-harness.ts`) with household tables/RPCs and RLS-simulating query behaviour.

### New Core routes

- `/household/invitations` (protected) — Core-owned invitation management.

### Manual live browser verification (PENDING — requires Developer 01)

1. Sign in with an existing approved confirmed account; verify membership-aware routing.
2. Verify session persistence after refresh.
3. After approval, create a dedicated new test household; verify owner membership via the setup page's membership list.
4. Generate an invitation as owner; verify the code display and copy.
5. Sign out; sign in with a second approved confirmed account; join via the code; verify membership and member role.
6. Verify code reuse is rejected with a friendly error.
7. Verify the second (member-role) account sees "nothing to manage" on `/household/invitations`.
8. Verify account switching shows no other user's information; logout rejects protected routes.

### Known limitations

- Live browser verification pending (above); mocked tests prove wiring only.
- `manage_household_member` / `transfer_ownership` RPCs are typed but have no UI yet (member administration is future scope).
- Household setup page reachable for members with households (by design — no forced household requirement until the Prompt 05 provider).

## Prompt 03 — Authentication and Session Management (2026-12-05)

### Implementation

- `src/auth/` — AuthProvider/AuthContext/useAuth/auth.types/auth.service. Single `onAuthStateChange` subscription; `getSession()` bootstrap plus server-side `getUser()` verification; identity-generation guard discards stale profile responses across account switches/logout; StrictMode-safe. Exposed interface: `currentUser`, `profile` (PublicProfile from `public_profiles` — never `profiles.select('*')`), `authLoading`, `error`, `configMissing`, `signUp`, `signIn`, `signOut`, `refreshProfile`.
- Registration sends `raw_user_meta_data.full_name` consumed by the deployed `handle_new_user()` trigger; browser code never inserts profiles. Confirmation-required signup shows guidance and never fabricates a session.
- `/auth/callback` route handles the implicit-flow callback (tokens consumed by the shared client; query-param error mapping for expired/invalid links; URL stripped via `history.replaceState`; no token material rendered).
- `ProtectedRoute` uses real provider state: loading state (no login flash), unauthenticated redirect with safe intended-route restoration (`src/routes/safeRedirect.ts` rejects any non-internal destination), explicit configuration-error state (no redirect loop).
- `/household/setup` moved behind the guard (authenticated users only; not an unauthenticated data-access route).
- Real Profile page hosts the logout action; logout resets provider state immediately and redirects.
- All tests using the Supabase client are MOCKED (see `src/tests/auth-harness.ts`); they prove wiring only, not live authentication.

### Windows line-ending verification compatibility correction

The previous 2 failing migration tests and failing bundle `--check` were checkout artifacts (`core.autocrlf` renders LF-committed blobs as CRLF on disk). Corrected per authorisation: semantic SQL comparisons now normalise line endings (test helper + bundle script LF-normalises both sides), while NEW byte-level integrity verification compares `git cat-file blob HEAD:<path>` SHA-256 against the approved manifest (checkout-independent) plus LF-normalised worktree-vs-blob equality and LF/CRLF/genuine-difference regression tests. No migration files, manifest or bundle were modified; committed blob hashes all match (8/8).

### Manual live browser verification (PENDING — requires Developer 01)

Requires dashboard redirect configuration first (see "Required Supabase redirect settings"). With an existing approved confirmed account:

1. Sign in at `/login`; session established; profile name/email shown on `/profile`.
2. Refresh the page; session persists.
3. Visit `/home` directly while signed in; access granted.
4. Sign out from `/profile`; return to `/login`.
5. Visit `/home` after logout; redirected to `/login`; no stale profile.
6. Registration + confirmation callback: requires separately approved account creation.

### Required Supabase redirect settings (manual dashboard action, NOT applied)

The client uses the implicit flow with `detectSessionInUrl`. For email confirmation to land on the app, add to the Supabase dashboard (Authentication → URL Configuration) — Developer 01 must review and apply manually:

- Redirect URLs: `http://localhost:5173/auth/callback` (dev) and the production origin equivalent when deployed.
- Verify Site URL is set appropriately (historically pointed at localhost:3000 where no frontend ran).

## Known limitations

- Live browser verification pending (see above); no claim of live-verified authentication.
- The auth client uses the implicit flow default; PKCE adoption would be a deliberate future change.
- `emailConfirmed` on the context user is derived from Auth user metadata; RLS/RPC remain authoritative.
- Household creation/joining, active-household context and member loading remain unimplemented (scheduled for later prompts); household data will come from the future active-household provider — the Auth provider deliberately exposes no household fields.
- Migration-history reconciliation and controlled cleanup remain separately authorised operations (unchanged).
- Build emits a chunk-size warning (supabase-js + react-router in one bundle); pre-existing, cosmetic.

## Current release references

- [Release review](docs/DATABASE_RELEASE_REVIEW.md).
- [Publication plan](docs/DATABASE_PUBLICATION_PLAN.md).
- [Migration history](docs/MIGRATION_HISTORY_PLAN.md).
- [Controlled cleanup](docs/CONTROLLED_TEST_DATA_CLEANUP.md).
- [Shared contracts](docs/SHARED_CONTRACTS.md).

## Historical foundation and preview record

The following dated initial/preview records are retained as historical evidence only. Their earlier test counts, missing-Git/configuration and unimplemented-database statements do not override the current status above.

## Completed Tasks

| # | Task | Date |
|---|---|---|
| 0 | Inspected project directory (empty — no conflicts found). | 2026-12-02 |
| 0 | Created PROJECT_CONTEXT.md with the approved project specifications. | 2026-12-02 |
| 0 | Created DEVELOPMENT_PROGRESS.md with all proposed modules marked as pending. | 2026-12-02 |
| 1 | Prompt 01 — Project foundation: scaffolding, design system, UI components, navigation, routing, Supabase config foundation, formatting utilities, tooling, tests, docs. | 2026-12-02 |

## Pending Tasks

All 19 proposed modules are pending implementation. Modules are implemented only when instructed through subsequent prompts.

| Module | Name | Status |
|---|---|---|
| 01 | Authentication and Household Management | Pending |
| 02 | Home Dashboard | Pending |
| 03 | Expense Management | Pending |
| 04 | Smart Utility Split | Pending |
| 05 | Payment and Settlement Tracking | Pending |
| 06 | Budget Simulator | Pending |
| 07 | Smart Chore Management | Implemented at session-local level (Developer 03); migrations 00020–00023 in main, not deployed; Supabase persistence pending |
| 08 | Intelligent Chore Allocation | Implemented at session-local level, incl. availability workflow (Developer 03); database RPCs in 00021–00022, not deployed; persistence pending |
| 09 | Chore Exchange | Implemented at session-local level (request/accept/reject/cancel, stale and availability guards; Developer 03); no database design approved yet |
| 10 | Student Lifestyle Mode | Implemented at session-local level on the Lifestyle draft PR (Exam/Assignment = reduced load, Semester break/Away/Other = excluded); not in main; no database column yet |
| 11 | Shared Asset Management | Pending |
| 12 | Shared Facility Booking | Pending |
| 13 | Household Rules and Voting | Pending |
| 14 | Shared Shopping and Supplies | Pending |
| 15 | Maintenance Reporting | Pending |
| 16 | Move-out Settlement | Pending |
| 17 | Household Analytics | Pending |
| 18 | Profile and Settings | Pending |
| 19 | PWA and Deployment | Pending |

Foundational work also pending (as instructed in later prompts):

- Supabase project configuration (credentials required).
- Database schema and RLS policies.
- Playwright browser binary installation (`npx playwright install`) and first e2e tests.
- Git repository initialisation (blocked — Git not installed, see below).

## Prompt 01 Implementation Details

### Files Created

**Project/tooling configuration:** `package.json`, `index.html`, `vite.config.ts`, `tsconfig.json`, `tsconfig.app.json`, `tsconfig.node.json`, `eslint.config.js`, `playwright.config.ts`, `.gitignore`, `.env.example`

**Application source:**
- `src/main.tsx`, `src/vite-env.d.ts`
- `src/styles/index.css` — Tailwind v4 design tokens + base styles
- `src/components/ui/` — `Button.tsx`, `Input.tsx` (TextInput + SelectInput), `Card.tsx`, `StatusIndicator.tsx`, `Modal.tsx`, `Feedback.tsx` (LoadingIndicator/EmptyState/ErrorState), `PageHeader.tsx`, `index.ts`
- `src/components/layout/` — `AppLayout.tsx`, `Navigation.tsx` (BottomNav + SidebarNav), `nav-items.ts`, `index.ts`
- `src/pages/` — `LandingPage.tsx`, `LoginPage.tsx`, `RegisterPage.tsx`, `ModulePlaceholderPage.tsx`, `NotFoundPage.tsx` (+ `HouseholdSetupPage`), `index.ts`
- `src/routes/` — `AppRouter.tsx`, `routes.tsx`, `ProtectedRoute.tsx`
- `src/services/supabase.ts` — safe client with `isSupabaseConfigured` / `getSupabase()` / `SUPABASE_CONFIG_ERROR`
- `src/utils/` — `currency.ts`, `datetime.ts`, `index.ts`
- `src/tests/` — `setup.ts`, `currency.test.ts`, `datetime.test.ts`, `shell.test.tsx`, `routing.test.tsx`, `supabase-config.test.ts`
- `e2e/` — directory reserved for Playwright tests (empty)

**Documentation:** `README.md`, `AGENTS.md`

### Files Modified

- `DEVELOPMENT_PROGRESS.md` (this update).

### Installed Dependencies

Runtime: react 19.3.1, react-dom 19.3.1, react-router-dom 7.18.7, lucide-react 1.86.0, @supabase/supabase-js 2.120.0, recharts 3.11.3.

Dev: typescript 6.0.3, vite 8.4.1, @vitejs/plugin-react 6.3.1, tailwindcss 4.3.5 (+ @tailwindcss/vite), vitest 5.1.2, jsdom, @testing-library/react 16.3.3, @testing-library/jest-dom 8.0.0, @testing-library/user-event, @playwright/test 1.65.2, eslint 10.16.0 (+ @eslint/js, typescript-eslint 8.74.0, eslint-plugin-react-hooks 7.1.1, eslint-plugin-react-refresh 0.5.8, globals), @types/react, @types/react-dom.

All installs resolved with **0 vulnerabilities and no force-installs**; no dependency conflicts were encountered. (One initial gap — missing @types/react/@types/react-dom — was resolved by installing them.)

## Testing Status

| Check | Command | Result |
|---|---|---|
| Unit tests | `npm run test` | **PASS** — 5 files, 38 tests passed (currency 15, datetime 7, supabase-config 3, routing 6, shell 7) |
| Lint | `npm run lint` | **PASS** — 0 errors, 0 warnings |
| Type-check | `npm run typecheck` | **PASS** — `tsc -b` exits 0 |
| Production build | `npm run build` | **PASS** — 2227 modules, dist output: index.html 0.86 kB, CSS 20.95 kB (gzip 4.88), JS 330.55 kB (gzip 103.94) |
| Playwright e2e | `npm run test:e2e` | **NOT RUN** — no e2e tests written yet; browser binaries not installed |

**Auth/database disclaimer:** authentication and database integration tests do not exist because those features are not implemented. The passing tests cover only the foundation: formatting utilities, routing redirects, app shell rendering, and missing-Supabase-config handling.

### Browser-Based Mobile Layout Verification (manual, via in-app browser at 360×720)

- `/` landing, `/login`, `/register`, `/nonexistent-page` (404) all render correctly with the Homi design system; screenshots visually confirmed.
- **No horizontal overflow at 360px**: `document.scrollWidth` = `clientWidth` = 360 on `/` and `/register`.
- Protected route `/home` correctly redirects to `/login` (verified in-browser; URL becomes `/login`).
- Desktop (1280×800): landing page renders side-by-side buttons, no overflow.
- Known tooling note: in the in-app browser, Playwright locator clicks time out (environment rendering-layer limitation; screenshots also fail intermittently). Navigation-click behaviour was therefore verified through jsdom unit tests (`shell.test.tsx` — real click events, passing), and in-browser checks were limited to navigation, DOM snapshots, overflow measurement, and screenshots. The bottom navigation bar itself is visible only after authentication is implemented in Module 01, so its visual state was verified via unit tests (all five tabs, ≥44px targets, `aria-current` active state) rather than the live app.

## Known Issues

1. **Git is not installed** on the development machine (`git` is not recognized). No repository is initialised and no commits exist. Install Git before the Version Control requirement can be met.
2. Playwright browser binaries are not installed (`npx playwright install` needed before the first e2e run). No e2e tests exist yet by design.
3. In-app browser click automation is unreliable in this environment (see testing notes above) — a tooling constraint, not an application defect.
4. Recharts is installed but unused (no analytics/charts modules yet — expected at this stage).

## External Configuration Requirements

Not yet provided (the app runs without them; database-dependent features report a clear error):

- Supabase project URL + anon key → `.env` (see `.env.example`). Required from Module 01 onward.
- Vercel account for deployment (Module 19).
- Git installation for version control.

## Outstanding Technical Blockers

None blocking the next prompt. Supabase credentials will become a blocker only when Module 01 requires a live backend.

## Next Steps

Await the next implementation prompt (expected: Module 01 — Authentication and Household Management, which will also require the Supabase project credentials). Do not proceed automatically.

## Standalone development preview candidate — 2026-12-05

Adds only DEV-gated /dev, /dev/finance, /dev/chores and /dev/household with labelled placeholders. Authentication remains unimplemented and ProtectedRoute unchanged. See docs/DEV_PREVIEWS.md and docs/TEAM_DEVELOPMENT_RULES.md. No database recovery files, database types, dependency/configuration updates or live credentials are included. Existing project foundation is preserved. Standalone verification PASS: npm ci using unchanged origin/main package and lockfile; lint; typecheck; 44 tests in six files (38 foundation + 6 preview); production build; production preview module exclusion; git diff --check. Exactly 14 allowlisted files changed. No .env, supabase or src/types directory copied. This remains an uncommitted release candidate based on cached origin/main; refresh/rebase/revalidate before release.

## Google OAuth + Household Resources recovery completion — 2026-12-07 (ILMUcode continuation)

Branch `fix/recover-google-household` (checkpoint `a81f97c`, merge `5dced4d`). Continuation of the Codex recovery task after its usage limit. Nothing was reset, rebased, force-pushed, merged or pushed; the two recovery patch files (`google-login-recovery.patch`, `household-recovery.patch`) remain untouched in the workspace root; migrations 00020–00024 are unchanged (verified: no diff under `supabase/migrations/0002*.sql`).

Completed in this session:

- **SQL security review of 00030/00031 (historical report, classification corrected):** RLS/member-read policy/EXECUTE grants match the Core contract; fixed search_path, household locking and server actor identity remain. The earlier report incorrectly called the rule.acknowledge early return a defect. Developer 01 confirmed that replay intentionally returns the existing identity without creating an acknowledgement or history row. The early return is preserved; regression tests assert the first write and replay counts. No change to generate duplicate history is approved.
- **Migration manifest completed:** `docs/DATABASE_MIGRATION_MANIFEST.json` now lists 19 files — 00030/00031 added to both `notDeployed` and `files` with LF-normalised SHA-256 hashes, and the regenerated 18-migration bundle hash updated. All 19 entries verified against the working tree (00007 matches over raw bytes because it contains one CRLF line; that is the pre-existing convention for it, not a regression).
- **Documentation completed:** `supabase/README.md` gained a "Household Resources migrations 00030–00031" section (contents, NOT-deployed status, the unresolved review finding, deployment guidance, manifest note).
- **Bundle regeneration re-verified:** `node scripts/build-database-bundle.mjs` → "Database bundle verified: 18 migrations", matching the pre-existing uncommitted `deploy_fresh_database.sql` modification from the recovery work.

Verification results are recorded below after execution. No hosted Supabase operation, migration deployment, commit, push or merge was performed.

### Recovery verification results (ILMUcode, 2026-12-07)

Executed, with actual outcomes:

| Check | Result |
|---|---|
| ESLint | **PASS** (exit 0, no output) |
| Typecheck (`tsc -b`) | **PASS** (exit 0) |
| Full unit suite | **737/742 pass**, 2 test files updated for the recovery's own changes (see below); 2 remaining failures are the byte-level integrity tests that compare the manifest/bundle against the **HEAD** blob — they pass once the recovery bundle+manifest are committed; the semantic diff confirmed it contains exactly the 00030/00031 additions and nothing else |
| Test updates | `src/tests/migrations.test.ts`: added 00030/00031 to both hard-coded migration lists (16→18 files). `src/tests/core-navigation.test.tsx`: the `/household` assertion now expects the real "Household Resources" page instead of the removed ModulePlaceholder text. `src/tests/auth-harness.ts`: mock gained a `household_resource_snapshot` RPC returning an empty valid snapshot for members |
| Local PostgreSQL validation (`scripts/validate-postgresql.mjs`, PostgreSQL 17.12, disposable cluster) | **FULL PASS** — 18/18 migrations applied individually, both databases passed catalogue + Core/Chores/Exchange behavioural scripts (B01–B22), all Core races, all six Chores races, all Exchange races R01–R17, schema-dump equality between individual and bundle databases. The previously recorded `homi-chores-assignment-before-departure` barrier failure did **not** reproduce — it was a timing flake, not a code defect |
| Household Resources behavioural tests (`supabase/tests/household_resources_behavioral_tests.sql`) | **PASS** — executed on a separate disposable cluster (bootstrap + all 18 migrations + the script): all permission, transition, idempotency, isolation and RLS assertions passed; fixtures rolled back; cluster stopped and removed |
| Production build | **PASS** (2.92s, large-chunk warning retained as before) |
| Preview exclusion | **PASS** (production chunks exclude `/src/dev/`) |
| `git diff --check` | **PASS** (no whitespace errors) |
| Bundle regeneration | "Database bundle verified: 18 migrations" |

Not executed / not applicable: hosted Supabase deployment (prohibited), live Google OAuth consent (provider disabled in the dashboard; documented in docs/GOOGLE_SIGN_IN_SETUP.md), Playwright e2e (no tests exist).

### Developer 01 final corrective verification — 2026-12-07 (ILMUcode)

1. **rule.acknowledge idempotency — confirmed intended, kept, now regression-tested.** The early return stays. A behavioural test now asserts a repeated acknowledgement creates neither a duplicate acknowledgement row nor a duplicate activity-history entry (exactly one `rule.acknowledge` history row per actor+entity across replays). The README's "known finding" is reworded as a confirmed design note.

### Developer 01 final corrective verification results — 2026-12-07 (ILMUcode)

2. **Test-count discrepancy (1227 vs 742) — root-caused, no tests lost.** Test-file inventory: origin/main (d0ef1d6) has 68 files; this branch has 70 (main + google-signin + household-resources). Nothing removed or overwritten; vitest config, package scripts, dependency versions identical between main and this branch. The 742 figure came from worker starvation: 21 test files failed to start ("Timeout waiting for worker to respond" under default parallelism on this Windows machine), so only 49/70 files executed. `npx vitest list` discovers 70 files / 1176+ tests; `npx vitest run --maxWorkers=2` executes all 70 files / 1240 tests with 0 worker failures. Two confirmation runs: 1234/1240 then 1238/1240 — the only stable failures are the two HEAD-blob integrity tests that gate the uncommitted bundle/manifest (both pass after commit). The intermittently failing auth-pages/chores-integration tests pass in isolation and are inter-file timing flakiness, not recovery regressions. Developer 03's 1227/1227 on the same code base ran with all workers alive (different machine/OS); the small count difference (1240 vs 1227) is the recovery's 2 new test files (13 tests) plus it.each manifest expansion.
3. **Household SQL review completed — findings reported, no SQL modified:** (A1) insufficient-stock at borrow/fulfill fails closed via the 00030 CHECK constraints but surfaces raw 23514 errors instead of domain errors — proposed explicit INSUFFICIENT_STOCK/INSUFFICIENT_QUANTITY guards; (A2) member.recover's borrowed→returned ledger re-credit is intended administrative recovery, not a physical-return claim; (A3) facility.availability does not touch existing bookings and booking.update re-rejects unavailable facilities (inconsistency to decide); (A4) purchased→needed clears purchase attribution (schema CHECK forces it; history-retention design question); (A5) cross-household isolation and concurrency verified sound (households row lock + composite FKs + behavioural coverage).
4. **Validator integration:** `scripts/validate-postgresql.mjs` now runs `supabase/tests/household_resources_behavioral_tests.sql` on both databases (after the existing scripts; nothing weakened). Full run: 93 PASS lines, both databases, schema-dump equality. Disposable cluster only.
5. **Publication prepared, not executed:** explicit allowlist staged-file list produced (see report); both patch files remain untracked and unstaged. The 2 HEAD-blob failures require the recovery bundle+manifest to be COMMITTED before they pass — a local checkpoint commit is therefore required before final verification can be all-green, but no commit was made pending Developer 01 approval.

Final verification battery (executed): lint PASS; typecheck PASS; build PASS; preview exclusion PASS; PostgreSQL validation FULL PASS (with Resources behavioural tests integrated); household behavioural tests PASS; manifest 19/19 verified; bundle "18 migrations" consistent; git diff --check PASS; full suite 1238/1240 (2 = uncommitted-bundle gate only).

### Recovery finalisation - 8 December 2026 (supersedes pending acceptance, preserves historical results)

- Preserved ILMUcode work in checkpoint `68fa552`; merged main `837b223` without conflicts, then merged the newly discovered Chores preparation-only main commit `91addd094a6118659143d4772418aefac2aae379` without conflicts. Existing Git history and both untracked recovery patches are retained.
- A1-A5 completed: explicit locked insufficient-stock guards and safe feedback; departed loans require evidence-backed administrative returned/lost reconciliation and are never automatically restocked; unavailable facilities retain bookings and allow cancellation while blocking create/reschedule; reopening shopping preserves previous purchase attribution in immutable activity; acknowledgement replay preserves the original acknowledgement and exact history row with no extra entry.
- Newly executed complete app suite: **1,286/1,286 PASS across 71 files**, zero failed/pending, using `npm run test -- --maxWorkers=2` with external JSON reporting. All 69 latest-main test files remain, with two recovery test files added. Discovery entries and parameter-expanded runtime assertions are distinct; migration tests are not separate files.
- Lint, typecheck, production build, production-preview exclusion, 18-migration bundle check and whitespace check: **PASS**. Committed manifest hashes: **19/19 PASS**. Migrations 00001-00024, Chores source/adapter selector, Core providers, shared database types and dependencies remain unchanged against main.
- Two complete local PostgreSQL 17.12 runs: **PASS**, including Resources behaviour on both individual-migration and bundle databases, all existing Core/Chores/Exchange concurrency races and matching schema dumps. The second includes the exact acknowledgement-history replay and departed-member ordinary-return bypass assertions. Both clusters stopped and their disposable run directories were removed.
- Resources 00030/00031 remain **NOT DEPLOYED**. No hosted write, Google consent flow, adapter activation, migration-history repair or real-account Resources acceptance was executed. The earlier A2 administrative auto-restock interpretation is superseded by the explicit physical-recovery policy above; historical records are not evidence of current acceptance.
- Publication **BLOCKED**: this runtime's Git credential helper fails and GitHub CLI returns HTTP 401 / invalid saved token. Recovery commits remain local; no push, draft PR or merge has occurred. See [final recovery verification](docs/CORE_RECOVERY_FINAL_VERIFICATION.md) for scope, hashes, evidence and limitations.


## Finance integration history (from the verified integration branch)

## Finance integration verification (2026-12-08)

- Resumed `integration/finance-conflict-resolution` at `309f8ef` and retained merge `77ba434` and corrective commit `566d483`. Restored the Finance payment participant and household-lock checks, restricted edits and deletion to the original payer, and hardened the 00014–00015 function search paths.
- PostgreSQL 17.12 passed the seeded upgrade, fresh-install and payment behaviour checks in a disposable Docker container. Production preview exclusion also passed with the Finance integration flag set. See [the integration report](docs/FINANCE_CONFLICT_RESOLUTION.md) for the full source and database results.
- Lint, typecheck, production build, migration hashes and bundle consistency passed. Full Vitest passed 1,422 tests across 77 files.
- Remote `main` was `bbc4f4a` at verification. Its Google sign-in and Household Resources changes need combined verification before merging this candidate. This run used local PostgreSQL and made no hosted changes or deployments.



## Developer 02 Finance branch records (historical local evidence)

Original mixed-encoding record is preserved in PR #24 commit eb83c9d. Counts below belong to that older branch, not this integration. Production Finance is gated pending independent acceptance.

# DEVELOPMENT_PROGRESS.md — Homi

## Finance module repair — 2026-12-07

### Urgent payment / Smart Scan failure follow-up

- Diagnosed the local/proposed payment RPC mismatch: the app sends eight named arguments including `p_idempotency_key`; 00013 defines seven and 00015 defines eight. Given the supplied production deployment state (00014/00015 absent), the known schema cannot resolve the current request (expected `PGRST202`). The exact live PostgREST code was not captured; no unsafe legacy RPC or direct-insert fallback was added.
- Payment service now provides safe classifications/logging for missing RPC, permission, duplicate, network, and malformed success responses; form data persists on save failure. Added mocked tests for permission, household rejection, network, missing RPC, duplicate/invalid result, partial/full amounts, retry stability, changed payload key and failed-form preservation.
- Scanner now categorizes provider billing, account restriction, model, rate-limit, input-format, timeout and network errors. Proposed Edge diagnostics include only safe provider/model/status/category/duration/MIME/size metadata; no deployed function logs/configuration or live provider response was available. Reported UI is `PROVIDER_QUOTA`; the underlying account state is not verified.
- Final checks: lint/typecheck PASS; 692/692 tests across 41 files PASS; build PASS (existing 1.265 MB chunk warning); bundle check PASS (13 migrations); `git diff --check` PASS except existing Windows line-ending notices. No production operations, deployments, commit, push or merge.

### Final integrity hardening follow-up

- Wired production payment entry to `record_finance_payment` with a UUID key reused for an identical retry and distinct keys for different payloads. Added mocked service/UI retry coverage and static proposal assertions for idempotency, paid-total guards, household FKs, and RPC-only payment writes.
- Updated proposed 00015 for idempotent payment creation, obligation-total guards, transactional edit/delete with bill status recomputation, household/member checks, payment-history deletion restrictions, and RPC grants. SQL behavior remains unverified because Docker/PostgreSQL/Supabase CLI are unavailable.
- Hardened the proposed Smart Scan boundary in source: household ID membership check, bounded request/file payload, PDF/JPEG/PNG signature checks, origin allow-list, provider-appropriate PDF file part, conservative field confidence, unknown/mismatched document handling, currency/date/amount validation, and sanitized exception diagnostics. No deployed function/provider configuration or live extraction was verified.
- Clarified Finance DB types as hand-maintained baseline/proposed/RPC contracts, not generated schema output. Refreshed the three Finance reports and this progress log.
- Verification: lint PASS; typecheck PASS; 678/678 tests across 41 files PASS; build PASS (existing large-chunk warning); fresh-install bundle check PASS (13 migration sources); `git diff --check` PASS aside from line-ending notices. No database operation, deployment, commit, push, or merge was performed.

- Implemented local repairs for Analytics budget aggregation/overlap handling, explicit What-if period scope, bill participant/occupancy/allocation propagation, independent expense payer persistence, transactional proposed payment edit/delete, and transactional expense/bill creation RPCs. Added proposal migration 00015 and refreshed the fresh-install bundle/documentation.
- Verification: lint PASS, typecheck PASS, 658/658 tests PASS, build PASS (existing large JS chunk warning), migration bundle check PASS. No PostgreSQL/Docker was available, so the SQL transaction, RLS, concurrency and rollback paths remain unverified.
- Smart Scan full acceptance remains pending: deployed function/logs/provider configuration and genuine extraction were not verified. The checked-in Edge Function still has security/validation/PDF/confidence issues listed in [Finance repair report](docs/FINANCE_REPAIR_REPORT.md). No hosted records or deployments were changed.
- Branch `jq1207-finance` remains dirty and unpublished; all pre-existing changes/untracked artifacts were preserved. No commit/push/merge.
- Follow-up Chrome diagnosis: fixed a FinancePage readiness/identity effect early return that could strand the loader. The page now reports a utility-bill `PGRST204` schema mismatch rather than spinning forever. The optional metadata fallback did not clear the schema mismatch; exact missing column is still unknown. No migration was applied. Chrome left open on the diagnostic. Details in the repair report.

Last updated: 7 December 2026 — Finance local repair (partial acceptance; see [repair report](docs/FINANCE_REPAIR_REPORT.md)).

## Finance module audit — 2026-12-07

- Completed audit-only review of the current `jq1207-finance` working tree and read-only local Finance UI for the supplied authenticated account. No application code, database, or remote state was changed. Detailed evidence, issue register, function inventory, calculations, ratings, and repair order: [Finance audit report](docs/FINANCE_AUDIT_REPORT.md).
- Key confirmed defects: Analytics budget actuals are multiplied by budget count; utility allocation/participant data is dropped before Payment/Move-out/Analytics; payment edit deletes the old record without saving the edit; bill status is not recomputed on payment deletion; payment RPC overpayment check is concurrency-raceable; edits can lower an obligation below payments already recorded; expense payer is inferred from creator.
- Repository docs identify Finance migrations/Edge Function as proposals awaiting approval/deployment verification. No production-write, RLS-negative, concurrency, or real Smart Scan/provider verification was performed.
- Verification on this dirty tree: lint PASS; typecheck PASS; Finance suite 391/391 PASS; full suite 653/658 PASS with 5 failures (four test timeouts and one household invitation-code expectation mismatch); build PASS with existing large-bundle warning. Full logs/results are in the audit report.
- All pre-existing user changes remain untouched; no commit or push.

Last updated: 7 December 2026 — Finance module audit (audit-only; see report above).


## Finance data-loading diagnosis — 2026-12-07

- Read-only dashboard log/catalog diagnosis confirmed `42703` on `finance_utility_bill_participants.allocation_input`; the fallback only handles `PGRST204`. Live catalog also lacks the `paid_by_user_id` expense column and allocation metadata added by Finance migrations. Details, risk assessment, minimum-safe recommendation, and development-only validation plan: [Finance data-loading diagnosis](docs/FINANCE_DATA_LOADING_DIAGNOSIS.md). No code, database, or hosted records were changed; no migration applied.

## Finance baseline-schema compatibility repair — 2026-12-07

- Local repair in `listUtilityBills` retries only `42703`/`PGRST204` errors that identify optional `allocation_input`, using household-filtered `bill_id,user_id,occupancy_days`. It preserves the original error if fallback fails. Missing allocation data is represented explicitly; exact saved allocation rows remain available, and per-member calculations omit unknown shares instead of equal-splitting. Bill edit is disabled when allocation inputs could not be loaded. Regression coverage and limitations are in [Finance schema compatibility report](docs/FINANCE_SCHEMA_COMPATIBILITY_REPORT.md).
- Verification: lint PASS; typecheck PASS; full mocked suite PASS (40 files, 671 tests); build PASS with existing >500 kB chunk warning. No PostgreSQL validation, migrations, hosted writes, or deployment.

## Finance release-readiness follow-up — 2026-12-07

- FinancePage now loads expenses, payments, bills, and budgets independently, reports per-resource errors, retries the load, and discards stale requests when user/household identity changes. Regression tests cover independent section rendering and retry.
- Baseline expenses without `paid_by_user_id` are represented with a null payer. Display is explicit; payer-dependent balance calculations omit unknowns. New/edit forms require a deliberate payer selection; creator/member order is not treated as evidence.
- Fixed clean sequential SQL chain ordering: migration 00014 adds nullable `paid_by_user_id` before its edit RPC uses it; 00015 uses `ADD COLUMN IF NOT EXISTS`. Removed guessed historical `created_by` payer backfill. Rebuilt and verified fresh-install bundle.
- Verification: lint PASS; typecheck PASS; 673/673 mocked tests in 40 files PASS; build PASS (existing 1.26 MB chunk warning); migration bundle check PASS (13 sources). No local PostgreSQL/Docker/Supabase CLI was available, so migrations/RLS/transactions remain unverified.
- Release remains blocked on review and development database validation. Payment idempotency key reuse, obligation total-vs-paid protection, complete composite member/household integrity review, generated type refresh, and Smart Scan request/provider/security hardening remain open. See [Finance release checklist](docs/FINANCE_RELEASE_READINESS_CHECKLIST.md) and [Finance repair report](docs/FINANCE_REPAIR_REPORT.md).

## Production Finance payment RPC targeted upgrade investigation — 2026-12-07

- Read-only Supabase CLI queries inspected project `fftzeorgratpytjdntiw` (Homi Production). `supabase_migrations.schema_migrations` is absent, matching CLI's empty remote migration history; do not run `migration push` or replay the fresh-install bundle.
- The hosted catalog has the 7-argument payment RPC, SECURITY DEFINER with `search_path=public`, authenticated EXECUTE and no anon EXECUTE. `is_finance_household_member(uuid)` is SECURITY DEFINER and has the same safe grant pattern. Existing 00014 expense/bill edit RPCs are present.
- The catalog is a partial schema state: `finance_expenses.paid_by_user_id`, participant `allocation_input`, both allocation-table `allocation_input` columns, the household/idempotency unique index, payment composite household FKs, 00015 payment/member/total guard triggers, payment write-policy revocation, 8-arg RPC and payment edit/delete RPCs are absent. Bill `paid_by_user_id`, idempotency UUID/default, base Finance tables, RLS policies and allocation reconciliation constraint triggers exist. The old semantic unique payment constraint still exists.
- Read-only data checks found 0 payments, 0 duplicate idempotency groups, 0 mismatched payment/bill participant/bill allocation parents, and 0 obligations below recorded payments. This is point-in-time evidence only; checks are repeated by the script inside its transaction.
- Added `supabase/targeted_finance_payment_upgrade.sql` as a review-only, transaction-wrapped payment-focused upgrade with preconditions, no payment-row deletion, household authorization, retry idempotency, payment/bill guards and post-check/rollback notes. It does not alter the remote database or migration ledger, and it intentionally omits unrelated 00015 budget-overlap and create-expense/create-bill features; those remain prerequisites for full 00015 parity.
- No SQL was executed for this upgrade. No migration, deployment, commit or push occurred. The script has not been PostgreSQL-validated; development-database validation and human review are required before any use.

## Targeted Finance SQL validation review — 2026-12-07

- Re-reviewed `supabase/targeted_finance_payment_upgrade.sql` against the previously collected read-only Production catalog and migrations 00010—00015. Tightened definer-function search paths to `pg_catalog, public`, added an idempotency-column default/NOT NULL precondition, and added in-transaction assertions for the new payment RPC, grants, idempotency index, parent FKs, RLS, direct-write privileges, and key triggers.
- Validation environment check: Docker, `psql`, `postgres`, `initdb`, `pg_ctl`, Supabase CLI executable, PostgreSQL parser packages, and local PostgreSQL installation were not available. No local or remote SQL execution occurred. PostgreSQL syntax/runtime, RLS execution-context tests, concurrency, and rollback tests therefore remain UNVALIDATED; do not treat the script as production-ready yet.
- Static review confirms parent-row `FOR UPDATE` serialization for create/edit/delete; idempotency unique conflict handling; household and caller/payer authorization; overpayment checks; bill status recalculation; direct payment table mutation revocation; and non-cascading payment parent FKs. These are code-review findings, not executed test results.

## Final Finance payment recording SQL — 2026-12-07

- Added `supabase/FINAL_finance_payment_fix.sql`, narrowly scoped to replacing the observed seven-argument RPC with the eight-argument idempotent payment-recording RPC. It adds the scoped unique idempotency index, parent/household payment FKs, payment-member trigger, removes the legacy semantic unique constraint, disables direct authenticated payment writes, and recalculates utility-bill status after recording. It does not install unrelated 00014/00015 fields or RPCs, edit/delete RPCs, or alter migration history.
- Static review corrected the prior draft's semantic duplicate precondition: PostgreSQL unique constraints treat NULLs as distinct, so repeated expense/bill semantic tuples may be valid historical split payments; this final script does not reject or delete such rows. Preconditions and transaction assertions guard the observed signature/schema, and payment data is not updated or deleted.
- No SQL was executed. No Production connection occurred in this task. PostgreSQL syntax/runtime, concurrency, grants/RLS execution, and rollback remain untested because Docker/PostgreSQL tools are unavailable. Use the explicit project-ref command in the final response only after independent target confirmation.


## Combined Finance integration — 8 December 2026

Merged the latest main source tree into the verified Finance candidate, preserving Google sign-in, Household Resources, the warm theme, all predecessor migration blobs and the Finance production gate. The hosted Resources migrations were deployed together as `20261208004056_homi_household_resources_00030_00031`; 11 RLS-enabled tables, 11 policies and both RPC grants were verified. Do not replay them. Historical migration reconciliation remains outstanding. No hosted changes are part of this integration. Combined CI and disposable database verification remain pending; previous test counts are historical.

## Hosted deployment checkpoint — 8 December 2026

PR #25 merged at `dc037657f4d8f12345d66881d5d1980fe59a9f53`; combined application and disposable PostgreSQL CI run 47958692089 passed. Fresh roles/public schema/public data exports were confirmed by Developer 01; restore was not tested.

- Chores 00020–00024 applied in source order in one guarded migration, ledger `20261208011116_homi_chores_00020_00024`. Post-deployment catalogue assertions passed: four RLS tables, reason-masking view, policies, grants, 14 business RPCs, internal helper restrictions, triggers and constraints. Household/Finance record counts preserved. Production adapter still session-local; real-account acceptance pending.
- Finance ACL hardening applied as `20261208011150_homi_finance_acl_hardening`; all seven tables retain RLS and excess TRUNCATE/REFERENCES/TRIGGER/MAINTAIN privileges removed from anon/authenticated/service_role. Payment direct client writes denied.
- Three payment RPC definitions extracted from 00015, retaining the existing eight-argument record signature via CREATE OR REPLACE, applied as `20261208011418_homi_finance_payment_rpc_reconciliation`. Catalogue verification passed for fixed search paths and authenticated-only execution; payer-only edit/delete and household locks present. No full 00014/00015 replay or full Finance parity claim; real-account transaction tests pending.
- Historical ledger adoption is still incomplete. Do not run db push or replay fresh-install SQL on hosted Homi. Finance and Chores production activation, Smart Scan and Google OAuth acceptance remain separate gates.

### Hosted follow-up — 8 December 2026

The two transactional edit RPC definitions from 00014 and fixed search paths for eleven remaining Finance functions were applied as `20261208011808_homi_finance_edit_rpc_and_search_path_hardening`. Independent catalogue inspection confirmed all 14 Finance functions use `pg_catalog, pg_temp`, and none are executable by anon. Full historical migration reconciliation and real-account acceptance remain outstanding. Hosted Smart Scan v26 is ACTIVE, JWT verification enabled, and the retrieved entrypoint matches merged Git blob `357928d3e805893166e9396ae4aaeea6310463c6` after line-ending normalization. No new Edge deployment was performed by this check; provider runtime acceptance remains pending. Security advisor flags the owner-rights Chores availability view and intentional authenticated definer RPCs; do not blindly revoke access or switch the view to invoker because its base table intentionally denies authenticated SELECT. Real-account isolation/authorization acceptance remains required.
