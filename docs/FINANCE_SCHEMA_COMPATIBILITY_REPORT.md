# Finance Schema Compatibility — Local Repair Report

## Latest acceptance pass

The schema type extension remains manual, not generated from a reviewed development schema. It represents three different confidence levels: (1) observed baseline fields, including confirmed absent `finance_expenses.paid_by_user_id` and missing allocation metadata columns; (2) proposed fields from migrations 00014–00015, marked optional where the hosted baseline lacks them; and (3) proposed RPC contracts, including the eight-argument idempotent `record_finance_payment`. Relationships in the local Supabase type extension are placeholders and must not be treated as a generated/catalog-verified relationship graph.

Migration 00015 is required for the current full write contract: idempotent payment creation, guarded obligation-total edits, payment edit/delete RPCs, payer persistence, allocation metadata, composite household references, and RPC-only payment mutation. The local participant fallback remains sufficient for the specific observed baseline read mismatch, but it does not enable migration-dependent write flows. The migration chain and types were not validated by executing PostgreSQL.

Static review of 00010–00015 found the child rows generally carry household IDs and the proposal adds composite parent-household references for payments and bill children. Participant/member checks are enforced in RPCs/triggers rather than durable member FKs, intentionally preserving historical records after membership removal. RLS is enabled in the source migrations; 00015 removes payment direct-write policies/grants and grants authenticated execution to the membership predicate and transactional RPCs. Actual deployed policies/grants remain unknown. Since no PostgreSQL-compatible executable is installed, these findings are source inspection only.

### Urgent production RPC compatibility

`paymentService.ts` sends eight named parameters to `record_finance_payment`, including `p_idempotency_key`. 00013 defines and grants the seven-parameter signature. 00015 replaces it with the eight-parameter signature and authenticated grant. Per the supplied deployment fact that production lacks 00014/00015, the current frontend call is incompatible with the known production contract and should fail PostgREST function resolution (expected `PGRST202`). The exact live response was not captured, so `PGRST202` is expected from the signature mismatch, not an observed log. The old RPC cannot accept/persist the retry key; no fallback is implemented. Validate then apply 00014 followed by 00015 only after explicit approval.

**Date:** 7 December 2026  
**Branch:** `jq1207-finance`  
**Scope:** Local application compatibility with the previously inspected baseline Finance schema. No migration, database record, Edge Function, frontend deployment, commit, push, or merge was performed.

## Root cause and local repair

The participant query in `src/features/finance/services/billBudgetService.ts` requested `allocation_input` even though the observed `finance_utility_bill_participants` table only has `bill_id`, `household_id`, `user_id`, and `occupancy_days`. The database raised SQLSTATE `42703`. The previous retry handled only `PGRST204`, so it did not retry this confirmed Postgres undefined-column error.

The service now retries only when the error code is `42703` or `PGRST204` **and** its message/details/hint names `allocation_input`. The retry selects `bill_id, user_id, occupancy_days` and keeps the same `.eq('household_id', householdId)` filter. Other missing fields, permission/RLS failures, network errors, invalid requests, and other SQL errors are returned without retry. If the retry fails, the original missing-column error is preserved and the service returns an error rather than an empty participant list.

The returned bill carries `allocationInputAvailable` and `allocationSharesComplete`. The fallback preserves actual `occupancy_days` and does not synthesize participant inputs. It still loads the separate saved `finance_utility_bill_allocations` rows and their exact `allocated_sen` and `allocation_method` values. Completeness is true only when participant rows are unique and saved rows cover every distinct participant exactly once, contain nonnegative safe-integer amounts, and sum to the bill total. If metadata is missing and no complete saved allocation exists, the obligation is marked `allocationUnavailable`; Payment balances, Analytics member responsibility, and Move-out settlement omit that obligation from member-share calculations instead of equal-splitting it. A warning explains the affected bills. Bill editing is disabled when participant inputs were unavailable, preventing an edit form from silently reconstructing a different split.

