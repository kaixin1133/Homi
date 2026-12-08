# Core recovery finalisation — 8 December 2026

Branch: `fix/recover-google-household`. Outstanding ILMUcode work is preserved by checkpoint `68fa55244bc9f4c1b86fa60f163984271c2110a1`. Merge `69dd2471d7b5730e132b880e7df8405d6e7f0c49` includes current main `837b223a52f15df915e3c186656d2c1e15b214da`, including PR #18. No merge conflicts occurred. Git transport failed in the Windows credential helper; exact remote objects were retrieved through the authenticated GitHub connector and imported only after verifying every Git object SHA, including the signed commit. No existing history was rewritten.

Both recovery patches are preserved, untracked and excluded from publication. SHA-256: Google patch `556a93bacde3e55ba78e7b19f7482793852a225343d912f7284991d856b66fc6`; Household patch `6adf211438d334eeb406ae8706e2e78a50ba62b4d4e985faa02931575d270762`.

## A1–A5 acceptance checklist

| Item | Original requirement | Preserved / completed implementation | Relevant files | Required regression and remaining verification |
|---|---|---|---|---|
| A1 | Explicit insufficient-stock guards before borrow/fulfil | Locked current stock checked before decrement; stable `INSUFFICIENT_ASSET_STOCK` / `INSUFFICIENT_CONSUMABLE_STOCK` messages map to actionable frontend feedback | 00031; resources.service.ts | Two competing approved asset requests and two consumable requests; rejection leaves stock/request unchanged; frontend mappings |
| A2 | Departure must not imply physical return; administrative reconciliation, no blocked Core removal | Departure cleanup cancels pending/approved requests but leaves loans outstanding. Admin-only `request.reconcile` requires evidence and explicit returned/lost choice. Confirmed return restores availability once; loss reduces total without adding availability. Original borrower retained | 00030/00031; RequestsSection; resource model/store/adapter/page | Core removal with loans; cleanup does not re-credit; active member, non-admin, missing evidence and replay rejected; confirmed return/loss and attribution; UI explicit decision |
| A3 | Unavailability preserves bookings; prevents create/reschedule; permits cancellation | Existing SQL guard retained; frontend explains the policy and refuses unavailable form submission | 00031 unchanged booking policy; BookingsSection; resources.service.ts | Existing row retained, create/reschedule rejected, cancel succeeds |
| A4 | Preserve prior purchase attribution in immutable activity on reopening | Previous purchaser and timestamp captured server-side before clearing current purchase fields; existing status constraint unchanged; no new table | 00031 | Purchase then reopen; current fields cleared; prior identity/time in history; client history update denied |
| A5 | Acknowledgement replay returns existing identity and writes nothing extra | Existing early return retained; no duplicate acknowledgement/history. The earlier classification as a defect was incorrect | 00031 unchanged acknowledgement branch; behavioural tests; corrected progress note | First call creates one row/history; replay retains one each; stale revision rejected |

SQL regressions live in `supabase/tests/household_resources_behavioral_tests.sql` and execute on **both** disposable databases through the existing validator. Frontend regressions extend `src/tests/household-resources.test.tsx` without deleting prior cases. Focused result: 10/10 PASS. Final full verification results are recorded below after execution; no previous count is an acceptance claim.

## Deployment and security boundary

Read-only hosted preflight on Homi found all eleven expected Resources tables absent, both Resources RPCs absent, and no migration ledger entries. Thus 00030/00031 remain NOT DEPLOYED and their local corrections are permitted. This is catalogue evidence, not live feature acceptance. No hosted write, configuration change, migration repair or account operation was performed.

All migrations 00001–00024 remain immutable. Only 00030/00031 and the generated fresh-install bundle are canonicalised to LF and rehashed; earlier manifest hashes are retained. All eleven Resources tables retain member-scoped read RLS and no client DML. The definer action RPC retains fixed search_path, server actor identity, household-first lock/membership recheck and explicit admin checks. The snapshot remains security-invoker. History is client-immutable; arbitrary privileged database writes remain outside the guarantee.

Production Chores adapter selection and all PR #18 files are preserved. No activation flag, production setting or shared Core database type is changed. Google OAuth and Resources routes remain integrated; successful hosted Google consent and real-account Resources flows are NOT RUN in this task.

## Verification status

All application source, manifest and bundle changes were committed before full verification; the existing HEAD-blob integrity assertions passed without being weakened.

| Executed command / inspection | Actual result |
|---|---|
| `npm run test -- --maxWorkers=2 --reporter=json --outputFile=<external report>` | PASS: 1,286/1,286 assertions, 71 files; zero failed or pending |
| Focused Household Resources tests | PASS: 10/10 |
| `npm run lint` | PASS |
| `npm run typecheck` | PASS |
| `npm run build` | PASS: 2,393 modules; existing large-chunk warning remains |
| `node scripts/verify-preview-exclusion.mjs` | PASS: production module graph and JavaScript exclude development previews |
| `node scripts/build-database-bundle.mjs --check` | PASS: 18 migrations |
| Committed Git-blob SHA-256 verification | PASS: 19/19 manifest entries |
| `git diff --check` | PASS |
| Publication credential check | BLOCKED: GitHub CLI reports HTTP 401 / invalid saved token; Git credential helper also fails in this runtime |

