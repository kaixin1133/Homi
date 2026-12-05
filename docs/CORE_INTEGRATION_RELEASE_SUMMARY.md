# Core integration release summary — feature/core-auth-household (Prompts 03–05)

**PUBLISHED 2026-12-05 on feature/core-auth-household as commit c77601a704b741f6d22312d31b0b66b5020227ed; Pull Request #3 is OPEN against main and has NOT been merged.** Status: implementation complete; focused security review performed (one defect found and corrected, see below); automated verification 267/267; basic live browser verification confirmed by Developer 01 (details below); remaining live acceptance scenarios listed as pending. Migration history reconciliation and cleanup remain separately authorised.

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
- Pull Request #3 opened against main: https://github.com/kaixin1133/Homi/pull/3 — **OPEN, NOT merged**.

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