If complete saved allocation rows exist, those exact amounts remain the source for member calculations even when the original input metadata is absent. Partial or non-reconciling rows are retained in the loaded result for visibility, but are omitted from member-share calculations. A warning explains that the inputs or complete share set cannot be reconstructed.

## Other known schema mismatches reviewed

The live catalog previously observed lacked `finance_expenses.paid_by_user_id`, `finance_expense_allocations.allocation_input`, and `finance_utility_bill_allocations.allocation_input`. This repair did not weaken their types or invent values for them.

| Functionality | Baseline compatibility / migration dependency |
|---|---|
| List utility bills, participants, bill allocations | The list reads match observed baseline columns after the participant fallback. Household filters are retained. This work uses mocked service tests; it is not a live database acceptance test. |
| Payment, Analytics, and Move-out member shares for bills with saved allocation rows | Uses the persisted per-member amounts and method. Missing input metadata does not replace those amounts. |
| Member-share calculations for bills with neither input metadata nor saved allocation rows | Omitted from per-member calculations and disclosed by a warning. No equal allocation is guessed. |
| Utility bill edit while inputs are unavailable | Disabled in the detail UI. Reconstructing percentage/weighted/hybrid/custom inputs is unsafe. |
| Create a utility bill | `create_finance_bill` is invoked by the service and is defined in migration `00015`; do not treat it as baseline-safe. |
| Update a utility bill | Uses `update_finance_bill_allocations` from migration `00014` and its participant metadata contract. Not baseline-safe. |
| List payments | The `select('*')` fields used by the mapper exist in the observed schema. Access still depends on deployed RLS. |
| Record a payment | Calls `record_finance_payment` from migration `00013`. The actual hosted function signature/permissions were not checked as part of this local repair. |
| Edit/delete a payment | Calls `update_finance_payment` / `delete_finance_payment`, supplied by migration `00015`; not baseline-safe. |
| List budgets | Selected columns and household/date filters match the observed table. Access still depends on RLS. |
| Create/update/delete budgets | Direct table operations target observed columns; actual role permissions and the migration `00015` overlap trigger were not live-tested. |
| List expenses and allocations | `select('*')` itself does not reference a missing column, and the allocation mapper consumes baseline fields. `paid_by_user_id` is represented as nullable when absent. The UI labels payer unknown; Payment, Analytics member responsibility, and Move-out omit payer-dependent balances for that expense rather than substituting `created_by`. Aggregate spending totals can still use the expense total/date/category. |
| Create an expense | Calls `create_finance_expense` defined in migration `00015`; not baseline-safe. |
| Update an expense | Calls `update_finance_expense_allocations` from migration `00014`; the payer field contract requires `finance_expenses.paid_by_user_id` from `00015`. Not baseline-safe. |
| Delete an expense / utility bill | Uses direct household-scoped deletes, but success remains subject to deployed RLS and constraints. It was not exercised against the hosted project. |

Migration `00015` remains required for the current full write contract: it adds expense and allocation input columns, creates transactional expense/bill creation RPCs, replaces payment edit/delete RPC behavior, and installs the budget-overlap trigger. `paid_by_user_id` is nullable and historical rows are not backfilled because creator identity does not prove who paid. Migration `00014` adds that nullable field before its edit RPC references it, defines transactional edit RPCs, and adds bill-participant `allocation_input`. Both are source proposals, not deployed. The query fallback does not substitute for migration or PostgreSQL validation.

## Regression tests

Added `src/tests/finance-bill-participant-compatibility.test.ts` with an in-memory Supabase/PostgREST chain mock. It covers full-query success, `42703` and `PGRST204` fallback, occupancy preservation, exact saved allocations, complete versus partial share detection, household filters on both queries, unrelated missing-column/RLS/network/invalid-query no-retry, and failure without converting an error into empty data. The error case verifies that the original schema error is retained if the fallback also fails.

