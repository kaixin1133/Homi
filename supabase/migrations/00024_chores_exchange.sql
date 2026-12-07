-- Homi migration 00024: Chore Exchange persistence (Developer 03, C4).
--
-- Approved design: docs/CHORES_EXCHANGE_PERSISTENCE_PROPOSAL.md (revision 3)
-- and docs/CHORES_EXCHANGE_00024_IMPLEMENTATION_PLAN.md, approved by
-- Developer 01 with decisions E1-E6.
--
-- Scope note: the 00020 header states "Chore Exchange is deliberately NOT
-- part of 00020-00029". That statement is historical. Developer 01's approved
-- decision E1 authorises Chore Exchange in this migration (00024) and
-- supersedes it. 00020-00023 are not modified; everything here is additive.
--
-- Depends on 00002 (set_updated_at), 00003 (is_household_member), 00007
-- (manage_household_member), 00020 (tables, guards, D1 trigger) and 00021
-- (chores_lock_household, chores_member_excluded_on, chores_today_myt).
--
-- Responsibilities (proposal section 4.1):
--   * the guard trigger enforces immutable fields and permitted lifecycle
--     transitions for every writer;
--   * the RPCs enforce authorisation, business rules (validity, stale-offer
--     expiry, excluded modes) and the atomic assignment transfer.
-- Application roles have no write privilege on chore_exchanges or
-- chore_assignments. Privileged roles must not write these tables directly.
--
-- Lock order (extends 00020): households row (for update, via
-- chores_lock_household) -> membership re-check -> chores (read only) ->
-- chore_assignments rows ordered by (due_date, id) -> chore_availability
-- (read only) -> chore_exchanges row. No exchange path locks a row in a
-- household whose lock it does not hold: request_chore_exchange checks the
-- wanted assignment's household with a plain read before locking any row.
-- The departure guarantee covers removals through manage_household_member,
-- not arbitrary privileged DELETE statements on household_members.

-- ---------------------------------------------------------------------------
-- E1: composite key on chore_assignments for household-scoped foreign keys
-- ---------------------------------------------------------------------------
alter table public.chore_assignments
  add constraint chore_assignments_id_household_uq unique (id, household_id);

-- ---------------------------------------------------------------------------
-- Table
-- ---------------------------------------------------------------------------
-- Person columns hold AUTH user ids without a profile or membership foreign
-- key (D3), so exchange history survives membership removal.
create table public.chore_exchanges (
  id                      uuid primary key default gen_random_uuid(),
  household_id            uuid not null references public.households (id),
  requester_id            uuid not null,
  target_member_id        uuid not null,
  offered_assignment_id   uuid not null,
  wanted_assignment_id    uuid,
  status                  text not null default 'pending'
    check (status in ('pending', 'accepted', 'rejected', 'cancelled', 'expired')),
  offered_due_date        date not null,
  offered_workload_points integer not null check (offered_workload_points >= 0),
  wanted_due_date         date,
  wanted_workload_points  integer check (wanted_workload_points >= 0),
  requested_date          date not null,
  decided_date            date,
  decided_at              timestamptz,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  constraint chore_exchanges_parties_ck check (requester_id <> target_member_id),
  constraint chore_exchanges_distinct_ck
    check (wanted_assignment_id is distinct from offered_assignment_id),
  constraint chore_exchanges_swap_ck
    check ((wanted_assignment_id is null) = (wanted_due_date is null)
       and (wanted_assignment_id is null) = (wanted_workload_points is null)),
  constraint chore_exchanges_decision_ck
    check ((status = 'pending') = (decided_at is null)
       and (decided_at is null) = (decided_date is null)),
  constraint chore_exchanges_offered_fk foreign key (offered_assignment_id, household_id)
    references public.chore_assignments (id, household_id),
  constraint chore_exchanges_wanted_fk foreign key (wanted_assignment_id, household_id)
    references public.chore_assignments (id, household_id)
);

