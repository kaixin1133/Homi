# Module review remediation verification

Date: 7 December 2026 (MYT).

## Candidate and preservation

Base main: 9277baf9615022c8cb7943deebb3758916d92284. Integration branch: fix/review-module-integration. The candidate includes the already independently approved Core hardening commit 8e4e35f196ee12e2b5071091931ef7a764443671 unchanged, plus the reviewed Finance, Chores and Household submissions and isolated corrections. Original PR heads and developer branches remain unchanged. No branch was reset, rebased, force-pushed or deleted.

All 28 approved Core runtime/test paths match Core #9 with LF-normalised checkout comparison; their committed content and historical receipts are preserved. The unavailable original Stage 1 raw snapshot is not reconstructed. No shared database type or dependency/lockfile change is introduced. The old Chores platform-specific allowScripts change is excluded.

## Corrections

- Finance: explicit reload revisions for Retry and successful mutations; empty-state create controls remain mounted; production /finance route and scoped CSS; identity-keyed data/request ownership; corrected expense-update type import and independent payer mapping. Existing account-switch test now rerenders the same page instead of retaining two mounted pages.
- Finance SQL: RLS enabled and anonymous grants revoked in each table-creation migration, closing intermediate migration exposure. Internal reconciliation trigger search paths are empty. Only undeployed Finance proposals are modified; seven deployed Core migrations are unchanged.
- Chores: create and edit assignment paths reject approved time-away conflicts; edits validate every retained/rescheduled open occurrence. Completed history and valid rescheduling remain preserved.
- Household demo: description-only facility edits persist and identical edits remain idempotent. Preview compilation is awaited during guarded setup, not hidden with longer timeouts or fake DOM assertions.
- Database follow-up: concurrency fixtures target and assert the departing member membership instead of deleting the owner. Bundle regenerated from source. Existing #12 SQL corrections (55000, reason-masking view, mandatory expected assignee, availability revalidation) are included.
- Integration: combined migration inventory (00001–00007, 00010–00013, 00020–00023), manifest, fresh-install bundle, both static test suites, README handovers and preview statuses. Core dashboard/member/profile routes and guards are retained. Historical Chores Revision 1 proposal is explicitly marked superseded; CHORES_CURRENT_DATABASE_CONTRACT.md describes the current SQL.

## Newly executed verification

| Command/check | Actual result |
|---|---|
| npm run test -- --maxWorkers=4 | PASS: 1124/1124 tests across 66 files |
| npm run lint | PASS |
| npm run typecheck | PASS |
| npm run build | PASS: 2368 modules; production JS 575.11 kB (gzip 161.26 kB) |
| node scripts/verify-preview-exclusion.mjs | PASS |
| node scripts/build-database-bundle.mjs --check | PASS: 15 migrations |
| git diff --check / staged whitespace | PASS |
| Committed migration/bundle SHA-256 | PASS: 16/16 entries; all seven Core hashes unchanged |
| Core source/test preservation | PASS: 28/28 approved paths |
| Credential/private-key/token pattern scan | Zero findings in candidate files |
| Final local documentation references | 46 resolved; zero broken |

Focused evidence: Finance refresh/readiness 16/16; Household bookings/preview 61/61; extended Chores repository/UI/availability 104/104; combined previously failing static/preview/greeting/availability cases 163/163. Earlier standalone corrected Household suite passed 404/404. These focused totals overlap with the full suite and must not be added to 1124.

## Actual database execution scope

All execution was against disposable local PostgreSQL 17.12, with a simulated Auth schema. HOMI_PG_BIN pointed to the previously available local binaries; no new software was installed for this validation.

- node scripts/validate-postgresql.mjs: individual 15 migrations and the fresh-install bundle compile; Core/Chores catalogue/behaviour scripts pass; five Core and six Chores schedules per database pass (22 schedules total); pg_dump schemas match. The cluster stopped cleanly.
- node scripts/validate-finance-review.mjs: intermediate RLS checks, transactional expense creation/reconciliation, member payment, outsider isolation, overpayment rejection and payer-only payment deletion pass. The cluster stopped cleanly.

