# DEVELOPMENT_PROGRESS.md — Homi

_Last updated: 2026-12-05 (Developer 03 — Part B Week View complete)_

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
| 5 | Developer 03, Prompt 05 — integrated the existing Chores page into the shared development preview at /dev/chores (placeholder replaced with ChoresOverviewPage; status row updated; no Chores code refactored). | 2026-12-05 |
| 6 | Developer 03 — MUJI-inspired Chores UI redesign: warm neutral palette, friendly copy, subtle animations, bottom sheets, all Chores-scoped (no shared token/component changes); business logic untouched. | 2026-12-05 |
| 7 | Developer 03 — Home screen + app-shell preview redesign: top bar ("Our home" + Demo pill + avatar), 4-destination preview navigation (Home/Chores/Money/House), Home screen (greeting, Today/Money/House cards), friendly Money/House empty states — all preview-scoped, demo provider mounted once and shared by Home and Chores. | 2026-12-05 |
| 8 | Developer 03 — Chores screen redesign: three sections (To do / Who's next? / Team), grouped chore list (Late/Today/This week/collapsible Done) with checkbox rows, member avatars, friendly date/late labels, cleaning schedule preserved behind an expander — engine, recurrence, points and demo state untouched. | 2026-12-05 |
| 9 | Developer 03 — responsive polish pass: one header per screen, shared avatar colours across headers, missed-recurring-occurrence collapse with "Missed yesterday" notes, outside-card sentence-case headings, split late styling, bottom-nav CSS fix (button styling now applies); all logic untouched. | 2026-12-05 |
| 10 | Developer 03 — Part A desktop layout fix: two-column grid app (240px sticky sidebar + fluid column), 960px centred content, button-aware sidebar nav styling, user at sidebar bottom with top bar hidden on desktop, Home two-column layout; mobile unchanged. | 2026-12-05 |
| 11 | Developer 03 — Part B Week View: List/Week switch, Monday-start week navigation with day pills (mobile) and member×day rota grid (desktop), engine-driven recurring occurrences shown without creating assignments, create-form date prefill; Cleaning schedule section removed (engine and utilities preserved). | 2026-12-05 |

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

Chores (Developer 03): Prompt 05 complete plus MUJI-inspired UI redesign — the redesigned Chores page is mounted at `/dev/chores`; uncommitted, awaiting review. Supabase persistence and production route wiring (`/chores`) remain pending until Developer 01 provides the approved shared interfaces and integration instructions. Chore Exchange workflow (Module 09) not started, per instructions. Do not proceed automatically.

Await the next implementation prompt for Module 01 — Authentication and Household Management, which will also require the Supabase project credentials. Developer 03 should follow the shared preview integration requirements in `docs/DEV_PREVIEWS.md` and `docs/TEAM_DEVELOPMENT_RULES.md`.

## Standalone development preview candidate — 2026-12-05

Adds only DEV-gated /dev, /dev/finance, /dev/chores and /dev/household with labelled placeholders. Authentication remains unimplemented and ProtectedRoute unchanged. See docs/DEV_PREVIEWS.md and docs/TEAM_DEVELOPMENT_RULES.md. No database recovery files, database types, dependency/configuration updates or live credentials are included. Existing project foundation is preserved. Standalone verification PASS: npm ci using unchanged origin/main package and lockfile; lint; typecheck; 44 tests in six files (38 foundation + 6 preview); production build; production preview module exclusion; git diff --check. Exactly 14 allowlisted files changed. No .env, supabase or src/types directory copied. This remains an uncommitted release candidate based on cached origin/main; refresh/rebase/revalidate before release.
