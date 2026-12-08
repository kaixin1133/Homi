-- Finance repair proposal. Not deployed; see supabase/README.md.
-- Preserve creator identity separately; historical payer is unknown and must
-- remain NULL until a user verifies it.
alter table public.finance_expenses add column if not exists paid_by_user_id uuid references public.profiles(id);

-- Persist original split inputs in addition to exact sen results.
alter table public.finance_utility_bill_allocations add column allocation_input jsonb not null default '{}'::jsonb;
alter table public.finance_expense_allocations add column allocation_input jsonb not null default '{}'::jsonb;
alter table public.finance_utility_bill_participants add column if not exists allocation_input jsonb not null default '{}'::jsonb;

-- Serialize category period edits/creates before checking overlap.
create or replace function public.finance_reject_overlapping_budget()
returns trigger language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.household_id::text||':'||new.category,0));
  if exists(select 1 from public.finance_budgets b where b.household_id=new.household_id and b.category=new.category
    and b.id is distinct from new.id and daterange(b.period_start,b.period_end,'[]') && daterange(new.period_start,new.period_end,'[]')) then
    raise exception 'FINANCE_BUDGET_PERIOD_OVERLAP' using errcode='23P01';
  end if;
  return new;
end $$;
drop trigger if exists finance_budget_no_overlap on public.finance_budgets;
create trigger finance_budget_no_overlap before insert or update on public.finance_budgets
for each row execute function public.finance_reject_overlapping_budget();
revoke all on function public.finance_reject_overlapping_budget() from public,anon;

create or replace function public.create_finance_expense(p_data jsonb,p_allocations jsonb)
returns uuid language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_id uuid; v_household uuid := (p_data->>'household_id')::uuid; v_total integer := (p_data->>'total_sen')::integer;
begin
  if not public.is_finance_household_member(v_household) then raise exception 'FINANCE_NOT_AUTHORISED' using errcode='42501'; end if;
  if (p_data->>'created_by')::uuid is distinct from auth.uid() then raise exception 'FINANCE_CREATOR_NOT_AUTHORISED' using errcode='42501'; end if;
  if jsonb_typeof(p_allocations)<>'array' or jsonb_array_length(p_allocations)=0 or
     (select coalesce(sum((a->>'allocated_sen')::bigint),0) from jsonb_array_elements(p_allocations) a)<>v_total then
    raise exception 'FINANCE_ALLOCATION_MISMATCH' using errcode='P0003'; end if;
  if not exists(select 1 from public.household_members where household_id=v_household and user_id=(p_data->>'paid_by_user_id')::uuid) then raise exception 'FINANCE_PAYER_NOT_MEMBER' using errcode='42501'; end if;
  if exists(select 1 from jsonb_array_elements(p_allocations) a where not exists(select 1 from public.household_members where household_id=v_household and user_id=(a->>'user_id')::uuid)) then raise exception 'FINANCE_PARTICIPANT_NOT_MEMBER' using errcode='42501'; end if;
  insert into public.finance_expenses(household_id,created_by,paid_by_user_id,title,description,total_sen,category,expense_date,due_date)
  values(v_household,(p_data->>'created_by')::uuid,(p_data->>'paid_by_user_id')::uuid,p_data->>'title',p_data->>'description',v_total,p_data->>'category',(p_data->>'expense_date')::date,nullif(p_data->>'due_date','')::date) returning id into v_id;
  insert into public.finance_expense_allocations(expense_id,household_id,user_id,allocated_sen,allocation_method)
  select v_id,v_household,(a->>'user_id')::uuid,(a->>'allocated_sen')::integer,coalesce(a->>'allocation_method','equal') from jsonb_array_elements(p_allocations) a;
  return v_id;
end $$;

