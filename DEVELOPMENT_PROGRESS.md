# DEVELOPMENT_PROGRESS.md — Homi

Last updated: 5 December 2026 — documentation-only release remediation.

## Authoritative current stage

Database foundation deployed and sequentially validated. 120 grouped checks PASS, zero FAIL/current BLOCKED (32 prior A/B groups, 87 live continuation checks, one local preservation check; old summary excluded). Lint/typecheck/102 unit tests/build/preview exclusion pass. [Sanitised evidence](docs/LIVE_SUPABASE_VALIDATION_SUMMARY.md).

User-provided authenticated CMD fetch and ls-remote both identified remote main as b015178591efd2c23c3754e0b36fcbd6e3c6a004; local cached ref and detached candidate HEAD match. Original feature/database-foundation remains at 06230fc380d441cf5f4f58bde2e49144f72faff1. Other developer refs/worktrees were not incorporated. No publication is authorised.

Current application dependencies: Auth UI/provider/callback, active-household context/member loader and feature-specific schemas/services. Core infrastructure readiness does not imply production frontend authentication readiness. Hosted concurrency is untested; the ten historical concurrency scenarios were local PostgreSQL with simulated Auth.

The seven deployed migration sources, bundle, application/types/tests/dependencies and original private evidence are unchanged. This remediation modifies documentation only, adds a sanitised summary and public cleanup/publication plans, and prepares an exact private cleanup review outside the candidate. History reconciliation and cleanup remain unexecuted and separately gated.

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
