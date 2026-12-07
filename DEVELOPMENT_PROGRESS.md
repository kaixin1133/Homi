## Chores database review fixes (Developer 01, 2026-12-07)

## Chores database follow-up remediation (2026-12-07)

Race fixtures bind the target UUID to the member membership, assert that ownership, and preserve the owner. Regenerated deployment bundle and refreshed its manifest entry. Local PostgreSQL 17.12 validation PASS: Core/Chores behaviours, both lock orders of all six Chores race schedules on individual/bundle databases, and schema equality. No hosted operation.

Original developer branches and worktrees are preserved. Corrections are isolated on fix/review-chores-database. Regression and release verification is in progress; no merge/deployment is claimed.

- Created isolated branch `fix/chores-db-review-findings` from PR #10 commit `1518e9d582fa009721815fbf586f3817c62190bc`; original PR #10 branch and PR #7 remain untouched.
- Replaced Chores P0004 prerequisite-state errors with SQLSTATE 55000.
- Added `chore_availability_visible`: household members see allocation metadata; reasons are visible only to the requester and household owners/admins; direct base-table SELECT is revoked.
- Made expected-assignee input mandatory for every `assign_chore_occurrence` call and added missing-argument/stale-write tests.
- Changed `update_chore` to revalidate every affected open assignment against approved excluded periods, even when the assignee and due date are unchanged.
- Added disposable SQL regressions for reason privacy and unchanged-edit availability validation.
- Extended `scripts/validate-postgresql.mjs` with six real multi-session Chores race schedules across both lock orders. These have not yet been executed; local PostgreSQL validation is still required.
- No Supabase migration was run or deployed.

# DEVELOPMENT_PROGRESS.md — Homi

## Chores database migrations 00020–00023 (Developer 03, 2026-12-07)

Branch `feature/chores-database-migrations` from `origin/main` `9277baf`, authorised by Developer 01 after the Revision 2 design approval (D1–D3).
- **Migrations authored, not executed on Supabase, not deployed:**
  - `00020_chores_schema.sql`: tables, guards, D1 trigger, RLS and privileges.
  - `00021_chores_rpc_core.sql`: helpers and core RPCs.
  - `00022_chores_rpc_availability.sql`
  - `00023_chores_archive.sql`
- **Bundle and manifest:**
  - Bundle regenerated: 11 migrations.
  - Manifest: the 7 Core hashes are unchanged; 4 Chores hashes added, listed under `notDeployed`; bundle hash updated.
- **Tests and docs:**
  - `src/tests/migrations.test.ts` updated, with Chores static checks.
  - New `supabase/tests/chores_behavioral_tests.sql`.
  - `supabase/README.md` documents the migrations.
- **Local disposable validation** (PGlite / PostgreSQL 19 in WASM, scratch only):
  - All migrations compile.
  - Core behavioural tests still pass.
  - Chores behavioural tests pass.
  - Bundle and individual-migration catalogues are identical.
  - Three deliberate rule-breaks were each caught.
  - Multi-session concurrency and hosted Supabase are not tested.
- **Unchanged:** the frontend (still session-local), PRs #4, #5 and #7, and the Chores branches. No Supabase persistence.

Last updated: 6 December 2026 — Prompt 06 final test correction (intermittent deferred-promise race in a loading-state test).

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
| 07 | Smart Chore Management | Pending |
| 08 | Intelligent Chore Allocation | Pending |
| 09 | Chore Exchange | Pending |
| 10 | Student Lifestyle Mode | Pending |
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