create or replace function public.create_finance_bill(p_data jsonb,p_participants jsonb,p_allocations jsonb)
returns uuid language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_id uuid; v_household uuid := (p_data->>'household_id')::uuid; v_total integer := (p_data->>'total_sen')::integer;
begin
  if not public.is_finance_household_member(v_household) then raise exception 'FINANCE_NOT_AUTHORISED' using errcode='42501'; end if;
  if (p_data->>'created_by')::uuid is distinct from auth.uid() then raise exception 'FINANCE_CREATOR_NOT_AUTHORISED' using errcode='42501'; end if;
  if not exists(select 1 from public.household_members where household_id=v_household and user_id=(p_data->>'paid_by_user_id')::uuid) then raise exception 'FINANCE_PAYER_NOT_MEMBER' using errcode='42501'; end if;
  if jsonb_typeof(p_participants)<>'array' or jsonb_array_length(p_participants)=0 or jsonb_typeof(p_allocations)<>'array' or jsonb_array_length(p_allocations)=0 or
    (select coalesce(sum((a->>'allocated_sen')::bigint),0) from jsonb_array_elements(p_allocations) a)<>v_total then raise exception 'FINANCE_ALLOCATION_MISMATCH' using errcode='P0003'; end if;
  if jsonb_array_length(p_allocations)<>jsonb_array_length(p_participants)
    or exists(select 1 from jsonb_array_elements(p_allocations) a where not exists(select 1 from jsonb_array_elements(p_participants) p where (p->>'userId')::uuid=(a->>'user_id')::uuid))
    or exists(select 1 from jsonb_array_elements(p_participants) p where not exists(select 1 from jsonb_array_elements(p_allocations) a where (p->>'userId')::uuid=(a->>'user_id')::uuid)) then
    raise exception 'FINANCE_PARTICIPANT_ALLOCATION_MISMATCH' using errcode='P0003';
  end if;
  if exists(select 1 from jsonb_array_elements(p_participants) a where not exists(select 1 from public.household_members where household_id=v_household and user_id=(a->>'userId')::uuid)) or exists(select 1 from jsonb_array_elements(p_allocations) a where not exists(select 1 from public.household_members where household_id=v_household and user_id=(a->>'user_id')::uuid)) then raise exception 'FINANCE_PARTICIPANT_NOT_MEMBER' using errcode='42501'; end if;
  insert into public.finance_utility_bills(household_id,created_by,utility_type,description,total_sen,period_start,period_end,issue_date,due_date,paid_by_user_id,status)
  values(v_household,(p_data->>'created_by')::uuid,p_data->>'utility_type',p_data->>'description',v_total,(p_data->>'period_start')::date,(p_data->>'period_end')::date,(p_data->>'issue_date')::date,nullif(p_data->>'due_date','')::date,(p_data->>'paid_by_user_id')::uuid,'pending') returning id into v_id;
  insert into public.finance_utility_bill_participants(bill_id,household_id,user_id,occupancy_days,allocation_input)
  select v_id,v_household,(a->>'userId')::uuid,nullif(a->>'occupancyDays','')::integer,a-'userId'-'occupancyDays' from jsonb_array_elements(p_participants) a;
  insert into public.finance_utility_bill_allocations(bill_id,household_id,user_id,allocated_sen,allocation_method)
  select v_id,v_household,(a->>'user_id')::uuid,(a->>'allocated_sen')::integer,coalesce(a->>'allocation_method','equal') from jsonb_array_elements(p_allocations) a;
  return v_id;
end $$;

-- Remove the semantic uniqueness rule, which incorrectly rejects two real
-- equal-amount payments on the same date. Drop by definition to cover names
-- truncated by PostgreSQL's identifier limit as well as the explicit name.
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.finance_payments'::regclass
      and contype = 'u'
      and pg_get_constraintdef(oid) = 'UNIQUE (household_id, obligation_type, expense_id, bill_id, payer_user_id, amount_sen, payment_date)'
  loop
    execute format('alter table public.finance_payments drop constraint %I', c.conname);
  end loop;
end $$;

create unique index if not exists finance_payments_household_idempotency_key_uidx
  on public.finance_payments (household_id, idempotency_key);

-- Keep cross-household references impossible, while retaining payment history
-- by RESTRICTing obligation deletion rather than cascading financial records.
-- Idempotent: re-running after a partial apply must not fail (42710).
alter table public.finance_payments
  drop constraint if exists finance_payment_expense_household_fk;
alter table public.finance_payments
  add constraint finance_payment_expense_household_fk
  foreign key (expense_id, household_id)
  references public.finance_expenses (id, household_id) on delete restrict;
alter table public.finance_payments
  drop constraint if exists finance_payment_bill_household_fk;
alter table public.finance_payments
  add constraint finance_payment_bill_household_fk
  foreign key (bill_id, household_id)
  references public.finance_utility_bills (id, household_id) on delete restrict;
alter table public.finance_utility_bill_participants
  drop constraint if exists finance_bill_participant_household_fk;
alter table public.finance_utility_bill_participants
  add constraint finance_bill_participant_household_fk
  foreign key (bill_id, household_id)
  references public.finance_utility_bills (id, household_id) on delete cascade;
