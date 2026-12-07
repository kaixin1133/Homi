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

Pending collection: full tests, test inventory/parameter expansion, lint, typecheck, build, preview exclusion, committed manifest/bundle hashes, complete disposable PostgreSQL behavioural/race results, cleanup, final source/credential review, and publication. A local commit is necessary before the existing HEAD-blob integrity tests can validate changed source hashes; those assertions will not be weakened.
