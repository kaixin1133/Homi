# Core integration release summary — feature/core-auth-household (Prompts 03–05)

**Release-readiness review completed 2026-12-05. NOT published — commit/push/PR commands below are prepared for Developer 01 execution.** Status: implementation complete; focused security review performed (one defect found and corrected, see below); automated verification 267/267; basic live browser verification confirmed by Developer 01 (details below); remaining live acceptance scenarios listed as pending. Migration history reconciliation and cleanup remain separately authorised.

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

## Git preflight (release review, 2026-12-05)

- Branch: feature/core-auth-household; HEAD: aa5617e (original merged baseline, unchanged).
- origin fetched successfully: origin/main STILL at aa5617e — main has NOT advanced, no integration risk from main.
- Working tree: 40 modified/created paths (see inventory); 2 files removed (superseded Prompt 04 routing files).

## Combined changes (Prompts 03–05, uncommitted working tree on aa5617e)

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
- `HouseholdRequiredRoute` (`src/routes/`) + route restructure (household-dependent vs auth-only routes); `HouseholdSwitcher` (mobile header + desktop sidebar); setup/invitations pages provider-integrated; Prompt 04's temporary PostAuthRedirect/useMembershipRouting removed.

## Exact changed-file inventory (versus aa5617e)

Modified (16): `DEVELOPMENT_PROGRESS.md`, `docs/SHARED_CONTRACTS.md`, `scripts/build-database-bundle.mjs`, `src/main.tsx`, `src/pages/LoginPage.tsx`, `src/pages/NotFoundPage.tsx`, `src/pages/RegisterPage.tsx`, `src/pages/index.ts`, `src/routes/ProtectedRoute.tsx`, `src/routes/routes.tsx`, `src/tests/dev-preview.test.tsx`, `src/tests/migrations.test.ts`, `src/tests/routing.test.tsx`, `src/tests/shell.test.tsx`, `src/types/database.ts`, `src/components/layout/AppLayout.tsx`, `src/components/layout/Navigation.tsx`, `src/components/layout/index.ts`.

Created: `src/auth/` (6 files), `src/household/` (8 files), `src/pages/AuthCallbackPage.tsx`, `src/pages/HouseholdSetupPage.tsx`, `src/pages/InvitationsPage.tsx`, `src/pages/ProfilePage.tsx`, `src/routes/safeRedirect.ts`, `src/routes/HouseholdRequiredRoute.tsx`, `src/components/layout/HouseholdSwitcher.tsx`, `src/tests/` (auth-harness, auth-provider, auth-pages, auth-callback, protected-routes, household-service, household-setup, invitations, household-provider, household-routing, household-integration — 11 files), `docs/CORE_INTEGRATION_RELEASE_SUMMARY.md`.

Removed: `src/auth/PostAuthRedirect.tsx`, `src/auth/useMembershipRouting.ts` (Prompt 04 temporary architecture, superseded by the shared provider).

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

## Publication procedure (exact commands — NOT executed, for Developer 01)

Branch note: feature/core-auth-household currently TRACKS origin/main, so the push must explicitly target the feature branch; a bare `git push` would target the wrong branch.

Recommended commit message: `feat(core): integrate Supabase authentication and household context`

Commands (Git Bash; run in C:/Users/HP/Downloads/Hackathon/Homi-core-development):

~~~bash
# 1. Stage all approved Core files. .env is git-ignored (cannot be staged);
#    dist/ is ignored build output; no private evidence exists in the tree.
git add -A

# 2. Inspect the staged diff BEFORE committing:
git diff --cached --stat

# 3. Verify the staged inventory (expect exactly the files listed above —
#    including the two deletions of superseded Prompt 04 routing files):
git diff --cached --name-status

# 4. Create the Core commit:
git commit -m "feat(core): integrate Supabase authentication and household context"

# 5. Push EXPLICITLY to the feature branch (it tracks origin/main, so the
#    refspec is mandatory):
git push origin feature/core-auth-household:feature/core-auth-household

# 6. Open the Pull Request into main (web UI, or with gh if installed):
gh pr create --base main --head feature/core-auth-household   --title "feat(core): Supabase authentication and household context (Prompts 03-05)"   --body-file docs/CORE_INTEGRATION_RELEASE_SUMMARY.md

# 7. Verify the Pull Request:
gh pr view feature/core-auth-household
gh pr diff feature/core-auth-household --name-only
~~~

Verification gates before executing: re-run the automated suite (all six commands must pass) and review `git diff --cached --name-status` against the inventory in this document.

## Potential shared-file conflicts with other developers' branches

Files modified here that other developers may also have touched (no inspection of their branches has been performed — this is a list of RISK, not findings): `src/routes/routes.tsx`, `src/pages/index.ts`, `src/main.tsx`, `src/components/layout/AppLayout.tsx`, `src/components/layout/Navigation.tsx`, `src/components/layout/index.ts`, `src/types/database.ts`, `src/tests/shell.test.tsx`, `src/tests/routing.test.tsx`. Their preview files under `src/dev/` were NOT modified. Actual conflicts must be assessed against their branches directly before merge.