alter table public.finance_utility_bill_allocations
  drop constraint if exists finance_bill_allocation_household_fk;
alter table public.finance_utility_bill_allocations
  add constraint finance_bill_allocation_household_fk
  foreign key (bill_id, household_id)
  references public.finance_utility_bills (id, household_id) on delete cascade;

-- Membership is checked when financial identities are written. A membership
-- FK is intentionally not used: removing a housemate must not erase or make
-- historical financial records undeletable.
create or replace function public.finance_require_member_for_row()
returns trigger language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_user uuid;
begin
  if tg_table_name = 'finance_expenses' then
    if not exists (select 1 from public.household_members where household_id=new.household_id and user_id=new.created_by) then
      raise exception 'FINANCE_CREATOR_NOT_MEMBER' using errcode='23503';
    end if;
    if new.paid_by_user_id is not null and not exists (select 1 from public.household_members where household_id=new.household_id and user_id=new.paid_by_user_id) then
      raise exception 'FINANCE_PAYER_NOT_MEMBER' using errcode='23503';
    end if;
    return new;
  elsif tg_table_name = 'finance_utility_bills' then
    if not exists (select 1 from public.household_members where household_id=new.household_id and user_id=new.created_by) or
       not exists (select 1 from public.household_members where household_id=new.household_id and user_id=new.paid_by_user_id) then
      raise exception 'FINANCE_BILL_IDENTITY_NOT_MEMBER' using errcode='23503';
    end if;
    return new;
  elsif tg_table_name = 'finance_payments' then
    v_user := new.payer_user_id;
    if not exists (select 1 from public.household_members where household_id=new.household_id and user_id=v_user) or
       (new.recipient_user_id is not null and not exists (select 1 from public.household_members where household_id=new.household_id and user_id=new.recipient_user_id)) then
      raise exception 'FINANCE_PAYMENT_IDENTITY_NOT_MEMBER' using errcode='23503';
    end if;
    return new;
  else
    if not exists (select 1 from public.household_members where household_id=new.household_id and user_id=new.user_id) then
      raise exception 'FINANCE_PARTICIPANT_NOT_MEMBER' using errcode='23503';
    end if;
    return new;
  end if;
end $$;

drop trigger if exists finance_expense_member_guard on public.finance_expenses;
create trigger finance_expense_member_guard before insert or update of household_id, created_by, paid_by_user_id
  on public.finance_expenses for each row execute function public.finance_require_member_for_row();
drop trigger if exists finance_bill_member_guard on public.finance_utility_bills;
create trigger finance_bill_member_guard before insert or update of household_id, created_by, paid_by_user_id
  on public.finance_utility_bills for each row execute function public.finance_require_member_for_row();
drop trigger if exists finance_payment_member_guard on public.finance_payments;
create trigger finance_payment_member_guard before insert or update of household_id, payer_user_id, recipient_user_id
  on public.finance_payments for each row execute function public.finance_require_member_for_row();
drop trigger if exists finance_expense_allocation_member_guard on public.finance_expense_allocations;
create trigger finance_expense_allocation_member_guard before insert or update of household_id, user_id
  on public.finance_expense_allocations for each row execute function public.finance_require_member_for_row();
drop trigger if exists finance_bill_participant_member_guard on public.finance_utility_bill_participants;
create trigger finance_bill_participant_member_guard before insert or update of household_id, user_id
  on public.finance_utility_bill_participants for each row execute function public.finance_require_member_for_row();
drop trigger if exists finance_bill_allocation_member_guard on public.finance_utility_bill_allocations;
create trigger finance_bill_allocation_member_guard before insert or update of household_id, user_id
  on public.finance_utility_bill_allocations for each row execute function public.finance_require_member_for_row();
revoke all on function public.finance_require_member_for_row() from public, anon, authenticated;

-- A payment serializes on its parent obligation. This trigger also protects
-- direct/RLS updates and edit RPCs from lowering an obligation below history.
create or replace function public.finance_guard_paid_obligation_total()
returns trigger language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_paid bigint;
begin
  if new.total_sen < old.total_sen then
    if tg_table_name = 'finance_expenses' then
      select coalesce(sum(amount_sen),0) into v_paid from public.finance_payments where household_id=old.household_id and expense_id=old.id;
    else
      select coalesce(sum(amount_sen),0) into v_paid from public.finance_payments where household_id=old.household_id and bill_id=old.id;
    end if;
    if new.total_sen < v_paid then
      raise exception 'FINANCE_TOTAL_BELOW_RECORDED_PAYMENTS' using errcode='23514';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists finance_expense_paid_total_guard on public.finance_expenses;
