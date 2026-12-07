# Homi Finance Module Audit

Audit date: 7 December 2026  
Branch: `jq1207-finance`  
Scope: current working tree, including the pre-existing uncommitted Finance changes.  
Mode: audit only. No code fixes, database writes, migrations, deployments, commits, or pushes were performed.

## 1. Executive Summary

The Finance module has substantial pure calculation logic and a real UI backed by Supabase services. Equal, custom, percentage, weighted, occupancy, and hybrid allocation calculations use integer sen and deterministic remainder distribution. The authenticated local app rendered current expense, bill, budget, payment, move-out, and analytics screens for the supplied account. That verifies read-path/UI rendering for this session only.

The module is **not production-ready**. Read-only screen evidence found Analytics budget actuals multiplied by the number of budget rows. Code inspection found persisted utility allocation data is not loaded into payment, analytics, or move-out calculations; payment edits delete the original record and never save the replacement; deleting a bill payment does not recompute its stored status; and the payment RPC's overpayment check is race-prone. Finance SQL is still documented as proposal/not deployed and feature schemas are awaiting central approval in `supabase/README.md`; the hosted schema, grants, and constraints were not inspected, so no claim is made that the local migration files match the live database.

| Area | Rating | Evidence-based assessment |
|---|---:|---|
| Financial logic correctness | 5/10 | Allocation engine is strong; several persisted-data adapters and edit flows produce incorrect balances. |
| Database integrity | 3/10 | Proposed SQL has useful checks and RLS, but cross-household participant constraints are incomplete and deployed state is unverified. |
| Transactional safety | 3/10 | Payment recording and allocation edits use RPCs; payment concurrency, create compensation, payment edit/delete are unsafe or incomplete. |
| Frontend functionality | 6/10 | Six sections render with real rows and filters/forms, but multiple paths misrepresent or lose persisted data. |
| Cross-section consistency | 3/10 | Read-only UI shows a verified Analytics/Budget mismatch; utility split data is dropped between sections. |
| Security | 4/10 | Household-scoped queries and membership predicates are present in proposed SQL; relation-level membership constraints and Smart Scan limits are missing. |
| Smart Scan | 2/10 | UI/client and a proposed Edge Function exist; deployed/provider/browser end-to-end behavior is not verified. |
| Test coverage | 6/10 | 391 Finance tests pass, but they are primarily mocked/pure; full suite has 5 failures and hosted concurrency is untested. |
| Production readiness | 2/10 | Do not release before schema approval/deployment verification and P1 repairs. |

## 2. Complete Feature Inventory

Status describes evidence available in this audit, not a claim that a UI component alone works end-to-end.

| Feature | Status | Evidence / limitation |
|---|---|---|
| Finance dashboard and overview | PARTIALLY WORKING | `FinancePage` loads four household-scoped datasets and renders sections. Authenticated browser session displayed existing records. No write path was exercised. |
| Expenses: list, search, filters, sort, detail | PARTIALLY WORKING | Visible with 4 records; statuses derive from payments. Payer is inferred from creator, not recorded independently. |
| Expense create/edit/delete | NOT VERIFIED end-to-end | UI and services exist. Create uses multiple PostgREST writes; update calls proposed RPC 00014. No write was sent during this audit. |
| Expense allocation | PARTIALLY WORKING | Six pure methods reconcile exact sen; tests pass. Persistence and payer/participant relationships need DB verification. |
| Utility bills: list, filters, overview, detail | PARTIALLY WORKING | Visible with 2 records. Participant IDs load, but allocation amounts and occupancy inputs do not flow through the read adapter. |
| Utility bill create/edit/delete | NOT VERIFIED end-to-end | UI/service exist; create uses separate insert calls; update uses proposed RPC. Deletion is blocked in UI for settled records, but live behavior not tested. |
| Payments and settlement | BROKEN in important paths | Payment list/summary renders. Edit deletes the payment and never re-records it; deleting bill payments leaves stored bill status stale. RPC race can admit overpayment. |
| Budgets and editing | PARTIALLY WORKING | Budget screen renders three budgets and internally shows actuals; update validation does not reject overlap with another budget. |
| What-if simulator | PARTIALLY WORKING | Interactive, local-only controls and scenario logic exist. With differently dated budgets, it uses a union date range rather than each budget's own baseline window. |
| Move-out settlement | PARTIALLY WORKING | Pure calculator and UI exist; bill allocations are absent from its input, so custom shares fall back to equal shares. No live calculation was submitted. |
| Analytics | BROKEN in budget performance | Overall obligation/payment totals and category totals reconcile in the observed page. Budget actuals are duplicated per budget row. |
| Smart Scan | NOT VERIFIED / NOT DEPLOYED per repository docs | Upload UI and client transport exist. Edge Function source is marked proposal/not deployed; no document was uploaded and no real AI provider call was made. |
| Household isolation | NOT VERIFIED end-to-end | Frontend queries include household filters and proposed RLS checks membership. The deployed feature schema/constraints were not inspected; relation-level membership links are absent from proposal SQL. |
| Finance history and date filters | PARTIALLY WORKING | Expense and bill filters are present; Analytics has period selection. No multi-household or historical live read was tested. |

