# DEVELOPMENT_PROGRESS.md — Homi

_Last updated: 2026-12-03 (Developer 03 — Prompt 04 Chores UI complete)_

## Current Development Stage

**Stage 1 — Project Foundation (complete).** The React + Vite + TypeScript application foundation is initialised with the Homi design system, reusable UI component library, mobile-first application shell with five-tab navigation, routing foundation with a protected-route guard, safe Supabase client configuration, and MYR/Asia-Kuala-Lumpur formatting utilities. **No business modules or authentication are implemented yet** — placeholder pages are clearly labelled as development placeholders.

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
| 07 | Smart Chore Management | In progress — core business logic and demo-data UI done by Developer 03; persistence and Supabase integration pending |
| 08 | Intelligent Chore Allocation | In progress — deterministic fair allocation engine and allocation UI (suggest + explain + apply) done by Developer 03; availability management and approval workflow pending |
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
| Unit tests | `npm run test` | **PASS** — 10 files, 167 tests passed (currency 15, datetime 7, supabase-config 3, routing 6, shell 7, chores-allocation 46, chores-recurrence 21, chores-status 11, chores-points 24, chores-ui 27) |
| Lint | `npm run lint` | **PASS** — 0 errors, 0 warnings |
| Type-check | `npm run typecheck` | **PASS** — `tsc -b` exits 0 |
| Production build | `npm run build` | **PASS** — 2227 modules, dist output: index.html 0.86 kB, CSS 26.01 kB (gzip 5.63), JS 330.55 kB (gzip 103.94) |
| Playwright e2e | `npm run test:e2e` | **NOT RUN** — no e2e tests written yet; browser binaries not installed |

**Auth/database disclaimer:** authentication and database integration tests do not exist because those features are not implemented. The passing tests cover only the foundation: formatting utilities, routing redirects, app shell rendering, and missing-Supabase-config handling.

### Browser-Based Mobile Layout Verification (manual, via in-app browser at 360×720)

- `/` landing, `/login`, `/register`, `/nonexistent-page` (404) all render correctly with the Homi design system; screenshots visually confirmed.
- **No horizontal overflow at 360px**: `document.scrollWidth` = `clientWidth` = 360 on `/` and `/register`.
- Protected route `/home` correctly redirects to `/login` (verified in-browser; URL becomes `/login`).
- Desktop (1280×800): landing page renders side-by-side buttons, no overflow.
- Known tooling note: in the in-app browser, Playwright locator clicks time out (environment rendering-layer limitation; screenshots also fail intermittently). Navigation-click behaviour was therefore verified through jsdom unit tests (`shell.test.tsx` — real click events, passing), and in-browser checks were limited to navigation, DOM snapshots, overflow measurement, and screenshots. The bottom navigation bar itself is visible only after authentication is implemented in Module 01, so its visual state was verified via unit tests (all five tabs, ≥44px targets, `aria-current` active state) rather than the live app.

## Known Issues

1. **Chores UI not yet routed** — the Chores page is self-contained and fully tested, but wiring it into `/chores` requires Developer 01 approval (one-line change in `routes.tsx`, documented above).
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

Chores (Developer 03): Prompt 04 complete — awaiting review approval. Expected next: integrate the existing Chores implementation with the shared development preview infrastructure at `/dev/chores`. Supabase persistence and production route wiring remain pending until Developer 01 provides the approved shared interfaces and integration instructions. Chore Exchange workflow (Module 09) not started, per instructions. Do not proceed automatically.

Await the next implementation prompt for Module 01 — Authentication and Household Management, which will also require the Supabase project credentials. Developer 03 should follow the shared preview integration requirements in `docs/DEV_PREVIEWS.md` and `docs/TEAM_DEVELOPMENT_RULES.md`.

## Standalone development preview candidate — 2026-12-05

Adds only DEV-gated /dev, /dev/finance, /dev/chores and /dev/household with labelled placeholders. Authentication remains unimplemented and ProtectedRoute unchanged. See docs/DEV_PREVIEWS.md and docs/TEAM_DEVELOPMENT_RULES.md. No database recovery files, database types, dependency/configuration updates or live credentials are included. Existing project foundation is preserved. Standalone verification PASS: npm ci using unchanged origin/main package and lockfile; lint; typecheck; 44 tests in six files (38 foundation + 6 preview); production build; production preview module exclusion; git diff --check. Exactly 14 allowlisted files changed. No .env, supabase or src/types directory copied. This remains an uncommitted release candidate based on cached origin/main; refresh/rebase/revalidate before release.