create trigger finance_expense_paid_total_guard before update of total_sen on public.finance_expenses
  for each row execute function public.finance_guard_paid_obligation_total();
drop trigger if exists finance_bill_paid_total_guard on public.finance_utility_bills;
create trigger finance_bill_paid_total_guard before update of total_sen on public.finance_utility_bills
  for each row execute function public.finance_guard_paid_obligation_total();
revoke all on function public.finance_guard_paid_obligation_total() from public, anon, authenticated;

-- RLS calls this safe boolean predicate as the authenticated role.
grant execute on function public.is_finance_household_member(uuid) to authenticated;

-- Payment mutations must go through the transactional RPCs below.
drop policy if exists finance_payments_insert on public.finance_payments;
drop policy if exists finance_payments_update on public.finance_payments;
drop policy if exists finance_payments_delete on public.finance_payments;
revoke insert, update, delete on public.finance_payments from anon, authenticated;

-- Replace the legacy RPC with an idempotent form. A retry returns the original
-- payment only when the key and complete request payload match exactly.
drop function if exists public.record_finance_payment(text, uuid, integer, date, uuid, text, text);
drop function if exists public.record_finance_payment(text, uuid, integer, date, uuid, text, text, uuid);
create function public.record_finance_payment(
  p_obligation_type text,
  p_obligation_id uuid,
  p_amount_sen integer,
  p_payment_date date,
  p_payer_user_id uuid,
  p_method text default null,
  p_note text default null,
  p_idempotency_key uuid default gen_random_uuid()
) returns uuid language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_household_id uuid;
  v_total_sen bigint;
  v_paid_sen bigint;
  v_payment_id uuid;
  v_existing public.finance_payments%rowtype;
