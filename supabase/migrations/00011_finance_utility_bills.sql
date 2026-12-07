-- Homi migration 00011: Finance utility bills (PROPOSAL — NOT DEPLOYED).
-- Separate obligation type from expenses — never merged with finance_expenses.

create table public.finance_utility_bills (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id),
  created_by uuid not null references public.profiles (id),
  utility_type text not null check (utility_type in ('electricity', 'water', 'internet', 'other')),
  description text not null check (char_length(btrim(description)) between 1 and 120),
  total_sen integer not null check (total_sen >= 0),
  period_start date not null,
  period_end date not null check (period_end >= period_start),
  issue_date date not null,
  due_date date check (due_date is null or due_date >= issue_date),
  paid_by_user_id uuid not null references public.profiles (id),
  status text not null default 'pending' check (status in ('pending', 'partially_settled', 'settled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, household_id)
);

comment on table public.finance_utility_bills is
  'Finance utility-bill obligations. Status is derived from payments by the application layer and maintained transactionally (PROPOSED, not deployed).';

create index finance_utility_bills_household_idx on public.finance_utility_bills (household_id, issue_date desc);
create index finance_utility_bills_payer_idx on public.finance_utility_bills (paid_by_user_id);

-- Bill participants (who shares the cost).
create table public.finance_utility_bill_participants (
  bill_id uuid not null references public.finance_utility_bills (id) on delete cascade,
  household_id uuid not null references public.households (id),
  user_id uuid not null references public.profiles (id),
  occupancy_days integer check (occupancy_days is null or occupancy_days > 0),
  primary key (bill_id, user_id)
);

create index finance_utility_bill_participants_household_idx on public.finance_utility_bill_participants (household_id);

-- Bill allocations, reconciling exactly with the bill total.
create table public.finance_utility_bill_allocations (
  id uuid primary key default gen_random_uuid(),
  bill_id uuid not null references public.finance_utility_bills (id) on delete cascade,
  household_id uuid not null references public.households (id),
  user_id uuid not null references public.profiles (id),
  allocated_sen integer not null check (allocated_sen >= 0),
  allocation_method text not null check (allocation_method in (
    'equal', 'custom', 'percentage', 'weighted', 'occupancy', 'hybrid')),
  created_at timestamptz not null default now(),
  unique (bill_id, user_id)
);

create index finance_utility_bill_allocations_bill_idx on public.finance_utility_bill_allocations (bill_id);

create or replace function public.finance_check_bill_allocation_reconciliation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  bill_total integer;
  allocated_total bigint;
begin
  select total_sen into bill_total
    from public.finance_utility_bills where id = coalesce(new.bill_id, old.bill_id);
  select coalesce(sum(allocated_sen), 0) into allocated_total
    from public.finance_utility_bill_allocations
    where bill_id = coalesce(new.bill_id, old.bill_id);
  if allocated_total <> bill_total then
    raise exception 'FINANCE_BILL_ALLOCATION_MISMATCH: allocations total % sen but bill is % sen',
      allocated_total, bill_total
      using errcode = 'P0003';
  end if;
  return null;
end;
$$;

create constraint trigger finance_bill_allocation_reconciliation_trigger
  after insert or update or delete on public.finance_utility_bill_allocations
  deferrable initially deferred
  for each row execute function public.finance_check_bill_allocation_reconciliation();

-- SECURITY DEFINER hardening (Core 00005 convention): trigger functions are
-- internal, never client APIs.
revoke all on function public.finance_check_bill_allocation_reconciliation() from public, anon;

-- Fail closed between individually applied migrations. Policies arrive in 00013.
alter table public.finance_utility_bills enable row level security;
revoke all on table public.finance_utility_bills from public, anon;
alter table public.finance_utility_bill_participants enable row level security;
revoke all on table public.finance_utility_bill_participants from public, anon;
alter table public.finance_utility_bill_allocations enable row level security;
revoke all on table public.finance_utility_bill_allocations from public, anon;