## 3. Detailed Issue Register

### F-01 — Analytics duplicates actual spending once per budget row

- **Severity:** HIGH (P1)
- **Affected feature:** Analytics budget performance; cross-section consistency.
- **Location:** [financeAdapters.ts](/C:/Users/User/Desktop/Homi/src/features/finance/financeAdapters.ts:170), called by [AnalyticsSection.tsx](/C:/Users/User/Desktop/Homi/src/features/finance/AnalyticsSection.tsx:29) and rendered by `AnalyticsView`.
- **Root cause:** `budgetActualByCategory` loops over every budget, recomputes all categories for that budget's date window, and adds every category result. It does not restrict the result to the current budget category. With N same-period budget rows, every actual category is counted N times.
- **Reproduction:** In the authenticated read-only UI, Budget showed groceries RM35, electricity RM100, cleaning RM160 (RM295 total). Analytics showed RM105, RM300, RM480 respectively (3× each), because there were three budget rows.
- **Expected / actual:** Each category actual should be based on that category's applicable budget period(s); actual is currently multiplied by budget count.
- **Impact/data:** Misleading overspend and remaining figures; no database mutation.
- **Recommended fix:** Aggregate actuals by `(budget.category, budget.periodStart, budget.periodEnd)` and only accumulate that budget's category. Define an explicit aggregation rule for multiple non-overlapping periods. Add adapter tests with two categories and multiple periods, plus a UI parity regression test.
- **Migration:** No.

### F-02 — Utility allocations and occupancy data are dropped before dependent calculations

- **Severity:** HIGH (P1)
- **Affected feature:** Payment balances, member responsibility, Analytics, Move-out, bill editing.
- **Locations:** [billBudgetService.ts](/C:/Users/User/Desktop/Homi/src/features/finance/services/billBudgetService.ts:73) loads only `bill_id,user_id`; [financeAdapters.ts](/C:/Users/User/Desktop/Homi/src/features/finance/financeAdapters.ts:64) sets `participants: []` and `allocation: null`; [PaymentSection.tsx](/C:/Users/User/Desktop/Homi/src/features/finance/PaymentSection.tsx:73) passes no bill participants; [BillSection.tsx](/C:/Users/User/Desktop/Homi/src/features/finance/BillSection.tsx:76) strips occupancy days on create.
- **Root cause:** `listUtilityBills` never reads `finance_utility_bill_allocations` or `occupancy_days`; the domain adapter discards even participant IDs. Payment and Move-out calculations therefore use no bill participants/allocation. The calculator's fallback divides equally, regardless of a persisted custom/percentage/weighted/occupancy/hybrid split. Bill edit state also starts with no persisted allocation method/inputs.
- **Live symptom:** The read-only Payments screen showed the sole listed member as “should receive RM200.00,” exactly the sum of the two utility bills, while bill participant IDs supplied to `calculateHouseholdBalances` are an empty array. With zero participants the balance calculator assigns no responsibility shares, leaving the payer credited with the entire bill total.
- **Reproduction:** Create a two-member RM150 bill with custom shares 10,000/5,000 sen. Payment balances and Move-out currently cannot consume those rows; the equal fallback instead assigns 7,500 sen each. Bill read/edit path has no allocation values to display or preserve.
- **Expected / actual:** Every consumer should use the saved allocation and participants; current consumers silently substitute equal shares or omit members.
- **Impact/data:** Incorrect member balances and move-out amounts; changes to the bill UI may overwrite allocation semantics. Stored rows are not directly changed by a read.
- **Recommended fix:** Load participants including occupancy days and allocation rows/method; carry allocation through `UtilityBillRow`, `toDomainBill`, analytics/payment/move-out adapters, and edit form; transactionally replace participants and allocations together. Add custom/occupancy regression fixtures across all consumers.
- **Migration:** Likely no schema change if deployed tables match proposals; verify live schema first.

### F-03 — Editing a payment deletes it without recording the replacement

- **Severity:** CRITICAL (P0)
- **Affected feature:** Payment edit/history/balances.
- **Location:** [PaymentSection.tsx](/C:/Users/User/Desktop/Homi/src/features/finance/PaymentSection.tsx:163) validates edited values, then lines 183–190 call `deletePayment` and close the editor; there is no subsequent `recordPayment` call.
- **Root cause:** The comment says edit is implemented as delete + re-record, but only the delete leg exists.
- **Reproduction:** Open a payment detail → Edit → change amount/date/method → Save. On successful delete, the section refreshes and returns to overview without inserting the edited payment.
- **Expected / actual:** The original payment should be replaced atomically with the edited values; actual result is payment history loss and increased outstanding balance.
- **Impact/data:** Existing payment record is irreversibly removed through normal UI flow; paid totals and bill status may change/stale.
- **Recommended fix:** Add a single transactional edit RPC or implement a safe replacement transaction that preserves history on failure. Do not delete before the replacement is guaranteed. Add UI/service test asserting persisted edited record and rollback behavior.
- **Migration:** Yes, if using an atomic edit RPC; otherwise still needs a transaction-safe backend path.

