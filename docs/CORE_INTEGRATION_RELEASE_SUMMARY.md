# Core integration release summary — feature/core-auth-household (Prompts 03–05)

## Final Core hardening release preparation (2026-12-07)

C1–C3 passed independent review and Developer 01 authorised commit, branch publication and a dedicated PR into main, without merging. Newly executed release checks: 411/411 unit tests across 31 files, lint, typecheck, production build, production preview exclusion, seven-migration bundle consistency and whitespace checks all PASS. The 28 approved runtime/test files match their raw SHA-256 checkpoint; release preparation adds documentation only.

The complete inventory is 35 files (21 modified, 14 added). See [the final verification report](CORE_HARDENING_FINAL_VERIFICATION.md) for the inventory, raw/canonical LF hash distinction, actual commands and limitations. Original Stage 2–4 receipts remain preserved; the missing original Stage 1 snapshot remains unverifiable. Historical pending-review/unpublished statements below are retained as dated records, superseded by this release status. No migration, shared database type, dependency, hosted object or other developer module changes are included.

## Final corrective follow-up - C1-C3 (2026-12-06, unpublished)

The independent audit returned REQUEST CHANGES after reproducing three defects beyond the historical 407 tests. Household readiness now matches the React-owned identity epoch, preventing old A scope from reappearing before deferred clearing in A -> B -> A. Household switch/refresh/scope consumption retains the matching publication-epoch guard. Logout failure visibility now includes its identity generation. Revocation failures use invitation-targeted mutation feedback independent of list-loading errors; refreshed repository state remains authoritative, and successful retry clears the relevant failure.

Four new regressions first reproduced the defects, then passed after correction. Fresh final verification: 196/196 targeted tests in 16 files; 411/411 full-suite tests in 31 files; lint/typecheck/build, preview exclusion, seven-migration bundle integrity and whitespace PASS. Initial overlapping verification runs had setup timeouts; unchanged isolated (19/19) and sequential targeted/full reruns passed without React warnings. These failures and the timing limitation are retained in [the appended corrective receipt](CORE_HARDENING_STAGE4_VERIFICATION.md), alongside all historical results and new SHA-256 preservation evidence.

Only three runtime files, three tests and the three authorised documents changed; no new files or public interfaces. Historical Stage 2/3 receipts remain byte-identical and the complete original Stage 4 receipt is preserved as an immutable prefix. No database, dependency, other developer module or hosted change. All Stages 1-4 work remains saved and unpublished. This corrective pass awaits independent review; earlier acceptance statements below describe their historical checkpoints, not testing of the newly discovered cases.

## Unpublished hardening follow-up - Stage 4 (2026-12-06)

Household requests now have separate identity, selection, data-scope and request ownership. Current-household selection cancels older work; rejected unknown discovery revalidates fresh recovery instead of leaving interrupted loading pending. Failed revalidation clears scope, and later recovery cannot revive an obsolete callback. Additive scopeGeneration/captureScope contracts and useHouseholdOperation bind page work to identity, household generation and component lifetime. Route children and invitation/switcher state reset by scope; Core onboarding intentionally survives its own discovery refresh while rejecting unrelated selection intents. Mutation completion cannot issue old-scope follow-up or stale navigation after a switch/unmount. Already-issued server work cannot be cancelled or rolled back by these guards.

The Stage 3 source checkpoint matched 23/23 before editing. Auth runtime, logout/profile safeguards and existing regression assertions remain preserved. The historical Stage 2/3 baseline documents remain unchanged. [The Stage 4 receipt](CORE_HARDENING_STAGE4_VERIFICATION.md) records exact changes, newly executed verification and limitations. Final results: 107/107 targeted tests in eight files, 407/407 full-suite tests in 31 files (377 previous plus 30 new), lint/typecheck/build, production preview exclusion, seven-migration bundle consistency and whitespace checks PASS. Stage 4 meets scoped acceptance criteria; Stages 1-4 remain unpublished and require independent review. No live security checks were repeated and no database operation was performed. Earlier pending-Stage-4 statements below are historical Stage 2/3 records, superseded by this section for current status.