Added calculation regressions proving Payment, Analytics member responsibility, and Move-out do not equal-split an obligation marked as having unavailable allocation data. Added a FinancePage integration test using mocked services to prove the baseline-compatible bill result can render the remaining Finance sections and its warning. These are **mocked tests**; they do not prove hosted or local PostgreSQL compatibility.

## Files changed for this repair

- `src/features/finance/services/billBudgetService.ts`
- `src/features/finance/utilityBills.ts`
- `src/features/finance/payments.ts`
- `src/features/finance/analytics.ts`
- `src/features/finance/moveOut.ts`
- `src/features/finance/financeAdapters.ts`
- `src/features/finance/FinancePage.tsx`
- `src/features/finance/PaymentSection.tsx`
- `src/features/finance/AnalyticsSection.tsx`
- `src/features/finance/ui/AllocationDataWarning.tsx`
- `src/features/finance/ui/UtilityBillDetail.tsx`
- `src/tests/finance-bill-participant-compatibility.test.ts`
- `src/tests/finance-integration.test.tsx`
- `src/tests/finance-payments.test.ts`
- `src/tests/finance-analytics.test.ts`
- `src/tests/finance-move-out.test.ts`
- `docs/FINANCE_SCHEMA_COMPATIBILITY_REPORT.md`
- `DEVELOPMENT_PROGRESS.md`

All other pre-existing modified and untracked files on the dirty branch were preserved.

## Verification results

Commands run from the existing `jq1207-finance` working tree:

| Command | Result |
|---|---|
| `npm run lint` | **PASS** — `eslint .` |
| `npm run typecheck` | **PASS** — `tsc -b` |
| `npm run test -- --reporter=dot` | Earlier snapshot: **PASS** — 40 files / 673 tests. Latest incident pass: **PASS** — 41 files / 692 tests (see urgent RPC diagnosis above). |
| `npm run build` | **PASS** — `tsc -b && vite build`; Vite emitted its existing warning that the main JS chunk exceeds 500 kB. |

## Remaining risks and verification boundary

- No PostgreSQL/Docker or Supabase development database validation was performed. The tests above use mocks only.
- The actual production schema/records were not changed. The prior read-only catalog and log inspection established the baseline columns; this local implementation has not been sent to that project.
- Expense payer data remains unavailable in the observed baseline. The mapper now represents it as `null`; the UI says `Not recorded`, new/edit forms require an explicit payer choice, and Payment/Move-out/Analytics member responsibility skips payer-dependent balances. The creator is never substituted. Historical payer values need user verification after the nullable `paid_by_user_id` column is available.
- Utility participant input metadata is not reconstructible on the baseline schema. Complete saved allocation rows are usable; bills with missing, partial, duplicate, or non-reconciling shares are excluded from per-member calculations and flagged.
- RPC availability, RLS behavior, migration ordering, constraints, concurrency, and real household access remain unverified. No claim is made that migrations are deployed.

## Follow-up release-readiness corrections (same local branch)

- `FinancePage` now tracks expenses, payments, bills, and budgets independently. A failed resource shows a scoped error and can be retried; unrelated completed sections remain accessible. Requests are household-filtered by their services, and request/identity tokens discard stale responses. Regression tests cover independent rendering and retry.
- The clean-install chain had an ordering bug: migration 00014's expense-edit function refers to `paid_by_user_id`, but only migration 00015 previously added it. Migration 00014 now adds the nullable field first; 00015 uses `ADD COLUMN IF NOT EXISTS`. Both migrations leave historical payer data unknown rather than copying `created_by` into it. The generated fresh-install bundle was rebuilt and checked.
- Added a regression that an expense with a null payer does not enter payer-based household balances. Existing exact expense/bill allocation rows remain available to aggregate actual spending; member calculations that cannot be reconstructed are skipped and surfaced.
- Full test execution after these corrections is pending in the current verification run. No PostgreSQL/Docker executable is available, so SQL execution and transaction/RLS behavior remain unverified.