### F-04 — Deleting a utility-bill payment does not recompute bill status

- **Severity:** HIGH (P1)
- **Affected feature:** Payment delete/edit, bill status, bill overview.
- **Location:** [paymentService.ts](/C:/Users/User/Desktop/Homi/src/features/finance/services/paymentService.ts:104) directly deletes a payment. Proposed `record_finance_payment` in [00013_finance_budgets_and_rpc.sql](/C:/Users/User/Desktop/Homi/supabase/migrations/00013_finance_budgets_and_rpc.sql:249) updates bill status on insert only; no delete trigger/RPC is present. `toDomainBill` trusts persisted status.
- **Root cause:** There is no transactional payment deletion path that recomputes `finance_utility_bills.status` from remaining payment rows.
- **Reproduction:** Record a partial/full bill payment, then delete it from Payment detail. Payment totals refresh from the payment list, but bill status remains the last inserted status.
- **Expected / actual:** Bill status returns to pending/partial based on remaining payments; it can remain settled after all payments are deleted.
- **Impact/data:** Contradictory bill status and payment history views; no automatic data repair.
- **Recommended fix:** Use an authenticated transactional delete/edit RPC that locks the obligation, deletes payment, recomputes status, and commits together. Add delete last payment, delete one of multiple payments, and rollback tests.
- **Migration:** Yes.

### F-05 — Concurrent payment RPC calls can overpay an obligation

- **Severity:** HIGH (P1)
- **Affected feature:** Payment recording and settlement.
- **Location:** [00013_finance_budgets_and_rpc.sql](/C:/Users/User/Desktop/Homi/supabase/migrations/00013_finance_budgets_and_rpc.sql:220) sums payments and checks remaining balance at line 228, without locking the obligation row or serializing per-obligation writes.
- **Root cause:** Two concurrent transactions can both read the same paid sum, both pass the guard, then insert different payments. The semantic unique constraint only rejects exact duplicate tuples, not different concurrent amounts.
- **Reproduction:** For a 10,000 sen remaining obligation, concurrently submit two 7,000 sen payments with different dates or amounts. Both can observe 0 paid and pass; resulting total is 14,000 sen.
- **Expected / actual:** One payment succeeds and the other sees only 3,000 sen remaining; both may succeed under the current check-then-insert sequence.
- **Impact/data:** Persisted overpayment and incorrect settlement state.
- **Recommended fix:** Lock the obligation row `FOR UPDATE` before summing payments (or use a serializable/advisory lock strategy), then validate and insert. Add a real PostgreSQL concurrent test; mocked RPC tests cannot prove this.
- **Migration:** Yes.

### F-06 — Proposed Finance relations do not enforce that participants/allocations are household members

- **Severity:** HIGH (P1 security and integrity)
- **Affected feature:** Expenses, bills, allocation calculations, household isolation.
- **Locations:** [00010_finance_expenses.sql](/C:/Users/User/Desktop/Homi/supabase/migrations/00010_finance_expenses.sql:59) allocation `user_id` references `profiles` and `(expense_id, household_id)` only; [00011_finance_utility_bills.sql](/C:/Users/User/Desktop/Homi/supabase/migrations/00011_finance_utility_bills.sql:29) participant rows have a bill ID and household ID without a composite household FK; the same applies to bill allocations. Proposed RLS checks the actor's membership, not the referenced user's membership.
- **Root cause:** A household member can submit an allocation/participant referencing an unrelated profile or inconsistent household/bill pair via the API/RPC. UI member pickers are not a security boundary.
- **Reproduction:** As a member, submit an allocation for a valid profile UUID who is not a member of the target household, or a bill participant row whose `household_id` is yours and `bill_id` belongs elsewhere. The proposal's table FKs/policies do not establish the missing relationship. Also insert an obligation without any allocation rows: reconciliation triggers are attached to allocation-row changes, so no trigger fires when the allocation set is empty.
- **Expected / actual:** The database must reject non-members and mismatched household references; proposed SQL validates only the actor and basic parent FK.
- **Impact/data:** Forged member responsibilities, corrupt calculations, and cross-household relationship leakage/tampering risk.
- **Recommended fix:** Add composite FKs/constraints tying parent record, household and member to `(household_id,user_id)` membership; validate allocation set equals participant set in transaction. Review all `SECURITY DEFINER` RPC paths and grants before deployment. Add direct authenticated negative tests.
- **Migration:** Yes, before feature schema deployment.

### F-07 — Expenses cannot record the actual payer separately from the creator

