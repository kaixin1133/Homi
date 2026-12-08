# PR #24 Finance conflict-resolution candidate

## Identity and scope

- Main/base: 91addd094a6118659143d4772418aefac2aae379.
- Developer 02 source: finalise-finance, eb83c9d51530e1d7afe4413e202d06145994a07b.
- Integration branch: integration/finance-conflict-resolution.
- Isolated worktree: C:/Users/HP/Downloads/Hackathon/Homi-finance-integration.
- Original recovery worktree and untracked patches/configuration were preserved. No original branch was switched or reset.
- Git transport fetch was attempted once and failed in the Windows credential helper. Authenticated GitHub reads supplied exact source objects; all blob/tree/commit hashes were checked before updating only the source remote-tracking ref. One mixed-encoding progress blob was recovered byte-for-byte and matched its original Git SHA. No author, timestamps or history were rewritten.

This is an integration candidate for independent review. It does not approve PR #24, production Finance, SQL proposals or Smart Scan. Nothing was pushed, deployed or merged into main.

## Conflict decisions

Git reported 25 conflicted files. Each was inspected; no blanket ours/theirs checkout was used.

| File/group | Resolution and preservation |
|---|---|
| .gitignore | Union of existing nested-checkout protection and Finance private environment/temp exclusions |
| DEVELOPMENT_PROGRESS.md | Main's latest Core/Chores records retained; Developer 02's Finance history appended with older counts explicitly labelled historical. Original mixed-encoding document remains in source commit |
| routes.tsx | Retained functional HomePage, ChoresPage, Core guards, household membership administration and invitations. FinanceReleaseGate replaces only the Finance entry |
| FinancePage.tsx | Integrated all six Finance sections, independent resource requests, retry, Smart Scan switching and feedback; preserved main's keyed identity/readiness remount and stale-response cancellation |
| financeAdapters.ts | Preserved existing mappings; added participant/share propagation, Analytics/Move-out/Budget adapters and missing-data representation |
| financeDatabase.types.ts | Retained Core shared types unchanged; kept baseline Finance utility-create/update RPC type entries alongside proposed Finance contracts. This remains a hand-maintained Finance extension, not generated hosted evidence |
| BillSection.tsx / ExpenseSection.tsx | Retained current caller identity, added explicit createdBy, expanded UI/browser/filter/scan handlers and error feedback |
| expenseService.ts / billBudgetService.ts | Integrated proposal RPC payloads and household-filtered reads with new creator/participant/allocation metadata; no direct-write fallback |
| paymentService.ts | Stable request key, valid returned-ID checks, classified errors and transactional record/edit/delete APIs retained. Corrected operation labels in safe diagnostic logs |
| updateService.ts | Resolved mixed duplicate read and undefined billId from automatic merge. Retained single transactional RPC call and household-filtered reread. Preserved description updates in the new RPC fields |
| ExpenseForm.tsx / UtilityBillForm.tsx | Coherent new scanned/editable forms; optional currentUserId accepted for existing consumers; explicit payer selection and unknown historical payer retained |
| PaymentForm.tsx | New scan/idempotency flow retained; authenticated production payer remains constrained by currentUserId. Preview selection does not alter server authorisation |
| finance-integration.test.tsx | Preserved latest main SAME-mounted-instance account/household regressions; added new section/payment/retry tests. Added budgets mock for the expanded resource set |
| finance-payment-service.test.ts | Preserved Developer 02 suite; main's RPC/delete/denial cases retained in finance-payment-service-core-boundary.test.ts, with UUID/idempotency fixtures updated for the explicit new contract |
| finance-update-service.test.ts | Preserved Developer 02 suite; main's transactional update/delete/error cases retained in finance-update-service-core-boundary.test.ts with new RPC argument names. Added expense-description regression |
| household-integration / household-routing / protected-routes tests | Preserved latest main actual dashboard/Core assertions; did not restore old coming-soon placeholders |
| migrations.test.ts | Preserved complete latest Core/Chores assertions and strict committed-blob checks; expanded inventory for 00014/00015; retained proposed idempotency/guard assertions |
| supabase/README.md | Retained latest Core/Chores operations material; appended Finance proposal and gate restrictions |
| 00013_finance_budgets_and_rpc.sql | EXACT main blob retained. Incoming branch would remove hardened RPCs, household-first checks and direct-write restrictions; those regressions were rejected |
| deploy_fresh_database.sql | Regenerated from the composed 18-file sequence, never copied from the older Finance-only bundle |

