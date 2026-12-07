-- Homi migration 00013: Finance budgets + settlement status RPC (PROPOSAL — NOT DEPLOYED).

create table public.finance_budgets (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id),
  category text not null check (
    category in (
      'rent', 'utilities', 'internet', 'groceries', 'household_supplies',
      'cleaning', 'maintenance', 'other'
    )
    or category ~ '^utility:(electricity|water|internet|other)$'
  ),
  planned_sen integer not null check (planned_sen >= 0),
  period_start date not null,
  period_end date not null check (period_end >= period_start),
  note text check (note is null or char_length(note) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- One budget per category per non-overlapping period (application validates
  -- overlap; DB enforces the exact (category, period) duplicate case).
  unique (household_id, category, period_start, period_end)
);

comment on table public.finance_budgets is
  'Household category budgets per period. Actual spending derives from finance_expenses/finance_utility_bills (PROPOSED, not deployed).';

create index finance_budgets_household_idx on public.finance_budgets (household_id, period_start desc);

-- ------------------------------------------------------------------ RLS
-- Helper (mirrors the Core policy pattern): membership check via
-- household_members. SECURITY DEFINER with pinned search path, following
-- the deployed Core conventions.

create or replace function public.is_finance_household_member(target_household_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.household_members hm
    where hm.household_id = target_household_id
      and hm.user_id = auth.uid()
  )
$$;

alter table public.finance_expenses enable row level security;
alter table public.finance_expense_allocations enable row level security;
alter table public.finance_utility_bills enable row level security;
alter table public.finance_utility_bill_participants enable row level security;
alter table public.finance_utility_bill_allocations enable row level security;
alter table public.finance_payments enable row level security;
alter table public.finance_budgets enable row level security;

-- Household members can read; only members can insert; updates/deletes are
-- member-scoped (creator- or member-wide per shared contract: household data
-- is shared, so any member may maintain records; RLS enforces membership).

create policy finance_expenses_select on public.finance_expenses
  for select to authenticated
  using (public.is_finance_household_member(household_id));

create policy finance_expenses_insert on public.finance_expenses
  for insert to authenticated
  with check (
    public.is_finance_household_member(household_id)
    and created_by = auth.uid()
  );

create policy finance_expenses_update on public.finance_expenses
  for update to authenticated
  using (public.is_finance_household_member(household_id))
  with check (public.is_finance_household_member(household_id));

create policy finance_expenses_delete on public.finance_expenses
  for delete to authenticated
  using (public.is_finance_household_member(household_id));

create policy finance_expense_allocations_select on public.finance_expense_allocations
  for select to authenticated
  using (public.is_finance_household_member(household_id));

create policy finance_expense_allocations_write on public.finance_expense_allocations
  for all to authenticated
  using (public.is_finance_household_member(household_id))
  with check (public.is_finance_household_member(household_id));

create policy finance_bills_select on public.finance_utility_bills
  for select to authenticated
  using (public.is_finance_household_member(household_id));

create policy finance_bills_insert on public.finance_utility_bills
  for insert to authenticated
  with check (
    public.is_finance_household_member(household_id)
    and created_by = auth.uid()
    and paid_by_user_id = auth.uid()
  );

create policy finance_bills_update on public.finance_utility_bills
  for update to authenticated
  using (public.is_finance_household_member(household_id))
  with check (public.is_finance_household_member(household_id));

create policy finance_bills_delete on public.finance_utility_bills
  for delete to authenticated
  using (public.is_finance_household_member(household_id));

create policy finance_bill_participants_all on public.finance_utility_bill_participants
  for all to authenticated
  using (public.is_finance_household_member(household_id))
  with check (public.is_finance_household_member(household_id));

create policy finance_bill_allocations_select on public.finance_utility_bill_allocations
  for select to authenticated
  using (public.is_finance_household_member(household_id));

create policy finance_bill_allocations_write on public.finance_utility_bill_allocations
  for all to authenticated
  using (public.is_finance_household_member(household_id))
  with check (public.is_finance_household_member(household_id));

create policy finance_payments_select on public.finance_payments
  for select to authenticated
  using (public.is_finance_household_member(household_id));

create policy finance_payments_insert on public.finance_payments
  for insert to authenticated
  with check (
    public.is_finance_household_member(household_id)
    and payer_user_id = auth.uid()
  );

create policy finance_payments_update on public.finance_payments
  for update to authenticated
  using (public.is_finance_household_member(household_id))
  with check (public.is_finance_household_member(household_id));

create policy finance_payments_delete on public.finance_payments
  for delete to authenticated
  using (public.is_finance_household_member(household_id));

create policy finance_budgets_select on public.finance_budgets
  for select to authenticated
  using (public.is_finance_household_member(household_id));