-- Same-side duplicate prevention backs up the RPC check (E6). The cross-side
-- case (offered in one pending exchange, wanted in another) is enforced by
-- the RPC check under the household lock.
create unique index chore_exchanges_offered_pending_uq
  on public.chore_exchanges (offered_assignment_id) where status = 'pending';
create unique index chore_exchanges_wanted_pending_uq
  on public.chore_exchanges (wanted_assignment_id) where status = 'pending';
create index chore_exchanges_household_idx on public.chore_exchanges (household_id, status);
create index chore_exchanges_target_pending_idx
  on public.chore_exchanges (household_id, target_member_id) where status = 'pending';

-- ---------------------------------------------------------------------------
-- Guard and updated_at triggers
-- ---------------------------------------------------------------------------
-- Never deleted; identity and captured facts immutable; decided rows final;
-- status only leaves 'pending'. It does not enforce the RPC business rules.
create function public.chore_exchanges_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'CHORE_EXCHANGE_DELETE_FORBIDDEN' using errcode = '42501';
  end if;
  if new.id <> old.id
     or new.household_id <> old.household_id
     or new.requester_id <> old.requester_id
     or new.target_member_id <> old.target_member_id
     or new.offered_assignment_id <> old.offered_assignment_id
     or new.wanted_assignment_id is distinct from old.wanted_assignment_id
     or new.offered_due_date <> old.offered_due_date
     or new.offered_workload_points <> old.offered_workload_points
     or new.wanted_due_date is distinct from old.wanted_due_date
     or new.wanted_workload_points is distinct from old.wanted_workload_points
     or new.requested_date <> old.requested_date
     or new.created_at <> old.created_at then
    raise exception 'CHORE_EXCHANGE_IDENTITY_IMMUTABLE' using errcode = '42501';
  end if;
  if old.status <> 'pending' then
    raise exception 'CHORE_EXCHANGE_DECIDED' using errcode = '55000';
  end if;
  if new.status = 'pending' then
    raise exception 'CHORE_EXCHANGE_INVALID_TRANSITION' using errcode = '55000';
  end if;
  return new;
end $$;
-- Trigger names sort so the guard fires before set_updated_at.
create trigger chore_exchanges_guard_row
  before update or delete on public.chore_exchanges
  for each row execute function public.chore_exchanges_guard();
create trigger chore_exchanges_set_updated_at
  before update on public.chore_exchanges
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Departure expiry (E3)
-- ---------------------------------------------------------------------------
-- A member's removal immediately expires every pending exchange they are a
-- party to. On the supported removal path (Core manage_household_member) the
-- household lock is already held, so the re-acquisition is a no-op and keeps
-- the household-first order. It introduces no business-rule rejection of the
-- removal. Its name sorts before household_members_release_chores (D1); the
-- two triggers touch different tables, so the order does not matter.
create function public.chores_expire_departed_member_exchanges()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.households where id = old.household_id for update;

  update public.chore_exchanges
     set status       = 'expired',
         decided_date = public.chores_today_myt(),
         decided_at   = now()
   where household_id = old.household_id
     and status       = 'pending'
     and (requester_id = old.user_id or target_member_id = old.user_id);
  return null;
end $$;
create trigger household_members_expire_chore_exchanges
  after delete on public.household_members
  for each row execute function public.chores_expire_departed_member_exchanges();

