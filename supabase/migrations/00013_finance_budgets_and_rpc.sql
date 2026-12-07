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
set search_path = ''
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

-- Payment rows are immutable to direct client DML. Authenticated users read
-- them and use SECURITY DEFINER RPCs for recording/deleting so settlement
-- status and ownership checks remain transactionally consistent.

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
set search_path = ''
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

  -- Read the household id first, then serialize Finance mutations for this
  -- household before rechecking membership and locking the obligation row.
  if p_obligation_type = 'expense' then
    select household_id into v_household_id
      from public.finance_expenses where id = p_obligation_id;
  elsif p_obligation_type = 'utility_bill' then
    select household_id into v_household_id
      from public.finance_utility_bills where id = p_obligation_id;
  else
    raise exception 'FINANCE_INVALID_TYPE: unknown obligation type %', p_obligation_type
      using errcode = '22023';
  end if;

  if v_household_id is null then
    raise exception 'FINANCE_OBLIGATION_NOT_FOUND: no such obligation'
      using errcode = 'P0002';
  end if;

  perform 1 from public.households where id = v_household_id for update;
  if not found then
    raise exception 'FINANCE_OBLIGATION_NOT_FOUND: no such household'
      using errcode = 'P0002';
  end if;

  -- Membership is checked after the household lock to avoid a stale-membership
  -- race with the Core membership-management RPCs.
  if not public.is_finance_household_member(v_household_id) then
    raise exception 'FINANCE_NOT_AUTHORISED: caller is not a member of this household'
      using errcode = '42501';
  end if;

  if p_payer_user_id is distinct from auth.uid() then
    raise exception 'FINANCE_NOT_AUTHORISED: payer must be the authenticated caller'
      using errcode = '42501';
  end if;

  -- Lock the obligation before summing payments. Concurrent payments against
  -- the same obligation now serialize and cannot both spend the same balance.
  if p_obligation_type = 'expense' then
    select total_sen into v_total_sen
      from public.finance_expenses
      where id = p_obligation_id and household_id = v_household_id
      for update;
    if not found then
      raise exception 'FINANCE_OBLIGATION_NOT_FOUND: no such expense'
        using errcode = 'P0002';
    end if;
    if not exists (
      select 1 from public.finance_expense_allocations
      where expense_id = p_obligation_id and household_id = v_household_id
        and user_id = auth.uid()
    ) then
      raise exception 'FINANCE_NOT_AUTHORISED: payer is not an expense participant'
        using errcode = '42501';
    end if;
  else
    select total_sen into v_total_sen
      from public.finance_utility_bills
      where id = p_obligation_id and household_id = v_household_id
      for update;
    if not found then
      raise exception 'FINANCE_OBLIGATION_NOT_FOUND: no such utility bill'
        using errcode = 'P0002';
    end if;
    if not exists (
      select 1 from public.finance_utility_bill_participants
      where bill_id = p_obligation_id and household_id = v_household_id
        and user_id = auth.uid()
    ) then
      raise exception 'FINANCE_NOT_AUTHORISED: payer is not a utility-bill participant'
        using errcode = '42501';
    end if;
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

-- Delete a payment and recompute a utility bill's persisted settlement status
-- in one transaction. Only the authenticated original payer may delete it.
create or replace function public.delete_finance_payment(
  p_payment_id uuid,
  p_household_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_household_id uuid;
  v_obligation_type text;
  v_obligation_id uuid;
  v_payer_user_id uuid;
  v_total_sen integer;
  v_paid_sen bigint;
begin
  select household_id into v_household_id
    from public.finance_payments
    where id = p_payment_id;

  if v_household_id is null or v_household_id is distinct from p_household_id then
    raise exception 'FINANCE_PAYMENT_NOT_FOUND: no such payment'
      using errcode = 'P0002';
  end if;

  perform 1 from public.households where id = v_household_id for update;
  if not found then
    raise exception 'FINANCE_PAYMENT_NOT_FOUND: no such household'
      using errcode = 'P0002';
  end if;

  if not public.is_finance_household_member(v_household_id) then
    raise exception 'FINANCE_NOT_AUTHORISED: caller is not a household member'
      using errcode = '42501';
  end if;

  select obligation_type, coalesce(expense_id, bill_id), payer_user_id
    into v_obligation_type, v_obligation_id, v_payer_user_id
    from public.finance_payments
    where id = p_payment_id and household_id = v_household_id
    for update;

  if not found then
    raise exception 'FINANCE_PAYMENT_NOT_FOUND: no such payment'
      using errcode = 'P0002';
  end if;

  if v_payer_user_id is distinct from auth.uid() then
    raise exception 'FINANCE_NOT_AUTHORISED: only the original payer may delete this payment'
      using errcode = '42501';
  end if;

  delete from public.finance_payments
    where id = p_payment_id and household_id = v_household_id;

  if v_obligation_type = 'utility_bill' then
    select total_sen into v_total_sen
      from public.finance_utility_bills
      where id = v_obligation_id and household_id = v_household_id
      for update;

    if found then
      select coalesce(sum(amount_sen), 0) into v_paid_sen
        from public.finance_payments
        where household_id = v_household_id and bill_id = v_obligation_id;

      update public.finance_utility_bills
        set status = case
              when v_paid_sen >= v_total_sen then 'settled'
              when v_paid_sen > 0 then 'partially_settled'
              else 'pending'
            end,
            updated_at = now()
        where id = v_obligation_id and household_id = v_household_id;
    end if;
  end if;
end;
$$;

revoke all on function public.delete_finance_payment(uuid, uuid) from public, anon;
grant execute on function public.delete_finance_payment(uuid, uuid) to authenticated;

-- SECURITY DEFINER function hardening (Core 00005 convention).
revoke all on function public.is_finance_household_member(uuid) from public, anon;
grant execute on function public.is_finance_household_member(uuid) to authenticated;

-- Client reads are allowed; all payment writes must go through the atomic RPCs.
revoke insert, update, delete on table public.finance_payments from public, anon, authenticated;
grant select on table public.finance_payments to authenticated;