- **Severity:** HIGH (P1)
- **Affected feature:** Expense creation, who-owes-whom, member contribution analytics.
- **Locations:** [financeAdapters.ts](/C:/Users/User/Desktop/Homi/src/features/finance/financeAdapters.ts:17) maps `paidByUserId` from `row.createdBy`; [ExpenseSection.tsx](/C:/Users/User/Desktop/Homi/src/features/finance/ExpenseSection.tsx:78) writes the signed-in `userId` as `createdBy`; proposal table `finance_expenses` contains `created_by` but no `paid_by_user_id`.
- **Root cause:** The model/UI treats recorder as payer. There is no payer field in the expense command/schema.
- **Reproduction:** A roommate who paid in cash/card cannot record another housemate as the payer; their own creator ID is used in all balances.
- **Expected / actual:** Store and validate creator and payer independently; current net balances credit the creator.
- **Impact/data:** Household debt and contribution attribution are wrong whenever recorder ≠ payer.
- **Recommended fix:** Add payer to domain, form, create/update service, migration, adapter, analytics, and RPC constraints; test creator/payer distinction.
- **Migration:** Yes.

### F-08 — Budget edit validation permits overlapping same-category periods

- **Severity:** MEDIUM (P2)
- **Affected feature:** Budget editing and analytics aggregation.
- **Location:** [budgets.ts](/C:/Users/User/Desktop/Homi/src/features/finance/budgets.ts:141) `validateUpdateBudgetInput` checks patch fields but takes no sibling budgets and performs no overlap check; [BudgetSection.tsx](/C:/Users/User/Desktop/Homi/src/features/finance/BudgetSection.tsx:105) uses only that validation. Proposed DB uniqueness rejects only exact date-range duplicates.
- **Root cause:** Create validation checks overlap, update validation does not; distinct overlapping periods pass both application and DB checks.
- **Reproduction:** Edit one budget to a date range overlapping another budget in the same category but with different start/end values.
- **Expected / actual:** Reject overlap or define supported overlapping-budget semantics; currently accepted and actuals become ambiguous/double counted.
- **Impact/data:** Misleading planned/actual values; no existing row is lost.
- **Recommended fix:** Pass sibling budgets excluding the edited ID into update validation and enforce overlap in the database (e.g. range exclusion constraint) to close races.
- **Migration:** Recommended for authoritative enforcement.

### F-09 — What-if baseline uses the union of all budget periods

- **Severity:** MEDIUM (P2)
- **Affected feature:** What-if simulator.
- **Location:** [BudgetSection.tsx](/C:/Users/User/Desktop/Homi/src/features/finance/BudgetSection.tsx:78) creates one earliest-start/latest-end window for all budgets, then passes aggregate actuals to the simulator.
- **Root cause:** Budget comparisons use each budget's own dates, but the What-if baseline uses the union; records outside an individual category's budget window can affect the scenario baseline.
- **Reproduction:** Create groceries budget for January and electricity budget for March; place groceries obligations in February. The simulator's union includes February when its comparison is meant to represent the groceries budget period.
- **Expected / actual:** Scenario baseline should match the relevant Budget section period/category; it currently uses a broader period.
- **Impact/data:** Scenario results can be mathematically consistent with the wrong baseline; simulator itself does not persist changes.
- **Recommended fix:** Define a common scenario period explicitly or calculate category baselines per budget period and display the chosen scope. Add disjoint-period tests.
- **Migration:** No.

### F-10 — Create expense/bill flows use multiple writes and ignore cleanup failure

- **Severity:** HIGH (P1 integrity)
- **Affected feature:** Expense and utility bill creation.
- **Locations:** [expenseService.ts](/C:/Users/User/Desktop/Homi/src/features/finance/services/expenseService.ts:112) inserts parent, then allocations at line 136 and ignores the delete result at line 148; [billBudgetService.ts](/C:/Users/User/Desktop/Homi/src/features/finance/services/billBudgetService.ts:129) similarly inserts bill, participants and allocations separately, then attempts cleanup.
- **Root cause:** These are separate PostgREST transactions. A failed child insert can leave an orphan parent if compensation delete also fails (network interruption, policy/schema issue). Failure responses do not establish rollback.
- **Reproduction:** Allow parent insert, fail child insert, then fail/interrupt compensating delete; reload and inspect for parent without complete allocations/participants.
- **Expected / actual:** Parent plus children persist atomically or none do; actual relies on best-effort client compensation.
- **Impact/data:** Incomplete obligations or unreconciled records.
- **Recommended fix:** Add transactional create RPCs for expense and bill with all child inserts and reconciliation in one transaction. Add failure-at-each-step and rollback tests.
- **Migration:** Yes.

### F-11 — Smart Scan server boundary is incomplete in the proposed function