begin
  if p_amount_sen is null or p_amount_sen <= 0 or p_payment_date is null or p_idempotency_key is null then
    raise exception 'FINANCE_INVALID_PAYMENT' using errcode='22023';
  end if;
  if p_obligation_type='expense' then
    select household_id into v_household_id from public.finance_expenses where id=p_obligation_id;
  elsif p_obligation_type='utility_bill' then
    select household_id into v_household_id from public.finance_utility_bills where id=p_obligation_id;
  else
    raise exception 'FINANCE_INVALID_TYPE' using errcode='22023';
  end if;
  if v_household_id is null then raise exception 'FINANCE_OBLIGATION_NOT_FOUND' using errcode='P0002'; end if;
  if not public.is_finance_household_member(v_household_id) or p_payer_user_id is distinct from auth.uid() then
    raise exception 'FINANCE_NOT_AUTHORISED' using errcode='42501';
  end if;
  -- Core membership changes take this same lock. Recheck membership after waiting.
  perform 1 from public.households where id=v_household_id for update;
  if not found or not public.is_finance_household_member(v_household_id) then
    raise exception 'FINANCE_NOT_AUTHORISED' using errcode='42501';
  end if;
  if p_obligation_type='expense' then
    select total_sen into v_total_sen from public.finance_expenses where id=p_obligation_id and household_id=v_household_id for update;
  else
    select total_sen into v_total_sen from public.finance_utility_bills where id=p_obligation_id and household_id=v_household_id for update;
  end if;
  if not found then raise exception 'FINANCE_OBLIGATION_NOT_FOUND' using errcode='P0002'; end if;

  select * into v_existing from public.finance_payments
    where household_id=v_household_id and idempotency_key::text=p_idempotency_key::text;
  if found then
    if v_existing.obligation_type=p_obligation_type
      and coalesce(v_existing.expense_id,v_existing.bill_id)=p_obligation_id
      and v_existing.payer_user_id=p_payer_user_id
      and v_existing.amount_sen=p_amount_sen
      and v_existing.payment_date=p_payment_date
      and v_existing.method is not distinct from p_method
      and v_existing.note is not distinct from p_note then
      return v_existing.id;
    end if;
    raise exception 'FINANCE_IDEMPOTENCY_KEY_REUSED' using errcode='23505';
  end if;

  if p_obligation_type = 'expense' and not exists (
    select 1 from public.finance_expense_allocations
    where expense_id = p_obligation_id and household_id = v_household_id and user_id = p_payer_user_id
  ) then
    raise exception 'FINANCE_NOT_AUTHORISED: payer is not an expense participant' using errcode='42501';
  elsif p_obligation_type = 'utility_bill' and not exists (
    select 1 from public.finance_utility_bill_participants
    where bill_id = p_obligation_id and household_id = v_household_id and user_id = p_payer_user_id
  ) then
    raise exception 'FINANCE_NOT_AUTHORISED: payer is not a utility-bill participant' using errcode='42501';
  end if;

  select coalesce(sum(amount_sen),0) into v_paid_sen from public.finance_payments
    where household_id=v_household_id and obligation_type=p_obligation_type
      and ((p_obligation_type='expense' and expense_id=p_obligation_id)
        or (p_obligation_type='utility_bill' and bill_id=p_obligation_id));
  if v_paid_sen+p_amount_sen>v_total_sen then
    raise exception 'FINANCE_EXCEEDS_REMAINING' using errcode='P0003';
  end if;
  insert into public.finance_payments(
    household_id,obligation_type,expense_id,bill_id,payer_user_id,amount_sen,payment_date,method,note,idempotency_key
  ) values (
    v_household_id,p_obligation_type,
    case when p_obligation_type='expense' then p_obligation_id end,
    case when p_obligation_type='utility_bill' then p_obligation_id end,
    p_payer_user_id,p_amount_sen,p_payment_date,p_method,p_note,p_idempotency_key
  ) on conflict (household_id,idempotency_key) do nothing returning id into v_payment_id;

  if v_payment_id is null then
    select * into v_existing from public.finance_payments
      where household_id=v_household_id and idempotency_key::text=p_idempotency_key::text;
    if v_existing.obligation_type=p_obligation_type
      and coalesce(v_existing.expense_id,v_existing.bill_id)=p_obligation_id
      and v_existing.payer_user_id=p_payer_user_id
      and v_existing.amount_sen=p_amount_sen
      and v_existing.payment_date=p_payment_date
      and v_existing.method is not distinct from p_method
      and v_existing.note is not distinct from p_note then
      return v_existing.id;
    end if;
    raise exception 'FINANCE_IDEMPOTENCY_KEY_REUSED' using errcode='23505';
  end if;

  if p_obligation_type='utility_bill' then
    select coalesce(sum(amount_sen),0) into v_paid_sen from public.finance_payments where household_id=v_household_id and bill_id=p_obligation_id;
    update public.finance_utility_bills set status=case when v_paid_sen>=v_total_sen then 'settled' when v_paid_sen>0 then 'partially_settled' else 'pending' end,updated_at=now()
      where id=p_obligation_id and household_id=v_household_id;
  end if;
  return v_payment_id;
end $$;
revoke all on function public.record_finance_payment(text,uuid,integer,date,uuid,text,text,uuid) from public,anon;
grant execute on function public.record_finance_payment(text,uuid,integer,date,uuid,text,text,uuid) to authenticated;

