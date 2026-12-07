# Finance release readiness checklist

**Date:** 7 December 2026  
**Branch:** `jq1207-finance`  
**State:** Local review candidate only. Nothing deployed or migrated.

## Verified locally

- [x] Production PaymentForm calls the payment RPC and sends a retry-stable UUID idempotency key scoped to the exact request payload.
- [x] 00015 source adds same-key idempotency, permits identical amount/date split payments with different keys, prevents total reductions below payment history, and recalculates bill status after payment mutations.
- [x] Smart Scan request carries household ID; proposed Edge source authorizes membership, enforces request and file limits/signatures, restricts origins, sanitizes logs, and avoids high-confidence defaults. Live provider compatibility is still unverified.
- [x] DB type extension is labelled hand-maintained; baseline versus proposed fields and unverified relationship placeholders are documented.
- [x] Payment service classifies expected missing-RPC, permission, duplicate, network, and invalid-RPC-response errors; safe logs exclude payment payloads and error messages. The form preserves input on failure.
- [x] Scanner client recognizes provider billing, account restriction, rate limiting, input rejection and timeout categories. Proposed Edge logs safe status/category/timing/MIME/size fields only.

- [x] Utility participant query falls back from the optional `allocation_input` projection only for matching `42703` / `PGRST204` errors, with the household filter preserved on both requests.
- [x] Bill participant fallback keeps actual occupancy days and still loads exact saved bill allocation amounts/methods.
- [x] Unavailable bill split metadata is explicit; incomplete shares are omitted from per-member calculations, not replaced with equal splits.
- [x] Missing expense payer data is represented as unknown. The creator is not treated as payer, and the UI requires an explicit selection before editing/saving a payer.
- [x] Finance resources load independently, with retry and stale identity/request guards.
- [x] Migration 00014 now defines the nullable payer field before its RPC references it; migration 00015 is safe to run after that with `ADD COLUMN IF NOT EXISTS`.
- [x] The fresh-install bundle was regenerated and `node scripts/build-database-bundle.mjs --check` passes.
- [x] Complete requested lint/typecheck/full test/build run recorded below.
- [ ] Local PostgreSQL execution and behavior tests (environment unavailable).

## Database and contract gate

- [ ] Provision an isolated development Supabase/PostgreSQL instance. Do not use production for validation.
- [ ] Run the read-only catalog query in [the Finance loading diagnosis](FINANCE_DATA_LOADING_DIAGNOSIS.md); record columns, constraints, foreign keys, policies, function signatures, and migration ledger.
- [ ] Review 00010–00015 sequentially from a clean Core schema; verify the generated bundle matches exactly.
- [ ] Apply only to disposable development data. Exercise create/edit/delete/partial payment transactions, rollback behavior, RLS negative cases, member/household relationship checks, concurrent payment attempts, budget overlap races, and idempotent request retries.
- [ ] Resolve migration findings before approving any hosted migration. The source files and bundle are proposals, not evidence of deployment.
- [ ] Generate Finance database types from the validated target schema using the team's approved Supabase CLI workflow. Current Finance extension is hand-maintained because local PostgreSQL/Supabase CLI is unavailable; do not describe it as generated.

## Remaining implementation / data-integrity gates

- [ ] Execute idempotency, obligation total guards, edit/delete atomicity, bill status updates, RLS and concurrent overpayment cases against disposable PostgreSQL. Local source assertions/mocked RPC tests do not establish database behavior.
- [ ] Review composite household/member foreign keys and membership checks for expenses, bills, participants, allocations, and payments. Service household filters and proposed RLS alone are not enough to prove cross-household integrity.
- [ ] Ensure all allocation input metadata is actually persisted where required. Exact saved allocation rows are authoritative; unavailable method inputs must not be reconstructed or guessed.
- [ ] Decide how historical expenses with unknown payer are verified. Until then, payer-based balance, payment recipient, and move-out calculations intentionally omit them.
- [ ] Verify Smart Scan provider/model configuration and deployed function version; run synthetic-only development extraction after confirming provider compatibility. Do not use real household documents. Source review cannot prove deployment or provider operation.
- [ ] Inspect a sanitized live payment RPC result or current catalog. Given production is missing 00014/00015, the known 00013 seven-argument contract does not match the current eight-argument client call; `PGRST202` is expected but was not captured live.
- [ ] Inspect sanitized Edge status/category for the reported `PROVIDER_QUOTA` UI message and review provider billing/access. No live provider account or deployed function version was verified.
- [ ] Verify mobile and desktop workflows against a development database using test users; exercise refresh, household switch, independent section errors, create/edit/delete, payment overpay/retry, and all six Finance sections.

## Current checks

| Check | Result |
|---|---|
| `npm run lint` | PASS |
| `npm run typecheck` | PASS |
| `npm run test -- --reporter=dot` | PASS, 692 tests / 41 files |
| `npm run build` | PASS; 1.265 MB main chunk warning |
| `node scripts/build-database-bundle.mjs --check` | PASS, 13 migration sources |
| `git diff --check` | PASS; line-ending notices only |
| PostgreSQL/Docker validation | Not run; executables unavailable in this environment |
| Hosted schema/migration/deployment changes | None |

## Local SQL validation plan

When an isolated development database is available:

1. Confirm the project is the disposable development project and save a schema-only backup.
2. Start from the validated Core 00001–00007 foundation, then execute 00010–00015 in order with transaction/error-stop behavior; verify no migration is skipped and the fresh-install bundle is identical.
3. Inspect catalogs for required columns, nullable payer behavior, all table constraints/FKs, RLS enabled state/policies, RPC signatures, `SECURITY DEFINER` search paths, and execute grants.
4. Use seeded development-only households and at least two authenticated members. Verify own-household reads/writes pass and cross-household IDs, nonmembers, invalid payer/participants, and anon execution fail.
5. Verify allocation sums and rollback for each creation/edit RPC. Verify edits cannot reduce obligations below paid totals; attempt concurrent payments whose sum exceeds the obligation and confirm only valid transactions commit.
6. Re-submit a payment operation with the same idempotency key after simulated timeout and confirm one row/results; use a different key for a legitimate equal-amount split payment.
7. Run browser workflows on desktop and mobile widths; confirm all sections load independently, retry works, stale household responses do not render, and missing payer/allocation warnings are visible.
8. Run the four package checks above against that validated local code snapshot. Keep live/production validation separate and require explicit review before any external operation.

## Incident recovery order

1. Read-only inspect target project RPC signatures/grants and deployed Edge revision plus sanitized scan categories.
2. Validate 00014 then 00015 in disposable development PostgreSQL; test idempotency, rollback, RLS, and concurrent payment limits.
3. Resolve provider/model/billing/access based on sanitized diagnostics; run synthetic fictional-document acceptance in authorized development only.
4. After separate approval, apply production migrations in order, verify the 8-argument authenticated RPC, and deploy the matching reviewed Edge/frontend changes as separately approved operations.
