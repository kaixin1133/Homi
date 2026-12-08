-- Homi migration 00014: transactional expense/bill edit RPCs (PROPOSAL — NOT DEPLOYED).
--
-- WHY: updateExpense/updateUtilityBill (src/features/finance/services/updateService.ts)
-- replaced allocations with DELETE + INSERT across separate PostgREST statements.
-- Each statement commits independently, but the allocation-reconciliation
-- constraint triggers (00010/00011) are DEFERRED to each statement's commit.
-- Deleting the last allocation row for an obligation whose total was already
-- raised therefore aborts the whole edit with FINANCE_ALLOCATION_MISMATCH and
-- leaves the row half-updated (total changed, allocations stale).
--
-- FIX: perform total + allocation replacement inside ONE transaction so the
-- deferred triggers evaluate the final consistent state at COMMIT.
-- SECURITY DEFINER + membership check preserve the same authorisation RLS
-- provides; no policy is weakened.

-- 00014's expense-edit RPC references the payer field. Add it before defining
-- that function so a clean sequential migration run is valid. Existing payer
-- identity is unknown; do not infer it from created_by.
alter table public.finance_expenses add column if not exists paid_by_user_id uuid references public.profiles(id);

alter table public.finance_utility_bill_participants add column allocation_input jsonb not null default '{}'::jsonb;

