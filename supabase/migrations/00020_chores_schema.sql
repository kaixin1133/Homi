-- Homi migration 00020: Chores schema (Developer 03).
--
-- Approved design: docs/CHORES_DATABASE_DESIGN_PROPOSAL.md, Revision 2 final
-- clarification (branch docs/chores-database-revision-2-final @ b19d219),
-- approved by Developer 01 with decisions D1 (departure trigger), D2 (Lifestyle
-- Mode) and D3 (history without profile foreign keys).
--
-- This migration creates the tables, constraints, indexes, triggers, RLS and
-- privileges TOGETHER, so no Chores table ever exists without RLS.
-- Chore Exchange is deliberately NOT part of 00020-00029.
--
-- Uniform lock order for every Chores write path and the D1 trigger
-- (same household-first protocol as the Core membership RPCs in 00007):
--   1. public.households row (for update)
--   2. membership re-check after the lock
--   3. public.chores row
--   4. public.chore_assignments rows (ordered by due_date)
--   5. public.chore_availability row
-- No Chores path locks a later step before an earlier one, so Chores writes
-- and Core membership changes in one household cannot deadlock each other.
--
-- Person columns (created_by, archived_by, assignee_id, credited_member_id,
-- decided_by) hold AUTH user ids WITHOUT a foreign key to profiles (D3):
-- completed history must survive membership removal and future account
-- deletion. Write-time integrity is enforced by the RPCs (00021-00023), which
-- require a CURRENT household member; clients have no write privileges.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.chores (
  id                 uuid primary key default gen_random_uuid(),
  household_id       uuid not null references public.households (id),
  title              text not null check (char_length(btrim(title)) between 1 and 80),
  description        text check (description is null
                                 or char_length(btrim(description)) between 1 and 500),
  workload_points    integer not null check (workload_points >= 0),
  start_date         date not null,
  recurrence_pattern text not null
    check (recurrence_pattern in ('one-time', 'daily', 'weekly', 'monthly')),
  archived_at        timestamptz,
  archived_by        uuid,
  created_by         uuid not null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint chores_id_household_uq unique (id, household_id),
  constraint chores_archive_pair_ck check ((archived_at is null) = (archived_by is null))
);
create index chores_household_idx on public.chores (household_id) where archived_at is null;

comment on table public.chores is
  'Chore definitions. Soft archive only (archived_at). Person columns hold auth user ids without profile FKs (D3).';

-- One PERMANENT record per occurrence (chore_id, due_date). Records are
-- created lazily on first assignment; reassignment updates the open record.
-- States: open (both terminal columns null), completed, retired.
create table public.chore_assignments (
  id                 uuid primary key default gen_random_uuid(),
  household_id       uuid not null,
  chore_id           uuid not null,
  due_date           date not null,
  assignee_id        uuid,
  workload_points    integer not null check (workload_points >= 0),
  source             text not null default 'manual' check (source in ('manual', 'automatic')),
  completed_date     date,
  completed_at       timestamptz,
  credited_member_id uuid,
  retired_date       date,
  created_by         uuid not null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint chore_assignments_occurrence_uq unique (chore_id, due_date),
  constraint chore_assignments_chore_fk foreign key (chore_id, household_id)
    references public.chores (id, household_id),
  constraint chore_assignments_terminal_ck
    check (completed_date is null or retired_date is null),
  constraint chore_assignments_completion_ck
    check ((completed_date is null) = (completed_at is null)
       and (completed_date is null) = (credited_member_id is null))
);
create index chore_assignments_household_due_idx
  on public.chore_assignments (household_id, due_date);
create index chore_assignments_open_assignee_idx
  on public.chore_assignments (household_id, assignee_id)
  where completed_date is null and retired_date is null;
create index chore_assignments_credit_idx
  on public.chore_assignments (household_id, credited_member_id)
  where completed_date is not null;

