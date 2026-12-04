# Development feature previews

## Purpose and URLs

ProtectedRoute currently sets isAuthenticated=false because production authentication is not implemented. That intentionally redirects /finance, /chores and /household to /login. It was not modified.

Run npm run dev and open the local URL Vite prints, followed by /dev. Routes: /dev directory; /dev/finance; /dev/chores; /dev/household. All three feature entries are explicitly labelled placeholders in this working tree, not claimed implementations. If another dev process owns the project lock, preserve it and choose an unused local port; the verification run used npm run dev -- --host 127.0.0.1 --port 5175 --strictPort --bypass-lock.

Only src/routes/routes.tsx changed in the shared production router: an import.meta.env.DEV conditional adds /dev/* with lazy import('../dev/devRoutes'). All preview modules sit behind that condition; production has no preview route or navigation link. devRoutes.tsx owns the preview layout, directory and three lazy entry modules. It uses a separate navigation bar and existing Card/design tokens, not the authenticated AppLayout. No fake session, JWT, auth provider or database client is created. Current placeholders need no user/household context; existing feature demo providers may keep their own isolated demo state.

## Developer ownership and registration

| Developer | Own preview entry | URL |
|---|---|---|
| 02 Finance | src/dev/previews/FinancePreview.tsx | /dev/finance |
| 03 Chores (nicole1203) | src/dev/previews/ChoresPreview.tsx | /dev/chores |
| 04 Household | src/dev/previews/HouseholdPreview.tsx | /dev/household |

Developer 01 owns src/routes/routes.tsx, src/dev/devRoutes.tsx and the shared layout/directory. Feature developers may replace only their own preview entry and update their corresponding status row in src/dev/previewFeatures.ts. No additional production routing edit is needed. Coordinate the tiny shared status-file edit to avoid conflicts; do not change another developer's entry. Do not switch/merge branches automatically. The preview infrastructure must first be intentionally shared into each branch by the team; these uncommitted local files do not automatically appear on nicole1203.

Developer 03: keep ChoresOverviewPage, the existing Chores page/demo provider, useChoresDemoState and all business logic. In ChoresPreview.tsx import the existing page using its actual export and actual path, then wrap it with the existing provider if the page requires one. If the page already wraps its provider, mount it once. The current checkout lacks that feature implementation, so the provider export name and required props cannot be confirmed here. Adapt this illustrative pattern to actual exports; do not invent a new provider:

    // Illustrative pattern, not a verified drop-in import:
    // import { ChoresOverviewPage } from '../../pages/chores/<actual-file>'
    // import { ActualExistingDemoProvider } from '../../pages/chores/<actual-provider>'
    // export default function ChoresPreview() {
    //   return <ActualExistingDemoProvider><ChoresOverviewPage /></ActualExistingDemoProvider>
    // }

Developer 02 and 04: use the same pattern in FinancePreview.tsx / HouseholdPreview.tsx with your existing page and existing isolated demo provider. Register only preview-safe components: importing a live provider that fetches Supabase is not allowed. Audit effects, fetch/XHR, auth subscription and storage dependencies before mounting. Do not globally modify the shared Supabase client or disable ProtectedRoute to make a page work.

Existing feature components may contain absolute /chores or /finance links. Those still go through production guards. Use an existing supported base-path prop or a preview-only adapter so demo navigation remains within /dev/<feature>; do not redirect all production routes or patch authentication. The central preview accepts nested paths (finance/*, chores/*, household/*) for feature-owned demo subroutes. Test those paths on your own branch after registration.

If your existing demo state needs shared member identifiers, use these identifier conventions (the database handover document is not part of this standalone preview release): userId differs from membershipId; householdId is UUID; shared members have fullName/avatarUrl/role/joinedAt with no private email. Use clearly fictional local-only records and never pass them to Supabase. No production Auth session/JWT may be fabricated. No real household/personal data is permitted.

## Required verification for each integration

Run npm run lint, npm run typecheck, npm run test, npm run build, then node scripts/verify-preview-exclusion.mjs. The exclusion script builds in memory and asserts no src/dev module appears in output chunks and no preview marker/content appears in production JavaScript. Utility CSS may include shared Tailwind classes discovered during source scanning; there are no preview component/route modules in the production JavaScript.

Use npm run dev to verify directory, each preview, its demo interactions, unknown preview paths, and normal protected routes. With npm run preview, all /dev URLs must render the normal Page not found screen, and /chores must still redirect to /login. A Vite SPA may serve HTTP 200 for its fallback HTML; the required result is that preview UI cannot render, not a server-level 404 status.

Original combined-branch verification: lint/typecheck/build PASS; 102 unit tests across 8 files PASS (96 retained + 6 preview tests). The standalone release has its own baseline-only verification recorded in DEVELOPMENT_PROGRESS.md. Preview tests cover each dev entry, no fetch/XHR during rendering, unchanged guard and DEV=false registration exclusion. Browser checks confirmed all four development pages, clickable navigation, /chores login redirect, narrow layout at 360x720 with document scrollWidth=clientWidth=345 (scrollbar accounted for), and production Page not found at all four /dev URLs. Existing routing tests cover landing/login/register/setup/unknown routes. Review the production module-graph check result separately; no preview feature implementation was recreated.

Files created: src/dev/DevPreviewLayout.tsx; src/dev/DevPreviewHome.tsx; src/dev/PreviewPlaceholder.tsx; src/dev/previewFeatures.ts; src/dev/devRoutes.tsx; src/dev/previews/FinancePreview.tsx; src/dev/previews/ChoresPreview.tsx; src/dev/previews/HouseholdPreview.tsx; src/tests/dev-preview.test.tsx; scripts/verify-preview-exclusion.mjs; docs/DEV_PREVIEWS.md.

Files modified: src/routes/routes.tsx; DEVELOPMENT_PROGRESS.md; docs/TEAM_DEVELOPMENT_RULES.md. No dependency, credential, Supabase, database migration, production guard/navigation or other developer feature file changes.


Standalone release verification: PASS lint, typecheck, 44 tests (38 origin/main foundation tests plus 6 preview tests), build and production exclusion using unchanged main package.json/package-lock.json/tsconfig. The combined branch's 102-test result is historical context, not the count for this release.