## Unpublished hardening follow-up - Stage 3 (2026-12-06)

Logout errors are propagated and reconciled against SDK session/server identity; unresolved identity fails closed without claiming logout success or deleting SDK storage. Duplicate calls join one operation, provider auth mutations are ordered, and Profile/Setup share guarded loading/error/navigation behaviour. HouseholdProvider runtime and deployed database objects are unchanged. AuthContextValue now includes signingOut; consumers handle SUPERSEDED and SESSION_UNCONFIRMED as documented in SHARED_CONTRACTS.

Stage 3 final verification completed after reconnecting: freshly executed full suite 377/377 across 30 files; targeted authentication/household suite 128/128 across 12 files; lint, typecheck, build, preview exclusion, seven-migration bundle consistency and final whitespace check PASS. Earlier 374/376 checkpoint counts are superseded; no disconnected result is claimed as collected. These are mocked/local results, not new live security coverage. The immutable Stage 2 baseline matched 16/16 at preflight; [the Stage 3 receipt](CORE_HARDENING_STAGE3_VERIFICATION.md) distinguishes 11 unchanged entries from five authorised dependency changes and records the full current inventory. Stage 4 remains pending. No commit, push, merge, cleanup or database operation was performed.

## Unpublished hardening follow-up - Stage 2 (2026-12-06)

Final corrective verification: full lint/typecheck/build PASS; 338/338 mocked/local tests across 27 files PASS; preview exclusion and seven-migration bundle check PASS; whitespace check PASS. Two additional tests verify failed switch activation clears scope. Contract documentation now reflects implemented behaviour; no runtime change was made in the corrective pass. The original Stage 1 hash snapshot cannot be revalidated; [the new 16-file baseline](CORE_HARDENING_STAGE2_SHA256_BASELINE.md) records current raw source/test bytes only. This is not historical hash recovery or publication approval.

On `fix/core-auth-household-lifecycle`, bootstrap/event revisions now combine with mounted-provider checks, identity-owned profile callbacks and per-profile request ordering. Deferred-promise regressions cover late bootstrap, overlapping identities/refreshes, null-session invalidation, unmount and session restoration; separate mocked service tests cover safe profile selection and error mapping. Stage 1 refresh contracts are preserved. This follow-up is not a published release or live Supabase validation; logout error handling and household switch hardening remain pending. Historical release evidence below is unchanged.

**MERGED: Pull Request #3 was merged into main on 5 December 2026, 9:26:07 PM MYT, as merge commit 49c8a6a0a8910d836d4cd3401aa83fe807f55c8e (branch commit c77601a704b741f6d22312d31b0b66b5020227ed).**

## Release review outcome (2026-12-05)

### Defect found and corrected

**activateHousehold fresh-list revalidation**: if the user's membership was revoked between the membership read and the member-list read, the provider could reach status 'ready' with an EMPTY member list and a NULL role (contradictory state, no data leak). Correction: activation now requires the caller's own row in the FRESH member list (RLS view); a revoked-between-reads membership transitions to 'invalidated' with NOT_AUTHORISED and never restores previously validated data. Regression test included (household-provider.test.tsx, 'Access-loss revalidation').

### Documentation correction

The documented failed-switch policy (retain previous household) did not match the actual behavior: a failed switch CLEARS the active household and exposes the error (safer). Both the type doc and SHARED_CONTRACTS now describe the actual behavior.

### Confirmed live browser results (Developer 01, 2026-12-05)

- Genuine frontend Supabase login.
- Authenticated profile information displayed.
- Existing household information displayed.
- Household switcher visible.
- Household setup and invitation pages accessible directly.

Basic verification only — NOT full acceptance. The following remain PENDING live acceptance tests: account isolation, invitation restrictions, registration confirmation callback, household switching edge cases (A→B→A, failed switch), lost-membership invalidation, preference persistence across refresh, logout/protected-route rejection, invitation reuse rejection, role-restricted operations live.