- **Severity:** HIGH (P1 before deployment)
- **Affected feature:** Smart Scan security, privacy, provider spend, extraction correctness.
- **Location:** [extract-finance-document/index.ts](/C:/Users/User/Desktop/Homi/supabase/functions/extract-finance-document/index.ts:122) verifies Auth user, but request handling at lines 132–176 does not validate payload size, kind, filename/MIME, or household membership and has no rate limit; line 283 labels every extracted field `confidence: 'high'` regardless of model evidence.
- **Root cause:** The server trusts client-side 10 MB/file-type validation and authenticated status only; direct function callers bypass client validation. Extraction fields are not checked against declared types/enums/date formats before returning and all non-null values receive fabricated high confidence.
- **Reproduction:** Invoke the function directly with an authenticated token and oversized/invalid `file_payload`; supply malformed model JSON values and observe unchecked field values returned as high confidence.
- **Expected / actual:** Enforce server size/type/schema/membership/rate controls and truthful confidence; current function can send oversized content to paid provider and returns unvalidated values.
- **Impact/data:** Provider-cost abuse, privacy exposure of uploaded documents, invalid financial form values. No document was uploaded in this audit.
- **Recommended fix:** Add server-side body/payload caps, strict file and response-schema validation, rate limiting/quotas, household membership or an explicit scoped authorization contract, and confidence derived from model output or omitted. Add Edge Function tests and a consent notice identifying provider processing.
- **Migration:** No database schema migration, but Edge Function/security configuration changes are required.

### F-12 — Finance deployment state is not established

- **Severity:** HIGH (P1 release blocker)
- **Affected feature:** All persistence and Smart Scan.
- **Evidence:** `supabase/README.md` describes the deployed database through migration 00007 and says future feature migrations require central approval; 00010–00014 files label themselves proposal/not deployed; Smart Scan function header says proposal/not deployed. The authenticated local Finance UI did render records, but that proves only this session's current read screen, not which migrations/RPC versions are deployed or write/RLS behavior.
- **Root cause:** No current catalogue/grant/RPC verification was performed and the checked-in migration state is explicitly pre-release.
- **Impact/data:** Frontend code may target missing or divergent tables/RPCs; deployment readiness and RLS are unknown.
- **Recommended fix:** Before publication, centrally approve feature SQL, verify live catalog/RLS/functions/grants using read-only checks, compare the manifest and deployed history, and run isolated write/concurrency tests. Do not apply migrations as part of this audit.
- **Migration:** Deployment required after approval; this audit did not apply one.

### F-13 — Duplicate-payment rule rejects some legitimate partial payments

- **Severity:** MEDIUM (P2)
- **Affected feature:** Payment recording/history.
- **Location:** [00012_finance_payments.sql](/C:/Users/User/Desktop/Homi/supabase/migrations/00012_finance_payments.sql:31) unique key is household, obligation, payer, amount and date.
- **Root cause:** Two real transfers by the same payer for the same amount on the same date are considered duplicates even if distinct transactions/references.
- **Reproduction:** Record two RM20 transfers toward one obligation on the same day; second is rejected by unique constraint.
- **Expected / actual:** Reject retried duplicate requests while permitting distinct transfers; current semantic key conflates them.
- **Impact/data:** Users cannot faithfully represent a valid payment history.
- **Recommended fix:** Use a client/server idempotency key for retry detection; do not use amount/date as a unique transaction identity. Add same-day same-amount partial-payment case.
- **Migration:** Yes.

### F-14 — Editing an obligation total can make existing payments exceed it

- **Severity:** HIGH (P1)
- **Affected feature:** Expense and bill edits; payment status/outstanding totals.
- **Locations:** [updateService.ts](/C:/Users/User/Desktop/Homi/src/features/finance/services/updateService.ts:54) and line 111 pass the new total and allocations to the edit RPC; [00014_finance_transactional_edits.sql](/C:/Users/User/Desktop/Homi/supabase/migrations/00014_finance_transactional_edits.sql:17) and line 98 update the total without checking existing payment sums.
- **Root cause:** Allocation reconciliation is enforced, but RPCs do not reject lowering an obligation below payments already recorded against it or otherwise adjust payment history.
- **Reproduction:** Record RM100 against an RM100 obligation, then edit its total and allocations to RM80. The edit can commit with RM100 payments against RM80 of obligation. For expenses status derives as settled; bill status can remain settled; recorded paid amount exceeds the obligation.
- **Expected / actual:** Reject the edit or run an explicitly approved transactional correction that preserves history; current RPC can create an overpaid state.
- **Impact/data:** Reconciliation mismatch between obligations and payments and incorrect financial summaries.
- **Recommended fix:** Lock the obligation and sum payments inside the edit RPC; reject `new_total < paid_total` and test both expense and bill edits with zero, partial and full payment histories.
- **Migration:** Yes.

## 4. Financial Calculation Evidence

All amounts below are integer sen; RM is display-only.

