# PR #24 Finance conflict-resolution candidate

## Identity and scope

- Main/base: 91addd094a6118659143d4772418aefac2aae379.
- Developer 02 source: finalise-finance, eb83c9d51530e1d7afe4413e202d06145994a07b.
- Integration branch: integration/finance-conflict-resolution.
- Isolated worktree: C:/Users/HP/Downloads/Hackathon/Homi-finance-integration.
- Original recovery worktree and untracked patches/configuration were preserved. No original branch was switched or reset.
- Git transport fetch was attempted once and failed in the Windows credential helper. Authenticated GitHub reads supplied exact source objects; all blob/tree/commit hashes were checked before updating only the source remote-tracking ref. One mixed-encoding progress blob was recovered byte-for-byte and matched its original Git SHA. No author, timestamps or history were rewritten.

This integration branch is for independent review. PR #24 approval, production Finance activation, SQL deployment, Smart Scan provider acceptance and merging into main require separate decisions.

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

The integration uses the dependency manifest and lockfile from its main base. Local verification used the installed dependencies in the integration worktree.

## Production-safe Finance gate

FinanceReleaseGate mounts FinancePage ONLY when both conditions are true:
1. A development build.
2. VITE_FINANCE_INTEGRATION_PREVIEW=1.

A production build always displays a release-validation notice and mounts no Finance service hooks, regardless of the flag. The .env.example default is 0. No environment secrets or production settings were changed. Existing authentication and validated-household route guards still apply before the gate. The full Finance UI/services remain available for separately approved controlled development acceptance; this flag does not authorise hosted writes.

Regression tests cover production with the flag set, development without opt-in, and explicit controlled-development mounting. Production JavaScript inspection checks that the Finance create RPC/Smart Scan invocation markers are excluded.

## SQL composition and integrity

Main's seven Core, four existing Finance and five Chores migration blobs (00001-00024) remain unchanged. Manifest deployment history flags are retained; 00014/00015 are explicitly added to notDeployed.

The integration adapted the 00014 proposal:
- ADD COLUMN IF NOT EXISTS for paid_by_user_id because latest main 00010 already defines it. No historical payer backfill.
- Added the existing expense-description field update to preserve the prior service contract.

Follow-up verification tightened `SECURITY DEFINER` search paths in 00014–00015 to `pg_catalog, pg_temp` and keeps application references schema-qualified. The 00015 payment RPC retains the authenticated caller and participant requirements from 00013. Record, edit and delete take the household lock before locking the obligation and recheck membership after waiting. Only the original payer may edit or delete. Other household members can still view the payment. The integration UI mirrors that permission. The eight-argument record RPC replaces the legacy seven-argument signature.

The fresh-install bundle contains 18 migrations. Source/bundle manifest entries total 19, with historical hash conventions preserved. No bundle, 00014/00015, targeted payment script or Edge Function was executed against hosted Supabase.

## Resumed verification — 8 December 2026

The integration worktree was clean at `309f8ef85edb827ef4fff7daa4d56bfba58fb649`. Its history contains merge `77ba4346910ee39d60dd9daa1b06959c993b042d`, the lazy Finance gate correction `566d483d934b9b127067f64bfd7d1893e16150bf`, and the independent budget-load test correction `309f8ef`.

The initial full Vitest run passed 1,415 of 1,421 tests across 77 files. Failures included timeouts and two test defects. The Finance household-switch test passed an array to a DOM-element matcher. The Core navigation test expected superseded Household copy while rendering duplicate routes. The corrected tests assert fresh household queries including budgets and navigate through actual Finance, Chores and Household views. Finance integration imports its subject before running the readiness assertions to keep module loading out of the test timeout.

The database validator uses the existing `postgres:17` image and a separate `homi-finance-verification` container. It mounts the Finance worktree read-only and runs without networking. The original stopped `homi-pg-validation` container was preserved. It upgrades a database seeded under the seven-argument RPC and separately runs the 18-migration fresh-install bundle in an empty database. The local bootstrap models Supabase database roles and claims.

PostgreSQL 17.12 passed the upgrade and fresh-install checks. The upgrade preserved the legacy payment and removed the seven-argument signature. An identical retry returned the same payment ID and a changed payload using the same key was rejected. A second session waited on the first transaction's lock and was rejected for overpayment after the first committed. The tests confirmed household isolation, payer and participant enforcement, RPC execution allowed for `authenticated` and denied for `anon`, denied direct authenticated payment writes, original-payer edit and delete, recalculation of bill status, and rollback of both an edited payment and a failed expense allocation insert. The disposable container was removed after validation.

## Remote main

Git transport and the GitHub API confirmed `main` at `bbc4f4a19be4128053a2e7eae1bc07ad47b3202d`, nine commits ahead of the integration base. Main adds Google sign-in, Household Resources and migrations `00030`–`00031`. The overlapping files are `DEVELOPMENT_PROGRESS.md`, `docs/DATABASE_MIGRATION_MANIFEST.json`, `src/routes/routes.tsx`, `src/tests/migrations.test.ts`, `supabase/README.md` and `supabase/deploy_fresh_database.sql`. The verification here covers the existing integration branch. Combining it with current main requires preserving the newer Household route and migrations and rerunning the combined verification.

## Remaining blockers and review boundary

1. Independent review of this candidate and its integration-specific test adaptations.
2. Combined verification with current main before merging.
3. Hosted schema, ledger, Finance API and permission reconciliation after the earlier drift audit.
4. Smart Scan development acceptance with a configured provider and genuine extraction.
5. Explicit approval before production Finance activation, deployment or any merge into main.

PR #24 and `finalise-finance` are outside the integration branch verification. Hosted Supabase, migrations and Edge Functions were outside this run.

## Changed-file inventory and final verification

The original integration base and Developer 02's source commit are both ancestors of the candidate. `git diff --name-status 91addd094a6118659143d4772418aefac2aae379 HEAD` lists the committed file inventory relative to the integration base.

- Lint and TypeScript passed. The production build passed with Vite's existing warning for a chunk above 500 kB.
- Full Vitest passed **1,422 of 1,422 tests across 77 files** with three workers and 30-second test and hook limits to accommodate the Windows runner. Migration tests compared all 19 manifest entries against a temporary Git snapshot built from the integration HEAD and the exact corrected SQL and bundle. The assertions and the integration branch history stayed intact during verification.
- Production exclusion passed with `VITE_FINANCE_INTEGRATION_PREVIEW=1`. The production module graph excludes the Finance acceptance view and Smart Scan modules, and the output excludes payment, expense and scan invocation markers. Provider configuration and real document extraction were outside this run.
- Bundle validation passed for 18 migrations. The 16 predecessor migration files match the original integration base. Git's whitespace check passed with Windows line-ending conversion notices.


## Combined Finance integration — 8 December 2026

Merged the latest main source tree into the verified Finance candidate, preserving Google sign-in, Household Resources, the warm theme, all predecessor migration blobs and the Finance production gate. The hosted Resources migrations were deployed together as `20261208004056_homi_household_resources_00030_00031`; 11 RLS-enabled tables, 11 policies and both RPC grants were verified. Do not replay them. Historical migration reconciliation remains outstanding. No hosted changes are part of this integration. Combined CI and disposable database verification remain pending; previous test counts are historical.
