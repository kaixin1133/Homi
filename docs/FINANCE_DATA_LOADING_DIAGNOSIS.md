# Finance Data Loading Diagnosis — Supabase Schema Mismatch

**Date:** 7 December 2026  
**Scope:** Read-only diagnosis of the `/finance` loader and the connected Supabase schema. No schema, records, functions, or frontend were changed.

## Finding

The Finance loader fails in `listUtilityBills()` while selecting the `allocation_input` column from `public.finance_utility_bill_participants`. The connected project's catalog has no such column. The matching Postgres log entry reports SQLSTATE **`42703`** (`undefined_column`) at parse time; the matching PostgREST request returned HTTP **400**. This is a missing-column/schema-version mismatch, not an RLS denial, missing relationship, or network error.

The UI's generic “Finance database schema is out of date” wording is the service's safe classification of both `42703` and `PGRST204`; it is not the raw database message. The SQL log view showed the exact generated query and SQLSTATE, but did not expose a raw `message` value in the selected row. The schema and query identify the undefined field as `finance_utility_bill_participants.allocation_input`.

## Exact failing query

Source: [billBudgetService.ts](../src/features/finance/services/billBudgetService.ts:75). The participant request is:

```ts
client
  .from('finance_utility_bill_participants')
  .select('bill_id, user_id, occupancy_days, allocation_input')
  .eq('household_id', householdId)
```

The dashboard API log showed the corresponding PostgREST request (household identifier redacted):

```text
GET /rest/v1/finance_utility_bill_participants
  ?select=bill_id,user_id,occupancy_days,allocation_input
  &household_id=eq.<redacted>
```

The Postgres log recorded this generated SELECT and SQLSTATE `42703`, with `Command PARSE`; the API Gateway recorded HTTP 400. The exact user-visible error is the app's mapped schema mismatch. There were additional 400 requests around the same reload, but the log view did not provide enough trace correlation to attribute all of them to this exact browser request.

At the time of diagnosis, the service fallback retried with `select('bill_id, user_id')` only when the error code was `PGRST204`; the observed database code was `42703`, so that fallback did not run. The local repair now retries both `42703` and `PGRST204` only when the error identifies `allocation_input`, using `bill_id,user_id,occupancy_days` and preserving `.eq('household_id', householdId)` on both requests. The service tests are mocked; successful fallback against the hosted project is still not claimed.

At diagnosis time, `FinancePage.tsx` awaited the four services through one `Promise.all`, so a participant failure blocked the entire view. The local implementation now tracks each resource independently, shows a resource-specific error with retry, and leaves completed sections available. This is covered by mocked UI tests, not live database acceptance.

## Deployed schema observed (read-only catalog inspection)

The Supabase dashboard project selector showed **Homi / main PRODUCTION**. I ran catalog-only SELECTs and reviewed logs; no financial records were selected. This is the actual schema visible to that project at inspection time:

| Table | Columns observed |
|---|---|
| `finance_utility_bill_participants` | `bill_id uuid`, `household_id uuid`, `user_id uuid`, `occupancy_days integer` — **no `allocation_input`** |
| `finance_utility_bill_allocations` | `id uuid`, `bill_id uuid`, `household_id uuid`, `user_id uuid`, `allocated_sen integer`, `allocation_method text`, `created_at timestamptz` |
| `finance_utility_bills` | `id uuid`, `household_id uuid`, `created_by uuid`, `utility_type text`, `description text`, `total_sen integer`, `period_start date`, `period_end date`, `issue_date date`, `due_date date`, `paid_by_user_id uuid`, `status text`, `created_at timestamptz`, `updated_at timestamptz` |
| `finance_expenses` | `id uuid`, `household_id uuid`, `created_by uuid`, `title text`, `description text`, `total_sen integer`, `currency text`, `category text`, `expense_date date`, `due_date date`, `created_at timestamptz`, `updated_at timestamptz` — **no `paid_by_user_id`** |
| `finance_expense_allocations` | `id uuid`, `expense_id uuid`, `household_id uuid`, `user_id uuid`, `allocated_sen integer`, `allocation_method text`, `created_at timestamptz` |
| `finance_payments` | `id uuid`, `household_id uuid`, `obligation_type text`, `expense_id uuid`, `bill_id uuid`, `payer_user_id uuid`, `recipient_user_id uuid`, `amount_sen integer`, `payment_date date`, `method text`, `note text`, `status text`, `idempotency_key text`, `created_at timestamptz`, `updated_at timestamptz` |
| `finance_budgets` | `id uuid`, `household_id uuid`, `category text`, `planned_sen integer`, `period_start date`, `period_end date`, `note text`, `created_at timestamptz`, `updated_at timestamptz` |