| Check | Worked evidence |
|---|---|
| Allocation rounding | RM10.00 = 1,000 sen split equally among 3: base 333 sen each; deterministic remainder gives 334, 333, 333 sen. Sum = 1,000 sen exactly. The allocation engine uses largest fractional remainder for proportional methods and input order for ties. |
| Partial payments | RM120.00 obligation = 12,000 sen; payments 4,000 + 3,000 sen = 7,000 sen paid; outstanding = max(0, 12,000−7,000) = 5,000 sen (RM50.00), status partial. The pure rule is sound; DB concurrency and delete/edit synchronization are not. |
| Budget actuals | Current read-only records: expenses RM295 + bills RM200 = RM495 obligations. Budget category actuals shown by Budget: RM35 groceries + RM100 electricity + RM160 cleaning = RM295. Analytics displays RM105 + RM300 + RM480 = RM885 because three budgets each re-add all categories. |
| Move-out custom split | RM150 bill, saved custom shares 10,000/5,000 sen, departing member paid 6,000 sen: responsibility is RM100, paid RM60, net owing RM40 (before other transfers). Current bill adapter drops allocation and can equal-split as RM75, producing RM15 owing instead. With an empty participant list it can assign no share at all. |
| What-if | Existing expected utility RM100 (10,000 sen), scenario changes it to RM200 (20,000 sen): projected difference should be +10,000 sen. The UI describes the difference and says no records are saved; disjoint budget dates can still make the baseline period wrong. |
| Analytics totals | Observed current month: RM295 expenses + RM200 bills = RM495 obligations; RM0 payments; RM495 outstanding. Category breakdown sums to RM495. These top-level values reconcile; budget-performance rows do not. |

## 5. Function-by-Function Audit Inventory

This inventory groups low-level presentation helpers by file; exported domain functions and persistence entry points are listed explicitly. Internal validation/conversion helpers are covered with their owning file.

| File / functions | Purpose, callers, persistence, validation/error handling, coverage, result |
|---|---|
| `allocations.ts`: `allocateEqual`, `allocateCustom`, `allocatePercentage`, `allocateWeighted`, `allocateOccupancy`, `allocateHybrid`, `allocateExpense`, `validateAllocations`; internal safe-sum, participant and total guards | Called by expense/bill forms and previews. Pure integer-sen calculations; exact reconciliation and deterministic ties. Finance tests cover rounding and invalid input. **WORKING as pure calculations**; not proof DB member linkage. |
| `expenses.ts`: `isHouseholdPurchaseCategory`, `isExpenseCategory`, `isExpenseStatus`, `isValidDateOnly`, `validateCreateExpenseInput`, `validateUpdateExpenseInput`, `deriveExpenseStatus`; internal core/allocation validators | Called by expense form/section and adapters. Validates dates, participants, allocations and derives paid status. Tests pass. **PARTIALLY WORKING** because payer field is absent from persistence/UI. |
| `utilityBills.ts`: `isUtilityType`, `buildAllocationInput`, `calculateBillAllocation`, `validateCreateUtilityBillInput`, `validateUpdateUtilityBillInput`, `validateUtilityBillDeletion`, `deriveUtilityBillStatus`; internal participant/date/allocation validators | Called by bill form/section. Six method validation and lifecycle rules; tests pass. **PARTIALLY WORKING**; data adapter does not carry allocations/occupancy into later sections. |
| `payments.ts`: `sumPayments`, `outstandingBalance`, `deriveStatusFromPayments`, `validateCreatePaymentInput`, `validateUpdatePaymentInput`, `validateEditedTotals`, `calculateHouseholdBalances` | Called by payment form/overview/sections. Pure sen balance logic and validation; tests pass. **PARTIALLY WORKING**: utility inputs are empty/equal fallback and UI edit does not persist replacement. |
| `settlements.ts`: `suggestSettlements` | Called by Payments section from household balances; pure transfer minimizer. Tests pass. **PARTIALLY WORKING** because upstream balances can be wrong. |
| `budgets.ts`: `isBudgetCategory`, `validateCreateBudgetInput`, `validateUpdateBudgetInput`, `budgetCategoryFor`, `calculateActualSpending`, `compareBudget`, `compareBudgets` | Called by Budget section/editor and What-if. Sen/date-window calculations; tests pass. Create overlap checked; update overlap omitted (F-08). **PARTIALLY WORKING**. |
| `whatIf.ts`: `simulateScenario` | Called by WhatIfWorkspace; local pure scenario math; mocked/pure tests pass. **PARTIALLY WORKING** due union-period baseline (F-09). |
| `moveOut.ts`: `validateMoveOutInput`, `calculateMoveOutSettlement`, `moveOutOutcome` | Called by MoveOutCalculator with current snapshot. Pure allocation/payment/date math; tests pass. **PARTIALLY WORKING** because bill allocation input is null (F-02). |
| `analytics.ts`: `monthKey`, `monthLabel`, `validateDateRange`, `prepareRecords`, `householdSummary`, `monthlyTrend`, `categoryBreakdown`, `paymentAnalytics`, `paymentCompletionRate`, `memberResponsibility`, `budgetAnalytics`, `shiftMonthBack`, `generateInsights`, `monetaryCompletionRate`, `recordCompletionRate` | Called by AnalyticsView; pure aggregations, date filters, insights. Finance tests pass. **PARTIALLY WORKING**; adapters supply incomplete bill allocation/member data and budget adapter has verified duplicate bug (F-01/F-02). |
| `financeAdapters.ts`: `toDomainExpense`, `paymentsByExpenseMap`, `paymentsByBillMap`, `toDomainBill`, `toAnalyticsObligations`, `toMoveOutObligations`, `budgetActualByCategory`, `toDomainBudget` | Converts Supabase rows to section/domain shapes. No direct persistence. **BROKEN at bill allocation and budget actual adapters** (F-01/F-02). `toDomainExpense` also equates creator with payer (F-07). |
| `financeContext.ts`: `toFinanceMember`, `useFinanceReadiness`, `participantIdsFromMembers`, `identityToken` | Bridges shared household context and guards async snapshot identity. Used by FinancePage/forms. No finance DB writes. **PARTIALLY VERIFIED** through authenticated render; household switching/isolation was not exercised. |
| `services/expenseService.ts`: `listExpenses`, `createExpense`, `deleteExpense`; internal `toExpenseRow`, `requireClient` | Household-filtered reads, multi-call create, scoped delete. Errors normalized by `classifyFinanceError`. **PARTIALLY WORKING**; create is not atomic (F-10). |
| `services/billBudgetService.ts`: `listUtilityBills`, `createUtilityBill`, `listBudgets`, `createBudget`, `deleteBudget`, `updateBudget`; internal `requireClient`/row mapping | Household-filtered reads/writes; service errors normalized. **PARTIALLY WORKING**; bill creation multi-call (F-10), bill reads omit allocations (F-02), budget overlap remains client-only. |
| `services/paymentService.ts`: `recordPayment`, `listPayments`, `deletePayment`; internal `toPaymentRow`, `requireClient` | Uses `record_finance_payment` for recording, household-filtered read/delete. **PARTIALLY WORKING**; RPC concurrency race (F-05), delete not status-syncing (F-04). |
| `services/updateService.ts`: `updateExpense`, `updateUtilityBill`, `deleteUtilityBill`; internal row converters | Uses proposed transactional allocation edit RPCs and scoped delete. **NOT LIVE-VERIFIED**; RPC grant/schema state unknown, bill participants are not updated with allocation edit (F-02). |
| `scan/scanTypes.ts`: `validateScanFile`, `scanFileKind`, `parseScanAmountToSen`, `normaliseScanDate`; `scan/scanService.ts`: `defaultScanTransport`, `extractDocument`, `classifyFunctionError`, `fileToBase64Payload` | Client file check/format conversion; invokes Edge Function; errors classified. Mock tests pass. **NOT VERIFIED with deployed function/provider**; client limits are bypassable without server controls (F-11). |
| UI entry points: `FinancePage`, `ExpenseSection`, `BillSection`, `PaymentSection`, `BudgetSection`, `AnalyticsSection`, `MoveOutSection`; forms/views/browser/detail/filter components | Route → snapshot → section handlers → service → Supabase → refresh. UI components have tests, but no write tests against hosted DB. **PARTIALLY WORKING**; F-01–F-04 identify observed/code-proven defects. |