comment on table public.chore_assignments is
  'One permanent record per chore occurrence. Completed and retired rows are immutable; credited_member_id is the permanent contribution attribution.';

-- Availability / Student Lifestyle Mode (D2). Only status = approved affects
-- assignment. exam/assignment = reduced load (client-side +30 allocation
-- penalty, never stored); semester-break/away/other/NULL = excluded.
create table public.chore_availability (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null,
  member_id    uuid not null,
  start_date   date not null,
  end_date     date not null,
  mode         text check (mode in ('exam', 'assignment', 'semester-break', 'away', 'other')),
  reason       text check (reason is null or char_length(btrim(reason)) between 1 and 120),
  status       text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'withdrawn', 'revoked')),
  decided_by   uuid,
  decided_at   timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  -- References the EXISTING Core unique (household_id, user_id) from 00001;
  -- no Core constraint is added. Removal of the membership removes the rows.
  constraint chore_availability_member_fk foreign key (household_id, member_id)
    references public.household_members (household_id, user_id) on delete cascade,
  constraint chore_availability_dates_ck check (end_date >= start_date),
  constraint chore_availability_other_reason_ck
    check (mode is distinct from 'other' or reason is not null),
  constraint chore_availability_decision_pair_ck
    check ((decided_by is null) = (decided_at is null))
);
create index chore_availability_household_idx
  on public.chore_availability (household_id, status);
create index chore_availability_member_idx
  on public.chore_availability (household_id, member_id, start_date, end_date)
  where status = 'approved';

comment on table public.chore_availability is
  'Availability requests with Student Lifestyle Mode. Only approved rows affect assignment.';

-- ---------------------------------------------------------------------------
-- updated_at maintenance (Core 00002 function)
-- ---------------------------------------------------------------------------

create trigger chores_set_updated_at
  before update on public.chores
  for each row execute function public.set_updated_at();
create trigger chore_assignments_set_updated_at
  before update on public.chore_assignments
  for each row execute function public.set_updated_at();
create trigger chore_availability_set_updated_at
  before update on public.chore_availability
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Guard triggers (defence in depth; clients have no write privileges)
-- Guard trigger names sort before *_set_updated_at, so guards fire first.
-- ---------------------------------------------------------------------------

-- Chores: never deleted; identity immutable; archived chores immutable.
create function public.chores_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'CHORE_DELETE_FORBIDDEN' using errcode = '42501';
  end if;
  if new.id <> old.id or new.household_id <> old.household_id
     or new.created_by <> old.created_by or new.created_at <> old.created_at then
    raise exception 'CHORE_IDENTITY_IMMUTABLE' using errcode = '42501';
  end if;
  if old.archived_at is not null then
    raise exception 'CHORE_ARCHIVED' using errcode = '55000';
  end if;
  return new;
end $$;
create trigger chores_guard_row
  before update or delete on public.chores
  for each row execute function public.chores_guard();

-- Occurrences: never deleted; identity immutable; completed and retired rows
-- fully immutable (points can never be re-awarded or moved); due_date may
-- change only while open and only for a one-time chore.
create function public.chore_assignments_guard()
returns trigger language plpgsql set search_path = '' as $$
declare v_pattern text;
begin
  if tg_op = 'DELETE' then
    raise exception 'CHORE_OCCURRENCE_DELETE_FORBIDDEN' using errcode = '42501';
  end if;
  if new.id <> old.id or new.household_id <> old.household_id or new.chore_id <> old.chore_id
     or new.created_by <> old.created_by or new.created_at <> old.created_at then
    raise exception 'CHORE_OCCURRENCE_IDENTITY_IMMUTABLE' using errcode = '42501';
  end if;
  if old.completed_date is not null or old.retired_date is not null then
    raise exception 'CHORE_OCCURRENCE_IMMUTABLE' using errcode = 'P0001';
  end if;
  if new.due_date <> old.due_date then
    select c.recurrence_pattern into v_pattern from public.chores c where c.id = old.chore_id;
    if v_pattern is distinct from 'one-time' then
      raise exception 'CHORE_OCCURRENCE_DATE_IMMUTABLE' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
