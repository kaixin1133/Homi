-- Homi migration 00010: Finance expenses and allocations (PROPOSAL — NOT DEPLOYED).
-- Developer 02 Finance. Requires 00001–00007 applied. Reserved Finance range 00010–00019.
--
-- Design notes:
-- - All monetary amounts are integer sen (RM 1.00 = 100 sen). No floating point.
-- - Allocations reconcile exactly with their source expense: a deferred trigger
--   validates sum(allocated_sen) = total_sen at transaction completion.
-- - userId references auth.users (via profiles.id); participant identity uses
--   user_id per SHARED_CONTRACTS.md (payer semantics), membership-scoped data
--   stays household-scoped.
-- - RLS: household scoping via public.is_household_member(household_id) helpers
--   established by Core policies (00003/00005 pattern).

-- ---------------------------------------------------------------- expenses
create table public.finance_expenses (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id),
  created_by uuid not null references public.profiles (id),
  paid_by_user_id uuid not null references public.profiles (id),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  description text check (description is null or char_length(description) <= 500),
  total_sen integer not null check (total_sen >= 0 and total_sen <= 9223372036854775807 / 2),
  currency text not null default 'MYR' check (currency = 'MYR'),
  category text not null check (category in (
    'rent', 'utilities', 'internet', 'groceries', 'household_supplies',
    'cleaning', 'maintenance', 'other')),
  expense_date date not null,
  due_date date check (due_date is null or due_date >= expense_date),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, household_id)
);

comment on table public.finance_expenses is
  'Finance expense obligations. Integer sen amounts; household-scoped (PROPOSED, not deployed).';

create index finance_expenses_household_idx on public.finance_expenses (household_id, expense_date desc);
create index finance_expenses_created_by_idx on public.finance_expenses (created_by);
create index finance_expenses_paid_by_idx on public.finance_expenses (paid_by_user_id);

-- ------------------------------------------------------- expense allocations
create table public.finance_expense_allocations (
  id uuid primary key default gen_random_uuid(),
  expense_id uuid not null references public.finance_expenses (id) on delete cascade,
  household_id uuid not null references public.households (id),
  user_id uuid not null references public.profiles (id),
  allocated_sen integer not null check (allocated_sen >= 0),
  allocation_method text not null check (allocation_method in (
    'equal', 'custom', 'percentage', 'weighted', 'occupancy', 'hybrid')),
  created_at timestamptz not null default now(),
  unique (expense_id, user_id)
);

comment on table public.finance_expense_allocations is
  'Per-member allocation shares for an expense. Exact reconciliation enforced by trigger (PROPOSED).';

create index finance_expense_allocations_expense_idx on public.finance_expense_allocations (expense_id);
create index finance_expense_allocations_household_idx on public.finance_expense_allocations (household_id);

-- Exact reconciliation: allocation sum must equal the expense total.
create or replace function public.finance_check_allocation_reconciliation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  expense_total integer;
  allocated_total bigint;
begin
  select total_sen into expense_total
    from public.finance_expenses where id = coalesce(new.expense_id, old.expense_id);
  select coalesce(sum(allocated_sen), 0) into allocated_total
    from public.finance_expense_allocations
    where expense_id = coalesce(new.expense_id, old.expense_id);
  if allocated_total <> expense_total then
    raise exception 'FINANCE_ALLOCATION_MISMATCH: allocations total % sen but expense is % sen',
      allocated_total, expense_total
      using errcode = 'P0003';
  end if;
  return null;
end;
$$;

create constraint trigger finance_allocation_reconciliation_trigger
  after insert or update or delete on public.finance_expense_allocations
  deferrable initially deferred
  for each row execute function public.finance_check_allocation_reconciliation();

-- Allocation members must be participants we can verify household-wise: the
-- allocation's household must match its expense's household.
alter table public.finance_expense_allocations
  add constraint finance_allocation_household_matches
  foreign key (expense_id, household_id)
  references public.finance_expenses (id, household_id)
  on delete cascade;

-- SECURITY DEFINER hardening (Core 00005 convention): trigger functions are
-- internal, never client APIs.
revoke all on function public.finance_check_allocation_reconciliation() from public, anon;

-- Fail closed between individually applied migrations. Policies arrive in 00013.
alter table public.finance_expenses enable row level security;
revoke all on table public.finance_expenses from public, anon;
alter table public.finance_expense_allocations enable row level security;
revoke all on table public.finance_expense_allocations from public, anon;