## 6. Integration Matrix

| Mutation/source | Expenses | Utility Bills | Payments | Budget | What-if | Move-out | Analytics |
|---|---|---|---|---|---|---|---|
| Expense create/edit/delete | NOT TESTED live; UI refresh wired | — | PARTIALLY VERIFIED (obligation list derives from expense rows) | PARTIALLY VERIFIED (pure actuals) | PARTIALLY VERIFIED | PARTIALLY VERIFIED (creator assumed payer) | PARTIALLY VERIFIED (top-level totals reconcile) |
| Bill create/edit/delete | — | NOT TESTED live; UI refresh wired | BROKEN/PARTIAL (participants/allocation omitted) | PARTIALLY VERIFIED | PARTIALLY VERIFIED | BROKEN for non-equal shares | BROKEN/PARTIAL member responsibility |
| Payment record | Status derived for expense | Insert RPC updates bill status | NOT TESTED live; RPC concurrency untested | VERIFIED by design not counted as spend | VERIFIED by design not counted as spend | PARTIALLY VERIFIED | PARTIALLY VERIFIED; observed paid=0 case reconciles |
| Payment edit/delete | PARTIALLY VERIFIED | BROKEN stale bill status | BROKEN edit loses record | PARTIALLY VERIFIED after reload | PARTIALLY VERIFIED | PARTIALLY VERIFIED | PARTIALLY VERIFIED after reload |
| Budget create/edit/delete | — | — | — | BROKEN update overlap check | PARTIALLY VERIFIED union-period baseline | — | BROKEN verified duplicate actuals |
| What-if scenario | No writes by design | No writes by design | No writes by design | PARTIALLY VERIFIED | PARTIALLY VERIFIED | — | No persisted effect |

## 7. Test Results

Commands were run against the current dirty working tree. `npm` PowerShell shim was blocked by local script policy, so equivalent `npm.cmd` commands were used.