### Issue classification

- Release blockers: none identified.
- Non-blocking limitations: no realtime updates (manual refresh; documented optional future enhancement); member-administration RPCs UI-less; direct-URL access to some Core pages (expected at this stage — navigation entry points are Prompt 06 work).
- Future feature work: Prompt 06 dashboard/navigation, member administration UI, feature modules.
- Pending live acceptance: see DEVELOPMENT_PROGRESS.md consolidated plan.

- Minimal pre-publication live test (if desired): one full login → household switch → logout cycle with two authorised households to confirm the corrected access-loss path does not regress basic switching.

## Git preflight (release review, updated post-publication)

- Branch: feature/core-auth-household; HEAD: c77601a (Core publication commit on top of aa5617e).
- At review time origin/main was still at aa5617e — main had NOT advanced, no integration risk.
- The ACTUAL diff aa5617e..c77601a is **52 changed files: 34 added, 18 modified, 0 deleted** (verified with git diff --name-status; see inventory below). Earlier review-stage counts ("40 paths + 2 deletions") described the UNCOMMITTED worktree only and were inaccurate for the committed diff — corrected below.

## Combined changes (Prompts 03–05, committed as c77601a on aa5617e)

### Prompt 03 — Authentication and Session Management
- `src/auth/` (AuthProvider, AuthContext, useAuth, auth.types, auth.service, index) — single onAuthStateChange subscription, getSession bootstrap + getUser server verification, generation-guarded profile loading from `public_profiles`, classified errors, StrictMode-safe.
- Real login (`LoginPage`), real registration (`RegisterPage`, `full_name` metadata consumed by the deployed trigger), implicit-flow email-confirmation callback (`AuthCallbackPage`, `/auth/callback`), `ProtectedRoute` on real auth state, `safeRedirect` internal-destination validation, logout in the real `ProfilePage`.
- Windows line-ending verification compatibility: semantic SQL comparisons LF-normalised; byte-level manifest verification via `git cat-file blob` (checkout-independent); bundle script normalises both sides; LF/CRLF/genuine-difference regression tests.

### Prompt 04 — Household Setup and Invitation Management
- `src/household/` service layer (household.service/types/errors/index): memberships, household, create/join via RPCs, invitations create/revoke via RPCs, exact deployed error-contract mapping.
- Real `HouseholdSetupPage` (create + join workflows), Core-owned `InvitationsPage` at protected `/household/invitations`.
- Enabling fix (syntax-only): row types in `src/types/database.ts` converted from `interface` to `type` aliases — required because supabase-js 2.120's rpc() generic resolution fails for interface-declared rows (verified by minimal repros; all consumers unchanged).

### Prompt 05 — Active Household and Shared Member Context
- `src/household/` provider (HouseholdProvider, HouseholdContext, useActiveHousehold, household-context.types): explicit 8-state model, validated selection (explicit → stored preference → smallest-id fallback), switching with synchronous invalidation, batched member retrieval, refresh semantics, identity/household isolation.
- `HouseholdRequiredRoute` (`src/routes/`) + route restructure (household-dependent vs auth-only routes); `HouseholdSwitcher` (mobile header + desktop sidebar); setup/invitations pages provider-integrated. The temporary Prompt 04 files (`src/auth/PostAuthRedirect.tsx`, `src/auth/useMembershipRouting.ts`) were created and superseded WITHIN the development cycle only — they were never tracked in the aa5617e baseline, so they appear nowhere in the Git diff and are NOT deletions.

## Exact changed-file inventory (git diff aa5617e..c77601a — 52 files: 34 added, 18 modified, 0 deleted)

