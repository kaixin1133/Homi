# DEVELOPMENT_PROGRESS.md — Homi

## Chores database proposal — review corrections (2026-12-06, documentation only)

Revision 2.1 corrects three issues found during the final design review:

- **D1 locking:** clarified that an AFTER DELETE trigger runs after the membership row is
  locked. The caller must acquire the household lock before DELETE. Future multi-household
  account deletion must lock household ids in deterministic ascending UUID order first.
- **D3 account deletion:** scoped the no-profile-FK decision to Chores. Existing Core references
  from `households.created_by` and `household_invitations.created_by` can still block profile
  deletion and need a separate Core account-deletion policy.
- **Completion integrity:** added the proposed database CHECK requiring completed rows to have
  a non-null `assignee_id` equal to `credited_member_id`, plus migration verification cases.

The matching schema requirements were updated. This is a documentation-only correction on
`docs/chores-database-revision-2-final`. The frozen Chores implementation, PR #7, existing
Core migrations, Supabase state and all other branches remain unchanged. No SQL was executed,
no migration was created, and no deployment or persistence integration was authorised.

## Chores database Revision 2 — final clarification (Developer 03, 2026-12-06, docs only)

Branch `docs/chores-database-revision-2-final`, created from `baa40a2`. The reviewed implementation (`feature/chores-lifestyle-mode` @ `baa40a2`) and PR #7 are unchanged. No migrations, SQL execution, deployment or persistence.

- **Proposal:** `docs/CHORES_DATABASE_DESIGN_PROPOSAL.md` now records:
  - final recommendations for **D1** (member departure: AFTER DELETE trigger, with its locking and deadlock analysis);
  - **D2** (the `+30` reduced-load rationale, expected behaviour, and tests);
  - **D3** (account deletion: no `profiles` FK on person columns, so history is kept);
  - the corrected `chores_release_departed_member` SQL;
  - mapping of implementation considerations to code and tests;
  - the final repository contract;
  - an outstanding decision register;
  - findings → fixes → tests;
  - the bundle-size investigation.
- `docs/CHORES_SCHEMA_REQUIREMENTS.md` updated to match.
- **Outstanding** (documented, not fixed, because the reviewed code is frozen):
  - C1: former-member history is hidden in the client.
  - C2: create/edit availability check.
  - C3: a committed write followed by a failed refresh is reported as a failure.
  - C4: exchange acceptance availability check.
  - T1: `chores.css` blank line at the end of the file.
  - T2/T3: lifestyle test gaps.
  - T4: bundle size.
- **Bundle finding:** 717 kB is the Supabase-configured build. The Core baseline is 608 kB configured; Chores adds about 100 kB, and Lifestyle and the review changes about 9 kB. Recommendation: route-level code splitting before release.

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

_Last updated: 2026-12-06 (Developer 01 schema review changes)_

## Chores audit remediation review (2026-12-06)

- Hardened the shared Chores operations: completed occurrences cannot be reassigned; production completion requires the assigned user; completion records an immutable contribution beneficiary; archive requires owner/admin authority at both operation and repository boundaries and fails closed when authority is omitted; assignment validates real recurrence dates, open occurrence status, current membership, and approved availability; stale exchange requests are rejected when assignment facts changed.
- Week view now excludes archived chores. Availability-first repository use initializes current member views. Production callbacks compare their captured identity/household scope before using or applying results. All production mutations (create, edit, archive, completion, assignment, availability, exchange, and allocation) await repository outcomes and reconcile from the repository snapshot before updating rendered state. Returned and thrown repository failures are converted to visible error feedback; completion success animation waits for repository success.
- Corrected the session-local notice: chore data is held in memory and is lost on leaving or refreshing the page. No persistence, migrations, SQL, Core provider, route, or navigation changes.
- Added regression coverage for assignment validation, immutable completion attribution and ownership, operation-level archive permission, completed Week-view exclusion, stale exchange acceptance, availability-first initialization, and stale callback rejection.
- Review verification: lint PASS; typecheck PASS; full tests PASS (531/531 across 31 files); dedicated injected repository exception regression PASS (1/1); build PASS (2341 modules, JS 499.55 kB / gzip 145.15 kB); preview exclusion PASS; Core dashboard/auth/household/routing/switching suite PASS (200 tests / 15 files); migration bundle consistency PASS (7 migrations); all 8 approved manifest SHA-256 entries PASS; `git diff --check` PASS. Core integration files byte-match the `9277baf` baseline except `src/routes/routes.tsx`, whose only difference wires the approved production Chores page and formats comments. No manual browser verification performed.
- Review inventory: only `DEVELOPMENT_PROGRESS.md`, Chores operation/repository/hook/page/type/test files, and `src/pages/home/HomeScreen.tsx` (async Chores completion callback used in the Chores preview) are modified in this remediation. The pre-existing merge integration adds `ChoresPage` to `/chores`; compared with `9277baf`, the only route-file delta is that production Chores wiring plus comment formatting. Core auth/household providers, dashboard, household management/switching, shared services/types, route guards, and five-tab navigation match the merged baseline. No migrations, SQL, persistence code, package manifests, or dependencies changed. The worktree remains uncommitted on `fix/chores-core-9277baf` at merge commit `46272ad`.

_Last updated: 2026-12-06 (Chores audit remediation review)_

## Chores mobile layout fixes (2026-12-06)

- Redesigned time-away request rows as compact cards. Member name, full date range, optional reason, status, and decision controls now occupy clear separate areas; approve/reject controls stack below details on narrow screens and return to a horizontal layout on wider screens.
- Constrained Chores select controls and wrappers to their available width (`box-sizing`, `min-width: 0`, and `max-width: 100%`). Replaced the browser-positioned select arrow with an inset Chores caret and increased text padding so both sit comfortably within the control.
- Restored Everyone/Mine filters in Week view and applied the selected scope to weekly items. Added a regression test for visibility, scope behavior, and restoration.
- Applied the approved Week-view visual direction using the existing MUJI cream, forest, sage, and terracotta palette. Selected day, today, and active filter states now have clearer separation; removed the unused status-filter state and counts.
- Visual follow-up after user reported the changes were hard to see: grouped filters and List/Week into a raised toolbar, added a surfaced week-range navigator, increased selected-day contrast and task-row spacing, and added a date-specific quick-add control beside a non-empty day's heading. No palette changes.
- Active-state color follow-up: replaced forest-green selected Chores buttons with deep terracotta; changed active preview navigation to amber and active preview-shell navigation text to terracotta. Cream and sage surfaces remain unchanged. Verified the rendered `/dev/chores` screen in the local browser.
- Removed the extra plus button beside the selected Week-view day heading; the header Add chore action and empty-day action remain. Verification: lint, typecheck, 477/477 tests, production build, and `git diff --check` PASS. Build still reports the large main-chunk warning.
- Follow-up logic review fixes: optimistic and repository mutations now share generated chore/assignment/availability/exchange IDs; one-time open assignments move when their due date changes; Week view retains explicitly assigned recurring dates after recurrence edits; draft invariants are also validated in the shared operations layer; the review queue shows only pending requests.
- Added regression coverage for operation-level draft validation, one-time rescheduling, recurring assignment visibility after schedule edits, and stable repository IDs.
- Verification: lint PASS; typecheck PASS; 477/477 tests PASS (27 files); production build PASS. Build reports a large-chunk warning (683.88 kB main JS), unrelated to these changes. `git diff --check` PASS.
- Manual visual browser verification not performed.