create trigger chore_assignments_guard_row
  before update or delete on public.chore_assignments
  for each row execute function public.chore_assignments_guard();

-- Availability: identity immutable. DELETE is NOT guarded, because the
-- membership foreign key cascade must always be able to remove these rows
-- (removal must never be blocked); clients have no DELETE privilege.
create function public.chore_availability_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.id <> old.id or new.household_id <> old.household_id or new.member_id <> old.member_id
     or new.created_at <> old.created_at then
    raise exception 'CHORE_AVAILABILITY_IDENTITY_IMMUTABLE' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger chore_availability_guard_row
  before update on public.chore_availability
  for each row execute function public.chore_availability_guard();

-- ---------------------------------------------------------------------------
-- D1: release a departing member's OPEN assignments
-- ---------------------------------------------------------------------------
-- The only client deletion path for household_members is the Core RPC
-- manage_household_member (00007: direct DELETE privileges revoked). That RPC
-- locks the household row (00007 line 114) before the membership row, then
-- deletes it, so this trigger runs with the household lock ALREADY HELD: the
-- re-acquisition below is a no-op on that path and preserves the
-- household-first order. The trigger only UPDATEs open Chores rows (no FK
-- from chore_assignments to memberships or profiles), raises nothing of its
-- own, and therefore cannot prevent the removal. Completed and retired rows
-- are untouched; availability rows are removed by the FK cascade.
create function public.chores_release_departed_member()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.households where id = old.household_id for update;

  update public.chore_assignments
     set assignee_id = null
   where household_id   = old.household_id
     and assignee_id    = old.user_id
     and completed_date is null
     and retired_date   is null;
  return null;
end $$;
create trigger household_members_release_chores
  after delete on public.household_members
  for each row execute function public.chores_release_departed_member();

-- ---------------------------------------------------------------------------
-- RLS (members read their household's rows, including former members'
-- history) and privileges (SELECT only; all writes through RPCs)
-- ---------------------------------------------------------------------------

alter table public.chores enable row level security;
alter table public.chore_assignments enable row level security;
alter table public.chore_availability enable row level security;

create policy "chores_select_member" on public.chores
  for select to authenticated
  using (public.is_household_member(household_id));

create policy "chore_assignments_select_member" on public.chore_assignments
  for select to authenticated
  using (public.is_household_member(household_id));

create policy "chore_availability_select_member" on public.chore_availability
  for select to authenticated
  using (public.is_household_member(household_id));

-- The base availability table is deliberately NOT client-readable: its
-- free-text reason may contain sensitive personal information. This
-- security-barrier view is the only client read surface. It exposes dates,
-- mode and status to household members, while revealing the reason only to
-- its requester and household owners/admins. The explicit membership
-- predicate is required because this owner-rights view bypasses base-table RLS.
create view public.chore_availability_visible
with (security_barrier = true) as
select
  id, household_id, member_id, start_date, end_date, mode,
  case
    when member_id = auth.uid() or public.is_household_admin(household_id)
      then reason
    else null
  end as reason,
  status, decided_by, decided_at, created_at, updated_at
from public.chore_availability
where public.is_household_member(household_id);

revoke all on public.chores, public.chore_assignments, public.chore_availability
  from public, anon, authenticated;
revoke all on public.chore_availability_visible from public, anon, authenticated;
grant select on public.chores, public.chore_assignments to authenticated;
grant select on public.chore_availability_visible to authenticated;

-- Trigger functions are never client APIs.
revoke all on function public.chores_guard() from public, anon, authenticated;
revoke all on function public.chore_assignments_guard() from public, anon, authenticated;
revoke all on function public.chore_availability_guard() from public, anon, authenticated;
revoke all on function public.chores_release_departed_member() from public, anon, authenticated;