| Check | Command | Result |
|---|---|---|
| Lint | `npm.cmd run lint` | PASS, no reported lint errors |
| Typecheck | `npm.cmd run typecheck` | PASS |
| Finance unit/UI tests | `npm.cmd test -- src/tests/finance` | PASS, 20 files, 391 tests |
| Full unit/UI suite | `npm.cmd run test` | FAIL, 35 files passed, 4 files failed; 653/658 tests passed. Failures: four 5-second timeouts in auth callback, login form, dev preview, household create flow; one household invitation normalization expectation mismatch (`ABCDE234` expected, `AAMBACIDE234` received). The timeout failures had React `act(...)` warnings; the mismatched assertion is not a Finance test. |
| Production build | `npm.cmd run build` | PASS; Vite built 2,942 modules. Emits a 1,249.61 kB JS chunk warning. |
| Whitespace check | `git diff --check` | FAIL on pre-existing working-tree lines `supabase/deploy_fresh_database.sql:1754` and `supabase/migrations/00013_finance_budgets_and_rpc.sql:233` (trailing whitespace); Git also reported existing LF→CRLF checkout warnings. These files were not edited by the audit. |
| Local PostgreSQL | Not run | Finance feature schema is not approved/deployed per repository docs; no isolated Finance PostgreSQL environment was established for this audit. |
| Live read-only browser | Manual local app at `/finance` | PASS for screen rendering/read paths on the supplied account. Expenses, bills, payments, budgets, move-out, Analytics visible. Observed top-level RM495 obligations/RM0 paid/RM495 outstanding. No mutations performed. Analytics budget rows mismatch Budget as F-01. |
| Live write/RLS/concurrency | Not run | Would mutate account data or require isolated environment; not used as evidence. |
| Smart Scan/provider | Not run | No document uploaded and repository marks the function proposal/not deployed. |

## 8. Prioritized Repair Roadmap

### P0 — Prevent direct financial data loss

1. Fix payment edit so an edit is atomic and preserves the original if replacement fails (F-03).
2. Add transactional payment deletion/edit that recomputes bill status in the same transaction (F-04).

### P1 — Correct balances and protect database integrity

1. Repair utility allocation/participant persistence and all read adapters; wire saved shares into payments, move-out, and analytics (F-02).
2. Add per-obligation locking to `record_finance_payment` and prove concurrent rejection in PostgreSQL (F-05).
3. Enforce participant/allocation membership and matching household foreign keys in approved SQL (F-06).
4. Add explicit expense payer to UI/domain/schema and use it in balances/analytics (F-07).
5. Make expense and bill create atomic with transactional RPCs (F-10).
6. Fix Analytics budget actual aggregation and make the Finance/Analytics figures reconcile (F-01).
7. Approve and verify deployed feature schema/RLS/RPC/grants before release (F-12).
8. Harden Smart Scan before any deployment: server validation, rate/cost limits, scoped authorization, strict response types, honest confidence (F-11).
9. Prevent obligation edits from reducing totals below payments already recorded (F-14).

### P2 — Resolve period/duplicate semantics

1. Enforce budget overlap on edits and at database level (F-08).
2. Align What-if baseline periods with the period shown to the user (F-09).
3. Replace semantic duplicate-payment uniqueness with idempotency-key semantics (F-13).

## 9. Final Verdict

1. **Can every expense function work?** No. The pure allocation path works; payer attribution is structurally incomplete and hosted writes were not verified.
2. **Can every utility bill function work?** No. UI and persistence paths exist, but participant/allocation data is not carried into payment, analytics, and move-out calculations.
3. **Can every payment function work?** No. Recording has an untested concurrency race; editing deletes without replacement; bill status can go stale after deletion.
4. **Are allocations financially correct?** Pure methods are exact-sen and sum-preserving in tested cases. End-to-end utility allocation propagation is broken; database membership constraints are incomplete in proposal SQL.
5. **Are budgets accurate?** Budget view's per-budget computation matched the observed underlying category records; Analytics budget actuals are verified incorrect. Update overlap validation is missing.
6. **Does What-if work correctly?** It is local-only and has tests, but its union-period baseline can differ from the relevant budget period.
7. **Is Move-out settlement correct?** Pure math is tested, but actual utility custom shares are dropped and therefore not trustworthy.
8. **Are Analytics figures trustworthy?** Top-level obligation, payment, and category totals reconciled in the observed view; budget performance and member responsibility cannot be trusted for non-equal utility shares.
9. **Does Smart Scan work end-to-end?** Not established; no real provider call and function source is marked not deployed.
10. **Are Finance sections synchronized?** No; Analytics/Budget mismatch and bill allocation/status propagation defects are proven.
11. **Is household isolation secure?** Not proven. Proposed actor RLS exists, but target-user membership linkage is missing and live negative tests/catalogue inspection were not performed.
12. **Is the module ready for real users?** No. Repair P0/P1 findings and verify the approved deployed schema/RLS before release.

## 10. Smallest Complete Next Action

The smallest safe production-readiness set is: (1) correct the payment edit/delete and status transaction; (2) persist/load utility participants and allocations end-to-end; (3) serialize payment recording; (4) add explicit expense payer and database membership/household relationship constraints; (5) fix Analytics actual aggregation and budget overlap/baseline rules; (6) make expense/bill creation atomic; and (7) approve and verify live schema/RLS/RPC/grants, then run isolated PostgreSQL and browser acceptance. Smart Scan should remain unavailable until its server-side security and response validation are complete and a real provider test is authorized in a non-production workflow.

No implementation changes were made as part of this audit.