Other incoming Finance UI/services/adapters/tests, shared PageHeader optional icon support, ModulePlaceholder presentation and the development Finance preview were retained. Existing Core authentication/household implementations, Chores source and migrations 00001-00024 are unchanged.

The incoming Supabase CLI v3 development dependency and lockfile churn were not needed for application integration and were excluded; main's dependency manifest/lockfile remain exact. Existing dependencies were copied into the isolated worktree for execution; no clean-install claim is made.

## Production-safe Finance gate

FinanceReleaseGate mounts FinancePage ONLY when both conditions are true:
1. A development build.
2. VITE_FINANCE_INTEGRATION_PREVIEW=1.

A production build always displays a release-validation notice and mounts no Finance service hooks, regardless of the flag. The .env.example default is 0. No environment secrets or production settings were changed. Existing authentication and validated-household route guards still apply before the gate. The full Finance UI/services remain available for separately approved controlled development acceptance; this flag does not authorise hosted writes.

Regression tests cover production with the flag set, development without opt-in, and explicit controlled-development mounting. Production JavaScript inspection checks that the Finance create RPC/Smart Scan invocation markers are excluded.

## SQL composition and integrity

Main's seven Core, four existing Finance and five Chores migration blobs (00001-00024) remain unchanged. Manifest deployment history flags are retained; 00014/00015 are explicitly added to notDeployed.

Only the NEW undeployed 00014 proposal was adapted:
- ADD COLUMN IF NOT EXISTS for paid_by_user_id because latest main 00010 already defines it. No historical payer backfill.
- Added the existing expense-description field update to preserve the prior service contract.

00015 is retained as Developer 02's proposal. It has NOT received independent hosted compatibility, locking, privileges or behavioural acceptance in this integration. Existing legacy Finance RPC overloads and proposed new payloads require review, especially the seven/eight-argument payment transition and grants.

The fresh-install bundle contains 18 migrations. Source/bundle manifest entries total 19, with historical hash conventions preserved. No bundle, 00014/00015, targeted payment script or Edge Function was executed against hosted Supabase.

## Verification record

- Typecheck: PASS after correcting creator command fields and the duplicate/undefined update-service merge.
- ESLint: PASS.
- Production build: PASS (existing chunk-size warning retained).
- Preview exclusion: PASS.
- Bundle consistency: PASS, 18 migrations.
- Focused old service-boundary tests: 11/11 PASS (preserved assertions with new payload vocabulary).
- Focused gate/update tests: 10/10 PASS after adding the Router wrapper required by PageHeader. The original two gate-test harness failures are not concealed.
- Full Vitest: in progress during this source checkpoint. Final executed count/results are recorded below after collection. No historical suite is reused as new evidence.
- PostgreSQL validator: BLOCKED. The existing script was executed with the installed portable PostgreSQL 17.12 path; pg_ctl could not start. No successful database behavioural/concurrency result is claimed for this candidate.
- Whitespace/credential/protected-source checks: recorded with the final candidate receipt.

The committed-blob integrity assertions require a commit containing the regenerated bundle/manifest. They remain strict and are not skipped or weakened to accommodate uncommitted state.

## Remaining blockers and review boundary

1. Independent review of this candidate and its integration-specific test adaptations.
2. Independent validation of Finance 00014/00015 and fresh/legacy upgrade paths in a working disposable PostgreSQL environment.
3. Hosted schema/ledger/Finance API/permission reconciliation; earlier audit identified drift. No production query was made here.
4. Payment actor/idempotency/locking/grants/overpayment/rollback acceptance.
5. Smart Scan development acceptance, request validation, provider configuration/quotas and genuine extraction; no deployed Edge Function, secret or setting was changed.
6. Explicit approval before production Finance activation, any deployment or any merge into main.

PR #24 and finalise-finance are not modified by this local candidate. Their GitHub conflict state is not claimed fixed remotely until a separately approved publication/integration action occurs. Do not approve the PR based solely on this local merge commit.

## Changed-file inventory and final verification

The final exact main-to-candidate inventory, test execution results and integrity receipt are appended after collection. Source ancestry preserves BOTH main and Developer 02's commit.
