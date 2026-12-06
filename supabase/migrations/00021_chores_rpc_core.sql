-- Homi migration 00021: Chores helpers and core RPCs (Developer 03).
--
-- Depends on 00020 (tables) and Core 00003 helpers is_household_member(uuid)
-- / is_household_admin(uuid). Every RPC: security definer, empty search path,
-- identity from auth.uid() only, household-first lock + membership re-check
-- (chores_lock_household), then the lock order documented in 00020.
--
-- Error codes (same families as Core):
--   28000 not authenticated          42501 not authorised
--   22023 invalid input / assignee unavailable / not an occurrence
--   23503 assignee not a household member
--   P0001 stale write                P0002 not found
--   P0003 already completed          P0004 archived / retired / wrong state

-- ---------------------------------------------------------------------------
-- Internal helpers (no client EXECUTE)
-- ---------------------------------------------------------------------------

-- Household-first lock (same statement as Core 00007) and membership
-- re-check AFTER the lock. Under READ COMMITTED each statement takes a new
-- snapshot, so a removal that committed while this call waited for the lock
-- is visible here and the caller is refused.
create function public.chores_lock_household(p_household uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.households where id = p_household for update;
  if not found then
    raise exception 'HOUSEHOLD_NOT_FOUND' using errcode = 'P0002';
  end if;
  if not public.is_household_member(p_household) then
    raise exception 'NOT_AUTHORISED' using errcode = '42501';
  end if;
end $$;

-- Server-side recurrence check mirroring src/utils/chores/recurrence.ts:
-- every occurrence is anchored to the start date; weekly = multiples of 7
-- days; monthly = same day-of-month clamped to the month length (PostgreSQL
-- date + interval 'n months' clamps the same way).
create function public.chores_occurs_on(p_start date, p_pattern text, p_date date)
returns boolean language sql immutable set search_path = '' as $$
  select case
    when p_start is null or p_date is null or p_date < p_start then false
    when p_pattern = 'one-time' then p_date = p_start
    when p_pattern = 'daily' then true
    when p_pattern = 'weekly' then (p_date - p_start) % 7 = 0
    when p_pattern = 'monthly' then
      (p_start + make_interval(months =>
         (extract(year from p_date)::integer * 12 + extract(month from p_date)::integer)
       - (extract(year from p_start)::integer * 12 + extract(month from p_start)::integer)
      ))::date = p_date
    else false
  end
$$;

-- True when an APPROVED excluded-effect period covers the date (D2):
-- NULL (legacy), semester-break, away, other. exam/assignment are reduced
-- load only and never block assignment.
create function public.chores_member_excluded_on(p_household uuid, p_member uuid, p_date date)
returns boolean language sql stable set search_path = '' as $$
  select exists (
    select 1 from public.chore_availability a
     where a.household_id = p_household
       and a.member_id = p_member
       and a.status = 'approved'
       and p_date between a.start_date and a.end_date
       and (a.mode is null or a.mode in ('semester-break', 'away', 'other'))
  )
$$;

-- Today's calendar date in Asia/Kuala_Lumpur, independent of the session
-- TimeZone setting. now() is fixed for the transaction.
create function public.chores_today_myt()
returns date language sql stable set search_path = '' as $$
  select (now() at time zone 'Asia/Kuala_Lumpur')::date
$$;

-- Trims leading/trailing whitespace (including tabs/newlines) and maps empty
-- text to null.
create function public.chores_clean_text(p_value text)
returns text language sql immutable set search_path = '' as $$
  select nullif(regexp_replace(p_value, '^\s+|\s+$', '', 'g'), '')
$$;

-- Field rules shared by create_chore and update_chore (mirrors
-- src/utils/chores/form.ts and operations.ts getChoreDraftError).
create function public.chores_assert_chore_fields(
  p_title text, p_description text, p_workload_points integer,
  p_start_date date, p_recurrence_pattern text)
returns void language plpgsql immutable set search_path = '' as $$
begin
  if p_title is null or char_length(p_title) > 80 then
    raise exception 'INVALID_CHORE_TITLE' using errcode = '22023';
  end if;
  if p_description is not null and char_length(p_description) > 500 then
    raise exception 'INVALID_CHORE_DESCRIPTION' using errcode = '22023';
  end if;
  if p_workload_points is null or p_workload_points < 0 then
    raise exception 'INVALID_WORKLOAD_POINTS' using errcode = '22023';
  end if;
  if p_start_date is null then
    raise exception 'INVALID_CHORE_DATE' using errcode = '22023';
  end if;
  if p_recurrence_pattern is null
     or p_recurrence_pattern not in ('one-time', 'daily', 'weekly', 'monthly') then
    raise exception 'INVALID_RECURRENCE' using errcode = '22023';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- create_chore
-- ---------------------------------------------------------------------------
-- Any member. Inserts the chore and, when an assignee is given, its first
-- occurrence (due on the start date) in one transaction. The assignee must be
-- a current member and not excluded on the start date.
create function public.create_chore(
  p_household_id uuid,
  p_title text,
  p_description text,
  p_workload_points integer,
  p_start_date date,
  p_recurrence_pattern text,
  p_assignee_id uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_title text := public.chores_clean_text(p_title);
  v_description text := public.chores_clean_text(p_description);
  v_chore_id uuid;
begin
  if auth.uid() is null then
    raise exception 'AUTHENTICATION_REQUIRED' using errcode = '28000';
  end if;
  if p_household_id is null then
    raise exception 'INVALID_HOUSEHOLD' using errcode = '22023';
  end if;
  perform public.chores_assert_chore_fields(
    v_title, v_description, p_workload_points, p_start_date, p_recurrence_pattern);

  perform public.chores_lock_household(p_household_id);

  if p_assignee_id is not null then
    if not exists (select 1 from public.household_members
                    where household_id = p_household_id and user_id = p_assignee_id) then
      raise exception 'ASSIGNEE_NOT_A_MEMBER' using errcode = '23503';
    end if;
    if public.chores_member_excluded_on(p_household_id, p_assignee_id, p_start_date) then
      raise exception 'ASSIGNEE_UNAVAILABLE' using errcode = '22023';
    end if;
  end if;

  insert into public.chores
    (household_id, title, description, workload_points, start_date, recurrence_pattern, created_by)
  values
    (p_household_id, v_title, v_description, p_workload_points, p_start_date, p_recurrence_pattern, auth.uid())
  returning id into v_chore_id;

  if p_assignee_id is not null then
    insert into public.chore_assignments
      (household_id, chore_id, due_date, assignee_id, workload_points, source, created_by)
    values
      (p_household_id, v_chore_id, p_start_date, p_assignee_id, p_workload_points, 'manual', auth.uid());
  end if;

  return v_chore_id;
end $$;

-- ---------------------------------------------------------------------------
-- update_chore
-- ---------------------------------------------------------------------------
-- Any member edits the definition. Stale edits are refused (expected
-- updated_at). Open occurrences take the new points and assignee; moving
-- ANOTHER member's open occurrence requires owner/admin; the new assignee
-- must be a current member and not excluded on each affected due date. A
-- one-time chore's open occurrence moves to the new date. Completed and
-- retired occurrences are never touched.
create function public.update_chore(
  p_chore_id uuid,
  p_title text,
  p_description text,
  p_workload_points integer,
  p_start_date date,
  p_recurrence_pattern text,
  p_assignee_id uuid,
  p_expected_updated_at timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_title text := public.chores_clean_text(p_title);
  v_description text := public.chores_clean_text(p_description);
  v_household uuid;
  v_chore public.chores;
  v_reschedule boolean;
  v_is_admin boolean;
  v_row public.chore_assignments;
  v_due date;
begin
  if auth.uid() is null then
    raise exception 'AUTHENTICATION_REQUIRED' using errcode = '28000';
  end if;
  if p_expected_updated_at is null then
    raise exception 'EXPECTED_VERSION_REQUIRED' using errcode = '22023';
  end if;
  perform public.chores_assert_chore_fields(
    v_title, v_description, p_workload_points, p_start_date, p_recurrence_pattern);

  select household_id into v_household from public.chores where id = p_chore_id;
  if v_household is null then
    raise exception 'CHORE_NOT_FOUND' using errcode = 'P0002';
  end if;
  perform public.chores_lock_household(v_household);
  select * into v_chore from public.chores where id = p_chore_id for update;

  if v_chore.archived_at is not null then
    raise exception 'CHORE_ARCHIVED' using errcode = 'P0004';
  end if;
  if v_chore.updated_at <> p_expected_updated_at then
    raise exception 'STALE_CHORE' using errcode = 'P0001';
  end if;
  if p_assignee_id is not null and not exists (
       select 1 from public.household_members
        where household_id = v_household and user_id = p_assignee_id) then
    raise exception 'ASSIGNEE_NOT_A_MEMBER' using errcode = '23503';
  end if;

  v_reschedule := v_chore.recurrence_pattern = 'one-time' and p_recurrence_pattern = 'one-time';
  v_is_admin := public.is_household_admin(v_household);

  for v_row in
    select * from public.chore_assignments
     where chore_id = v_chore.id and completed_date is null and retired_date is null
     order by due_date
     for update
  loop
    v_due := case when v_reschedule then p_start_date else v_row.due_date end;
    if v_row.assignee_id is distinct from p_assignee_id
       and v_row.assignee_id is not null
       and v_row.assignee_id <> auth.uid()
       and not v_is_admin then
      raise exception 'NOT_AUTHORISED_REALLOCATION' using errcode = '42501';
    end if;
    if p_assignee_id is not null
       and (v_row.assignee_id is distinct from p_assignee_id or v_due <> v_row.due_date)
       and public.chores_member_excluded_on(v_household, p_assignee_id, v_due) then
      raise exception 'ASSIGNEE_UNAVAILABLE' using errcode = '22023';
    end if;
  end loop;

  update public.chores
     set title = v_title,
         description = v_description,
         workload_points = p_workload_points,
         start_date = p_start_date,
         recurrence_pattern = p_recurrence_pattern
   where id = v_chore.id;

  update public.chore_assignments
     set assignee_id = p_assignee_id,
         workload_points = p_workload_points,
         due_date = case when v_reschedule then p_start_date else due_date end
   where chore_id = v_chore.id and completed_date is null and retired_date is null;
end $$;

-- ---------------------------------------------------------------------------
-- assign_chore_occurrence (serves assignOccurrence and applyAllocation)
-- ---------------------------------------------------------------------------
-- One permanent record per occurrence: updates the existing open record in
-- place, or creates it on first assignment. Completed/retired occurrences are
-- refused. p_check_expected = true compares the caller's last-seen assignee
-- (p_expected_assignee_id, null = "I saw it unassigned") with the locked row
-- (stale-write protection). Reallocating ANOTHER member's open occurrence
-- requires owner/admin. A date that is not an occurrence of the current
-- recurrence is accepted only when its record already exists (an earlier,
-- validated commitment kept after a recurrence edit, as in the client).
create function public.assign_chore_occurrence(
  p_chore_id uuid,
  p_due_date date,
  p_assignee_id uuid,
  p_source text default 'manual',
  p_check_expected boolean default false,
  p_expected_assignee_id uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_household uuid;
  v_chore public.chores;
  v_row public.chore_assignments;
  v_exists boolean;
  v_current uuid;
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'AUTHENTICATION_REQUIRED' using errcode = '28000';
  end if;
  if p_due_date is null or p_assignee_id is null
     or p_source is null or p_source not in ('manual', 'automatic')
     or p_check_expected is null then
    raise exception 'INVALID_ASSIGNMENT' using errcode = '22023';
  end if;

  select household_id into v_household from public.chores where id = p_chore_id;
  if v_household is null then
    raise exception 'CHORE_NOT_FOUND' using errcode = 'P0002';
  end if;
  perform public.chores_lock_household(v_household);
  select * into v_chore from public.chores where id = p_chore_id for update;
  if v_chore.archived_at is not null then
    raise exception 'CHORE_ARCHIVED' using errcode = 'P0004';
  end if;

  select * into v_row from public.chore_assignments
   where chore_id = v_chore.id and due_date = p_due_date
   for update;
  v_exists := found;

  if v_exists then
    if v_row.completed_date is not null then
      raise exception 'ALREADY_COMPLETED' using errcode = 'P0003';
    end if;
    if v_row.retired_date is not null then
      raise exception 'OCCURRENCE_RETIRED' using errcode = 'P0004';
    end if;
    v_current := v_row.assignee_id;
  else
    v_current := null;
  end if;

  if p_check_expected and v_current is distinct from p_expected_assignee_id then
    raise exception 'STALE_ASSIGNMENT' using errcode = 'P0001';
  end if;
  if not v_exists
     and not public.chores_occurs_on(v_chore.start_date, v_chore.recurrence_pattern, p_due_date) then
    raise exception 'NOT_AN_OCCURRENCE' using errcode = '22023';
  end if;
  if not exists (select 1 from public.household_members
                  where household_id = v_household and user_id = p_assignee_id) then
    raise exception 'ASSIGNEE_NOT_A_MEMBER' using errcode = '23503';
  end if;
  if public.chores_member_excluded_on(v_household, p_assignee_id, p_due_date) then
    raise exception 'ASSIGNEE_UNAVAILABLE' using errcode = '22023';
  end if;
  if v_current is not null and v_current <> p_assignee_id and v_current <> auth.uid()
     and not public.is_household_admin(v_household) then
    raise exception 'NOT_AUTHORISED_REALLOCATION' using errcode = '42501';
  end if;

  if v_exists then
    update public.chore_assignments
       set assignee_id = p_assignee_id,
           workload_points = v_chore.workload_points,
           source = p_source
     where id = v_row.id;
    return v_row.id;
  end if;

  insert into public.chore_assignments
    (household_id, chore_id, due_date, assignee_id, workload_points, source, created_by)
  values
    (v_household, v_chore.id, p_due_date, p_assignee_id, v_chore.workload_points, p_source, auth.uid())
  on conflict (chore_id, due_date) do nothing
  returning id into v_id;
  if v_id is null then
    -- Unreachable while the household lock is held; defensive only.
    raise exception 'STALE_ASSIGNMENT' using errcode = 'P0001';
  end if;
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- complete_chore_assignment
-- ---------------------------------------------------------------------------
-- Assignee only. Exactly-once: a second completion raises P0003 and changes
-- nothing. The completion date is generated server-side in Asia/Kuala_Lumpur;
-- the client sends no date. credited_member_id fixes the attribution.
create function public.complete_chore_assignment(p_assignment_id uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_household uuid;
  v_chore_id uuid;
  v_archived timestamptz;
  v_row public.chore_assignments;
begin
  if auth.uid() is null then
    raise exception 'AUTHENTICATION_REQUIRED' using errcode = '28000';
  end if;
  select household_id, chore_id into v_household, v_chore_id
    from public.chore_assignments where id = p_assignment_id;
  if v_household is null then
    raise exception 'ASSIGNMENT_NOT_FOUND' using errcode = 'P0002';
  end if;
  perform public.chores_lock_household(v_household);
  select archived_at into v_archived from public.chores where id = v_chore_id for share;
  select * into v_row from public.chore_assignments where id = p_assignment_id for update;

  if v_row.completed_date is not null then
    raise exception 'ALREADY_COMPLETED' using errcode = 'P0003';
  end if;
  if v_row.retired_date is not null or v_archived is not null then
    raise exception 'CHORE_ARCHIVED' using errcode = 'P0004';
  end if;
  if v_row.assignee_id is distinct from auth.uid() then
    raise exception 'NOT_AUTHORISED' using errcode = '42501';
  end if;

  update public.chore_assignments
     set completed_date = public.chores_today_myt(),
         completed_at = now(),
         credited_member_id = v_row.assignee_id
   where id = v_row.id;
  return v_row.workload_points;
end $$;

-- ---------------------------------------------------------------------------
-- get_chore_contribution_totals
-- ---------------------------------------------------------------------------
-- All-time totals for the household, independent of any client load window.
-- Completed points are grouped by credited_member_id, so FORMER members'
-- history stays included; outstanding points cover open, assigned rows.
create function public.get_chore_contribution_totals(p_household_id uuid)
returns table (member_id uuid, completed_count integer, completed_points integer, outstanding_points integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'AUTHENTICATION_REQUIRED' using errcode = '28000';
  end if;
  if p_household_id is null or not public.is_household_member(p_household_id) then
    raise exception 'NOT_AUTHORISED' using errcode = '42501';
  end if;
  return query
  with done as (
    select a.credited_member_id as uid,
           count(*)::integer as cnt,
           coalesce(sum(a.workload_points), 0)::integer as pts
      from public.chore_assignments a
     where a.household_id = p_household_id and a.completed_date is not null
     group by a.credited_member_id
  ), open_work as (
    select a.assignee_id as uid,
           coalesce(sum(a.workload_points), 0)::integer as pts
      from public.chore_assignments a
     where a.household_id = p_household_id
       and a.completed_date is null and a.retired_date is null
       and a.assignee_id is not null
     group by a.assignee_id
  )
  select coalesce(d.uid, o.uid), coalesce(d.cnt, 0), coalesce(d.pts, 0), coalesce(o.pts, 0)
    from done d
    full join open_work o on o.uid = d.uid
   order by 1;
end $$;

-- ---------------------------------------------------------------------------
-- Privileges: helpers are internal; RPCs are callable by authenticated only.
-- ---------------------------------------------------------------------------

revoke all on function public.chores_lock_household(uuid) from public, anon, authenticated;
revoke all on function public.chores_occurs_on(date, text, date) from public, anon, authenticated;
revoke all on function public.chores_member_excluded_on(uuid, uuid, date) from public, anon, authenticated;
revoke all on function public.chores_today_myt() from public, anon, authenticated;
revoke all on function public.chores_clean_text(text) from public, anon, authenticated;
revoke all on function public.chores_assert_chore_fields(text, text, integer, date, text) from public, anon, authenticated;

revoke all on function public.create_chore(uuid, text, text, integer, date, text, uuid) from public, anon, authenticated;
revoke all on function public.update_chore(uuid, text, text, integer, date, text, uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.assign_chore_occurrence(uuid, date, uuid, text, boolean, uuid) from public, anon, authenticated;
revoke all on function public.complete_chore_assignment(uuid) from public, anon, authenticated;
revoke all on function public.get_chore_contribution_totals(uuid) from public, anon, authenticated;

grant execute on function
  public.create_chore(uuid, text, text, integer, date, text, uuid),
  public.update_chore(uuid, text, text, integer, date, text, uuid, timestamptz),
  public.assign_chore_occurrence(uuid, date, uuid, text, boolean, uuid),
  public.complete_chore_assignment(uuid),
  public.get_chore_contribution_totals(uuid)
to authenticated;