There is no `finance_expense_participants` table in the observed catalog, and no FinancePage list service queries that table. None of the list queries uses an embedded PostgREST relationship or join: they use scalar columns (`*` or explicit scalar names), household equality filters, and date ordering. Therefore no missing embedded relationship explains the observed error.

## Query-by-query compatibility

| Loader query and source | Selected fields / filters / order | Compatibility with observed schema |
|---|---|---|
| Utility bill rows — `billBudgetService.ts:66–70` | `finance_utility_bills.select('*').eq('household_id', householdId).order('issue_date', desc)` | All observed bill columns exist, including `paid_by_user_id` and `issue_date`; no list-query mismatch found. |
| Bill participants — `billBudgetService.ts:76–79` | Explicit `bill_id,user_id,occupancy_days,allocation_input`; household equality filter | **Fails:** only `allocation_input` is absent. Other three selected fields and filter column exist. |
| Bill participant fallback — `billBudgetService.ts:82–89` | Explicit `bill_id,user_id`; household equality filter; conditional on code `PGRST204` | Its columns/filter exist, but it is not reached for the observed `42703`. |
| Bill allocations — `billBudgetService.ts:98–101` | Explicit `bill_id,user_id,allocated_sen,allocation_method`; household equality filter | All requested fields and filter exist. |
| Expenses — `expenseService.ts:78–82` | `finance_expenses.select('*').eq('household_id', householdId).order('expense_date', desc)` | The SQL list request itself is compatible because `*` means columns actually present. However, the mapper reads `paid_by_user_id` (`expenseService.ts:52`) and the observed table lacks it, so loaded `paidByUserId` becomes `undefined`; this is a silent data-contract mismatch and can affect payer-dependent UI/calculations. |
| Expense allocations — `expenseService.ts:84–87` | `finance_expense_allocations.select('*').eq('household_id', householdId)` | The query itself is compatible with observed columns. `allocation_input` is absent despite migration 00015 adding it, but the list mapper only consumes existing allocation fields; this read does not explicitly require that column. |
| Payments — `paymentService.ts:91–95` | `finance_payments.select('*').eq('household_id', householdId).order('payment_date', desc)` | All observed columns used by `toPaymentRow` exist; no list-query mismatch found. |
| Budgets — `billBudgetService.ts:191–195` | `finance_budgets.select('*').eq('household_id', householdId).order('period_start', desc)` | All observed fields exist; no list-query mismatch found. |

## Migrations and type comparison

- `00010_finance_expenses.sql` defines the expense and expense-allocation tables. In the observed schema, `finance_expenses.paid_by_user_id` is absent.
- `00011_finance_utility_bills.sql` (use the exact filename in `supabase/migrations/`) defines bill participants with the baseline fields including `occupancy_days`; the observed table matches that baseline, with no `allocation_input`.
- `00012_finance_payments.sql` defines payments; the observed columns align with the list service and `FinancePaymentRow`.
- `00013_finance_budgets_and_rpc.sql` defines budgets and payment RPCs; observed budget columns align with the budget list service.
- `00014_finance_transactional_edits.sql:16` adds participant `allocation_input` and its edit routines use that field. The observed participant schema does not have it, so that migration's field is absent live.
- `00015_finance_integrity_repairs.sql:3–10` adds `finance_expenses.paid_by_user_id`, `allocation_input` to expense and bill allocation rows, and `allocation_input` to bill participants. Its subsequent RPC definitions include `create_finance_expense` and `create_finance_bill`, repair payment edit/delete behavior, and budget-overlap enforcement. The observed schema is missing the three columns that 00015 adds (expense payer, expense allocation input, bill allocation input) and participant `allocation_input`; migration 00014 may already define the participant field in its own branch, but the live schema does not have it.

Repository documentation (`supabase/README.md`, “Finance feature proposals”) says 00010–00015 are proposals and have not been applied to the managed project. The read-only live catalog contradicts a literal “none applied” interpretation because the Finance tables exist; it is consistent with the tables being present at an earlier schema level without all 00014/00015 additions. The exact migration history table was not inspected, so the applied migration sequence cannot be asserted from repository docs alone.

The manual extension [financeDatabase.types.ts](../src/features/finance/financeDatabase.types.ts:18) expects `FinanceExpenseRow.paid_by_user_id` and `FinanceUtilityBillParticipantRow.allocation_input`, neither present in the observed schema. It also declares `Relationships: []`, which provides no generated relationship metadata; this does not affect these list queries because none embeds relations. The expense and bill allocation type shapes do not yet declare the `allocation_input` column that 00015 adds, so those types are also behind that proposal in the opposite direction.

`00015` is **not needed just to make this list query parse**: a minimal backward-compatible query can select only baseline participant fields, or make the `allocation_input` selection fallback handle both `PGRST204` and `42703`. But 00015 (or a separately reviewed schema-compatible migration) **is required** for the app's full current contract: expense payer persistence, allocation-input persistence, and the creation/edit/payment RPCs supplied by that migration. Updating only the list query would remove this one loader failure while leaving those feature paths incomplete or failing when invoked.