-- Transactional expense edit: updates the total and replaces allocations.
create or replace function public.update_finance_expense_allocations(
  p_expense_id uuid,
  p_household_id uuid,
  p_total_sen integer,
  p_allocations jsonb,  -- [{user_id, allocated_sen, allocation_method}]
  p_fields jsonb default '{}'::jsonb  -- optional {title, category, expense_date, due_date}
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_method text;
  v_total integer;
begin
  -- Authorisation: caller must be a household member (mirrors RLS).
  if not public.is_finance_household_member(p_household_id) then
    raise exception 'FINANCE_NOT_AUTHORISED' using errcode = '42501';
  end if;
  -- The expense must exist in exactly this household.
  if not exists (
    select 1 from public.finance_expenses
    where id = p_expense_id and household_id = p_household_id
  ) then
    raise exception 'FINANCE_NOT_AUTHORISED' using errcode = '42501';
  end if;

  -- NULL total means "fields-only edit": keep the stored total so the final
  -- reconciliation trigger still compares against a defined number.
  v_total := coalesce(p_total_sen, (select total_sen from public.finance_expenses where id = p_expense_id));

  -- Optional field updates.
  if p_fields ? 'title' then
    update public.finance_expenses set title = p_fields->>'title', updated_at = now()
    where id = p_expense_id and household_id = p_household_id;
  end if;
  if p_fields ? 'description' then
    update public.finance_expenses set description = p_fields->>'description', updated_at = now()
    where id = p_expense_id and household_id = p_household_id;
  end if;
  if p_fields ? 'category' then
    update public.finance_expenses set category = p_fields->>'category', updated_at = now()
    where id = p_expense_id and household_id = p_household_id;
  end if;
  if p_fields ? 'expense_date' then
    update public.finance_expenses set expense_date = (p_fields->>'expense_date')::date, updated_at = now()
    where id = p_expense_id and household_id = p_household_id;
  end if;
  if p_fields ? 'due_date' then
    update public.finance_expenses
    set due_date = nullif(p_fields->>'due_date', '')::date, updated_at = now()
    where id = p_expense_id and household_id = p_household_id;
  end if;
  if p_fields ? 'paid_by_user_id' then
    if not exists (select 1 from public.household_members where household_id = p_household_id and user_id = (p_fields->>'paid_by_user_id')::uuid) then
      raise exception 'FINANCE_PAYER_NOT_MEMBER' using errcode = '42501';
    end if;
    update public.finance_expenses set paid_by_user_id = (p_fields->>'paid_by_user_id')::uuid, updated_at = now()
    where id = p_expense_id and household_id = p_household_id;
  end if;

  -- Replace allocations and total in ONE transaction. The deferred
  -- reconciliation trigger validates the final state at commit.
  -- A NULL total with an EMPTY allocation list is a pure fields-only edit:
  -- allocation rows are left untouched (deleting them would break
  -- reconciliation). A non-null total or a non-empty list always means
  -- "replace the allocation set".
  if p_total_sen is not null or jsonb_array_length(p_allocations) > 0 then
    delete from public.finance_expense_allocations
    where expense_id = p_expense_id and household_id = p_household_id;

    if jsonb_array_length(p_allocations) > 0 then
      insert into public.finance_expense_allocations
        (expense_id, household_id, user_id, allocated_sen, allocation_method)
      select
        p_expense_id,
        p_household_id,
        (a->>'user_id')::uuid,
        (a->>'allocated_sen')::integer,
        coalesce(a->>'allocation_method', 'equal')
      from jsonb_array_elements(p_allocations) as a;
    end if;

    update public.finance_expenses
    set total_sen = v_total, updated_at = now()
    where id = p_expense_id and household_id = p_household_id;
  end if;
end;
$$;

-- Transactional utility-bill edit: same pattern for bills.
create or replace function public.update_finance_bill_allocations(
  p_bill_id uuid,
  p_household_id uuid,
  p_total_sen integer,
  p_allocations jsonb,
  p_fields jsonb default '{}'::jsonb  -- optional {description, due_date, period_start, period_end}
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_total integer;
begin
  if not public.is_finance_household_member(p_household_id) then
    raise exception 'FINANCE_NOT_AUTHORISED' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.finance_utility_bills
    where id = p_bill_id and household_id = p_household_id
  ) then
    raise exception 'FINANCE_NOT_AUTHORISED' using errcode = '42501';
  end if;

  -- NULL total means "fields-only edit": keep the stored total.
  v_total := coalesce(p_total_sen, (select total_sen from public.finance_utility_bills where id = p_bill_id));

  if p_fields ? 'description' then
    update public.finance_utility_bills set description = p_fields->>'description', updated_at = now()
    where id = p_bill_id and household_id = p_household_id;
  end if;
  if p_fields ? 'due_date' then
    update public.finance_utility_bills
    set due_date = nullif(p_fields->>'due_date', '')::date, updated_at = now()
    where id = p_bill_id and household_id = p_household_id;
  end if;
  if p_fields ? 'period_start' then
    update public.finance_utility_bills set period_start = (p_fields->>'period_start')::date, updated_at = now()
    where id = p_bill_id and household_id = p_household_id;
  end if;
  if p_fields ? 'period_end' then
    update public.finance_utility_bills set period_end = (p_fields->>'period_end')::date, updated_at = now()
    where id = p_bill_id and household_id = p_household_id;
  end if;
  if p_fields ? 'participants' then
    if jsonb_typeof(p_fields->'participants') <> 'array' then raise exception 'FINANCE_INVALID_PARTICIPANTS' using errcode='22023'; end if;
    if exists (
      select 1 from jsonb_array_elements(p_fields->'participants') p
      where not exists (select 1 from public.household_members m where m.household_id=p_household_id and m.user_id=(p->>'userId')::uuid)
    ) then raise exception 'FINANCE_PARTICIPANT_NOT_MEMBER' using errcode='42501'; end if;
    delete from public.finance_utility_bill_participants where bill_id=p_bill_id and household_id=p_household_id;
    insert into public.finance_utility_bill_participants (bill_id,household_id,user_id,occupancy_days,allocation_input)
      select p_bill_id,p_household_id,(p->>'userId')::uuid,nullif(p->>'occupancyDays','')::integer,p-'userId'-'occupancyDays'
      from jsonb_array_elements(p_fields->'participants') p;
  end if;

  -- Same fields-only guard as the expense RPC.
  if p_total_sen is not null or jsonb_array_length(p_allocations) > 0 then
    delete from public.finance_utility_bill_allocations
    where bill_id = p_bill_id and household_id = p_household_id;

    if jsonb_array_length(p_allocations) > 0 then
      insert into public.finance_utility_bill_allocations
        (bill_id, household_id, user_id, allocated_sen, allocation_method)
      select
        p_bill_id,
        p_household_id,
        (a->>'user_id')::uuid,
        (a->>'allocated_sen')::integer,
        coalesce(a->>'allocation_method', 'equal')
      from jsonb_array_elements(p_allocations) as a;
    end if;

    update public.finance_utility_bills
    set total_sen = v_total, updated_at = now()
    where id = p_bill_id and household_id = p_household_id;
  end if;
end;
$$;

revoke all on function public.update_finance_expense_allocations(uuid, uuid, integer, jsonb, jsonb) from public, anon;
revoke all on function public.update_finance_bill_allocations(uuid, uuid, integer, jsonb, jsonb) from public, anon;
grant execute on function public.update_finance_expense_allocations(uuid, uuid, integer, jsonb, jsonb) to authenticated;
grant execute on function public.update_finance_bill_allocations(uuid, uuid, integer, jsonb, jsonb) to authenticated;