Modified (18):
- `DEVELOPMENT_PROGRESS.md`
- `docs/SHARED_CONTRACTS.md`
- `scripts/build-database-bundle.mjs`
- `src/components/layout/AppLayout.tsx`
- `src/components/layout/Navigation.tsx`
- `src/components/layout/index.ts`
- `src/main.tsx`
- `src/pages/LoginPage.tsx`
- `src/pages/NotFoundPage.tsx`
- `src/pages/RegisterPage.tsx`
- `src/pages/index.ts`
- `src/routes/ProtectedRoute.tsx`
- `src/routes/routes.tsx`
- `src/tests/dev-preview.test.tsx`
- `src/tests/migrations.test.ts`
- `src/tests/routing.test.tsx`
- `src/tests/shell.test.tsx`
- `src/types/database.ts`

Added (34):
- `docs/CORE_INTEGRATION_RELEASE_SUMMARY.md`
- `src/auth/`: AuthContext.ts, AuthProvider.tsx, auth.service.ts, auth.types.ts, index.ts, useAuth.ts (6)
- `src/household/`: HouseholdContext.ts, HouseholdProvider.tsx, household-context.types.ts, household.errors.ts, household.service.ts, household.types.ts, index.ts, useActiveHousehold.ts (8)
- `src/components/layout/HouseholdSwitcher.tsx`
- `src/pages/AuthCallbackPage.tsx`, `HouseholdSetupPage.tsx`, `InvitationsPage.tsx`, `ProfilePage.tsx` (4)
- `src/routes/HouseholdRequiredRoute.tsx`, `safeRedirect.ts` (2)
- `src/tests/`: auth-callback.test.tsx, auth-harness.ts, auth-pages.test.tsx, auth-provider.test.tsx, contracts-compile.test.ts, household-integration.test.tsx, household-provider.test.tsx, household-routing.test.tsx, household-service.test.ts, household-setup.test.tsx, invitations.test.tsx, protected-routes.test.tsx (12)
- (Count check: 1+6+8+1+4+2+12 = 34 ✓; 34+18 = 52 ✓)

Deleted: none. `docs/AUTH_HOUSEHOLD_IMPLEMENTATION_PLAN.md` was edited during development but its committed content is byte-identical to the baseline, so it does not appear in the diff.

## New routes

- `/auth/callback` (public) — email-confirmation callback.
- `/household/invitations` (protected + household) — Core-owned invitation management.
- `/profile` promoted from placeholder to the real profile/logout page (auth-only).
- `/household/setup` moved from public placeholder to protected real onboarding (Prompt 03/04).

## Shared interface contracts

See [SHARED_CONTRACTS.md](SHARED_CONTRACTS.md) — Auth contract (useAuth), HouseholdProvider contract (useActiveHousehold with the full status model, selection/switch/refresh semantics), service signatures, feature-consumer example, per-developer handover notes.

## Security considerations

- All mutations via deployed SECURITY DEFINER RPCs; reads via RLS-gated tables; no direct client writes to households/members/invitations/profiles.
- Safe profile access only (`public_profiles`, batched display fields, no email exposure, placeholder names for missing rows).
- Identity/household state isolation via generation tokens; synchronous clears on identity change and switch (tested: late responses after logout/switch/account change are discarded).
- Open-redirect prevention: internal destinations only, validated by `isSafeInternalDestination`.
- No tokens/passwords/invitation codes in logs, UI error messages or custom storage; localStorage holds only per-user preferred-household UUIDs (untrusted, revalidated).
- Frontend role checks are UI guidance only — RLS/RPC authoritative (restriction surfaces as NOT_AUTHORISED, mapped to user-safe messages).

## Automated verification results (actual)

- `npm run lint` — PASS (0 errors, 0 warnings).
- `npm run typecheck` — PASS (0 errors).
- `npm run test` — **PASS: 267/267 tests, 19 files** (172 pre-Prompt 03 → 224 after Prompt 04 → 263 after Prompt 05 → 267 after release review: +1 access-loss regression, +3 contract compile checks).
- `npm run build` — PASS (chunk-size warning pre-existing, cosmetic).
- `verify-preview-exclusion.mjs` — PASS (dev previews excluded from production).
- `build-database-bundle.mjs --check` — PASS ("Database bundle verified: 7 migrations").
- Manifest integrity: all 8 committed blob hashes match; migration files/manifest/bundle unchanged; LF/CRLF semantic + byte-level verification effective.
- Credentials: `.env` git-ignored, no credentials in changed files; no hosted objects/settings touched; no other developer's module modified; no new dependencies.

