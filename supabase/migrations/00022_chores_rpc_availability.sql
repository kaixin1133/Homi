-- Homi migration 00022: Chores availability / Student Lifestyle Mode RPCs
-- (Developer 03). Depends on 00020 (chore_availability) and 00021
-- (chores_lock_household, chores_clean_text).
--
-- State machine:
--   submit:   -> pending                         (the member, for themselves)
--   decide:   pending -> approved | rejected     (owner/admin)
--   withdraw: pending | approved -> withdrawn    (the requesting member)
--   revoke:   approved -> revoked                (owner/admin)
-- Lock order: household (+ membership re-check) -> availability row.
-- Approval never reassigns existing open occurrences; it affects later
-- assignments (server-side exclusion check in 00021).

-- ---------------------------------------------------------------------------
-- submit_availability
-- ---------------------------------------------------------------------------
-- Mode NULL = legacy time away (excluded). 'other' requires a reason; for the
-- named modes the reason is an optional note (max 120 characters).
create function public.submit_availability(
  p_household_id uuid,
  p_start_date date,
  p_end_date date,
  p_mode text,
  p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_reason text := public.chores_clean_text(p_reason);
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'AUTHENTICATION_REQUIRED' using errcode = '28000';
  end if;
  if p_household_id is null then
    raise exception 'INVALID_HOUSEHOLD' using errcode = '22023';
  end if;
  if p_start_date is null or p_end_date is null or p_end_date < p_start_date then
    raise exception 'INVALID_AVAILABILITY_DATES' using errcode = '22023';
  end if;
  if p_mode is not null
     and p_mode not in ('exam', 'assignment', 'semester-break', 'away', 'other') then
    raise exception 'INVALID_LIFESTYLE_MODE' using errcode = '22023';
  end if;
  if v_reason is not null and char_length(v_reason) > 120 then
    raise exception 'INVALID_AVAILABILITY_REASON' using errcode = '22023';
  end if;
  if p_mode = 'other' and v_reason is null then
    raise exception 'AVAILABILITY_REASON_REQUIRED' using errcode = '22023';
  end if;

  perform public.chores_lock_household(p_household_id);

  insert into public.chore_availability
    (household_id, member_id, start_date, end_date, mode, reason)
  values
    (p_household_id, auth.uid(), p_start_date, p_end_date, p_mode, v_reason)
  returning id into v_id;
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- decide_availability (owner/admin; pending only)
-- ---------------------------------------------------------------------------
create function public.decide_availability(p_availability_id uuid, p_approve boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_household uuid;
  v_row public.chore_availability;
begin
  if auth.uid() is null then
    raise exception 'AUTHENTICATION_REQUIRED' using errcode = '28000';
  end if;
  if p_approve is null then
    raise exception 'INVALID_DECISION' using errcode = '22023';
  end if;
  select household_id into v_household from public.chore_availability where id = p_availability_id;
  if v_household is null then
    raise exception 'AVAILABILITY_NOT_FOUND' using errcode = 'P0002';
  end if;
  perform public.chores_lock_household(v_household);
  if not public.is_household_admin(v_household) then
    raise exception 'NOT_AUTHORISED' using errcode = '42501';
  end if;
  select * into v_row from public.chore_availability where id = p_availability_id for update;
  if not found then
    raise exception 'AVAILABILITY_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_row.status <> 'pending' then
    raise exception 'AVAILABILITY_NOT_PENDING' using errcode = '55000';
  end if;

  update public.chore_availability
     set status = case when p_approve then 'approved' else 'rejected' end,
         decided_by = auth.uid(),
         decided_at = now()
   where id = v_row.id;
end $$;

-- ---------------------------------------------------------------------------
-- withdraw_availability (the requesting member; pending or approved)
-- ---------------------------------------------------------------------------
-- Idempotent when already withdrawn. decided_by/decided_at keep the original
-- admin decision (if any).
create function public.withdraw_availability(p_availability_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_household uuid;
  v_row public.chore_availability;
begin
  if auth.uid() is null then
    raise exception 'AUTHENTICATION_REQUIRED' using errcode = '28000';
  end if;
  select household_id into v_household from public.chore_availability where id = p_availability_id;
  if v_household is null then
    raise exception 'AVAILABILITY_NOT_FOUND' using errcode = 'P0002';
  end if;
  perform public.chores_lock_household(v_household);
  select * into v_row from public.chore_availability where id = p_availability_id for update;
  if not found then
    raise exception 'AVAILABILITY_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_row.member_id <> auth.uid() then
    raise exception 'NOT_AUTHORISED' using errcode = '42501';
  end if;
  if v_row.status = 'withdrawn' then
    return;
  end if;
  if v_row.status not in ('pending', 'approved') then
    raise exception 'AVAILABILITY_NOT_ACTIVE' using errcode = '55000';
  end if;

  update public.chore_availability set status = 'withdrawn' where id = v_row.id;
end $$;

-- ---------------------------------------------------------------------------
-- revoke_availability (owner/admin; approved only)
-- ---------------------------------------------------------------------------
-- Idempotent when already revoked.
create function public.revoke_availability(p_availability_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_household uuid;
  v_row public.chore_availability;
begin
  if auth.uid() is null then
    raise exception 'AUTHENTICATION_REQUIRED' using errcode = '28000';
  end if;
  select household_id into v_household from public.chore_availability where id = p_availability_id;
  if v_household is null then
    raise exception 'AVAILABILITY_NOT_FOUND' using errcode = 'P0002';
  end if;
  perform public.chores_lock_household(v_household);
  if not public.is_household_admin(v_household) then
    raise exception 'NOT_AUTHORISED' using errcode = '42501';
  end if;
  select * into v_row from public.chore_availability where id = p_availability_id for update;
  if not found then
    raise exception 'AVAILABILITY_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_row.status = 'revoked' then
    return;
  end if;
  if v_row.status <> 'approved' then
    raise exception 'AVAILABILITY_NOT_APPROVED' using errcode = '55000';
  end if;

  update public.chore_availability
     set status = 'revoked', decided_by = auth.uid(), decided_at = now()
   where id = v_row.id;
end $$;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------

revoke all on function public.submit_availability(uuid, date, date, text, text) from public, anon, authenticated;
revoke all on function public.decide_availability(uuid, boolean) from public, anon, authenticated;
revoke all on function public.withdraw_availability(uuid) from public, anon, authenticated;
revoke all on function public.revoke_availability(uuid) from public, anon, authenticated;

grant execute on function
  public.submit_availability(uuid, date, date, text, text),
  public.decide_availability(uuid, boolean),
  public.withdraw_availability(uuid),
  public.revoke_availability(uuid)
to authenticated;