_Last updated: 2026-12-06 (Chores mobile layout fixes)_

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
| 3 | Developer 03, Prompt 03 — Chores core business logic: types, fair allocation engine, recurrence, status and contribution-point calculations, plus 71 unit tests (9 files / 109 tests total). | 2026-12-03 |
| 3 | Developer 03, validation pass — input validation hardening for allocation (workload, config, availability, prior-assignment dates) and contribution points; 31 new validation/regression tests (140 total). | 2026-12-03 |
| 4 | Developer 03, Prompt 04 — Chores UI: dashboard, chore list with filters, create/edit form with validation, detail modal with completion, fair-allocation tab, cleaning schedule, contributions and history, demo data layer, plus 27 RTL tests (10 files / 167 tests total). | 2026-12-03 |
| 5 | Developer 03, Prompt 05 — integrated the existing Chores page into the shared development preview at /dev/chores (placeholder replaced with ChoresOverviewPage; status row updated; no Chores code refactored). | 2026-12-05 |
| 6 | Developer 03 — MUJI-inspired Chores UI redesign: warm neutral palette, friendly copy, subtle animations, bottom sheets, all Chores-scoped (no shared token/component changes); business logic untouched. | 2026-12-05 |
| 7 | Developer 03 — Home screen + app-shell preview redesign: top bar ("Our home" + Demo pill + avatar), 4-destination preview navigation (Home/Chores/Money/House), Home screen (greeting, Today/Money/House cards), friendly Money/House empty states — all preview-scoped, demo provider mounted once and shared by Home and Chores. | 2026-12-05 |
| 8 | Developer 03 — Chores screen redesign: three sections (To do / Who's next? / Team), grouped chore list (Late/Today/This week/collapsible Done) with checkbox rows, member avatars, friendly date/late labels, cleaning schedule preserved behind an expander — engine, recurrence, points and demo state untouched. | 2026-12-05 |
| 9 | Developer 03 — responsive polish pass: one header per screen, shared avatar colours across headers, missed-recurring-occurrence collapse with "Missed yesterday" notes, outside-card sentence-case headings, split late styling, bottom-nav CSS fix (button styling now applies); all logic untouched. | 2026-12-05 |
| 10 | Developer 03 — Part A desktop layout fix: two-column grid app (240px sticky sidebar + fluid column), 960px centred content, button-aware sidebar nav styling, user at sidebar bottom with top bar hidden on desktop, Home two-column layout; mobile unchanged. | 2026-12-05 |
| 11 | Developer 03 — Part B Week View: List/Week switch, Monday-start week navigation with day pills (mobile) and member×day rota grid (desktop), engine-driven recurring occurrences shown without creating assignments, create-form date prefill; Cleaning schedule section removed (engine and utilities preserved). | 2026-12-05 |
| 12 | Developer 03 — Stage 2: production /chores integrated with the shared auth and active-household context (ChoresPage + useHouseholdChoresState adapter + todayMYT); ModulePlaceholderPage replaced in routes.tsx; ChoresPageProvider accepts an injectable stateSource; ready-state gating, (userId+householdId) scoping with reset-on-switch, stale-mutation scope guard; /dev/chores demo untouched; 10 new integration tests (chores-integration.test.tsx). Persistence NOT implemented — awaits approved chores schema (00020–00029 reserved); session-local state is clearly labelled unsaved. | 2026-12-05 |
| 13 | Developer 03 — Stage 3: business logic separated from data access — new src/chores/ domain module (repository-types.ts ChoresRepository interface; operations.ts single-source pure operations; sessionLocalChoresRepository.ts non-persistent implementation; today.ts moved from pages); useChoresDemoState and useHouseholdChoresState both delegate to the shared operations (demo and production adapters now differ only in data source/scope guard); adapter gains optimistic-commit + localRevision so a late repository load can't clobber a fresh mutation; docs/CHORES_SCHEMA_REQUIREMENTS.md records the future schema/concurrency/RLS/RPC requirements (00020–00029, approval pending); 16 new tests (chores-repository.test.ts, 432 total). Core algorithms in src/utils/chores/ untouched. | 2026-12-05 |
| 14 | Developer 03 — Stage 4: complete, reviewable database design proposal delivered in docs/CHORES_DATABASE_DESIGN_PROPOSAL.md (tables chores/chore_assignments/chore_availability with partial unique open-occurrence index and composite FKs, select-only client grants, seven SECURITY DEFINER RPCs, RLS via the deployed Core helpers, migration sequence 00020–00029 with verification steps, nine open decisions and documented risks). Cross-checked against the actual implementation and the deployed Core migrations — no invented function signatures. DESIGN ONLY: no migration files, no schema/type changes, no SQL executed, nothing deployed. | 2026-12-05 |
| 15 | Developer 03 — Phase 1–5 feature completion (local/session-state only, no DB): (1) reversible chore archival with confirm sheet + open-assignment retirement, history/points preserved; (2) intentional unassigned chores (null assignee, no fake ids) with "Up for grabs" rows and an explicit assign sheet (engine suggestion + availability aware); (3) description persisted through create/edit/display (≤500 chars); (4) recurring-edit policy fixed — open assignments keep their own due dates (old bug re-dated every open row); (5) missed occurrences actionable in List and Week views (explicit user action only, original due date kept, duplicates refused); (6) availability workflow (submit/approve/reject/revoke, admin/owner-gated in production via household role, demo labelled); (7) Chore Exchange module 09 (request → target decides → reassign only on accept, full conflict guards). 472 tests total. | 2026-12-06 |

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
| 07 | Smart Chore Management | Feature-complete at session-local level (create/edit/archive/unassigned/description/recurrence/missed occurrences, Developer 03); persistence awaits approved schema (00020–00029) |
| 08 | Intelligent Chore Allocation | Feature-complete at session-local level — engine + UI + availability submit/approve/reject/revoke workflow (Developer 03); persistence awaits approved schema |
| 09 | Chore Exchange | Feature-complete at session-local level (request/accept/reject/cancel + conflict guards, Developer 03); persistence awaits approved schema |
| 10 | Student Lifestyle Mode | Implemented at session-local level (Exam/Assignment = reduced load, Semester break/Away = excluded, approval via the availability workflow; Developer 03); persistence awaits approved schema |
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

## Part B: Chores Week View (Developer 03 — 2026-12-05)

Timetable-style Week View inside Chores → To do. All work in Developer 03-owned files. **Recurrence engine, allocation engine, points logic and demo state untouched; the existing completion handler is the only completion path.**

### Files created

- `src/pages/chores/WeekViewData.ts` — pure derivation: per-day schedule from the existing `getOccurrences` engine + recorded assignments matched by `(choreId, dueDate)`. Occurrences without a record render as "Up for grabs" (source: `occurrence`) — **no assignments are created, duplicated or awarded points** by opening the view.
- `src/pages/chores/WeekView.tsx` — the view: week-range label with prev/next arrows (Monday-start weeks; navigating away selects Monday, returning to the current week re-selects today — the one shared `state.currentDate` source); mobile day pills (weekday label, date, ≤4 chore dots — soft-red for late — with "+N" overflow; today's pill dark-green with white text, other selected days outlined); selected-day detail reusing the existing `ChoreCard` row (checkbox, title, due+points, avatar) for recorded assignments plus informational "Up for grabs" rows for virtual occurrences; desktop rota grid (one row per member + "Up for grabs", Mon–Sun columns, today's column outlined dark-green, chips with title+points — late soft-red, completed greyed with tick; clicking a recorded chip opens the existing detail sheet; virtual chips are non-clickable).

### Files modified

- `src/pages/chores/ChoresOverviewPage.tsx` — List/Week view chips (List default); Week View mounted in To do; **"Cleaning schedule · 4 weeks" section removed** (Week View replaces its scheduling purpose; the `ChoreSchedule` component, recurrence engine and tests all remain in the codebase); create-form prefill (`openCreate(date)` → due-date prefilled in the existing sheet).
- `src/pages/chores/chores-page-context.ts` — pure week helpers (`getWeekBounds`, `getWeekDates`, `addWeeks`, `WEEKDAY_LABELS`), date-only math, no new date constants (today = `state.currentDate` = `DEMO_CURRENT_DATE`).
- `src/components/chores/ui/chores.css` — week pills/dots/rota/chips styles; rota scrolls horizontally *inside* its card (min-width 880px, `overflow-x: auto`, sticky member-name column); mobile pills hidden ≥1024px, rota hidden <1024px; reduced-motion respected.
- `src/pages/home/home.css` — one-line fix: `min-width: 0` on `.homi-app-body` (the rota's 880px min-width otherwise expanded the grid track and caused genuine page-level horizontal overflow at 1280px — found and fixed during verification).
- `src/tests/chores-ui.test.tsx` — 29 tests: new Week View cases (recurring occurrences + range label, week navigation Monday/today rules, List switch-back, virtual "Up for grabs" rows, empty-day state + prefill via a no-chores harness — daily demo chores recur forever, so empty days aren't reachable by navigation in demo data).

### Verification (2026-12-05)

- `npm run lint`: PASS. `npm run typecheck`: PASS.
- `npm run test`: **181/183** — all 29 chores-UI tests; only the 2 pre-existing `supabase-config.test.ts` failures remain (unrelated).
- `npm run build`: PASS. `node scripts/verify-preview-exclusion.mjs`: PASS.
- Browser (all six widths): **375/393/430px** — seven equal day pills fit, today (Thu) dark-green selected, red late-dots Mon–Thu vs grey future dots, "Thu · 2 chores" + existing rows, bottom nav fixed, no overflow. Week navigation verified in-browser: next week → "7 – 13 Dec" with Monday selected; back → "30 Nov – 6 Dec" with Thursday (today) re-selected; selecting Saturday shows its 4 chores incl. 3 "Up for grabs" virtual rows; completing a chore from the day detail works through the existing handler (row becomes "Done · Today", no re-award). **1024/1280/1920px** — rota grid renders 6 rows (4 members + Up for grabs) × 7 day columns, 20 chips (11 virtual, 2 completed with ticks), today's column highlighted, internal horizontal scroll (979px content in 880px card), sticky name column, **no page-level overflow** after the `min-width: 0` fix. Sidebar/layout from Part A unchanged.

### Known limitations

- Virtual occurrences (recurring, no recorded assignment) display as "Up for grabs" and cannot open the detail sheet or be completed from Week View — completing them requires an assignment, which the view deliberately never creates. The List view's collapse still treats the same data differently (latest occurrence per chore); both views are read-consistent with the engine.
- The empty-day state ("Nothing planned for this day" + Add chore with prefill) is unreachable in demo data via navigation (daily chores recur indefinitely) — covered by a direct component test instead.
- Availability (Away) is respected by allocation but not visualised in the rota.



Desktop (≥1024px) layout correction, all within Developer 03-owned files (`home.css`, `AppShell.tsx`, `HomeScreen.tsx`). **No business logic, mobile layout, shared files or other developers' modules changed.** No cross-developer approval was required: the fixed sidebar previously overlapped the preview banner because it pinned to the browser window; the new grid keeps the sidebar inside the app container, below Developer 01's preview banner.

### Changes

1. **`.homi-app` → two-column grid** (`grid-template-columns: 240px 1fr`). Sidebar is `position: sticky; top: 0; height: 100vh; align-self: start` — attached to the app container, scrolls with the page, never fixed to the window. The old `17rem` body padding is removed; `.homi-app-body` is `grid-column: 2`, `max-width: 960px`, `justify-self: center`, `padding: 1.5rem 2rem 3rem` (32px horizontal).
2. **Sidebar nav styling for both `a` and `button`** — horizontal icon+label rows, left-aligned, 14px/500, 44px height, rounded hover background, full-width click area, browser button styles reset (border 0, background transparent, font inherit, cursor pointer). Active item: cream background, dark-green text, weight 600. Keyboard interaction and labels unchanged.
3. **No duplicate desktop header** — the sidebar now carries the brand at top and the current user's avatar + name ("Ben") at the bottom (`margin-top: auto`, hairline divider). The mobile top bar is `display: none` on desktop (it only ever rendered on Home and would duplicate the sidebar). Mobile header/bottom-nav untouched.
4. **Home two-column desktop layout** — `.home-two-col` grid `3fr 2fr` (≈60%/40%): greeting + Today card left; Money and House cards stacked right. Below 1024px the classes are inert (single column preserved).
5. **Chores desktop** — the segmented control was already `inline-flex` (natural width, not stretched — 272px measured); lists fill the available content column (544px at the 608px column). No change needed beyond the grid.

### Verification (2026-12-05)

- `npm run lint`: PASS. `npm run typecheck`: PASS.
- `npm run test`: **177/179** — only the 2 pre-existing `supabase-config.test.ts` failures (unrelated, predate all Developer 03 work).
- `npm run build`: PASS (JS 330.55 kB gzip 103.94 unchanged). `node scripts/verify-preview-exclusion.mjs`: PASS.
- Browser-verified at all six widths. **1024/1280/1920px**: `.homi-app` grid `240px <track>`, sidebar sticky at top 0 with 100vh height, body max-width 960px centred (x=776 at 1920), top bar hidden, sidebar footer shows Ben, Home two-column renders (312px/208px at the 608px column), Chores segmented control natural width with full-width lists, no horizontal overflow. **375/393/430px**: app is flex, sidebar `display: none`, bottom nav `position: fixed`, single-column Home, no overflow — mobile layout unchanged.



Focused polish pass over the Home and Chores redesigns. **No business logic, engine, recurrence or state changes.**

### Changes made

1. **One header per screen** — the "Our home" top bar now renders on the Home view only (`AppShell` conditional). The Chores screen keeps its single header: "Chores" title left, 44px terracotta "+" and the current member's avatar (fixed blue, with ring) right.
2. **Consistent avatar colours everywhere** — the Home top bar and desktop sidebar now use the shared `ChoreAvatar` component with the fixed member-colour map (previously a separate dark-green circle). One avatar system, no duplicates.
3. **Recurring chores in To do** — new presentation-only `collapseRecurringOpenCards` (in `chores-page-context.ts`): for daily/weekly chores only the latest open occurrence renders per chore; earlier missed ones become a note on that row ("Missed yesterday", "2 days ago (+1 more)"). One-time/monthly chores and all completed occurrences pass through untouched; **no assignment records are modified** and the recurrence engine is unchanged. A real bug found and fixed here: the first version dropped all passthrough (one-time/monthly) rows — covered by tests now.
4. **Late styling split** — only the "N days late" segment uses soft red; "· N pts" stays neutral grey (spans split in `ChoreCard`).
5. **Section headings outside the cards** — "Late · 3", "Today · 2", "This week · 5", "Done · N" render as small sentence-case labels above each white card; "Late" in soft red; cards contain only rows; Done stays collapsed by default.
6. **Bottom navigation CSS fix** — the nav styles targeted `a` elements while the shell renders `button`s, so flex/44px/colour/active styling silently didn't apply. Now both selectors are styled; nav is `position: fixed; bottom: 0` on an untransformed root, `env(safe-area-inset-bottom)` padding, 44px targets, and body bottom padding 6.5rem (104px vs 70.5px nav height — clearance verified).
7. **One shared date source** — verified: every Home/Chores chore date derives from `state.currentDate` = the single `DEMO_CURRENT_DATE` constant (2026-12-03); the greeting is the only real-clock element (Asia/Kuala_Lumpur, via existing datetime utilities). Date-only YYYY-MM-DD handling preserved everywhere.

### Shared-file approval dependencies (NOT modified)

- **Preview banner <640px collapse** ("Demo preview" + Dev menu): `src/dev/DevPreviewLayout.tsx` is Developer 01's shared file — reported as a dependency, not changed. The desktop banner is unchanged as required.
- No other shared file was touched; production routing/layout, Finance, Household, auth and Supabase all unchanged.

### Verification (2026-12-05)

- `npm run lint`: PASS. `npm run typecheck`: PASS.
- `npm run test`: **177/179** — all 25 chores-UI tests (incl. new missed-note and heading-placement cases) and all home/preview tests pass; only the 2 pre-existing `supabase-config.test.ts` failures remain (unrelated, predate all Developer 03 work).
- `npm run build`: PASS — CSS 29.12 kB (gzip 6.14), JS 330.55 kB (gzip 103.94).
- `node scripts/verify-preview-exclusion.mjs`: PASS.
- Manual browser verification: 375/393/430px — no horizontal overflow (scrollWidth = clientWidth at each width); bottom nav `position: fixed` and stays at viewport bottom while scrolling (navBottom 852 = viewport height before and after scroll); content clears the nav (last element bottom 747 vs nav top 781); Chores shows one header (0 top bars, sidebar `display: none`) with "+" and avatar; "Missed yesterday" note renders on the dishes row; completing a chore moves it to "Expand done" (8 completed) and no completed row shows a late label (the one "2 days late" in view belongs to the still-open kettle row — correct). Desktop 1280px: sidebar visible, bottom nav hidden, no overflow.



Three-section presentation redesign of the Chores screen, in the same visual identity as the Home screen (cream canvas, white cards, terracotta accent, dark green). **Presentation only** — the fair-allocation engine, recurrence engine, points logic, duplicate-completion prevention and demo state are untouched.

### Structure

- **Header**: large "Chores" title + round terracotta "+" button (`aria-label="Add chore"`) opening the existing create sheet.
- **Three sections** (segmented control): **To do** / **Who's next?** / **Team**. The former Overview/Schedule/Allocate/Contributions tabs map onto these (see below).
- **To do**: Everyone/Mine filter chips (dark-green selected state), then white section cards grouping open chores — **Late** ("4 days late" in soft red, never on completed rows), **Today**, **This week** — plus a **Done · N** section collapsed by default and expandable. Each row: round checkbox (dashed = up for grabs, terracotta-filled = completed), name, friendly due label + points, fixed-colour member avatar. The **cleaning schedule** (full recurrence expansion) is preserved behind its own expander below the groups.
- **Who's next?**: the existing fair-allocation UI, re-skinned ("Suggest someone", "Fair share", avatars, the engine's own explanation, Apply). Engine calls (`onSuggest`/`onApply`) unchanged.
- **Team**: contribution summary (meters) + history, now with avatars and no long explanation paragraphs.
- **Demo banner** replaced by a small "Demo household" line with an info-icon tooltip ("Fictional household — changes are not saved.").
- Due labels: Today / Tomorrow / weekday ("Sat") within the week / "15 Dec"; no years, no "overdue"/"pending"/"completed" badges; unassigned → "Up for grabs" pill (dashed checkbox, no empty avatar).
- All Chores components read the same single demo date source (`DEMO_CURRENT_DATE` via `state.currentDate`); the greeting on Home remains the only real-clock element. Date-only YYYY-MM-DD handling preserved (new `getChoreDayDiff`/`formatDueLabel`/`formatLateLabel` helpers in display.ts use pure calendar-date math).

### Files Modified / Created

- `src/utils/chores/display.ts` — added `getChoreDayDiff`, `formatDueLabel`, `formatLateLabel` (pure date helpers; existing exports unchanged).
- `src/components/chores/ui/Avatar.tsx` + `avatar-colors.ts` (new) — fixed member colours (Amirah coral, Ben blue, Chloe green, Dev amber; taupe fallback), current-user ring; non-component exports split per react-refresh.
- `src/components/chores/ui/chores.css` — Home-palette variables, section/row/chip/expander/avatar/tooltip styles, all animations entrance-only with reduced-motion kill-switch.
- `ChoreCard.tsx` (row presentation), `ChoreFilters.tsx` (Everyone/Mine chips), `AllocationSuggestion.tsx`, `ContributionSummary.tsx`, `ChoreHistory.tsx`, `ChoreSchedule.tsx` (completed rows never late; friendly labels; avatars; "Up for grabs"), `ChoresOverviewPage.tsx` (header, 3 sections, grouping, collapsible Done + schedule).
- `src/tests/chores-ui.test.tsx` — rewritten for the new structure: 24 tests covering grouping, Done expand/collapse, completed-never-late, friendly late labels, filters, row completion + single award, detail sheet, create/edit validation + flow, schedule accessibility, fair-share suggest/explain/exclude/apply, Team totals/history.

### Verification (2026-12-05)

- `npm run lint`: PASS. `npm run typecheck`: PASS.
- `npm run test`: **176/178** — 24/24 chores-UI tests pass; the only failures are the 2 pre-existing `supabase-config.test.ts` tests (unrelated, predate all Developer 03 work).
- `npm run build`: PASS — CSS 29.09 kB (gzip 6.14), JS 330.55 kB (gzip 103.94).
- `node scripts/verify-preview-exclusion.mjs`: PASS.
- Manual browser verification (dev server, 375px): three sections render with the grouped list (Late 3 / Today 2 / This week 5, friendly labels, avatars); row-checkbox completion works (Late → Done, "Expand Done · 8"); expanded Done rows show "Done · 1 Nov" style labels and **zero** late labels (Descale the kettle fixed); "Who's next?" runs the original engine (Dev suggested with the engine's explanation); Team shows avatars, meters and history (+8 pts after the manual completion). Desktop 1280px: no overflow, content centred. In-app-browser coordinate clicks remained flaky (environment); locator clicks worked and all flows are covered by the RTL suite.

### Known limitations

- The engine's explanation text is still system-generated ("member-4 was selected because their workload score…") — kept verbatim per the "engine explanation preserved" requirement; a friendlier paraphrase would mean altering the engine's message contract.
- The shared preview banner above the shell still shows developer-facing text (Developer 01 owns it; listed as an approval dependency since the Home-screen redesign).
- `getRelativeDaysLabel` (older helper) is still used by `ChoreDetail` and the Home Today card; both now render friendlier phrasing at the call site.



## Home Screen and App-Shell Redesign (Developer 03 — 2026-12-05)

User-facing app-shell and Home screen in the permitted development preview. **Production routing, shared AppLayout/BottomNav/SidebarNav, auth and Supabase are untouched.**

### Ownership decision (important)

The requested top bar, 4-tab bottom navigation (Home/Chores/Money/House), "Money" label and House page are *shared app-shell* changes in production terms — Developer 01 owns `src/components/layout/` and `src/routes/routes.tsx`, and the label set differs from the existing 5-tab production navigation. Per the "wait for approval" rule, none of that was modified. Instead the new shell lives **inside the Developer 03 preview** (`/dev/chores`): the shell is a preview-owned component that renders inside the existing shared DevPreviewLayout, so `/dev/finance`, `/dev/household` and all other preview routes keep working unchanged. The production `/home`, `/finance`, `/chores` routes and the shared bottom nav are exactly as before. Dependencies needing Developer 01 approval to reach production are listed under "Shared-file changes required" below.

### Files Created

- `src/pages/home/home.css` — app-shell theme (cream canvas, white cards, terracotta accent, dark-green active states, taupe hairlines; top bar, bottom nav with safe-area insets and 44px targets, desktop sidebar ≥1024px, centred 720px content, meters, checkboxes, empty states, entrance animations, reduced-motion kill-switch). Plain CSS, no new dependency.
- `src/pages/home/greeting.ts` — MYT time-based greeting + long date + initial helpers (non-component file per react-refresh rule).
- `src/pages/home/AppShell.tsx` — preview-owned shell: slim top bar ("Our home" + "Demo" pill + avatar with ring), mobile bottom nav (Home/Chores/Money/House) and desktop sidebar, view switching via render prop.
- `src/pages/home/HomeScreen.tsx` — greeting (real system time in MYT, current member's name), Today card (the user's open chores due today-or-earlier plus next two, round checkboxes, "N of M done", terracotta meter, "+pts earned" feedback, "All done for today 🎉" when finished — all via the existing demo provider's `completeChore`, no duplicate completion system), Money and House cards with friendly empty states (no invented data).
- `src/pages/home/MoneyView.tsx` — "Shared bills are coming soon" empty state + the five user-facing section names (Overview/Bills/Expenses/Payments/History). Developer 02's Finance module not integrated; no financial records invented.
- `src/pages/home/HouseView.tsx` — "House notes are coming soon" empty state. Developer 04's Household module not integrated.
- `src/tests/home-ui.test.tsx` — 8 RTL tests: shell contents, four destinations, view switching, "Finance" label absent, greeting/date, today summary, completion + single points award, re-press does not re-award, empty states, no developer-facing text in the shell content.

### Files Modified

- `src/pages/chores/ChoresOverviewPage.tsx` — added `ChoresOverviewView` export (the inner view without its own provider) so the preview shell can mount `ChoresPageProvider` once and share it between Home and Chores. `ChoresOverviewPage` (with provider) is unchanged in behaviour; all existing tests still target it.
- `src/dev/previews/ChoresPreview.tsx` — now mounts the shell: `ChoresPageProvider` (exactly once) → `AppShell` → Home/Chores/Money/House views.
- `src/dev/previewFeatures.ts` — Developer 03 row only: now "Available in preview · Home, Chores, Money and House with demo data" (no developer-facing "mounted"/"Developer 03" wording).

### Shared-file changes REQUIRED for production (awaiting Developer 01 approval — not made)

1. `src/components/layout/nav-items.ts` + `AppLayout.tsx` + `Navigation.tsx` — replace the production 5-tab navigation (Home/Finance/Chores/Household/Profile) with the 4-destination shell (Home/Chores/Money/House) and the new top bar.
2. `src/routes/routes.tsx` — production route/label alignment (Money/House naming, `/home` content).
3. `src/dev/DevPreviewLayout.tsx` — the shared preview banner still says "No authentication session. No database connection." (developer-facing). It frames every preview page including this one; Developer 01 owns it. Inside my shell that text is not repeated, and the small "Demo" pill is used instead.
4. Demo data source — the Home greeting uses real system time while the Today list uses the demo's fixed 2026-12-03 observation date (so demo statuses stay deterministic); the production version should use the real current date/household once Module 01 lands.

### Verification (2026-12-05)

- `npm run lint`: PASS. `npm run typecheck`: PASS.
- `npm run test`: **179/181** — all 8 new home-ui tests, all 27 chores-UI tests and all 6 preview-isolation tests pass; the only failures remain the 2 pre-existing `supabase-config.test.ts` tests (unrelated, predate all Developer 03 work).
- `npm run build`: PASS — 2228 modules; CSS 29.45 kB (gzip 6.20), JS 330.55 kB (gzip 103.94).
- `node scripts/verify-preview-exclusion.mjs`: PASS — no preview modules in production JavaScript.
- Manual browser verification (dev server): 375px — Home renders (greeting "Good evening, Ben" + real MYT date "Saturday 5 Dec", Today card 0/3, Money/House cards, 4-tab nav); completing a chore from the Today card works ("1 of 3 done", meter fills, checkbox ticks, "+10 pts earned", row struck through); Money and House views show the friendly empty states; Chores view shows the full Chores page inside the shell with shared state (Ben 55 earned / 35 outstanding, 8 finished). 393px and 430px: no horizontal overflow (scrollWidth = clientWidth). Desktop 1280px: sidebar visible, bottom nav hidden, content centred at max-width 720px, no overflow. In-app-browser click automation needed coordinate fallbacks (environment limitation, as previously documented); all interaction logic is covered by the RTL suite.



Visual/UX redesign of the Chores interface only. **No business logic, fairness algorithm, recurrence, points, demo data, shared components, global tokens, routing, auth or Supabase code was changed.**

### Approach

The Chores UI was hard-wired to the shared `src/components/ui` library (forest/sage/mint tokens), which must not be modified. So the redesign is entirely Chores-scoped: a new `src/components/chores/ui/` presentation layer (CSS file + primitives) carries the MUJI palette — warm ivory `#F7F4ED` canvas, oat `#E9E1D4` panels, sand `#D5C6B2` secondary surfaces, taupe `#A99A88` hairlines/secondary, charcoal `#393631` text, muted terracotta `#B87961` as the only accent. No green anywhere. A `.chores-scope` wrapper applies the palette and ivory canvas inside the page container without touching the global `@theme`.

### Files Created

- `src/components/chores/ui/chores.css` — Chores-local theme (palette custom properties, buttons, panels, pills, chips, notes, inputs, segment/tabs, bottom sheet, meter, empty-state line art, keyframes) with a global `prefers-reduced-motion` kill-switch. Plain CSS, no animation library.
- `src/components/chores/ui/ChoresUI.tsx` — Chores-local primitives: `ChoreButton` (primary/quiet/ghost), `ChorePanel`, `ChorePill`, `ChorePointsChip`, `ChoreField`/`ChoreSelect` (labelled, a11y error wiring, forwardRef), `ChoreSheet` (mobile bottom sheet → centred card ≥640px; fade-in overlay, slide-up entrance, Escape/backdrop close, focus trap, body scroll lock — the Chores-scoped replacement for the shared Modal so the shared component stays untouched), `ChoreEmpty` (warm line-art SVG illustrations: box/leaf/calendar/sprout).
- `src/components/chores/ui/index.ts` — barrel.

### Files Modified (Chores-scoped)

- All 9 components in `src/components/chores/` restyled to the new primitives/palette; completed items get a soft strikethrough.
- `src/pages/chores/ChoresOverviewPage.tsx` — `.chores-scope` wrapper, underline tabs, header with checkmark roundel + "Let's keep our home tidy", friendly copy.
- `src/pages/chores/ChoresPageProvider.tsx` — one behavioural change, animation-related only: `completeChore` no longer force-closes the overlay; `ChoreDetail` records completion (via the same existing `onComplete` path — points awarded exactly once) then plays the beat and closes itself after ~0.9s. Duplicate completion remains impossible (button disappears once completed; parent's own guard unchanged).
- `src/tests/chores-ui.test.tsx` — 6 assertions updated to the new friendly copy ("All caught up!", "earned/still to do", "The rhythm of the house"); all roles/labels/test-ids preserved. 27/27 pass.
- (`ChoresPreview.tsx`, `previewFeatures.ts`, Prompt 05 integration changes — from the earlier task, uncommitted.)

### Animations Implemented (all entrance-only, ≤450ms, reduced-motion safe)

- **Completion beat**: checkbox fills terracotta, title strikes through, "+N pts earned" chip pops in, sheet closes ~0.9s later; points are recorded synchronously at click time (never delayed).
- **Dashboard entrance**: cards fade up 8px with ~45ms stagger.
- **Tab/page transitions**: 180ms fade on panel content.
- **Sheets**: overlay fade-in + slide-up entrance (220ms); instant close (no exit animation, so closes are deterministic).
- **Progress meters**: width transition 450ms; dashboard "earned" number eases to new value over 450ms (instant under reduced motion).

### Verification (2026-12-05)

- `npm run lint`: PASS. `npm run typecheck`: PASS.
- `npm run test`: **171/173** — all 27 chores-UI tests pass; the 2 failures are the pre-existing `supabase-config.test.ts` pair (unrelated, verified pre-existing via `git stash` during Prompt 05).
- `npm run build`: PASS — 2228 modules; CSS 28.77 kB (gzip 6.11), JS 330.55 kB (gzip 103.94) unchanged.
- `node scripts/verify-preview-exclusion.mjs`: PASS.
- Manual browser verification (dev server): mobile 360×720 — overview/chore list/schedule/allocate tabs, detail sheet, create sheet all render in the new palette; **no horizontal overflow** (scrollWidth = clientWidth = 360); completion beat captured mid-animation (checkbox, "+10 pts earned", strikethrough, "Well done!"); sheet auto-closes and state updates verified (Ben 45→55 earned, 45→35 outstanding). Desktop 1280×800 renders the 4-column stat row, no overflow. Create/edit submissions are covered by the RTL suite (env note: in-app-browser click automation became intermittent during this session — a documented environment limitation, not an app defect; the create sheet was visually verified open with all fields).
- Production exclusion unchanged; `/chores` still redirects to `/login`.

## Phase 1–5 Feature Completion (Developer 03 — 2026-12-06)

Five improvements over the Stage 2/3 architecture, all in Developer 03-owned files. **Local/session-state only: no migrations, no SQL, no schema changes, no Core changes, no commits.** Verified after each phase (lint, typecheck, tests, build, preview exclusion).

### Phase 1 — Archive + unassigned chores

- `Chore.archivedAt?: ChoreDateOnly | null` + `isChoreArchived()` in `src/types/chores.ts`; `ops.archiveChore` sets the flag, retires OPEN assignments, preserves completed history and points; idempotent (re-archive is a no-op). All mutations (edit, complete, allocate, assign, exchange) refuse archived chores; derivations (choreCards, openOccurrences, suggestAllocation) exclude them.
- `ChoreAssignment.assigneeId: string | null` — unassigned is represented by the absence of an assignment row (never fake ids). The create form's assignee is optional ("Up for grabs (no one yet)"); validation no longer demands a member. `ops.applyAssignmentToState` is the explicit assign action (replaces the open row for the occurrence; refuses completed occurrences — no history duplication). New `AssignOccurrenceSheet` (member select with Away members disabled + engine suggestion + Assign).
- UI: `ArchiveChoreSheet` (Cancel/Confirm, shows the open to-dos being retired), archive action in `ChoreDetail`, "Up for grabs" rows with an Assign button in the To do list (List + Week views).

### Phase 2 — Description + recurring edit fixes

- `Chore.description?: string` persisted through `createChore`/`updateChore` (empty → undefined), displayed in `ChoreDetail`, collected by the form; validation ≤500 chars in `form.ts`. Existing chores without descriptions unaffected; demo data gained one example description.
- **Recurring edit policy (fixed real bug):** the old `updateChore` re-dated EVERY open assignment to the draft due date, corrupting multi-occurrence chores. New policy: the chore definition is updated; open assignments keep their own due dates and follow the new assignee/points; completed assignments are immutable; occurrence identity `(choreId, dueDate)` + the replace-open-rule prevent duplicates on recurrence changes; archived edits blocked; editing an unassigned chore never silently assigns it. Policy documented in `operations.ts`.

### Phase 3 — Actionable missed occurrences

- `ops.openOccurrences` / `ops.missedOccurrences` (14-day lookback) derive open occurrences of ACTIVE chores via the recurrence engine; an occurrence with ANY assignment record (open or completed) is not "up for grabs" (matches Week View semantics).
- List and Week views render missed/unassigned occurrences as "Up for grabs" rows whose only action is the explicit Assign sheet — viewing never creates records; navigating between views cannot duplicate; assignment keeps the original due date; completion uses the existing handler (points once); archived chores excluded; availability respected (Away members unselectable, engine suggestion).

### Phase 4 — Availability management

- `ChoreAvailability.status?: 'pending' | 'approved' | 'rejected' | 'revoked'` (approved boolean stays the engine's authority).
- Pure ops: `submitAvailability` (own requests, inclusive validated date ranges, reason ≤120 chars, stored pending), `decideAvailability` (admin/owner; decided requests cannot be re-decided), `revokeAvailability` (own requests only; idempotent; immediately stops excluding), `availabilityRequests` (display scoping).
- Production: decision authority = `useActiveHousehold().role` owner/admin (plain members refused with a message). **Demo behaviour, clearly labelled in code:** the demo household has no roles, so every member may decide. Repository: `submitAvailability`/`decideAvailability`/`revokeAvailability` added to `ChoresRepository` + session-local implementation with scope guards.
- UI: `AvailabilityPanel` in Team (submit form with validation, own requests with status pills + revoke, admin review list with Approve/Reject). Only approved periods affect allocation (engine unchanged — verified by tests).

### Phase 5 — Chore Exchange (Module 09)

- `ChoreExchange` made real (`requesterId`, assignment, target, status, dates). State/snapshot/repository all carry `exchanges`.
- Ops with full guards: request — only the assignee, target must be a different household member, assignment open, chore active, one pending request per assignment (no duplicates); accept — only the target, request still pending, assignment re-checked (completed-after-request records a rejection instead of reassigning), reassigns by changing the assignment's assignee only (id, due date, points, completion state preserved — contribution math stays intact); reject — assignment untouched, decision recorded; cancel — requester only, pending only. `visibleExchanges` scopes incoming + own outgoing.
- UI: `ExchangePanel` in Team ("Swap offers" incoming with Take it/Pass, "Your offers" with status + Cancel) + "Offer to swap" in `ChoreDetail` (assignee's own open chores only, target member select). Demo seed: one pending incoming offer for the demo user.
- Repository: `requestExchange`/`acceptExchange`/`rejectExchange`/`cancelExchange` with scope re-validation.

### Files created

`src/components/chores/AssignOccurrenceSheet.tsx`, `ArchiveChoreSheet.tsx`, `AvailabilityPanel.tsx`, `ExchangePanel.tsx`

### Files modified

`src/types/chores.ts` (Chore description/archivedAt, null assignee, availability status, real ChoreExchange), `src/types/chores-ui.ts` (exchanges in DemoChoresState), `src/chores/operations.ts` (archive/assign/open-occurrence/availability/exchange ops + guards), `src/chores/repository-types.ts` (new methods + snapshot.exchanges), `src/chores/sessionLocalChoresRepository.ts` (implementations), `src/hooks/useChoresDemoState.ts` + `src/pages/chores/useHouseholdChoresState.ts` (new mutations; role-gated availability decisions in production), `src/pages/chores/chores-page-context.ts` (archive/assign overlays), `ChoresPageProvider.tsx`, `ChoresOverviewPage.tsx` (open-occurrence rows, assign/archive/exchange wiring, Team panels), `WeekView.tsx` (assign action on virtual rows), `ChoreCard.tsx` (nullable assignee, assign action), `ChoreDetail.tsx` (archive + offer actions, description), `ChoreForm.tsx` (optional assignee), `ChoresDashboard.tsx`/`ChoreSchedule.tsx` (nullable assignee display), `src/utils/chores/form.ts` (optional assignee, description length), `src/utils/chores/demo-data.ts` (exchanges seed, one description), `src/components/chores/index.ts`, tests (`chores-ui.test.tsx` 38, `chores-repository.test.ts` 44, `chores-integration.test.tsx` assertions updated).

### Verification (after each phase and finally)

`npm run lint` PASS (0 errors) · `npm run typecheck` PASS · `npm run test` **472/472** (27 files) · `npm run build` PASS · `node scripts/verify-preview-exclusion.mjs` PASS.

Browser verification (dev server, `/dev/chores`): **375×720** — the To do list stays scannable after the open-occurrence window fix (missed rows + one upcoming unassigned row per recurring chore); the assign sheet opens from a missed occurrence row ("Missed · 26 Nov 2026 · 10 pts", member list, assign disabled until selection, engine suggestion) and assigning to Amirah confirms "now has this chore"; Team renders Swap offers (Chloe's incoming offer), Time away (form + Ben's approved period with Revoke) and Requests to review (Dev's pending request with Approve/Reject after the demo-seed status fix); accepting the swap moves the 10-pt dishes assignment to Ben (45→55 to do) and clears the incoming list; approving Dev's request and revoking Ben's own request work; invalid date ranges show the validation message; the archive confirmation sheet opens from the detail sheet, Cancel keeps the chore, Confirm removes it from the active list. **1280×800** — zero horizontal overflow; **375×720** — zero horizontal overflow; Week View (mobile) shows Monday's 2 "Up for grabs" rows with Assign actions. Environment note: some Playwright role-name clicks timed out (documented IAB flakiness); CUA coordinate clicks and RTL tests cover those paths.

## Prompt 05 Implementation Details (Developer 03 — Chores preview integration)

### Files Modified

- `src/dev/previews/ChoresPreview.tsx` — placeholder replaced: now renders `<ChoresOverviewPage />` imported from `../../pages/chores/ChoresOverviewPage`. No extra provider — `ChoresOverviewPage` already mounts its own `ChoresPageProvider` exactly once, verified in the source.
- `src/dev/previewFeatures.ts` — Developer 03 Chores status row only: `Placeholder · Developer 03 entry pending` → `Integrated · Developer 03 Chores demo mounted`. Finance and Household rows untouched.
- `DEVELOPMENT_PROGRESS.md` (this update).

No Chores feature file, shared preview file, route file, dependency or configuration was changed. No production routing or `ProtectedRoute` change.

### Integration Notes

- Audit of the Chores module (pages, components, `useChoresDemoState`, `utils/chores`, `demo-data`) found **no** Supabase imports, fetch/XHR, auth subscriptions, browser storage (localStorage/sessionStorage), `useEffect`/timers or absolute `/chores` links — no preview-only adapter was needed; the page is self-contained and demo-state-only.
- The mount is the single render of the demo provider: `ChoresPreview` → `ChoresOverviewPage` → `ChoresPageProvider` (once) → `ChoresOverviewInner`. No second provider, no new state container.

### Verification (2026-12-05)

- `npm run lint`: PASS — 0 errors, 0 warnings.
- `npm run typecheck`: PASS — `tsc -b` exits 0.
- `npm run test`: **171 of 173 pass**. The 2 failures are in the pre-existing `src/tests/supabase-config.test.ts` and were verified (via `git stash`) to fail identically on the unmodified tree — they pre-exist this task and are unrelated to it. All 6 dev-preview isolation tests and all 27 chores-UI tests pass, including the render-without-network check (fetch/XHR spies see no calls while `/dev/chores` renders).
- `npm run build`: PASS — 2228 modules; dist CSS 26.04 kB (gzip 5.64), JS 330.55 kB (gzip 103.94).
- `node scripts/verify-preview-exclusion.mjs`: PASS — no `src/dev` module or preview content in production JavaScript.
- Manual browser verification (dev server, 360×720 viewport): `/dev` directory renders with the updated Chores status; `/dev/chores` renders the full Chores page (dashboard counters, demo banner, five tabs); chore creation via the modal form works (18 total / 8 pending after adding "Wipe the kitchen counter"); detail modal + completion works (Chloe 45→53 completed points, "+8 pts" history entry); the completed chore no longer offers a "Mark as completed" action (duplicate completion path is also unit-tested); allocation suggest + explanation + apply works (Wash the dishes re-assigned to Dev, loads updated 40→50 and 83→73); the schedule tab renders 89 recurring occurrences with the applied assignment visible; no horizontal overflow (`document.documentElement.scrollWidth = clientWidth = 360`).
- Production behaviour: with `npm run preview`, `/dev/chores` renders the normal "Page not found" screen and `/chores` redirects to `/login`; on the dev server `/chores` also redirects to `/login` (ProtectedRoute intact).
- Known limitation: in this environment some in-app-browser locator waits timed out on transient UI updates (dialog auto-close after completion, apply confirmation); each was resolved by re-observing the DOM, and all underlying functionality was confirmed working. Edit-chore flow was exercised via the unit test suite (27 RTL tests) rather than repeated manually in-browser.

## Prompt 04 Implementation Details (Developer 03 — Chores UI)

### Files Created

- `src/types/chores-ui.ts` — UI-layer types (demo member/state, form values, history entries) extending — not modifying — the Prompt 03 core types.
- `src/utils/chores/demo-data.ts` — clearly labelled fictional demo household (Amirah, Ben, Chloe, Dev; 9 chores, 17 assignments, approved + pending availability) anchored to the fixed MYT date 2026-12-03 so statuses are deterministic. Not persisted; never mixed with production data.
- `src/utils/chores/display.ts` — presentation-only helpers (date labels, recurrence summaries, relative-day text).
- `src/utils/chores/form.ts` — chore-form validation, delegating the point convention to the core `getPointValueError`.
- `src/hooks/useChoresDemoState.ts` — the single state container: holds demo state in React state and routes every mutation through the core utilities (`getAssignmentStatus`, `getAssignmentPoints`, `allocateChore`, `buildContributionSummaries`). Points are awarded exactly once, from the recorded completion fact; statuses are always derived, never stored. Designed so a future Supabase data source can replace the demo data without changing component props.
- `src/components/chores/` — `ChoresDashboard`, `ChoreCard`, `ChoreFilters`, `ChoreForm` (create/edit, accessible labels, helpful validation messages), `ChoreDetail` (modal with complete/edit actions; duplicate completion refused), `ChoreSchedule` (recurring occurrences via `getOccurrences`, 7-day lookback + 4-week window, status per occurrence), `AllocationSuggestion` (engine-driven suggest + explanation-from-result + apply; "Away" badges; clear no-eligible message), `ContributionSummary` (per-member completed/outstanding with progress bars), `ChoreHistory` (completion log with points), plus `index.ts` barrel.
- `src/pages/chores/` — `chores-page-context.ts` (context + filter helper, non-component exports), `ChoresPageProvider.tsx` (provider), `ChoresOverviewPage.tsx` (mobile-first tabbed page: Overview / Chore list / Schedule / Allocate / Contributions, with create/edit/detail overlays and a demo-data banner), `ChoresListPage.tsx` (standalone alias for a future dedicated route).
- `src/tests/chores-ui.test.tsx` — 27 React Testing Library tests covering all required scenarios (dashboard counters, card contents, filters, form validation, edit, completion + single award of points, view-does-not-award, allocation suggestion/explanation/exclusion/apply, no-eligible engine path, schedule occurrences + statuses, contribution totals, history, empty states).

### Conventions Applied

- No shared files modified: `routes.tsx`, `AppRouter.tsx`, `pages/index.ts`, `components/layout/`, auth, Supabase services untouched (per Prompt 04 §6).
- All business logic reused from Prompt 03 utilities; no duplicated fairness/recurrence/status/points logic in the UI. The allocation explanation is the engine's own `AllocationExplanation.message`.
- react-refresh rule satisfied by separating non-component exports (`form.ts`, `chores-page-context.ts`) from component files.
- Design tokens only (`bg-forest`, `text-sage`, `rounded-card`, `min-h-touch`), Lucide icons, existing `Button`/`TextInput`/`SelectInput`/`Modal`/`Card`/`StatusIndicator`/`EmptyState`/`PageHeader` reused.

### Routing Note (requires Developer 01 approval)

The Chores page is fully self-contained but is NOT yet wired into a route, per the shared-file restriction. Required change (one line, in `src/routes/routes.tsx`):

```tsx
{ path: '/chores', element: <ChoresOverviewPage /> }  // replaces the ModulePlaceholderPage
```

plus the corresponding export from `src/pages/index.ts`. Until approved, `/chores` still renders the placeholder; the Chores UI is exercised through `src/tests/chores-ui.test.tsx`.

### Verification (2026-12-03)

- `npm run lint`: PASS — 0 errors, 0 warnings.
- `npm run typecheck`: PASS — `tsc -b` exits 0.
- `npm run test`: PASS — 10 files, 167 tests (140 pre-existing + 27 new chores-UI tests).
- `npm run build`: PASS — 2227 modules; dist CSS 26.01 kB (gzip 5.63), JS 330.55 kB (gzip 103.94). JS size unchanged because the Chores page is not yet route-wired (see routing note); CSS grew from scanning the new component classes.
- Browser-based 360px visual check not repeated this pass (page not reachable via router yet; jsdom tests cover rendering, a11y roles and touch-target classes).


### Files Created

- `src/types/chores.ts` — Chores-specific types: Chore, ChoreAssignment, ChoreMemberInput, ChoreAvailability, ChoreRecurrence, ChoreExchange (future use), ChoreStatus, Allocation* types, ContributionSummary. Date-only values are "YYYY-MM-DD" MYT calendar dates; points are integers.
- `src/utils/chores/dates.ts` — pure calendar-date helpers (validation, comparison, day/month arithmetic with leap-year and month-length correctness).
- `src/utils/chores/recurrence.ts` — occurrence calculation for one-time/daily/weekly/monthly chores over a configurable window; invalid configurations return structured errors. Anchored monthly derivation avoids clamping drift (Jan 31 → Feb 28 → Mar 31).
- `src/utils/chores/chore-status.ts` — pending/completed/overdue derivation from recorded facts plus an explicit current date (never system time).
- `src/utils/chores/allocation.ts` — deterministic explainable fair allocation: Load Score = completed + outstanding + same-chore recency penalty; eligibility excludes members with approved availability covering the due date; ties broken by longest-without-chore then member-id order. Supports single- and multi-chore batches without mutating inputs.
- `src/utils/chores/contribution.ts` — contribution points (configured integer workload points, awarded on recorded completion), per-member completed/outstanding totals with duplicate-id prevention.
- `src/utils/chores/index.ts` — barrel export.
- `src/tests/chores-allocation.test.ts` (24 tests), `chores-recurrence.test.ts` (18), `chores-status.test.ts` (12), `chores-points.test.ts` (17).

### Conventions Applied

- No React, no Supabase, no shared household/auth imports — Chores-specific input types only.
- Reused the MYT calendar-date convention; no new date library; no new npm packages.
- Allocation constants documented in `DEFAULT_ALLOCATION_CONFIG` (recency penalty 20 pts / 7-day window), overridable per call.

### Validation Hardening (2026-12-03, follow-up pass)

- `allocation.ts`: chore workload points, member completed/outstanding points, allocation config (recency penalty and window), availability period dates (real calendar dates, end not before start), and all `lastAssignedByChore` history dates are now validated before any decision; invalid input returns a clear `no-eligible-members` result with a specific reason instead of silently misallocating or throwing mid-comparison. The tie-breaker uses a validated date accessor.
- `contribution.ts`: new shared `getPointValueError` (finite, integer, non-negative) enforces the integer-point convention; sum functions and `buildContributionSummaries` throw `TypeError` on invalid workload points rather than producing corrupt totals. Duplicate-ID prevention and completion-only rules unchanged.
- Public interfaces unchanged; fairness algorithm, tie-breaking, availability exclusion and batch behaviour preserved (covered by regression tests).
- New tests: 31 (negative/decimal/NaN/Infinity workload points, invalid config, invalid availability dates and inverted ranges, malformed history dates, plus valid-input regression checks).

### Verification (2026-12-03)

- `npm run test`: PASS — 9 files, 140 tests (38 pre-existing + 102 chores: allocation 46, recurrence 21, status 11, points 24).
- `npm run lint`: PASS — 0 errors, 0 warnings.
- `npm run typecheck`: PASS — `tsc -b` exits 0.
- `npm run build`: PASS — 2227 modules, dist output unchanged in size.
- Pre-existing `package.json` / `package-lock.json` modifications on branch `nicole1203` (an `allowScripts` entry) were present before this task and were left untouched.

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
| Unit tests | `npm run test` | **PASS with 2 pre-existing failures** — 171/173 tests pass (11 files: currency 15, datetime 7, supabase-config 1/3†, routing 6, shell 7, chores-allocation 46, chores-recurrence 21, chores-status 11, chores-points 24, dev-preview 6, chores-ui 27). †The 2 supabase-config failures pre-exist Prompt 05 (verified on the unmodified tree via `git stash`) and are environment-related, not caused by preview integration. |
| Lint | `npm run lint` | **PASS** — 0 errors, 0 warnings |
| Type-check | `npm run typecheck` | **PASS** — `tsc -b` exits 0 |
| Production build | `npm run build` | **PASS** — 2228 modules, dist output: index.html 0.86 kB, CSS 26.04 kB (gzip 5.64), JS 330.55 kB (gzip 103.94) |
| Preview exclusion | `node scripts/verify-preview-exclusion.mjs` | **PASS** — no src/dev modules or preview content in production JavaScript |
| Playwright e2e | `npm run test:e2e` | **NOT RUN** — no e2e tests written yet; browser binaries not installed |

**Auth/database disclaimer:** authentication and database integration tests do not exist because those features are not implemented. The passing tests cover only the foundation: formatting utilities, routing redirects, app shell rendering, and missing-Supabase-config handling.

### Browser-Based Mobile Layout Verification (manual, via in-app browser at 360×720)

- `/` landing, `/login`, `/register`, `/nonexistent-page` (404) all render correctly with the Homi design system; screenshots visually confirmed.
- **No horizontal overflow at 360px**: `document.scrollWidth` = `clientWidth` = 360 on `/` and `/register`.
- Protected route `/home` correctly redirects to `/login` (verified in-browser; URL becomes `/login`).
- Desktop (1280×800): landing page renders side-by-side buttons, no overflow.
- Known tooling note: in the in-app browser, Playwright locator clicks time out (environment rendering-layer limitation; screenshots also fail intermittently). Navigation-click behaviour was therefore verified through jsdom unit tests (`shell.test.tsx` — real click events, passing), and in-browser checks were limited to navigation, DOM snapshots, overflow measurement, and screenshots. The bottom navigation bar itself is visible only after authentication is implemented in Module 01, so its visual state was verified via unit tests (all five tabs, ≥44px targets, `aria-current` active state) rather than the live app.

## Known Issues

1. **Chores production persistence not implemented** — the real Chores page is wired into production `/chores` and its data access now goes through the `ChoresRepository` interface (Stage 3), but persistence awaits the approved chores schema (00020–00029 reserved). Data requirements are documented for schema review in docs/CHORES_SCHEMA_REQUIREMENTS.md. Until then the session-local repository keeps state scoped to (currentUser.id, activeHouseholdId), labelled unsaved in the UI.
2. **Git is not installed** on the development machine (`git` is not recognized). No repository is initialised and no commits exist. Install Git before the Version Control requirement can be met.
3. Playwright browser binaries are not installed (`npx playwright install` needed before the first e2e run). No e2e tests exist yet by design.
4. In-app browser click automation is unreliable in this environment (see testing notes above) — a tooling constraint, not an application defect.
5. Recharts is installed but unused (no analytics/charts modules yet — expected at this stage).
6. Chores demo data is React state only (no localStorage/persistence, per the prompt's instruction) — refreshing resets it; this is intentional and clearly labelled in the UI.

## External Configuration Requirements

Not yet provided (the app runs without them; database-dependent features report a clear error):

- Supabase project URL + anon key → `.env` (see `.env.example`). Required from Module 01 onward.
- Vercel account for deployment (Module 19).
- Git installation for version control.

## Outstanding Technical Blockers

None blocking the next prompt. Supabase credentials will become a blocker only when Module 01 requires a live backend.

## Next Steps

Chores (Developer 03): Prompt 05 complete plus MUJI-inspired UI redesign — the redesigned Chores page is mounted at `/dev/chores`; uncommitted, awaiting review. Supabase persistence and production route wiring (`/chores`) remain pending until Developer 01 provides the approved shared interfaces and integration instructions. Chore Exchange workflow (Module 09) not started, per instructions. Do not proceed automatically.

Await the next implementation prompt for Module 01 — Authentication and Household Management, which will also require the Supabase project credentials. Developer 03 should follow the shared preview integration requirements in `docs/DEV_PREVIEWS.md` and `docs/TEAM_DEVELOPMENT_RULES.md`.

## Standalone development preview candidate — 2026-12-05

Adds only DEV-gated /dev, /dev/finance, /dev/chores and /dev/household with labelled placeholders. Authentication remains unimplemented and ProtectedRoute unchanged. See docs/DEV_PREVIEWS.md and docs/TEAM_DEVELOPMENT_RULES.md. No database recovery files, database types, dependency/configuration updates or live credentials are included. Existing project foundation is preserved. Standalone verification PASS: npm ci using unchanged origin/main package and lockfile; lint; typecheck; 44 tests in six files (38 foundation + 6 preview); production build; production preview module exclusion; git diff --check. Exactly 14 allowlisted files changed. No .env, supabase or src/types directory copied. This remains an uncommitted release candidate based on cached origin/main; refresh/rebase/revalidate before release.