No hosted SQL, Auth setting change, signup/email request, migration repair, db push, cleanup or hosted fixture modification occurred. The historical 120 live Core checks were not repeated and are not claimed as new module coverage.

## Failed attempts retained

The original Household snapshot had 401 PASS / 1 lazy-route failure; its prospective main merge had 445 PASS / 1 failure. The first Finance corrective full run had 595 PASS / 2 FAIL (a malformed grouped-REVOKE assertion and lazy compilation inside a five-second test). The first combined run had 1115 PASS / 5 FAIL: that SQL assertion, one preview timeout, two Household preview timing failures and an ICU punctuation assumption. All were corrected and the complete suite rerun without removing assertions or suppressing rules. The final greeting test checks an exact MYT date and adds boundary cases; the privilege test verifies all four protected tables rather than matching a nonexistent separate statement.

The first Finance local fixture attempt omitted the transaction needed to create a household and owner together; Core correctly rejected it with EXACTLY_ONE_OWNER_REQUIRED. The helper was corrected and rerun. The original #12 fixture failed LAST_OWNER; targeting the actual member fixes the fixture and enables all schedules. #12's original bundle also differed from its sources by blank-line content after LF normalisation; regeneration fixes it without weakening the check.

## Limits and release gates

The build emits a >500 kB main-chunk warning; code splitting is a follow-up, not suppressed. Existing verified dependencies were copied into isolated audit infrastructure after offline npm ci could not obtain every cached package; a fresh online installation was not claimed. No manual-browser or hosted module security/concurrency acceptance was performed. Local Auth simulation is not hosted GoTrue/PostgREST verification.

Chores remains session-local and explicitly unsaved; Household Resources remains a fictional DEV-only preview. Finance production wiring covers its existing expense/bill foundation; demo-only analytics/budget/payment workspace features are not claimed as fully integrated production functionality. Feature-summary dashboard adapters remain pending. Eight new Finance/Chores migrations are NOT deployed. Core history reconciliation, deployment of approved new files and controlled cleanup remain separately authorised operations. Never replay the fresh-install bundle against the existing hosted project.

This combined candidate includes Core PR #9 as a prerequisite; original PR heads still lack the corrections on these isolated branches. Review the corrected integration candidate rather than approving stale original heads. No automatic merge is performed by this remediation.

## Complete candidate inventory

229 paths against recorded main (includes this report). Generated node_modules, build output, local binaries, private state and temporary audit files are excluded. The final published commit/PR are reported in the handover rather than embedding a self-referential commit hash here.