## Root cause and certainty

**Verified facts:**

1. The API Gateway logged a 400 GET selecting `allocation_input` from `finance_utility_bill_participants`.
2. The matching Postgres log showed the parsed SQL selecting that field and SQLSTATE `42703`.
3. The connected project's read-only `information_schema.columns` results did not include that field.
4. The client fallback is gated only on `PGRST204`, not `42703`.
5. The current page issues all four loader calls in parallel, and a utility-bill participant error prevents the combined view from becoming ready.
6. `finance_expenses.paid_by_user_id` is absent while the current row type and mapper expect it.

**Not established:** the exact installed migration history/order; whether every 400 around that reload belongs to the same browser execution; the current availability/signatures/permissions of all deployed RPCs; and a successful end-to-end retry after changing the query or schema. No migration was applied, and no write or record-level read was performed.

## Minimum safe fix recommendation

For an immediate, read-only deployment compatibility correction, make the bill participant selection tolerate both PostgREST `PGRST204` and Postgres `42703`, falling back to the two verified baseline columns, and keep optional occupancy/allocation metadata handling explicit. This preserves household filtering and existing RLS. Do not relax policies or remove `household_id` filtering.

Before relying on expense payer or saved allocation inputs, reconcile the dev database with a reviewed migration and validate it locally. The broader contract repair is not only the participant column: at minimum, `finance_expenses.paid_by_user_id`, `finance_expense_allocations.allocation_input`, `finance_utility_bill_allocations.allocation_input`, and the relevant RPCs from 00015 need a reviewed, tested rollout. Apply no migration to production based solely on this diagnosis.

## Development-only validation plan

1. Use a separate Supabase development project or local Supabase/PostgreSQL database; verify its project ref/connection before any schema work.
2. Run the read-only catalog inspection below first. Confirm table columns, constraints/foreign keys, RLS enablement/policies, function signatures and migration history. Never run it against production when a dev project is available.
3. Apply reviewed migrations only to that development database in the intended sequence; inspect the resulting schema and verify the recorded checksums/history.
4. With a development-only authenticated household and no production data, exercise the exact participant query; then list expenses, expense allocations, bills, bill allocations, payments, and budgets. Confirm all results remain household-filtered and RLS-protected.
5. Exercise the loader against both a baseline schema without optional `allocation_input` and a fully migrated development schema. Verify that the baseline fallback works on `42703` and that full-schema rows preserve occupancy/allocation metadata.
6. Validate 00015 RPC signatures and transaction behavior only in development; run the repo's lint, typecheck, tests and build. PostgreSQL/Docker validation has not been performed as of this diagnosis.

### Read-only SQL inspection script

This script reads metadata only. Run in the **development project's** Supabase SQL Editor. It does not read finance records or alter the schema.

```sql
-- Finance table columns
select table_name, ordinal_position, column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema = 'public'
  and table_name in (
    'finance_utility_bill_participants', 'finance_utility_bill_allocations',
    'finance_utility_bills', 'finance_expenses', 'finance_expense_participants',
    'finance_expense_allocations', 'finance_payments', 'finance_budgets'
  )
order by table_name, ordinal_position;

-- Constraints and FK relationships
select t.relname as table_name, c.conname, c.contype,
       pg_get_constraintdef(c.oid) as definition
from pg_constraint c
join pg_class t on t.oid = c.conrelid
join pg_namespace n on n.oid = t.relnamespace
where n.nspname = 'public' and t.relname like 'finance_%'
order by t.relname, c.conname;

-- RLS state and policies
select t.relname as table_name, t.relrowsecurity as rls_enabled,
       t.relforcerowsecurity as rls_forced
from pg_class t join pg_namespace n on n.oid = t.relnamespace
where n.nspname = 'public' and t.relname like 'finance_%'
order by t.relname;
select schemaname, tablename, policyname, roles, cmd, qual, with_check
from pg_policies
where schemaname = 'public' and tablename like 'finance_%'
order by tablename, policyname;

-- Finance RPC names and signatures (definitions are intentionally not selected)
select n.nspname as schema_name, p.proname as function_name,
       pg_get_function_identity_arguments(p.oid) as arguments,
       pg_get_function_result(p.oid) as result
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname like '%finance%'
order by p.proname, arguments;

-- Applied migration ledger, if this Supabase installation exposes it
select version, name
from supabase_migrations.schema_migrations
order by version;
```

The final query may be unavailable in some Supabase SQL Editor roles/instances. If so, omit only that ledger query and verify migration history through the project's migration tooling; do not infer deployment from files present in the repository.
