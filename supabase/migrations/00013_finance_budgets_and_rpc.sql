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


-- ------------------------------------------------ atomic expense/bill operations
-- These SECURITY DEFINER RPCs keep parent records and their participants /
-- allocations in one transaction. Direct client writes to these tables are
-- revoked below so deferred reconciliation cannot be bypassed.

create or replace function public.create_finance_expense(
  p_household_id uuid,
  p_paid_by_user_id uuid,
  p_title text,
  p_description text,
  p_total_sen integer,
  p_category text,
  p_expense_date date,
  p_due_date date,
  p_allocations jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_expense_id uuid;
  v_allocation_count integer;
  v_allocated_total bigint;
begin
  perform 1 from public.households where id = p_household_id for update;
  if not found or not public.is_finance_household_member(p_household_id) then
    raise exception 'FINANCE_NOT_AUTHORISED: caller is not a household member'
      using errcode = '42501';
  end if;

  if p_paid_by_user_id is distinct from auth.uid() then
    raise exception 'FINANCE_NOT_AUTHORISED: expense payer must be the authenticated caller'
      using errcode = '42501';
  end if;

  if p_total_sen is null or p_total_sen < 0
    or jsonb_typeof(coalesce(p_allocations, '[]'::jsonb)) <> 'array' then
    raise exception 'FINANCE_INVALID_INPUT: invalid expense amount or allocations'
      using errcode = '22023';
  end if;

  select count(*), coalesce(sum((item->>'allocatedSen')::bigint), 0)
    into v_allocation_count, v_allocated_total
    from jsonb_array_elements(coalesce(p_allocations, '[]'::jsonb)) item;

  if v_allocated_total <> p_total_sen
    or (v_allocation_count = 0 and p_total_sen <> 0) then
    raise exception 'FINANCE_ALLOCATION_MISMATCH: allocation total must equal expense total'
      using errcode = 'P0003';
  end if;

  if exists (
    select 1 from jsonb_array_elements(coalesce(p_allocations, '[]'::jsonb)) item
    group by item->>'userId' having count(*) > 1
  ) or exists (
    select 1 from jsonb_array_elements(coalesce(p_allocations, '[]'::jsonb)) item
    where not exists (
      select 1 from public.household_members hm
      where hm.household_id = p_household_id
        and hm.user_id = (item->>'userId')::uuid
    )
  ) then
    raise exception 'FINANCE_INVALID_PARTICIPANT: allocations must reference unique household members'
      using errcode = '42501';
  end if;

  insert into public.finance_expenses (
    household_id, created_by, paid_by_user_id, title, description, total_sen, category,
    expense_date, due_date
  ) values (
    p_household_id, auth.uid(), p_paid_by_user_id, p_title, p_description, p_total_sen, p_category,
    p_expense_date, p_due_date
  ) returning id into v_expense_id;

  insert into public.finance_expense_allocations (
    expense_id, household_id, user_id, allocated_sen, allocation_method
  )
  select
    v_expense_id, p_household_id, (item->>'userId')::uuid,
    (item->>'allocatedSen')::integer, item->>'method'
  from jsonb_array_elements(coalesce(p_allocations, '[]'::jsonb)) item;

  return v_expense_id;
end;
$$;

create or replace function public.create_finance_utility_bill(
  p_household_id uuid,
  p_utility_type text,
  p_description text,
  p_total_sen integer,
  p_period_start date,
  p_period_end date,
  p_issue_date date,
  p_due_date date,
  p_paid_by_user_id uuid,
  p_participants jsonb,
  p_allocations jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bill_id uuid;
  v_participant_count integer;
  v_allocation_count integer;
  v_allocated_total bigint;
begin
  perform 1 from public.households where id = p_household_id for update;
  if not found or not public.is_finance_household_member(p_household_id) then
    raise exception 'FINANCE_NOT_AUTHORISED: caller is not a household member'
      using errcode = '42501';
  end if;

  if p_paid_by_user_id is distinct from auth.uid() then
    raise exception 'FINANCE_NOT_AUTHORISED: bill payer must be the authenticated caller'
      using errcode = '42501';
  end if;

  if p_total_sen is null or p_total_sen < 0
    or jsonb_typeof(coalesce(p_participants, '[]'::jsonb)) <> 'array'
    or jsonb_typeof(coalesce(p_allocations, '[]'::jsonb)) <> 'array' then
    raise exception 'FINANCE_INVALID_INPUT: invalid bill amount, participants or allocations'
      using errcode = '22023';
  end if;

  select count(*) into v_participant_count
    from jsonb_array_elements(coalesce(p_participants, '[]'::jsonb));
  select count(*), coalesce(sum((item->>'allocatedSen')::bigint), 0)
    into v_allocation_count, v_allocated_total
    from jsonb_array_elements(coalesce(p_allocations, '[]'::jsonb)) item;

  if v_participant_count = 0
    or not exists (
      select 1 from jsonb_array_elements(coalesce(p_participants, '[]'::jsonb)) item
      where (item->>'userId')::uuid = p_paid_by_user_id
    ) then
    raise exception 'FINANCE_INVALID_PARTICIPANT: bill payer must be a participant'
      using errcode = '22023';
  end if;

  if v_allocated_total <> p_total_sen
    or (v_allocation_count = 0 and p_total_sen <> 0) then
    raise exception 'FINANCE_BILL_ALLOCATION_MISMATCH: allocation total must equal bill total'
      using errcode = 'P0003';
  end if;

  if exists (
    select 1 from jsonb_array_elements(coalesce(p_participants, '[]'::jsonb)) item
    group by item->>'userId' having count(*) > 1
  ) or exists (
    select 1 from jsonb_array_elements(coalesce(p_participants, '[]'::jsonb)) item
    where not exists (
      select 1 from public.household_members hm
      where hm.household_id = p_household_id
        and hm.user_id = (item->>'userId')::uuid
    )
  ) or exists (
    select 1 from jsonb_array_elements(coalesce(p_allocations, '[]'::jsonb)) item
    group by item->>'userId' having count(*) > 1
  ) or exists (
    select 1 from jsonb_array_elements(coalesce(p_allocations, '[]'::jsonb)) item
    where not exists (
      select 1 from public.household_members hm
      where hm.household_id = p_household_id
        and hm.user_id = (item->>'userId')::uuid
    )
  ) then
    raise exception 'FINANCE_INVALID_PARTICIPANT: bill rows must reference unique household members'
      using errcode = '42501';
  end if;

  insert into public.finance_utility_bills (
    household_id, created_by, utility_type, description, total_sen,
    period_start, period_end, issue_date, due_date, paid_by_user_id, status
  ) values (
    p_household_id, auth.uid(), p_utility_type, p_description, p_total_sen,
    p_period_start, p_period_end, p_issue_date, p_due_date, p_paid_by_user_id, 'pending'
  ) returning id into v_bill_id;

  insert into public.finance_utility_bill_participants (
    bill_id, household_id, user_id, occupancy_days
  )
  select
    v_bill_id, p_household_id, (item->>'userId')::uuid,
    nullif(item->>'occupancyDays', '')::integer
  from jsonb_array_elements(coalesce(p_participants, '[]'::jsonb)) item;

  insert into public.finance_utility_bill_allocations (
    bill_id, household_id, user_id, allocated_sen, allocation_method
  )
  select
    v_bill_id, p_household_id, (item->>'userId')::uuid,
    (item->>'allocatedSen')::integer, item->>'method'
  from jsonb_array_elements(coalesce(p_allocations, '[]'::jsonb)) item;

  return v_bill_id;
end;
$$;

create or replace function public.update_finance_expense(
  p_expense_id uuid,
  p_household_id uuid,
  p_patch jsonb,
  p_allocations jsonb default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_total_sen integer;
  v_new_total_sen integer;
  v_paid_sen bigint;
  v_allocation_count integer;
  v_allocated_total bigint;
begin
  perform 1 from public.households where id = p_household_id for update;
  if not found or not public.is_finance_household_member(p_household_id) then
    raise exception 'FINANCE_NOT_AUTHORISED: caller is not a household member'
      using errcode = '42501';
  end if;

  select total_sen into v_total_sen
    from public.finance_expenses
    where id = p_expense_id and household_id = p_household_id
    for update;
  if not found then
    raise exception 'FINANCE_OBLIGATION_NOT_FOUND: no such expense'
      using errcode = 'P0002';
  end if;

  if jsonb_typeof(coalesce(p_patch, '{}'::jsonb)) <> 'object' then
    raise exception 'FINANCE_INVALID_INPUT: expense patch must be an object'
      using errcode = '22023';
  end if;

  v_new_total_sen := case when p_patch ? 'total_sen'
    then (p_patch->>'total_sen')::integer else v_total_sen end;
  if v_new_total_sen is null or v_new_total_sen < 0 then
    raise exception 'FINANCE_INVALID_AMOUNT: expense total must be non-negative'
      using errcode = '22023';
  end if;

  if p_allocations is null and v_new_total_sen <> v_total_sen then
    raise exception 'FINANCE_ALLOCATION_MISMATCH: supply replacement allocations when changing the total'
      using errcode = 'P0003';
  end if;

  select coalesce(sum(amount_sen), 0) into v_paid_sen
    from public.finance_payments
    where household_id = p_household_id and expense_id = p_expense_id;
  if v_paid_sen > v_new_total_sen then
    raise exception 'FINANCE_EXCEEDS_REMAINING: new expense total is below payments already recorded'
      using errcode = 'P0003';
  end if;

  if p_allocations is not null then
    if jsonb_typeof(p_allocations) <> 'array' then
      raise exception 'FINANCE_INVALID_INPUT: allocations must be an array'
        using errcode = '22023';
    end if;
    select count(*), coalesce(sum((item->>'allocatedSen')::bigint), 0)
      into v_allocation_count, v_allocated_total
      from jsonb_array_elements(p_allocations) item;
    if v_allocated_total <> v_new_total_sen
      or (v_allocation_count = 0 and v_new_total_sen <> 0) then
      raise exception 'FINANCE_ALLOCATION_MISMATCH: allocation total must equal expense total'
        using errcode = 'P0003';
    end if;
    if exists (
      select 1 from jsonb_array_elements(p_allocations) item
      group by item->>'userId' having count(*) > 1
    ) or exists (
      select 1 from jsonb_array_elements(p_allocations) item
      where not exists (
        select 1 from public.household_members hm
        where hm.household_id = p_household_id
          and hm.user_id = (item->>'userId')::uuid
      )
    ) then
      raise exception 'FINANCE_INVALID_PARTICIPANT: allocations must reference unique household members'
        using errcode = '42501';
    end if;
  end if;

  update public.finance_expenses set
    title = case when p_patch ? 'title' then p_patch->>'title' else title end,
    description = case when p_patch ? 'description' then p_patch->>'description' else description end,
    category = case when p_patch ? 'category' then p_patch->>'category' else category end,
    expense_date = case when p_patch ? 'expense_date' then (p_patch->>'expense_date')::date else expense_date end,
    due_date = case when p_patch ? 'due_date' then (p_patch->>'due_date')::date else due_date end,
    total_sen = v_new_total_sen,
    updated_at = now()
  where id = p_expense_id and household_id = p_household_id;

  if p_allocations is not null then
    delete from public.finance_expense_allocations
      where expense_id = p_expense_id and household_id = p_household_id;
    insert into public.finance_expense_allocations (
      expense_id, household_id, user_id, allocated_sen, allocation_method
    )
    select p_expense_id, p_household_id, (item->>'userId')::uuid,
      (item->>'allocatedSen')::integer, item->>'method'
    from jsonb_array_elements(p_allocations) item;
  end if;

  return p_expense_id;
end;
$$;

create or replace function public.update_finance_utility_bill(
  p_bill_id uuid,
  p_household_id uuid,
  p_patch jsonb,
  p_allocations jsonb default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_total_sen integer;
  v_new_total_sen integer;
  v_paid_sen bigint;
  v_allocation_count integer;
  v_allocated_total bigint;
begin
  perform 1 from public.households where id = p_household_id for update;
  if not found or not public.is_finance_household_member(p_household_id) then
    raise exception 'FINANCE_NOT_AUTHORISED: caller is not a household member'
      using errcode = '42501';
  end if;

  select total_sen into v_total_sen
    from public.finance_utility_bills
    where id = p_bill_id and household_id = p_household_id
    for update;
  if not found then
    raise exception 'FINANCE_OBLIGATION_NOT_FOUND: no such utility bill'
      using errcode = 'P0002';
  end if;

  if jsonb_typeof(coalesce(p_patch, '{}'::jsonb)) <> 'object' then
    raise exception 'FINANCE_INVALID_INPUT: bill patch must be an object'
      using errcode = '22023';
  end if;

  v_new_total_sen := case when p_patch ? 'total_sen'
    then (p_patch->>'total_sen')::integer else v_total_sen end;
  if v_new_total_sen is null or v_new_total_sen < 0 then
    raise exception 'FINANCE_INVALID_AMOUNT: bill total must be non-negative'
      using errcode = '22023';
  end if;

  if p_allocations is null and v_new_total_sen <> v_total_sen then
    raise exception 'FINANCE_BILL_ALLOCATION_MISMATCH: supply replacement allocations when changing the total'
      using errcode = 'P0003';
  end if;

  select coalesce(sum(amount_sen), 0) into v_paid_sen
    from public.finance_payments
    where household_id = p_household_id and bill_id = p_bill_id;
  if v_paid_sen > v_new_total_sen then
    raise exception 'FINANCE_EXCEEDS_REMAINING: new bill total is below payments already recorded'
      using errcode = 'P0003';
  end if;

  if p_allocations is not null then
    if jsonb_typeof(p_allocations) <> 'array' then
      raise exception 'FINANCE_INVALID_INPUT: allocations must be an array'
        using errcode = '22023';
    end if;
    select count(*), coalesce(sum((item->>'allocatedSen')::bigint), 0)
      into v_allocation_count, v_allocated_total
      from jsonb_array_elements(p_allocations) item;
    if v_allocated_total <> v_new_total_sen
      or (v_allocation_count = 0 and v_new_total_sen <> 0) then
      raise exception 'FINANCE_BILL_ALLOCATION_MISMATCH: allocation total must equal bill total'
        using errcode = 'P0003';
    end if;
    if exists (
      select 1 from jsonb_array_elements(p_allocations) item
      group by item->>'userId' having count(*) > 1
    ) or exists (
      select 1 from jsonb_array_elements(p_allocations) item
      where not exists (
        select 1 from public.household_members hm
        where hm.household_id = p_household_id
          and hm.user_id = (item->>'userId')::uuid
      )
    ) then
      raise exception 'FINANCE_INVALID_PARTICIPANT: allocations must reference unique household members'
        using errcode = '42501';
    end if;
  end if;

  update public.finance_utility_bills set
    description = case when p_patch ? 'description' then p_patch->>'description' else description end,
    total_sen = v_new_total_sen,
    due_date = case when p_patch ? 'due_date' then (p_patch->>'due_date')::date else due_date end,
    period_start = case when p_patch ? 'period_start' then (p_patch->>'period_start')::date else period_start end,
    period_end = case when p_patch ? 'period_end' then (p_patch->>'period_end')::date else period_end end,
    status = case
      when v_paid_sen >= v_new_total_sen then 'settled'
      when v_paid_sen > 0 then 'partially_settled'
      else 'pending'
    end,
    updated_at = now()
  where id = p_bill_id and household_id = p_household_id;

  if p_allocations is not null then
    delete from public.finance_utility_bill_allocations
      where bill_id = p_bill_id and household_id = p_household_id;
    insert into public.finance_utility_bill_allocations (
      bill_id, household_id, user_id, allocated_sen, allocation_method
    )
    select p_bill_id, p_household_id, (item->>'userId')::uuid,
      (item->>'allocatedSen')::integer, item->>'method'
    from jsonb_array_elements(p_allocations) item;
  end if;

  return p_bill_id;
end;
$$;

revoke all on function public.create_finance_expense(uuid, uuid, text, text, integer, text, date, date, jsonb) from public, anon;
grant execute on function public.create_finance_expense(uuid, uuid, text, text, integer, text, date, date, jsonb) to authenticated;
revoke all on function public.create_finance_utility_bill(uuid, text, text, integer, date, date, date, date, uuid, jsonb, jsonb) from public, anon;
grant execute on function public.create_finance_utility_bill(uuid, text, text, integer, date, date, date, date, uuid, jsonb, jsonb) to authenticated;
revoke all on function public.update_finance_expense(uuid, uuid, jsonb, jsonb) from public, anon;
grant execute on function public.update_finance_expense(uuid, uuid, jsonb, jsonb) to authenticated;
revoke all on function public.update_finance_utility_bill(uuid, uuid, jsonb, jsonb) from public, anon;
grant execute on function public.update_finance_utility_bill(uuid, uuid, jsonb, jsonb) to authenticated;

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


-- Feature rows are written through the transaction-safe RPCs. Clients may
-- read them and delete parent obligations; child allocations/participants
-- are read-only to prevent cross-household or unreconciled direct writes.
revoke insert, update on table public.finance_expenses, public.finance_utility_bills from public, anon, authenticated;
grant select, delete on table public.finance_expenses, public.finance_utility_bills to authenticated;
revoke insert, update, delete on table public.finance_expense_allocations,
  public.finance_utility_bill_participants, public.finance_utility_bill_allocations
  from public, anon, authenticated;
grant select on table public.finance_expense_allocations,
  public.finance_utility_bill_participants, public.finance_utility_bill_allocations
  to authenticated;

-- Client reads are allowed; all payment writes must go through the atomic RPCs.
revoke insert, update, delete on table public.finance_payments from public, anon, authenticated;
grant select on table public.finance_payments to authenticated;