create or replace function public.update_finance_payment(
  p_payment_id uuid, p_household_id uuid, p_amount_sen integer,
  p_payment_date date, p_method text, p_note text
) returns void language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_type text; v_obligation uuid; v_total bigint; v_paid bigint; v_locked_payer uuid;
begin
  if p_amount_sen is null or p_amount_sen <= 0 or p_payment_date is null then raise exception 'FINANCE_INVALID_PAYMENT' using errcode='22023'; end if;
  if not public.is_finance_household_member(p_household_id) then raise exception 'FINANCE_NOT_AUTHORISED' using errcode='42501'; end if;
  perform 1 from public.households where id=p_household_id for update;
  if not found or not public.is_finance_household_member(p_household_id) then raise exception 'FINANCE_NOT_AUTHORISED' using errcode='42501'; end if;
  select obligation_type,coalesce(expense_id,bill_id) into v_type,v_obligation
    from public.finance_payments where id=p_payment_id and household_id=p_household_id;
  if v_obligation is null then raise exception 'FINANCE_PAYMENT_NOT_FOUND' using errcode='P0002'; end if;
  -- Lock the obligation before the payment row, as in record and delete.
  if v_type='expense' then select total_sen into v_total from public.finance_expenses where id=v_obligation and household_id=p_household_id for update;
  else select total_sen into v_total from public.finance_utility_bills where id=v_obligation and household_id=p_household_id for update; end if;
  if v_total is null then raise exception 'FINANCE_OBLIGATION_NOT_FOUND' using errcode='P0002'; end if;
  select payer_user_id into v_locked_payer from public.finance_payments where id=p_payment_id and household_id=p_household_id for update;
  if not found then raise exception 'FINANCE_PAYMENT_NOT_FOUND' using errcode='P0002'; end if;
  if v_locked_payer is distinct from auth.uid() then
    raise exception 'FINANCE_NOT_AUTHORISED: only the original payer may change this payment' using errcode='42501';
  end if;
  select coalesce(sum(amount_sen),0) into v_paid from public.finance_payments where household_id=p_household_id and obligation_type=v_type and ((v_type='expense' and expense_id=v_obligation) or (v_type='utility_bill' and bill_id=v_obligation)) and id<>p_payment_id;
  if v_paid+p_amount_sen>v_total then raise exception 'FINANCE_EXCEEDS_REMAINING' using errcode='P0003'; end if;
  update public.finance_payments set amount_sen=p_amount_sen,payment_date=p_payment_date,method=p_method,note=p_note,updated_at=now() where id=p_payment_id and household_id=p_household_id;
  if v_type='utility_bill' then
    select coalesce(sum(amount_sen),0) into v_paid from public.finance_payments where household_id=p_household_id and bill_id=v_obligation;
    update public.finance_utility_bills set status=case when v_paid>=v_total then 'settled' when v_paid>0 then 'partially_settled' else 'pending' end,updated_at=now() where id=v_obligation and household_id=p_household_id;
  end if;
end $$;

create or replace function public.delete_finance_payment(p_payment_id uuid,p_household_id uuid)
returns void language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_type text; v_obligation uuid; v_total bigint; v_paid bigint; v_locked_payer uuid;
begin
  if not public.is_finance_household_member(p_household_id) then raise exception 'FINANCE_NOT_AUTHORISED' using errcode='42501'; end if;
  perform 1 from public.households where id=p_household_id for update;
  if not found or not public.is_finance_household_member(p_household_id) then raise exception 'FINANCE_NOT_AUTHORISED' using errcode='42501'; end if;
  select obligation_type,coalesce(expense_id,bill_id) into v_type,v_obligation from public.finance_payments where id=p_payment_id and household_id=p_household_id;
  if v_obligation is null then raise exception 'FINANCE_PAYMENT_NOT_FOUND' using errcode='P0002'; end if;
  if v_type='utility_bill' then select total_sen into v_total from public.finance_utility_bills where id=v_obligation and household_id=p_household_id for update;
  else select total_sen into v_total from public.finance_expenses where id=v_obligation and household_id=p_household_id for update; end if;
  if v_total is null then raise exception 'FINANCE_OBLIGATION_NOT_FOUND' using errcode='P0002'; end if;
  select payer_user_id into v_locked_payer from public.finance_payments where id=p_payment_id and household_id=p_household_id for update;
  if not found then raise exception 'FINANCE_PAYMENT_NOT_FOUND' using errcode='P0002'; end if;
  if v_locked_payer is distinct from auth.uid() then
    raise exception 'FINANCE_NOT_AUTHORISED: only the original payer may change this payment' using errcode='42501';
  end if;
  delete from public.finance_payments where id=p_payment_id and household_id=p_household_id;
  if v_type='utility_bill' then
    select coalesce(sum(amount_sen),0) into v_paid from public.finance_payments where household_id=p_household_id and bill_id=v_obligation;
    update public.finance_utility_bills set status=case when v_paid>=v_total then 'settled' when v_paid>0 then 'partially_settled' else 'pending' end,updated_at=now() where id=v_obligation and household_id=p_household_id;
  end if;
end $$;
revoke all on function public.update_finance_payment(uuid,uuid,integer,date,text,text) from public,anon;
revoke all on function public.delete_finance_payment(uuid,uuid) from public,anon;
grant execute on function public.update_finance_payment(uuid,uuid,integer,date,text,text) to authenticated;
grant execute on function public.delete_finance_payment(uuid,uuid) to authenticated;
revoke all on function public.create_finance_expense(jsonb,jsonb) from public,anon;
revoke all on function public.create_finance_bill(jsonb,jsonb,jsonb) from public,anon;
grant execute on function public.create_finance_expense(jsonb,jsonb) to authenticated;
grant execute on function public.create_finance_bill(jsonb,jsonb,jsonb) to authenticated;
