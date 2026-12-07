# DEVELOPMENT_PROGRESS.md — Homi

## Finance review remediation (2026-12-07)

Reload revisions drive retry and mutation follow-up; empty households keep creation controls. Production /finance uses FinancePage. Identity-keyed state and cancellation prevent previous-owner responses from publishing. Proposed Finance table-creation migrations enable RLS immediately and revoke anonymous access; trigger search paths are empty. Core migrations remain unchanged.

Original developer branches and worktrees are preserved. Corrections are isolated on fix/review-finance. Regression and release verification is in progress; no merge/deployment is claimed.

Last updated: 5 December 2026 — Core integration release readiness review (Prompts 03–05).

## Release readiness review (2026-12-05, this session)

- Git preflight: origin fetched; **origin/main unchanged at aa5617e** (no advance, no integration risk). Working tree preserves all Prompt 03–05 changes (40 paths + 2 superseded files removed).
- Focused security review of the combined implementation: **one genuine defect found and corrected** — `activateHousehold` could reach status `ready` with an empty member list and null role when the user's membership was revoked between the membership read and the member-list read (contradictory state, no data leak). Correction: activation now requires the caller's own row in the FRESH member list; revoked-between-reads transitions to `invalidated` (NOT_AUTHORISED) and never restores previously validated data. Regression test added.
- Documentation corrected: the failed-switch policy actually CLEARS the active household on failure (safer than the previously documented "retain" behavior) — type docs and SHARED_CONTRACTS updated to match the code.
- Contract compile-verification tests added (documented context shapes match actual TypeScript exports).
- Automated verification after review: lint PASS, typecheck PASS, **267/267 tests across 19 files**, build PASS, preview exclusion PASS, bundle PASS, manifest 8/8.
- **Confirmed live (Developer 01)**: genuine login; profile displayed; existing household information displayed; switcher visible; setup/invitation pages accessible. **Basic verification only** — account isolation, invitation restrictions, registration confirmation, switching edge cases and other scenarios remain PENDING live acceptance (consolidated plan below).
- **PUBLISHED**: commit `c77601a` pushed to `origin/feature/core-auth-household`; [PR #3](https://github.com/kaixin1133/Homi/pull/3) is OPEN against main and NOT merged. Post-publication documentation corrections applied in the working tree (whitespace/EOF fixes, inventory reconciliation: the actual diff aa5617e..c77601a is 52 files — 34 added, 18 modified, 0 deleted; the two superseded Prompt 04 files were never baseline-tracked, so they are not Git deletions). Awaiting merge approval.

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