- A — docs/CHORES_CURRENT_DATABASE_CONTRACT.md
- A — docs/CHORES_DATABASE_DESIGN_PROPOSAL.md
- A — docs/CHORES_SCHEMA_REQUIREMENTS.md
- A — docs/CORE_HARDENING_FINAL_VERIFICATION.md
- A — docs/CORE_HARDENING_STAGE2_SHA256_BASELINE.md
- A — docs/CORE_HARDENING_STAGE3_VERIFICATION.md
- A — docs/CORE_HARDENING_STAGE4_VERIFICATION.md
- A — docs/DEV04_ALL_FIVE_MODULES_INTEGRATION_AUDIT.md
- A — docs/DEV04_COMPLETE_DATABASE_DESIGN_HANDOVER.md
- A — docs/DEV04_CORE_INTEGRATION_REQUIREMENTS.md
- A — docs/DEV04_DATABASE_PROPOSAL_COMPARISON.md
- A — docs/DEV04_FINAL_COMPLETION_REPORT.md
- A — docs/DEV04_FIVE_MODULE_DATABASE_MAPPING.md
- A — docs/DEV04_HOUSEHOLD_PROGRESS.md
- A — docs/DEV04_OUTSTANDING_TECHNICAL_DECISIONS.md
- A — docs/DEV04_PHASE1_ACCEPTANCE_CRITERIA.md
- A — docs/DEV04_PHASE1_DATABASE_DESIGN_PROPOSAL.md
- A — docs/DEV04_PHASE2_FACILITY_BOOKINGS_DATABASE_DESIGN.md
- A — docs/DEV04_PHASE2_HOUSE_RULES_DATABASE_DESIGN.md
- A — docs/DEV04_PHASE2_SHOPPING_LISTS_DATABASE_DESIGN.md
- A — docs/DEV04_SERVICE_ERROR_CONTRACTS.md
- A — docs/DEV04_SERVICE_REPOSITORY_CONTRACTS.md
- A — docs/MODULE_REVIEW_REMEDIATION_VERIFICATION.md
- A — docs/REVIEW_CHORES_DATABASE_REMEDIATION.md
- A — docs/REVIEW_CHORES_REMEDIATION.md
- A — docs/REVIEW_FINANCE_REMEDIATION.md
- A — docs/REVIEW_HOUSEHOLD_REMEDIATION.md
- A — scripts/validate-finance-review.mjs
- A — src/auth/useSignOutAction.ts
- A — src/chores/operations.ts
- A — src/chores/repository-types.ts
- A — src/chores/sessionLocalChoresRepository.ts
- A — src/chores/today.ts
- A — src/components/chores/AllocationSuggestion.tsx
- A — src/components/chores/ArchiveChoreSheet.tsx
- A — src/components/chores/AssignOccurrenceSheet.tsx
- A — src/components/chores/AvailabilityPanel.tsx
- A — src/components/chores/ChoreCard.tsx
- A — src/components/chores/ChoreDetail.tsx
- A — src/components/chores/ChoreFilters.tsx
- A — src/components/chores/ChoreForm.tsx
- A — src/components/chores/ChoreHistory.tsx
- A — src/components/chores/ChoreSchedule.tsx
- A — src/components/chores/ChoresDashboard.tsx
- A — src/components/chores/ContributionSummary.tsx
- A — src/components/chores/ExchangePanel.tsx
- A — src/components/chores/index.ts
- A — src/components/chores/ui/Avatar.tsx
- A — src/components/chores/ui/ChoresUI.tsx
- A — src/components/chores/ui/avatar-colors.ts
- A — src/components/chores/ui/chores.css
- A — src/components/chores/ui/index.ts
- A — src/dev/household/demoData.ts
- A — src/dev/household/display.tsx
- A — src/dev/household/displayMeta.ts
- A — src/dev/household/formValidation.ts
- A — src/dev/household/sections/ActivityHistorySection.tsx
- A — src/dev/household/sections/BookingsSection.tsx
- A — src/dev/household/sections/HouseRulesSection.tsx
- A — src/dev/household/sections/IssuesSection.tsx
- A — src/dev/household/sections/OverviewSection.tsx
- A — src/dev/household/sections/RequestsSection.tsx
- A — src/dev/household/sections/SharedItemsSection.tsx
- A — src/dev/household/sections/ShoppingSection.tsx
- A — src/dev/household/sections/SuppliesSection.tsx
- A — src/dev/household/useHouseholdDemoStore.ts
- A — src/features/finance/BillSection.tsx
- A — src/features/finance/ExpenseSection.tsx
- A — src/features/finance/FinancePage.tsx
- A — src/features/finance/allocations.ts
- A — src/features/finance/analytics.ts
- A — src/features/finance/budgets.ts
- A — src/features/finance/domain.types.ts
- A — src/features/finance/expenses.ts
- A — src/features/finance/financeAdapters.ts
- A — src/features/finance/financeContext.ts
- A — src/features/finance/financeDatabase.types.ts
- A — src/features/finance/listControls.ts
- A — src/features/finance/moveOut.ts
- A — src/features/finance/payments.ts
- A — src/features/finance/serviceErrors.ts
- A — src/features/finance/services/billBudgetService.ts
- A — src/features/finance/services/expenseService.ts
- A — src/features/finance/services/financeClient.ts
- A — src/features/finance/services/paymentService.ts
- A — src/features/finance/services/updateService.ts
- A — src/features/finance/settlements.ts
- A — src/features/finance/types.ts
- A — src/features/finance/ui/AllocationBreakdown.tsx
- A — src/features/finance/ui/AnalyticsView.tsx
- A — src/features/finance/ui/BillSummary.tsx
- A — src/features/finance/ui/BudgetEditor.tsx
- A — src/features/finance/ui/BudgetViews.tsx
- A — src/features/finance/ui/ExpenseBrowser.tsx
- A — src/features/finance/ui/ExpenseDetail.tsx
- A — src/features/finance/ui/ExpenseForm.tsx
- A — src/features/finance/ui/ExpenseList.tsx
- A — src/features/finance/ui/MoveOutCalculator.tsx
- A — src/features/finance/ui/PaymentDetail.tsx
- A — src/features/finance/ui/PaymentForm.tsx
- A — src/features/finance/ui/PaymentViews.tsx
- A — src/features/finance/ui/UtilityBillDetail.tsx
- A — src/features/finance/ui/UtilityBillForm.tsx
- A — src/features/finance/ui/UtilityBillViews.tsx
- A — src/features/finance/ui/WhatIfSimulator.tsx
- A — src/features/finance/ui/WhatIfWorkspace.tsx
- A — src/features/finance/ui/allocationPreview.ts
- A — src/features/finance/ui/analyticsHelpers.ts
- A — src/features/finance/ui/display.ts
- A — src/features/finance/ui/muji.css
- A — src/features/finance/ui/mujiControls.tsx
- A — src/features/finance/utilityBills.ts
- A — src/features/finance/whatIf.ts
- A — src/hooks/useChoresDemoState.ts
- A — src/household/useHouseholdOperation.ts
- A — src/pages/chores/ChoresListPage.tsx
- A — src/pages/chores/ChoresOverviewPage.tsx
- A — src/pages/chores/ChoresPage.tsx
- A — src/pages/chores/ChoresPageProvider.tsx
- A — src/pages/chores/WeekView.tsx
- A — src/pages/chores/WeekViewData.ts
- A — src/pages/chores/chores-page-context.ts
- A — src/pages/chores/useHouseholdChoresState.ts
- A — src/pages/home/AppShell.tsx
- A — src/pages/home/HomeScreen.tsx
- A — src/pages/home/HouseView.tsx
- A — src/pages/home/MoneyView.tsx
- A — src/pages/home/greeting.ts
- A — src/pages/home/home.css
- A — src/tests/auth-lifecycle-races.test.tsx
- A — src/tests/auth-service.test.ts
- A — src/tests/auth-signout-service.test.ts
- A — src/tests/auth-signout-ui.test.tsx
- A — src/tests/auth-signout.test.tsx
- A — src/tests/chores-allocation.test.ts
- A — src/tests/chores-edit-availability-regression.test.ts
- A — src/tests/chores-integration.test.tsx
- A — src/tests/chores-points.test.ts
- A — src/tests/chores-recurrence.test.ts
- A — src/tests/chores-repository.test.ts
- A — src/tests/chores-status.test.ts
- A — src/tests/chores-ui.test.tsx
- A — src/tests/finance-allocations.test.ts
- A — src/tests/finance-analytics-ui.test.tsx
- A — src/tests/finance-analytics.test.ts
- A — src/tests/finance-budget-ui.test.tsx
- A — src/tests/finance-budgets.test.ts
- A — src/tests/finance-create-service.test.ts
- A — src/tests/finance-expense-ui.test.tsx
- A — src/tests/finance-expenses.test.ts
- A — src/tests/finance-final-refinement.test.tsx
- A — src/tests/finance-integration.test.tsx
- A — src/tests/finance-move-out.test.ts
- A — src/tests/finance-payment-service.test.ts
- A — src/tests/finance-payment-ui.test.tsx
- A — src/tests/finance-payments.test.ts
- A — src/tests/finance-refresh-regression.test.tsx
- A — src/tests/finance-settlements.test.ts
- A — src/tests/finance-update-service.test.ts
- A — src/tests/finance-utility-bills.test.ts
- A — src/tests/finance-utility-ui.test.tsx
- A — src/tests/finance-ux-refinement.test.tsx
- A — src/tests/home-ui.test.tsx
- A — src/tests/household-bookings.test.tsx
- A — src/tests/household-integration-crossmodule.test.tsx
- A — src/tests/household-lifecycle-races.test.tsx
- A — src/tests/household-preview-ui.test.tsx
- A — src/tests/household-preview.test.tsx
- A — src/tests/household-refresh-consumers.test.tsx
- A — src/tests/household-refresh-contract.test.tsx
- A — src/tests/household-rules.test.tsx
- A — src/tests/household-shopping.test.tsx
- A — src/types/chores-ui.ts
- A — src/types/chores.ts
- A — src/utils/chores/allocation.ts
- A — src/utils/chores/chore-status.ts
- A — src/utils/chores/contribution.ts
- A — src/utils/chores/dates.ts
- A — src/utils/chores/demo-data.ts
- A — src/utils/chores/display.ts
- A — src/utils/chores/form.ts
- A — src/utils/chores/index.ts
- A — src/utils/chores/recurrence.ts
- A — supabase/migrations/00010_finance_expenses.sql
- A — supabase/migrations/00011_finance_utility_bills.sql
- A — supabase/migrations/00012_finance_payments.sql
- A — supabase/migrations/00013_finance_budgets_and_rpc.sql
- A — supabase/migrations/00020_chores_schema.sql
- A — supabase/migrations/00021_chores_rpc_core.sql
- A — supabase/migrations/00022_chores_rpc_availability.sql
- A — supabase/migrations/00023_chores_archive.sql
- A — supabase/tests/chores_behavioral_tests.sql
- M — DEVELOPMENT_PROGRESS.md
- M — docs/CORE_INTEGRATION_RELEASE_SUMMARY.md
- M — docs/DATABASE_MIGRATION_MANIFEST.json
- M — docs/DATABASE_VALIDATION.md
- M — docs/SHARED_CONTRACTS.md
- M — scripts/validate-postgresql.mjs
- M — src/auth/AuthProvider.tsx
- M — src/auth/auth.service.ts
- M — src/auth/auth.types.ts
- M — src/components/layout/HouseholdSwitcher.tsx
- M — src/dev/DevPreviewLayout.tsx
- M — src/dev/previewFeatures.ts
- M — src/dev/previews/ChoresPreview.tsx
- M — src/dev/previews/FinancePreview.tsx
- M — src/dev/previews/HouseholdPreview.tsx
- M — src/household/HouseholdProvider.tsx
- M — src/household/household-context.types.ts
- M — src/household/household.types.ts
- M — src/household/index.ts
- M — src/pages/HouseholdManagementPage.tsx
- M — src/pages/HouseholdSetupPage.tsx
- M — src/pages/InvitationsPage.tsx
- M — src/pages/ProfilePage.tsx
- M — src/pages/index.ts
- M — src/routes/HouseholdRequiredRoute.tsx
- M — src/routes/routes.tsx
- M — src/tests/auth-harness.ts
- M — src/tests/auth-pages.test.tsx
- M — src/tests/contracts-compile.test.tsx
- M — src/tests/dev-preview.test.tsx
- M — src/tests/household-integration.test.tsx
- M — src/tests/household-routing.test.tsx
- M — src/tests/invitations.test.tsx
- M — src/tests/migrations.test.ts
- M — supabase/README.md
- M — supabase/deploy_fresh_database.sql
- M — vite.config.ts