## Manual live verification requirements

See the consolidated acceptance plan in [DEVELOPMENT_PROGRESS.md](../DEVELOPMENT_PROGRESS.md) (Prompts 03–05): auth flows, household create/join/invite/switch, isolation checks, registration callback (requires the dashboard redirect configuration noted in the Prompt 03 section).

## Remaining database and feature dependencies

- Feature schemas (Finance 00010–00019, Chores 00020–00029, Household resources 00030–00039) await central review/approval — feature developers consume the shared contracts meanwhile.
- `manage_household_member` / `transfer_ownership` RPCs are typed and available but UI-less (future member-administration prompt).
- Migration-history reconciliation ([MIGRATION_HISTORY_PLAN.md](MIGRATION_HISTORY_PLAN.md)) and controlled cleanup remain separately authorised gates.
- Hosted concurrency remains untested (unchanged stance).

## Publication record and post-merge procedure

Publication was EXECUTED by Developer 01 on 2026-12-05:

- Commit: `c77601a` on `feature/core-auth-household` — "feat(core): integrate Supabase authentication and household context".
- Pushed explicitly to `origin/feature/core-auth-household`.
- Pull Request #3: https://github.com/kaixin1133/Homi/pull/3 — **MERGED into main (merge commit 49c8a6a0a8910d836d4cd3401aa83fe807f55c8e, 5 December 2026, 9:26:07 PM MYT)**.

Post-publication corrections (2026-12-05, uncommitted in the current worktree — for the next authorised commit):

- Removed trailing whitespace at line 17 of this document.
- Removed an unnecessary blank line at EOF in `src/tests/auth-pages.test.tsx`.
- Reconciled this document's file inventory against the actual git diff (52 files: 34 A / 18 M / 0 D).
- Corrected the superseded Prompt 04 files description (never baseline-tracked, therefore not Git deletions).

Steps remaining after PR review/approval:

~~~bash
# Verify the PR (web UI or):
gh pr view 3 --repo kaixin1133/Homi
gh pr diff 3 --repo kaixin1133/Homi --name-only   # expect the 52-file inventory above

# Merge (Developer 01's decision, after approval):
gh pr merge 3 --repo kaixin1133/Homi --merge
~~~

## Potential shared-file conflicts with other developers' branches

Files modified here that other developers may also have touched (no inspection of their branches has been performed — this is a list of RISK, not findings): `src/routes/routes.tsx`, `src/pages/index.ts`, `src/main.tsx`, `src/components/layout/AppLayout.tsx`, `src/components/layout/Navigation.tsx`, `src/components/layout/index.ts`, `src/types/database.ts`, `src/tests/shell.test.tsx`, `src/tests/routing.test.tsx`. Their preview files under `src/dev/` were NOT modified. Actual conflicts must be assessed against their branches directly before merge.

## Reviewed module integration candidate (2026-12-07)

The isolated fix/review-module-integration candidate preserves all 28 approved Core hardening source/test files and combines corrected Finance/Chores implementations with the DEV-only Household Resources preview. Full combined verification passed 1124/1124 tests across 66 files, plus lint/typecheck/build/preview exclusion and the 15-migration bundle. Seven deployed Core migration hashes remain unchanged; eight new Finance/Chores migrations are undeployed. Disposable PostgreSQL behaviour/concurrency and schema equality passed; no hosted acceptance is claimed. See [the module remediation verification](MODULE_REVIEW_REMEDIATION_VERIFICATION.md). Existing historical results above remain unchanged. The combined candidate is prepared for review; no automatic merge or deployment is authorised by this document.