create policy finance_budgets_insert on public.finance_budgets
  for insert to authenticated
  with check (public.is_finance_household_member(household_id));

create policy finance_budgets_update on public.finance_budgets
  for update to authenticated
  using (public.is_finance_household_member(household_id))
  with check (public.is_finance_household_member(household_id));

create policy finance_budgets_delete on public.finance_budgets
  for delete to authenticated
  using (public.is_finance_household_member(household_id));

-- ------------------------------------------------------- atomic payment RPC
-- Records a payment and updates the obligation status in ONE transaction,
-- rejecting overpayments and duplicates atomically. The caller's household
-- membership is validated inside the RPC (never trusts client household ids).

create or replace function public.record_finance_payment(
  p_obligation_type text,
  p_obligation_id uuid,
  p_amount_sen integer,
  p_payment_date date,
  p_payer_user_id uuid,
  p_method text default null,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_household_id uuid;
  v_total_sen integer;
  v_paid_sen bigint;
  v_payment_id uuid;
begin
  if p_amount_sen is null or p_amount_sen <= 0 then
    raise exception 'FINANCE_INVALID_AMOUNT: payment must be a positive integer of sen, got %', p_amount_sen
      using errcode = '22023';
  end if;

  -- Resolve the obligation and its household.
  if p_obligation_type = 'expense' then
    select household_id, total_sen into v_household_id, v_total_sen
      from public.finance_expenses where id = p_obligation_id for update;
  elsif p_obligation_type = 'utility_bill' then
    select household_id, total_sen into v_household_id, v_total_sen
      from public.finance_utility_bills where id = p_obligation_id for update;
  else
    raise exception 'FINANCE_INVALID_TYPE: unknown obligation type %', p_obligation_type
      using errcode = '22023';
  end if;

  if v_household_id is null then
    raise exception 'FINANCE_OBLIGATION_NOT_FOUND: no such obligation'
      using errcode = 'P0002';
  end if;

  -- Authoritative membership check inside the RPC.
  if not public.is_finance_household_member(v_household_id) then
    raise exception 'FINANCE_NOT_AUTHORISED: caller is not a member of this household'
      using errcode = '42501';
  end if;

  -- Ensure payment is recorded under the authenticated user's identity.
  if p_payer_user_id is distinct from auth.uid() then
    raise exception 'FINANCE_NOT_AUTHORISED: payer must be the authenticated user'
      using errcode = '42501';
  end if;

  -- Overpayment guard against current recorded payments.
  select coalesce(sum(amount_sen), 0) into v_paid_sen
    from public.finance_payments
    where household_id = v_household_id
      and obligation_type = p_obligation_type
      and ((p_obligation_type = 'expense' and expense_id = p_obligation_id)
        or (p_obligation_type = 'utility_bill' and bill_id = p_obligation_id));

  if v_paid_sen + p_amount_sen > v_total_sen then
    raise exception 'FINANCE_EXCEEDS_REMAINING: payment % sen exceeds remaining % sen of % sen',
      p_amount_sen, v_total_sen - v_paid_sen, v_total_sen
      using errcode = 'P0003';
  end if;

  -- Insert (the unique constraint rejects exact duplicates atomically).
  insert into public.finance_payments (
    household_id, obligation_type, expense_id, bill_id,
    payer_user_id, amount_sen, payment_date, method, note
  ) values (
    v_household_id, p_obligation_type,
    case when p_obligation_type = 'expense' then p_obligation_id end,
    case when p_obligation_type = 'utility_bill' then p_obligation_id end,
    p_payer_user_id, p_amount_sen, p_payment_date, p_method, p_note
  )
  returning id into v_payment_id;

  -- Keep the bill status column in sync (expenses derive status dynamically;
  -- bills persist it for history).
  if p_obligation_type = 'utility_bill' then
    select coalesce(sum(amount_sen), 0) into v_paid_sen
      from public.finance_payments
      where household_id = v_household_id and bill_id = p_obligation_id;
    update public.finance_utility_bills
      set status = case
            when v_paid_sen >= total_sen then 'settled'
            when v_paid_sen > 0 then 'partially_settled'
            else 'pending'
          end,
          updated_at = now()
      where id = p_obligation_id;
  end if;

  return v_payment_id;
end;
$$;

revoke all on function public.record_finance_payment(text, uuid, integer, date, uuid, text, text) from public, anon;
grant execute on function public.record_finance_payment(text, uuid, integer, date, uuid, text, text) to authenticated;

-- SECURITY DEFINER function hardening (Core 00005 convention): functions
-- declared SECURITY DEFINER must not be executable by anon/PUBLIC; RLS
-- helpers are internal predicates, never client APIs.
revoke all on function public.is_finance_household_member(uuid) from public, anon;