-- ---------------------------------------------------------------------------
-- request_chore_exchange
-- ---------------------------------------------------------------------------
-- Current assignee of an open occurrence of an active chore offers it to
-- another current member: a hand-over (no wanted assignment) or a two-way
-- swap for one of the target's open occurrences. Returns the exchange id.
create function public.request_chore_exchange(
  p_offered_assignment_id uuid,
  p_target_member_id      uuid,
  p_wanted_assignment_id  uuid default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_household uuid;
  v_wanted_household uuid;
  v_row public.chore_assignments;
  v_offered public.chore_assignments;
  v_wanted public.chore_assignments;
  v_archived timestamptz;
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'AUTHENTICATION_REQUIRED' using errcode = '28000';
  end if;
  if p_offered_assignment_id is null or p_target_member_id is null
     or p_wanted_assignment_id = p_offered_assignment_id then
    raise exception 'INVALID_EXCHANGE' using errcode = '22023';
  end if;

  select household_id into v_household
    from public.chore_assignments where id = p_offered_assignment_id;
  if v_household is null then
    raise exception 'ASSIGNMENT_NOT_FOUND' using errcode = 'P0002';
  end if;
  perform public.chores_lock_household(v_household);

  -- Before any row lock: a wanted assignment outside the held household is
  -- refused, so this call never waits on a row in another household.
  if p_wanted_assignment_id is not null then
    select household_id into v_wanted_household
      from public.chore_assignments where id = p_wanted_assignment_id;
    if v_wanted_household is null or v_wanted_household <> v_household then
      raise exception 'ASSIGNMENT_NOT_FOUND' using errcode = 'P0002';
    end if;
  end if;

  for v_row in
    select * from public.chore_assignments
     where id in (p_offered_assignment_id, p_wanted_assignment_id)
     order by due_date, id
     for update
  loop
    if v_row.id = p_offered_assignment_id then v_offered := v_row; else v_wanted := v_row; end if;
  end loop;

  select archived_at into v_archived from public.chores where id = v_offered.chore_id;
  if v_offered.completed_date is not null then
    raise exception 'ALREADY_COMPLETED' using errcode = 'P0003';
  end if;
  if v_offered.retired_date is not null then
    raise exception 'OCCURRENCE_RETIRED' using errcode = '55000';
  end if;
  if v_archived is not null then
    raise exception 'CHORE_ARCHIVED' using errcode = '55000';
  end if;
  if v_offered.assignee_id is distinct from auth.uid() then
    raise exception 'NOT_ASSIGNEE' using errcode = '42501';
  end if;

  if p_target_member_id = auth.uid() then
    raise exception 'SELF_EXCHANGE' using errcode = '22023';
  end if;
  if not exists (select 1 from public.household_members
                  where household_id = v_household and user_id = p_target_member_id) then
    raise exception 'TARGET_NOT_A_MEMBER' using errcode = '23503';
  end if;

  if p_wanted_assignment_id is not null then
    select archived_at into v_archived from public.chores where id = v_wanted.chore_id;
    if v_wanted.completed_date is not null then
      raise exception 'ALREADY_COMPLETED' using errcode = 'P0003';
    end if;
    if v_wanted.retired_date is not null then
      raise exception 'OCCURRENCE_RETIRED' using errcode = '55000';
    end if;
    if v_archived is not null then
      raise exception 'CHORE_ARCHIVED' using errcode = '55000';
    end if;
    if v_wanted.assignee_id is distinct from p_target_member_id then
      raise exception 'WANTED_NOT_TARGETS' using errcode = '22023';
    end if;
  end if;

  -- E6: an assignment is in at most one pending exchange, on either side.
  if exists (
    select 1 from public.chore_exchanges e
     where e.household_id = v_household
       and e.status = 'pending'
       and (e.offered_assignment_id in (p_offered_assignment_id, p_wanted_assignment_id)
            or e.wanted_assignment_id in (p_offered_assignment_id, p_wanted_assignment_id))
  ) then
    raise exception 'EXCHANGE_CONFLICT' using errcode = '23505';
  end if;

  if public.chores_member_excluded_on(v_household, p_target_member_id, v_offered.due_date) then
    raise exception 'ASSIGNEE_UNAVAILABLE' using errcode = '22023';
  end if;
  if p_wanted_assignment_id is not null
     and public.chores_member_excluded_on(v_household, auth.uid(), v_wanted.due_date) then
    raise exception 'ASSIGNEE_UNAVAILABLE' using errcode = '22023';
  end if;

  begin
    insert into public.chore_exchanges
      (household_id, requester_id, target_member_id, offered_assignment_id, wanted_assignment_id,
       offered_due_date, offered_workload_points, wanted_due_date, wanted_workload_points,
       requested_date)
    values
      (v_household, auth.uid(), p_target_member_id, p_offered_assignment_id, p_wanted_assignment_id,
       v_offered.due_date, v_offered.workload_points, v_wanted.due_date, v_wanted.workload_points,
       public.chores_today_myt())
    returning id into v_id;
  exception when unique_violation then
    -- Unreachable while the household lock is held; defensive only.
    raise exception 'EXCHANGE_CONFLICT' using errcode = '23505';
  end;
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- accept_chore_exchange
-- ---------------------------------------------------------------------------
-- Target only. Returns 'accepted' after moving both owners in this one
-- transaction, or 'expired' (committed, nothing moved) when any captured
-- fact changed (E3). An excluded mode at acceptance raises
-- ASSIGNEE_UNAVAILABLE, rolls back and leaves the offer pending (E5).
create function public.accept_chore_exchange(p_exchange_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_household uuid;
  v_offered_id uuid;
  v_wanted_id uuid;
  v_row public.chore_assignments;
  v_offered public.chore_assignments;
  v_wanted public.chore_assignments;
  v_exchange public.chore_exchanges;
  v_offered_archived timestamptz;
  v_wanted_archived timestamptz;
  v_stale boolean;
begin
  if auth.uid() is null then
    raise exception 'AUTHENTICATION_REQUIRED' using errcode = '28000';
  end if;
  select household_id, offered_assignment_id, wanted_assignment_id
    into v_household, v_offered_id, v_wanted_id
    from public.chore_exchanges where id = p_exchange_id;
  if v_household is null then
    raise exception 'EXCHANGE_NOT_FOUND' using errcode = 'P0002';
  end if;
  perform public.chores_lock_household(v_household);

  -- Both assignments are in v_household (composite foreign keys).
  for v_row in
    select * from public.chore_assignments
     where id in (v_offered_id, v_wanted_id)
     order by due_date, id
     for update
  loop
    if v_row.id = v_offered_id then v_offered := v_row; else v_wanted := v_row; end if;
  end loop;
  select * into v_exchange from public.chore_exchanges where id = p_exchange_id for update;

  if v_exchange.target_member_id <> auth.uid() then
    raise exception 'NOT_AUTHORISED' using errcode = '42501';
  end if;
  if v_exchange.status <> 'pending' then
    raise exception 'EXCHANGE_NOT_PENDING' using errcode = '55000';
  end if;

  select archived_at into v_offered_archived from public.chores where id = v_offered.chore_id;
  v_stale := not exists (select 1 from public.household_members
                          where household_id = v_household and user_id = v_exchange.requester_id)
    or v_offered.completed_date is not null
    or v_offered.retired_date is not null
    or v_offered_archived is not null
    or v_offered.assignee_id is distinct from v_exchange.requester_id
    or v_offered.due_date <> v_exchange.offered_due_date
    or v_offered.workload_points <> v_exchange.offered_workload_points;
  if v_wanted_id is not null and not v_stale then
    select archived_at into v_wanted_archived from public.chores where id = v_wanted.chore_id;
    v_stale := v_wanted.completed_date is not null
      or v_wanted.retired_date is not null
      or v_wanted_archived is not null
      or v_wanted.assignee_id is distinct from v_exchange.target_member_id
      or v_wanted.due_date <> v_exchange.wanted_due_date
      or v_wanted.workload_points <> v_exchange.wanted_workload_points;
  end if;

  if v_stale then
    update public.chore_exchanges
       set status = 'expired', decided_date = public.chores_today_myt(), decided_at = now()
     where id = v_exchange.id;
    return 'expired';
  end if;

  if public.chores_member_excluded_on(v_household, v_exchange.target_member_id, v_offered.due_date) then
    raise exception 'ASSIGNEE_UNAVAILABLE' using errcode = '22023';
  end if;
  if v_wanted_id is not null
     and public.chores_member_excluded_on(v_household, v_exchange.requester_id, v_wanted.due_date) then
    raise exception 'ASSIGNEE_UNAVAILABLE' using errcode = '22023';
  end if;

  -- Offered row first, then the wanted row. Due dates, points, source and
  -- row ids are unchanged; any failure rolls back both.
  update public.chore_assignments
     set assignee_id = v_exchange.target_member_id
   where id = v_offered.id;
  if v_wanted_id is not null then
    update public.chore_assignments
       set assignee_id = v_exchange.requester_id
     where id = v_wanted.id;
  end if;

  update public.chore_exchanges
     set status = 'accepted', decided_date = public.chores_today_myt(), decided_at = now()
   where id = v_exchange.id;
  return 'accepted';
end $$;

-- ---------------------------------------------------------------------------
-- reject_chore_exchange (target) and cancel_chore_exchange (requester)
-- ---------------------------------------------------------------------------
-- Always allowed while pending; no validity or availability checks.
create function public.reject_chore_exchange(p_exchange_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_household uuid;
  v_exchange public.chore_exchanges;
begin
  if auth.uid() is null then
    raise exception 'AUTHENTICATION_REQUIRED' using errcode = '28000';
  end if;
  select household_id into v_household from public.chore_exchanges where id = p_exchange_id;
  if v_household is null then
    raise exception 'EXCHANGE_NOT_FOUND' using errcode = 'P0002';
  end if;
  perform public.chores_lock_household(v_household);
  select * into v_exchange from public.chore_exchanges where id = p_exchange_id for update;

  if v_exchange.target_member_id <> auth.uid() then
    raise exception 'NOT_AUTHORISED' using errcode = '42501';
  end if;
  if v_exchange.status <> 'pending' then
    raise exception 'EXCHANGE_NOT_PENDING' using errcode = '55000';
  end if;
  update public.chore_exchanges
     set status = 'rejected', decided_date = public.chores_today_myt(), decided_at = now()
   where id = v_exchange.id;
end $$;

create function public.cancel_chore_exchange(p_exchange_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_household uuid;
  v_exchange public.chore_exchanges;
begin
  if auth.uid() is null then
    raise exception 'AUTHENTICATION_REQUIRED' using errcode = '28000';
  end if;
  select household_id into v_household from public.chore_exchanges where id = p_exchange_id;
  if v_household is null then
    raise exception 'EXCHANGE_NOT_FOUND' using errcode = 'P0002';
  end if;
  perform public.chores_lock_household(v_household);
  select * into v_exchange from public.chore_exchanges where id = p_exchange_id for update;

  if v_exchange.requester_id <> auth.uid() then
    raise exception 'NOT_AUTHORISED' using errcode = '42501';
  end if;
  if v_exchange.status <> 'pending' then
    raise exception 'EXCHANGE_NOT_PENDING' using errcode = '55000';
  end if;
  update public.chore_exchanges
     set status = 'cancelled', decided_date = public.chores_today_myt(), decided_at = now()
   where id = v_exchange.id;
end $$;

-- ---------------------------------------------------------------------------
-- RLS (E2: participants only) and privileges (SELECT only; writes via RPCs)
-- ---------------------------------------------------------------------------
alter table public.chore_exchanges enable row level security;

create policy "chore_exchanges_select_participant" on public.chore_exchanges
  for select to authenticated
  using (public.is_household_member(household_id)
         and (requester_id = auth.uid() or target_member_id = auth.uid()));

revoke all on public.chore_exchanges from public, anon, authenticated;
grant select on public.chore_exchanges to authenticated;

-- Trigger functions are never client APIs.
revoke all on function public.chore_exchanges_guard() from public, anon, authenticated;
revoke all on function public.chores_expire_departed_member_exchanges() from public, anon, authenticated;

revoke all on function public.request_chore_exchange(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.accept_chore_exchange(uuid) from public, anon, authenticated;
revoke all on function public.reject_chore_exchange(uuid) from public, anon, authenticated;
revoke all on function public.cancel_chore_exchange(uuid) from public, anon, authenticated;

grant execute on function
  public.request_chore_exchange(uuid, uuid, uuid),
  public.accept_chore_exchange(uuid),
  public.reject_chore_exchange(uuid),
  public.cancel_chore_exchange(uuid)
to authenticated;
