# Finance repair report — 7 December 2026

## Latest acceptance pass — local changes only

- Payment creation is now wired from the production Finance form to `record_finance_payment`. The caller sends a UUID idempotency key; the form keeps the same key for retrying an identical request and assigns a different key when the payment payload changes. New form instances can therefore record legitimate matching split amounts separately.
- Proposed migration 00015 now serializes payment creation on the obligation row, handles same-key retries, rejects same-key/different-payload reuse, prevents obligation total reductions below recorded payments, restricts direct payment-table mutation in favor of RPCs, guards household/member identities, and recalculates bill status on payment create/edit/delete. These are source-level changes only; no PostgreSQL behavior is claimed.
- Finance Smart Scan now passes the active household ID. The proposed Edge Function checks the authenticated caller's household membership, caps request/body size, validates base64 and PDF/JPEG/PNG signatures, restricts CORS to local origins plus `APP_PUBLIC_URL`, avoids logging exception messages, returns unknown classification when classification is missing/invalid, and labels extracted fields with conservative `low` confidence. PDF requests use a file content part rather than an image URL. No provider deployment/configuration was inspected or used.
- PDF request shape was compared with the [OpenAI file-input guide](https://developers.openai.com/api/docs/guides/file-inputs) and [OpenRouter PDF guide](https://github.com/OpenRouterTeam/docs/blob/main/guides/overview/multimodal/pdfs.mdx). The configured model/provider remains unknown, so these sources do not establish end-to-end model compatibility.
- Finance DB type comments now explicitly say this is hand-maintained. Optional fields encode known baseline absence versus proposal columns; type relationship placeholders are not catalog evidence.
- PostgreSQL, Docker, Supabase CLI were unavailable for executable database validation. Live schema/function grants, transaction rollback, RLS negatives and concurrency remain unverified. Smart Scan live/provider compatibility is also unverified.
- Final checks for this acceptance pass: lint PASS; typecheck PASS; 692/692 tests across 41 files PASS; build PASS (existing 1.265 MB main-chunk warning); migration bundle check PASS (13 sources); `git diff --check` reports no whitespace errors, only Windows line-ending notices.

## Urgent payment and Smart Scan incident diagnosis

### Payment save

- The reported save error is generic. This pass had no sanitized live PostgREST response; the available Chrome window inventory showed no active localhost Finance window, and no Supabase catalog/log connector was available. The live error code and grants are not directly observed.
- Verified local contract: `paymentService.ts` calls `record_finance_payment` with eight named arguments including `p_idempotency_key`. Migration 00013 defines/grants a seven-argument function; proposed 00015 replaces it with the eight-argument signature and grants that signature to `authenticated`. The request says production has not received 00014/00015. Therefore the known production contract does not support the current frontend call; expected PostgREST response is `PGRST202` (no matching function/signature), subject to the deployed function catalog/cache. This is a verified contract mismatch, not a captured live error.
- No seven-argument retry was added. The old contract cannot accept/persist the stable retry key; falling back would lose reliable idempotency. No direct table insert or RLS bypass was introduced.
- Local changes: safe error classification for missing RPC, permissions, duplicate, network and invalid RPC response; technical logs contain operation/code/status/error class only; invalid/empty RPC success payload is rejected. On failure the form remains mounted with entered values and gives a refresh-before-retry message.
- Admin action: validate 00014 then 00015 sequentially in disposable development PostgreSQL, including migration rollback, grants/RLS, same-key retry, different-key split, overpayment concurrency, total reduction, payment edit/delete, and bill status. After review/approval, apply to target project in that order and verify the 8-arg signature/grants. No migration was applied.

### Smart Scan

- The reported UI message is the frontend's `PROVIDER_QUOTA` classification. The checked-in Edge source version maps HTTP 402 to that class; it does not expose raw provider response details. Deployed Edge version and sanitized logs were not accessible, so actual upstream status/category and provider account usability are not confirmed.
- No live provider request was sent: provider/model configuration and development deployment authorization could not be verified. Admin should inspect sanitized function status/category and provider billing/access without sharing or rotating secrets. If the deployed response was 402, review credit/billing; 401/403, inspect key/account/model permissions; 404, model ID; 429, rate limits; 400/413, model input support; timeout/network, provider connectivity.
- Local Edge source now logs only provider/model/status/allowlisted category/duration/MIME/size (and error class on transport failure), bounds provider time, never logs provider body/key/document, validates provider choice and input, and maps auth, restriction, model, billing, rate-limit, input and timeout categories. Client preserves these categories. This is local proposal behavior, not evidence of deployment.
- The local source uses PDF file-input content and image URLs for signature-validated images. Configured model compatibility remains unknown. A synthetic-only development extraction is required after configuration and deployment are verified; no real receipt was transmitted.

### Data preservation and deployment order

The request states existing `afvfag` records are visible again. This pass did not read or alter those records; no production rows were inserted, updated, or deleted. Safe order after separate approval: inspect current schema/functions read-only; validate 00014 then 00015 in disposable development; verify provider/model and run a fictional synthetic scan in development; review; then apply production migrations, confirm RPC/grants and existing records read-only, and deploy the matching frontend/function as separately approved operations.

## Outcome

Local Finance repairs were applied on `jq1207-finance`. The branch remains uncommitted and unpublished. No hosted database writes, migration deployment, frontend deployment, or live AI extraction was performed.

**Acceptance is partial.** The local application and mocked test suite pass. A genuine end-to-end acceptance cannot be claimed because this environment has no local PostgreSQL/Docker, and the deployed Edge Function/logs and provider configuration were not independently accessible. The checked-in Edge Function source still labels itself “PROPOSAL — NOT DEPLOYED”; this does not establish what is currently deployed.

## Release-readiness follow-up

- Replaced the all-or-nothing Finance `Promise.all` loader with independently tracked expense, payment, utility bill, and budget loads. A section reports its own failure; completed unrelated sections stay usable. Retry increments the load generation, and identity/request guards discard stale responses. Tests cover independent rendering and retry.
- Expense payer is now nullable for the observed baseline schema. The UI presents unknown payer as “Not recorded”; payer-dependent member balances skip those rows. New/edit forms require an explicit payer instead of silently defaulting to the first member. No historical payer is inferred from `created_by`.
- Fixed clean-install migration ordering: 00014 adds nullable `paid_by_user_id` before its edit RPC references it; 00015 uses `ADD COLUMN IF NOT EXISTS` and no longer backfills guessed payer identities. Rebuilt the bundle.
- Earlier verification on the pre-hardening snapshot: lint/typecheck/build passed and 673 tests passed. The latest result is in the acceptance section above.
- Still not release ready: SQL integrity and concurrent behavior, deployed RPC compatibility, and live provider/configuration acceptance require development/administrator verification. See [release checklist](FINANCE_RELEASE_READINESS_CHECKLIST.md).

## Follow-up browser diagnosis

On 7 December, the authenticated browser first exposed a Finance loader effect bug and then the utility participant schema failure. The confirmed catalog/log diagnosis is recorded in [Finance data-loading diagnosis](FINANCE_DATA_LOADING_DIAGNOSIS.md): `finance_utility_bill_participants.allocation_input` is absent and PostgreSQL returned SQLSTATE `42703`. The optional-column fallback now handles both `42703` and `PGRST204` and retains household filtering. No migration was applied.

## Repairs in this working tree

- Analytics computes actuals by category over that category’s budget periods, merges overlapping legacy periods to avoid duplicate obligation counting, and suppresses plan comparisons for overlapping plans. Analytics now explains the overlap state.
- What-if scenarios select one explicit period; the UI shows that scope and isolates the simulator baseline to it. Budget updates validate overlaps as creates do.
- Utility bill queries now load participants with occupancy days and exact allocation rows. Domain mapping carries their saved shares to Payment, Analytics and Move-out. Bill edits pass participant rows transactionally, and the edit form restores the saved method, occupancy, and custom shares.
- Expense persistence carries `paid_by_user_id` separately from `created_by`. The form requires an explicit payer, and unknown legacy payer values remain unknown. Migration 00014 now adds the nullable field before its RPC requires it; 00015 does not infer historical payers.
- Payment edit now invokes a transactional update RPC and leaves the original payment intact on RPC failure. Delete invokes a transactional delete RPC that recomputes utility bill settlement status.
- Payment recording now locks the obligation row before the overpayment check in the proposal migration. The exact amount/date uniqueness rule is removed in 00015 to allow legitimate split payments with different idempotency keys; identical retries reuse the same caller key.
- Expense and bill creation invoke proposed transactional RPCs instead of best-effort multi-request compensation. The RPCs check allocation totals and household membership for payer/participants.
- Migration 00015 contains the proposal changes; README and the fresh-install bundle were refreshed. No migration was applied to Supabase.

## Verification

| Check | Result |
|---|---|
| `npm run lint` | PASS |
| `npm run typecheck` | PASS |
| `npm run test -- --reporter=dot` | PASS — 678 tests in 41 files |
| `npm run build` | PASS — Vite reports the existing 1.263 MB JS chunk warning |
| Database bundle `--check` | PASS — 13 migration sources |
| `git diff --check` | No whitespace errors; Git emitted only Windows line-ending notices |
| PostgreSQL transaction/concurrency/RLS tests | NOT RUN — no local PostgreSQL or Docker executable is available |
| Hosted 502 diagnosis / deployed function config | NOT VERIFIED — no authenticated project log/config inspection was available; no secrets were printed |
| Local configured Finance page | Loader deadlock fixed; now surfaces `utility bills: Finance database schema is out of date` (PGRST204) instead of spinning indefinitely; the exact missing column remains unidentified |
| Genuine receipt extraction | NOT RUN — would transmit the supplied financial image to the configured AI provider, and the currently deployed provider/model were not verified |
| Browser end-to-end mutation / refresh verification | NOT RUN — no local database was available; production records were not changed |

The previous full-suite failures (four timeouts and one invitation code expectation) were not suppressed or relaxed. This run passed all 658 tests. The four timeout tests passed on this run; this alone does not establish whether their earlier failures were environmental or fully resolved. The prior invitation assertion is covered by the current passing suite, but the historical failure’s root cause was not independently reconstructed in this repair pass.

## Remaining blockers before full acceptance

1. Inspect the actual deployed Edge Function version, secret-presence settings, model/provider, and sanitized logs for the reported HTTP 502. The source diagnostics currently log only status/provider/model and do not expose the provider response detail needed to identify the precise failure.
2. Verify the deployed Smart Scan source/configuration and exercise it with a fictional synthetic document in an authorized development environment. Local source now includes membership and file checks; deployment and provider/model compatibility remain unproven.
3. Run migration 00015 against disposable local PostgreSQL and validate SQL syntax, rollback behavior, RLS/grants, composite household/member relationships, and simultaneous RM70 payments against RM100. No concurrency-safety claim is made from mocked or sequential tests.
4. Extend transaction guards before deployment: obligation edits must not lower totals below already recorded payments; bill participant/allocation replacement and the remaining method-specific allocation inputs need round-trip tests; budget overlap trigger needs concurrent database verification; payment create/update retries need stable idempotency keys.
5. Refresh generated Supabase types from the reviewed schema and verify the full migration chain in a clean local database. The current type additions are hand-maintained proposal contracts.

## Before-and-after Git record

Branch at both captures: `jq1207-finance...origin/jq1207-finance`.

Before repair, the working tree already contained modifications to DEVELOPMENT_PROGRESS, package files, Finance UI/services/adapters/types and tests, route/core test files, migration 00013 and the fresh-install SQL; it also contained `.tmp-scan/`, the audit report, initial Finance section/scan files and tests, Supabase CLI metadata, the proposed Edge Function, and migration 00014. Those pre-existing paths were preserved. This repair additionally modified Finance budget/payment/bill/expense code and tests, `supabase/README.md`, bundle/migration sources, and added migration 00015 plus this report. No tracked changes were discarded; no commit, push, merge, or deployment occurred.

Final status remains dirty by design. `git status --short --branch` was captured after verification; all baseline modifications and untracked artifacts remain present, with new repair paths `src/features/finance/services/expenseService.ts`, `src/features/finance/services/paymentService.ts`, `src/features/finance/budgets.ts`, `src/tests/migrations.test.ts`, `supabase/README.md`, and `supabase/migrations/00015_finance_integrity_repairs.sql` now also tracked as local modifications/untracked proposal content. The branch has not advanced.