The full test JSON contains 1,286 actual passing assertion results, not just a reported summary. `vitest list` returned 1,216 discovery entries across 71 unique files; runtime parameter expansion is included in the executed total. `migrations.test.ts` has 91 discovery entries and 109 executed assertions, including the 19 manifest-entry cases. These are test cases, not files. Compared with merged main, all 69 test files remain, plus `google-signin.test.tsx` and `household-resources.test.tsx`. No main test file was lost. Historical 68/70-file and 1,240-test results belong to the earlier baseline and remain historical records.

### Latest main synchronization

A final authenticated GitHub connector read found main advanced from `837b223a52f15df915e3c186656d2c1e15b214da` to `91addd094a6118659143d4772418aefac2aae379`. Its single added commit changes Chores preparation documentation and adds a read-only post-deployment SQL inspection script; it changes no application source, migrations, dependencies or tests. Exact Git objects were SHA-verified and merged normally in `a16b2854655d4c443abb6124a6f99aa10110eb05`, without conflicts. The application verification above covers the same executable source and tests after that documentation-only merge. No hosted script was executed.

### Integrity and limitations

The reviewed recovery inventory is 42 files relative to latest main. All migrations 00001-00024, Chores implementation, Core provider implementations, shared database types, dependencies and original development previews match main. Both private patch backups remain untracked and byte-identical. Targeted credential-pattern inspection found zero findings; this is a scoped inspection, not a guarantee against every possible secret format.

Approved affected SHA-256 values:

| File | SHA-256 |
|---|---|
| `supabase/migrations/00030_household_resources.sql` | `749b32527a72677134ecd5d53c80ae1332b9cef4d51610d58477a0b48ae510fa` |
| `supabase/migrations/00031_household_resource_actions.sql` | `2ac45a0c7ec04af18f9ff34044335eb255c04a6f6a32bb27666256425ee14963` |
| `supabase/deploy_fresh_database.sql` | `5c54b08bb08f16449398f62a5e498642c3819d07f0116fd7ccf6c54ca8040e9b` |

Both complete disposable PostgreSQL runs PASSED individual migrations, bundle installation, Core/Chores/Exchange/Resources behaviour, concurrency races and equal schema dumps. Both stopped their clusters and removed their own run directories. The second run exited 0 and includes the additional exact history-row preservation and departed-member return-bypass assertions. The validator invokes the Resources behavioural SQL on both databases; acknowledgement first-call/replay counts and unchanged original history are verified. Exchange R01-R17 and existing Core/Chores races passed on both. These are local PostgreSQL 17.12 results, not hosted Supabase results.

No hosted deployment, real-account Resources write acceptance, live Google OAuth consent, Chores production adapter activation or migration-history reconciliation was performed. These remain separate gates. The runtime's invalid GitHub CLI credentials block push and draft PR creation; local commits and history are preserved. No remote commit reconstruction or force push will be used to bypass authentication.

## Complete recovery publication inventory

- DEVELOPMENT_PROGRESS.md
- docs/CORE_RECOVERY_FINAL_VERIFICATION.md
- docs/DATABASE_MIGRATION_MANIFEST.json
- docs/GOOGLE_SIGN_IN_SETUP.md
- docs/HOUSEHOLD_RESOURCES_INTEGRATION.md
- scripts/validate-postgresql.mjs
- src/auth/GoogleSignInButton.tsx
- src/auth/auth.service.ts
- src/auth/google-sign-in.css
- src/features/household/HouseholdPage.tsx
- src/features/household/ResourceModal.tsx
- src/features/household/display.tsx
- src/features/household/displayMeta.ts
- src/features/household/formValidation.ts
- src/features/household/resource-adapter.ts
- src/features/household/resource-identity.ts
- src/features/household/resource-model.ts
- src/features/household/resource-store.types.ts
- src/features/household/resources.service.ts
- src/features/household/sections/ActivityHistorySection.tsx
- src/features/household/sections/BookingsSection.tsx
- src/features/household/sections/HouseRulesSection.tsx
- src/features/household/sections/IssuesSection.tsx
- src/features/household/sections/OverviewSection.tsx
- src/features/household/sections/RequestsSection.tsx
- src/features/household/sections/SharedItemsSection.tsx
- src/features/household/sections/ShoppingSection.tsx
- src/features/household/sections/SuppliesSection.tsx
- src/pages/AuthCallbackPage.tsx
- src/pages/LoginPage.tsx
- src/pages/RegisterPage.tsx
- src/routes/routes.tsx
- src/tests/auth-harness.ts
- src/tests/core-navigation.test.tsx
- src/tests/google-signin.test.tsx
- src/tests/household-resources.test.tsx
- src/tests/migrations.test.ts
- supabase/README.md
- supabase/deploy_fresh_database.sql
- supabase/migrations/00030_household_resources.sql
- supabase/migrations/00031_household_resource_actions.sql
- supabase/tests/household_resources_behavioral_tests.sql
