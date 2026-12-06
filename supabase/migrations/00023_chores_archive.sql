-- Homi migration 00023: Chores soft archive (Developer 03).
-- Depends on 00020 (tables, chores_guard) and 00021 (chores_lock_household,
-- chores_today_myt). Soft archive only; there is no delete RPC.

-- ---------------------------------------------------------------------------
-- archive_chore (owner/admin)
-- ---------------------------------------------------------------------------
-- One-way and idempotent: an already archived chore returns 0. Retires every
-- OPEN occurrence (retired_date = today in MYT) and then archives the chore,
-- in one transaction. Completed history is untouched. Lock order: household
-- (+ membership re-check) -> chore -> open occurrences ordered by due_date.
-- Returns the number of occurrences retired.
create function public.archive_chore(p_chore_id uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_household uuid;
  v_chore public.chores;
  v_retired integer;
begin
  if auth.uid() is null then
    raise exception 'AUTHENTICATION_REQUIRED' using errcode = '28000';
  end if;
  select household_id into v_household from public.chores where id = p_chore_id;
  if v_household is null then
    raise exception 'CHORE_NOT_FOUND' using errcode = 'P0002';
  end if;
  perform public.chores_lock_household(v_household);
  if not public.is_household_admin(v_household) then
    raise exception 'NOT_AUTHORISED' using errcode = '42501';
  end if;
  select * into v_chore from public.chores where id = p_chore_id for update;
  if v_chore.archived_at is not null then
    return 0;
  end if;

  perform 1 from public.chore_assignments
   where chore_id = v_chore.id and completed_date is null and retired_date is null
   order by due_date
   for update;

  -- Retire first: chores_guard makes an archived chore immutable afterwards.
  update public.chore_assignments
     set retired_date = public.chores_today_myt()
   where chore_id = v_chore.id and completed_date is null and retired_date is null;
  get diagnostics v_retired = row_count;

  update public.chores
     set archived_at = now(), archived_by = auth.uid()
   where id = v_chore.id;
  return v_retired;
end $$;

revoke all on function public.archive_chore(uuid) from public, anon, authenticated;
grant execute on function public.archive_chore(uuid) to authenticated;
