-- GENERATED deployment bundle; DO NOT EDIT. Migrations are the source of truth.
BEGIN;

-- MIGRATION 00001_core_tables.sql
-- Homi migration 00001: core tables — profiles, households, household_members,
-- household_invitations.
--
-- Conventions for all Homi migrations:
--   * Timestamps are timestamptz; the app displays them in Asia/Kuala_Lumpur.
--   * Money is NOT stored here; finance tables (Developer 02) must use integer sen.
--   * No ON DELETE CASCADE on membership/household references — historical
--     financial and household records must never be silently removed.
--   * All application tables use RLS; policies live in 00003 (revised in 00005).
--
-- AMENDED 2026-12-03 (Prompt 02A, documented): citext is now created
-- explicitly in the extensions schema and referenced by its qualified name
-- extensions.citext — the extension is NOT pre-installed on Supabase projects,
-- so relying on an unqualified "citext" would fail on a fresh install. The
-- remote database is verified undeployed, so amending this migration is safe.

create schema if not exists extensions;
create extension if not exists citext with schema extensions;

-- ============================================================
-- PROFILES — one row per authenticated user (auth.users 1:1)
-- ============================================================
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null check (char_length(full_name) between 1 and 120),
  email extensions.citext not null,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index profiles_email_idx on public.profiles (email);

comment on table public.profiles is
  'Application user profile, 1:1 with auth.users.';

-- ============================================================
-- HOUSEHOLDS — shared accommodation units
-- ============================================================
create table public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  address text,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.households is
  'Shared accommodation unit. Visible only to its members (RLS).';

-- ============================================================
-- HOUSEHOLD_MEMBERS — profiles <-> households (m:n with roles)
-- ============================================================
create table public.household_members (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id),
  user_id uuid not null references public.profiles (id),
  role text not null default 'member'
    check (role in ('owner', 'admin', 'member')),
  joined_at timestamptz not null default now(),
  unique (household_id, user_id)
);

create index household_members_household_idx on public.household_members (household_id);
create index household_members_user_idx on public.household_members (user_id);

comment on table public.household_members is
  'Membership + role of a user in a household. (household_id, user_id) unique.';

-- ============================================================
-- HOUSEHOLD_INVITATIONS — join an existing household by code
-- ============================================================
create table public.household_invitations (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id),
  invitation_code text not null unique
    check (invitation_code ~ '^[A-Z0-9]{6,12}$'),
  created_by uuid not null references public.profiles (id),
  expires_at timestamptz not null check (expires_at > created_at),
  created_at timestamptz not null default now(),
  used_at timestamptz
);

create index household_invitations_household_idx
  on public.household_invitations (household_id);
create index household_invitations_code_idx
  on public.household_invitations (invitation_code) where used_at is null;

comment on table public.household_invitations is
  'Single-use, expiring invitation codes. Only unused+unexpired codes are valid.';


-- MIGRATION 00002_updated_at_triggers.sql
-- Homi migration 00002: updated_at triggers.
--
-- Keeps updated_at accurate without relying on application code.

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

create trigger households_set_updated_at
  before update on public.households
  for each row execute function public.set_updated_at();


-- MIGRATION 00003_rls_policies.sql
-- Homi migration 00003: Row Level Security and security-definer helpers.
--
-- Design notes:
--   * RLS helper functions are SECURITY DEFINER with `set search_path = ''`
--     and fully-qualified object names, to avoid recursive RLS on
--     household_members and search-path hijacking.
--   * Policies use auth.uid() directly; no JWT-claim assumptions.
--   * Nothing here grants cross-household access.

-- ============================================================
-- Helper functions (security definer, fixed search path)
-- ============================================================

-- Membership check: is the caller a member of the household?
create or replace function public.is_household_member(household uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.household_members hm
    where hm.household_id = household
      and hm.user_id = auth.uid()
  );
$$;

-- Administrator check: owner or admin of the household?
create or replace function public.is_household_admin(household uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.household_members hm
    where hm.household_id = household
      and hm.user_id = auth.uid()
      and hm.role in ('owner', 'admin')
  );
$$;

revoke all on function public.is_household_member(uuid) from public;
revoke all on function public.is_household_admin(uuid) from public;
grant execute on function public.is_household_member(uuid) to authenticated;
grant execute on function public.is_household_admin(uuid) to authenticated;

-- ============================================================
-- Enable RLS
-- ============================================================
alter table public.profiles enable row level security;
alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.household_invitations enable row level security;

-- ============================================================
-- PROFILES policies
-- ============================================================
create policy "profiles_select_own_or_housemate"
  on public.profiles for select
  to authenticated
  using (
    id = auth.uid()
    or exists (
      select 1
      from public.household_members mine
      join public.household_members theirs
        on theirs.household_id = mine.household_id
      where mine.user_id = auth.uid()
        and theirs.user_id = profiles.id
    )
  );

create policy "profiles_insert_own"
  on public.profiles for insert
  to authenticated
  with check (id = auth.uid());

create policy "profiles_update_own"
  on public.profiles for update
  to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- ============================================================
-- HOUSEHOLDS policies
-- ============================================================
create policy "households_select_member"
  on public.households for select
  to authenticated
  using (public.is_household_member(id));

create policy "households_insert_creator"
  on public.households for insert
  to authenticated
  with check (
    created_by = auth.uid()
    and exists (
      -- Creator must simultaneously become the owner member; the membership
      -- insert happens in the same transaction (client or trigger).
      select 1
      from public.household_members hm
      where hm.household_id = households.id
        and hm.user_id = auth.uid()
        and hm.role = 'owner'
    )
  );

create policy "households_update_admin"
  on public.households for update
  to authenticated
  using (public.is_household_admin(id))
  with check (public.is_household_admin(id));

-- Deletion of households is intentionally NOT granted via policy;
-- move-out flows (Module 16) will archive, not delete.

-- ============================================================
-- HOUSEHOLD_MEMBERS policies
-- ============================================================
create policy "household_members_select_member"
  on public.household_members for select
  to authenticated
  using (
    user_id = auth.uid()
    or public.is_household_member(household_id)
  );

create policy "household_members_insert_admin"
  on public.household_members for insert
  to authenticated
  with check (
    -- Admins add members; a user may also insert their OWN row, but only
    -- as a plain 'member' and only inside a household they may target via
    -- invitation acceptance logic (enforced by the RPC in a later migration
    -- when implemented; direct self-insert is limited to admins for now).
    public.is_household_admin(household_id)
    or (
      user_id = auth.uid()
      and role = 'member'
    )
  );

create policy "household_members_update_admin"
  on public.household_members for update
  to authenticated
  using (public.is_household_admin(household_id))
  with check (public.is_household_admin(household_id));

create policy "household_members_delete_admin_or_self"
  on public.household_members for delete
  to authenticated
  using (
    public.is_household_admin(household_id)
    or user_id = auth.uid()
  );

-- ============================================================
-- HOUSEHOLD_INVITATIONS policies
-- ============================================================
create policy "household_invitations_select_member"
  on public.household_invitations for select
  to authenticated
  using (public.is_household_member(household_id));

create policy "household_invitations_insert_admin"
  on public.household_invitations for insert
  to authenticated
  with check (
    public.is_household_admin(household_id)
    and created_by = auth.uid()
  );

create policy "household_invitations_update_admin"
  on public.household_invitations for update
  to authenticated
  using (
    public.is_household_admin(household_id)
    -- Redemption timestamp may only be set by the accepting user's RPC in a
    -- later migration; admins may update within their household otherwise.
  )
  with check (public.is_household_admin(household_id));

create policy "household_invitations_delete_admin"
  on public.household_invitations for delete
  to authenticated
  using (public.is_household_admin(household_id));


-- MIGRATION 00004_auto_profile.sql
-- Homi migration 00004: automatic profile creation on signup.
--
-- Ensures every authenticated user has exactly one profile row, created
-- server-side. SECURITY DEFINER with fixed search path. This is an
-- essential shared dependency (all four developers rely on profiles
-- existing for every user), not feature functionality.

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, email)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)),
    new.email
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();


-- MIGRATION 00005_security_corrections.sql
-- Homi migration 00005: security corrections (Prompt 02A, revised in 02B).
--
-- Requires 00001–00004 applied first. Safe to author cleanly because the
-- remote database is verified undeployed (PGRST205 for public.households,
-- RPC probe 404, re-verified 2026-12-04).
--
-- Prompt 02B revisions in this file:
--   * Every policy recreated here now drops its exact 00003 name first
--     (fresh-install duplicate-policy errors fixed).
--   * Membership UPDATE policy no longer self-references household_members
--     (recursive RLS) — replaced with a security-definer helper.
--   * Column-level profile privacy: housemates lose SELECT on profiles.email
--     via column privileges; a public_profiles view exposes only
--     id/full_name/avatar_url. Own email remains accessible through
--     auth.users and a get_own_email() function.
--   * Profile UPDATE may not change email at all (column-level restriction).
--   * transfer_ownership: p_-prefixed params, household row lock, atomic.
--   * Last-owner guard: locks the household row so concurrent deletions
--     serialize; covers DELETE and role-changing UPDATE.
--   * Invitation visibility comments corrected (no view; admin-only rows).

-- ============================================================
-- 0. Additional security-definer helpers (non-recursive policy support)
-- ============================================================

-- Can the caller update this membership row? True when the caller is an
-- admin of the row's household AND the row is not the owner's row.
-- Security definer => bypasses RLS on household_members => no recursion.
create or replace function public.can_manage_member(member_row_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.household_members target
    join public.household_members caller_row
      on caller_row.household_id = target.household_id
    where target.id = member_row_id
      and target.role <> 'owner'
      and caller_row.user_id = auth.uid()
      and caller_row.role in ('owner', 'admin')
  );
$$;

-- May the caller delete this membership row? Own row (leave), or an admin
-- removing a non-owner member.
create or replace function public.can_delete_member(member_row_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.household_members target
    left join public.household_members caller_row
      on caller_row.household_id = target.household_id
     and caller_row.user_id = auth.uid()
    where target.id = member_row_id
      and (
        target.user_id = auth.uid()                          -- self-leave
        or (caller_row.role in ('owner', 'admin')
            and target.role <> 'owner')                      -- admin removes non-owner
      )
  );
$$;

revoke all on function public.can_manage_member(uuid) from public;
revoke all on function public.can_delete_member(uuid) from public;
grant execute on function public.can_manage_member(uuid) to authenticated;
grant execute on function public.can_delete_member(uuid) to authenticated;

-- ============================================================
-- 1. create_household RPC
-- ============================================================
create or replace function public.create_household(p_household_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_household_id uuid;
  caller uuid := auth.uid();
begin
  if caller is null then
    raise exception 'AUTHENTICATION_REQUIRED'
      using errcode = '28000',
            hint = 'You must be signed in to create a household.';
  end if;

  p_household_name := btrim(p_household_name);
  if p_household_name is null or char_length(p_household_name) not between 1 and 120 then
    raise exception 'INVALID_HOUSEHOLD_NAME'
      using errcode = '22023',
            hint = 'Household name must be 1-120 characters.';
  end if;

  insert into public.households (name, created_by)
  values (p_household_name, caller)
  returning id into new_household_id;

  insert into public.household_members (household_id, user_id, role)
  values (new_household_id, caller, 'owner');

  return new_household_id;
end;
$$;

revoke all on function public.create_household(text) from public;
grant execute on function public.create_household(text) to authenticated;

-- ============================================================
-- 2. accept_household_invitation RPC
-- ============================================================
create or replace function public.accept_household_invitation(p_invitation_code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  invitation public.household_invitations;
  caller uuid := auth.uid();
begin
  if caller is null then
    raise exception 'AUTHENTICATION_REQUIRED'
      using errcode = '28000',
            hint = 'You must be signed in to accept an invitation.';
  end if;

  p_invitation_code := upper(btrim(p_invitation_code));
  if p_invitation_code !~ '^[A-Z0-9]{6,12}$' then
    raise exception 'INVALID_INVITATION_CODE'
      using errcode = '22023',
            hint = 'Invitation code format is invalid.';
  end if;

  -- Lock the invitation row: concurrent redemption attempts block here and
  -- then observe used_at already set, failing atomically.
  select * into invitation
  from public.household_invitations inv
  where inv.invitation_code = p_invitation_code
  for update;

  if not found then
    raise exception 'INVITATION_NOT_FOUND'
      using errcode = 'P0002',
            hint = 'This invitation code does not exist.';
  end if;

  if invitation.used_at is not null then
    raise exception 'INVITATION_ALREADY_USED'
      using errcode = '23505',
            hint = 'This invitation has already been used.';
  end if;

  if invitation.expires_at <= now() then
    raise exception 'INVITATION_EXPIRED'
      using errcode = '22023',
            hint = 'This invitation has expired.';
  end if;

  if exists (
    select 1 from public.household_members hm
    where hm.household_id = invitation.household_id
      and hm.user_id = caller
  ) then
    raise exception 'ALREADY_A_MEMBER'
      using errcode = '23505',
            hint = 'You are already a member of this household.';
  end if;

  insert into public.household_members (household_id, user_id, role)
  values (invitation.household_id, caller, 'member');

  update public.household_invitations
  set used_at = now()
  where id = invitation.id;

  return invitation.household_id;
end;
$$;

revoke all on function public.accept_household_invitation(text) from public;
grant execute on function public.accept_household_invitation(text) to authenticated;

-- ============================================================
-- 3. transfer_ownership RPC (the only path to assign role 'owner')
-- ============================================================
create or replace function public.transfer_ownership(p_household_id uuid, p_new_owner_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  caller_role public.household_members.role%TYPE;
  target_is_member boolean;
  owner_count int;
begin
  if caller is null then
    raise exception 'AUTHENTICATION_REQUIRED'
      using errcode = '28000';
  end if;

  -- Lock the household: concurrent ownership transfers / owner deletions
  -- for the same household serialise here.
  perform 1 from public.households h
  where h.id = p_household_id
  for update;

  select role into caller_role
  from public.household_members hm
  where hm.household_id = p_household_id
    and hm.user_id = caller;

  if caller_role is distinct from 'owner' then
    raise exception 'NOT_AUTHORISED'
      using errcode = '42501',
            hint = 'Only the household owner can transfer ownership.';
  end if;

  select exists (
    select 1 from public.household_members hm
    where hm.household_id = p_household_id
      and hm.user_id = p_new_owner_user_id
  ) into target_is_member;

  if target_is_member is not true then
    raise exception 'TARGET_NOT_A_MEMBER'
      using errcode = '23503',
            hint = 'The new owner must already be a member of the household.';
  end if;

  -- Demote current owner to admin, promote target to owner in ONE update:
  -- there is no intermediate state without an owner.
  update public.household_members
  set role = case user_id when p_new_owner_user_id then 'owner' else 'admin' end
  where public.household_members.household_id = p_household_id
    and public.household_members.user_id in (caller, p_new_owner_user_id);

  -- Defensive integrity check (post lock, so the count is stable).
  select count(*) into owner_count
  from public.household_members hm
  where hm.household_id = p_household_id
    and hm.role = 'owner';

  if owner_count < 1 then
    raise exception 'INTEGRITY_OWNER_REQUIRED'
      using errcode = 'P0004',
            hint = 'Ownership transfer would leave the household without an owner.';
  end if;
end;
$$;

revoke all on function public.transfer_ownership(uuid, uuid) from public;
grant execute on function public.transfer_ownership(uuid, uuid) to authenticated;

-- ============================================================
-- 4. Revised RLS policies
--    (every recreated policy drops its 00003 name first — 02B fix)
-- ============================================================

-- ---- households: creation only through the RPC -----------------
drop policy if exists "households_insert_creator" on public.households;
-- The RPC inserts as security definer; no INSERT policy remains, so direct
-- REST inserts are denied by default.

-- ---- household_members: remove self-join loophole ---------------
drop policy if exists "household_members_insert_admin" on public.household_members;
-- Membership inserts happen only through the security-definer RPCs.

-- UPDATE: admins manage member ROLE only. Identity columns are immutable:
-- household_id and user_id cannot be changed by any client update (an
-- admin rewriting user_id would effectively inject an uninvited member),
-- and joined_at is historical. WITH CHECK evaluates the NEW row, so the
-- immutability of the OLD values is additionally enforced by the
-- protect_member_identity trigger below.
drop policy if exists "household_members_update_admin" on public.household_members;

create policy "household_members_update_admin"
  on public.household_members for update
  to authenticated
  using (public.can_manage_member(id))
  with check (
    public.is_household_admin(household_id)
    and role in ('admin', 'member')           -- owner only via transfer_ownership
  );

-- 02D: column privileges — the ONLY directly updatable column is role;
-- id, household_id, user_id, joined_at are not modifiable by clients at
-- the privilege level (belt-and-braces with the trigger below).
revoke all on public.household_members from public;
revoke all on public.household_members from anon;
revoke all on public.household_members from authenticated;
grant select on public.household_members to authenticated;
grant update (role) on public.household_members to authenticated;
grant delete on public.household_members to authenticated;
-- No INSERT privilege: membership rows are created only by the
-- security-definer RPCs (create_household / accept_household_invitation),
-- which run as the table owner.

-- Trigger: membership identity is immutable outside the security-definer
-- RPCs. The RPCs (create_household / accept_household_invitation /
-- transfer_ownership) only ever INSERT new rows or UPDATE role, so this
-- trigger never blocks them; it blocks direct UPDATEs of household_id,
-- user_id, or joined_at.
create or replace function public.protect_member_identity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.household_id <> old.household_id
     or new.user_id <> old.user_id
     or new.joined_at <> old.joined_at then
    raise exception 'MEMBER_IDENTITY_IMMUTABLE'
      using errcode = 'P0001',
            hint = 'Membership household/user/joined_at cannot be changed. Use the household RPCs.';
  end if;
  return new;
end;
$$;

revoke all on function public.protect_member_identity() from public;

create trigger household_members_identity_guard
  before update on public.household_members
  for each row execute function public.protect_member_identity();

-- DELETE: self-leave or admin-removal of non-owners (helper-based, no
-- self-referencing subquery on household_members).
drop policy if exists "household_members_delete_admin_or_self" on public.household_members;

create policy "household_members_delete_admin_or_self"
  on public.household_members for delete
  to authenticated
  using (public.can_delete_member(id));

-- ---- household_invitations: admin-only rows ------------------------
-- ACCURATE BEHAVIOUR (02B): there is no count/status view for ordinary
-- members. Ordinary members cannot SELECT any invitation row at all —
-- codes, expiry, and usage state are visible to household admins only.
drop policy if exists "household_invitations_select_member" on public.household_invitations;

create policy "household_invitations_select_admin"
  on public.household_invitations for select
  to authenticated
  using (public.is_household_admin(household_id));

drop policy if exists "household_invitations_insert_admin" on public.household_invitations;

create policy "household_invitations_insert_admin"
  on public.household_invitations for insert
  to authenticated
  with check (
    public.is_household_admin(household_id)
    and created_by = auth.uid()
  );

drop policy if exists "household_invitations_update_admin" on public.household_invitations;

create policy "household_invitations_update_admin"
  on public.household_invitations for update
  to authenticated
  using (public.is_household_admin(household_id))
  with check (public.is_household_admin(household_id));

drop policy if exists "household_invitations_delete_admin" on public.household_invitations;

create policy "household_invitations_delete_admin"
  on public.household_invitations for delete
  to authenticated
  using (public.is_household_admin(household_id));

-- 02D: invitation column privileges — admins may INSERT and DELETE whole
-- rows, but cannot directly UPDATE protected fields (used_at, expires_at,
-- invitation_code, household_id, created_by). Redemption of used_at happens
-- ONLY inside the security-definer accept_household_invitation RPC. A used
-- invitation can therefore never be reset to reusable by any client.
revoke all on public.household_invitations from public;
revoke all on public.household_invitations from anon;
revoke all on public.household_invitations from authenticated;
grant select on public.household_invitations to authenticated;
grant insert on public.household_invitations to authenticated;
grant delete on public.household_invitations to authenticated;
-- No UPDATE privilege: used_at / expires_at / code / household / creator
-- are immutable after creation; revocation = DELETE, renewal = new row.

-- 02D: secure invitation creation interface. Cryptographically secure
-- randomness: gen_random_bytes() (pgcrypto) is a CSPRNG; the code is
-- 10 characters from a 36-symbol alphabet (~51.8 bits of entropy before
-- uniqueness collision-checking). The check constraint + retry loop
-- guarantees uniqueness within the table.
create extension if not exists pgcrypto with schema extensions;

create or replace function public.create_household_invitation(
  p_household_id uuid,
  p_expires_interval interval default '7 days'
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_code text;
  created_id uuid;
begin
  if auth.uid() is null then
    raise exception 'AUTHENTICATION_REQUIRED'
      using errcode = '28000';
  end if;

  if not public.is_household_admin(p_household_id) then
    raise exception 'NOT_AUTHORISED'
      using errcode = '42501',
            hint = 'Only household admins can create invitations.';
  end if;

  if p_expires_interval is null or p_expires_interval <= interval '0' then
    raise exception 'INVALID_EXPIRY'
      using errcode = '22023',
            hint = 'Expiry interval must be positive.';
  end if;

  -- CSPRNG-based code: 10 bytes -> 36-symbol alphabet via encode/translate.
  -- Collision with an existing unused code simply retries (bounded).
  for attempt in 1..5 loop
    new_code := upper(
      translate(
        encode(gen_random_bytes(10), 'base64'),
        '+/=',
        'ABCDEFGHIJKLMNOPQRSTUVWXYZ012345678901234567890123456789012345678'
      )
    );
    -- Normalise to the [A-Z0-9]{6,12} constraint alphabet.
    new_code := regexp_replace(new_code, '[^A-Z0-9]', '', 'g');
    exit when new_code ~ '^[A-Z0-9]{10}$' and not exists (
      select 1 from public.household_invitations
      where invitation_code = new_code and used_at is null
    );
  end loop;

  if new_code is null or new_code !~ '^[A-Z0-9]{10}$' then
    raise exception 'CODE_GENERATION_FAILED'
      using errcode = 'P0003';
  end if;

  insert into public.household_invitations
    (household_id, invitation_code, created_by, expires_at)
  values
    (p_household_id, new_code, auth.uid(), now() + p_expires_interval)
  returning id into created_id;

  return new_code;
end;
$$;

revoke all on function public.create_household_invitation(uuid, interval) from public;
revoke all on function public.create_household_invitation(uuid, interval) from anon;
grant execute on function public.create_household_invitation(uuid, interval) to authenticated;

-- APPROVED INVITATION INTERFACES (02D, for household-management development):
--   Creation:  public.create_household_invitation(p_household_id, [interval])
--              (admin-only RPC; CSPRNG code; returns the code ONCE — share
--              it out-of-band; it is not retrievable by non-admins afterwards)
--   Revocation: DELETE /rest/v1/household_invitations (admin-only RLS + DELETE
--              privilege) — removing the row invalidates the code immediately.
--   Redemption: public.accept_household_invitation(p_invitation_code)
--              (any authenticated user holding the code; single-use; locked)
--   Direct UPDATE of used_at/expires_at/code is NOT an approved interface —
--   blocked at the privilege level (no UPDATE grant on the table).

-- ---- profiles: privacy ---------------------------------------------
drop policy if exists "profiles_select_own_or_housemate" on public.profiles;

create policy "profiles_select_own_or_housemate"
  on public.profiles for select
  to authenticated
  using (
    id = auth.uid()
    or exists (
      select 1
      from public.household_members mine
      join public.household_members theirs
        on theirs.household_id = mine.household_id
      where mine.user_id = auth.uid()
        and theirs.user_id = profiles.id
    )
  );

drop policy if exists "profiles_update_own" on public.profiles;

create policy "profiles_update_own"
  on public.profiles for update
  to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- ============================================================
-- 4b. Column-level profile privacy (02B, corrected in 02C)
--
-- RLS is row-level only; it cannot hide a column. Column privileges can,
-- BUT only when privileges are themselves column-level: Supabase grants
-- TABLE-level privileges on public tables to anon/authenticated by
-- default, and a column-level REVOKE does not override an existing
-- table-level grant. The correct sequence (02C):
--   1. Revoke table-level privileges from public/anon/authenticated.
--   2. Grant only the permitted column-level privileges.
-- ============================================================
revoke all on public.profiles from public;
revoke all on public.profiles from anon;
revoke all on public.profiles from authenticated;

-- Read access: every profile column except email.
grant select (id, full_name, avatar_url, created_at, updated_at)
  on public.profiles to authenticated;

-- Update access: personal fields only. id (identity), email (auth-owned),
-- and created_at/updated_at (protected timestamps) cannot be modified
-- directly by clients. updated_at is maintained by the 00002 trigger.
grant update (full_name, avatar_url)
  on public.profiles to authenticated;

-- INSERT: disabled. Profiles are created transactionally with signup by
-- the handle_new_user() trigger (security definer = table owner), which
-- bypasses these privileges. Direct client inserts are blocked at the
-- privilege level, so the 00003 profiles_insert_own policy is dead weight
-- and misleading — dropped.
drop policy if exists "profiles_insert_own" on public.profiles;

-- Public profile view: everything a housemate legitimately needs.
-- security_invoker: the view executes with the caller's privileges and is
-- subject to the caller's RLS — it cannot leak rows or columns beyond the
-- table's own policy and the column grants above.
create view public.public_profiles
  (id, full_name, avatar_url, created_at, updated_at)
with (security_invoker = true) as
  select id, full_name, avatar_url, created_at, updated_at
  from public.profiles;

grant select on public.public_profiles to authenticated;

-- Own-email accessor: the user's email is their own data (from auth.users),
-- available to the account owner through a function, never through
-- housemate-facing queries.
create or replace function public.get_own_email()
returns extensions.citext
language sql
stable
security definer
set search_path = ''
as $$
  select u.email from auth.users u where u.id = auth.uid();
$$;

revoke all on function public.get_own_email() from public;
grant execute on function public.get_own_email() to authenticated;

-- ============================================================
-- 5. Last-owner guard — concurrency-safe (02B, reviewed 02C)
--
-- Concurrency analysis (02C): all three ownership mutation paths acquire
-- the SAME lock first, in the SAME order (household row via FOR UPDATE):
--   * guard_household_ownership() row trigger   — locks, then counts
--   * assert_household_has_owner() AFTER stmt   — runs after the row
--     trigger already took the lock (same transaction, lock retained)
--   * transfer_ownership() RPC                  — locks, then mutates
-- Because every path locks the households row before reading owner
-- counts, two concurrent owner-deletions serialise: the first commits,
-- the second re-counts under the lock and fails. Uniform lock order
-- (household row only) means no lock cycles => no deadlocks between
-- these paths.
-- ============================================================
create or replace function public.guard_household_ownership()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  owners_remaining int;
begin
  -- Serialise all ownership mutations for this household.
  perform 1 from public.households h
  where h.id = coalesce(new.household_id, old.household_id)
  for update;

  -- DELETE path: old.role = 'owner', row disappears.
  if tg_op = 'DELETE' and old.role = 'owner' then
    select count(*) into owners_remaining
    from public.household_members hm
    where hm.household_id = old.household_id
      and hm.role = 'owner'
      and hm.id <> old.id;
    if owners_remaining < 1 then
      raise exception 'LAST_OWNER'
        using errcode = 'P0003',
              hint = 'A household must always keep at least one owner. Transfer ownership first.';
    end if;
    return old;
  end if;

  -- UPDATE path: an owner being demoted away from 'owner'.
  if tg_op = 'UPDATE' and old.role = 'owner' and new.role <> 'owner' then
    select count(*) into owners_remaining
    from public.household_members hm
    where hm.household_id = new.household_id
      and hm.role = 'owner'
      and hm.id <> old.id;
    -- Rows promoted in the same statement (transfer_ownership updates two
    -- rows at once) are not yet visible; allow the transition only when
    -- another owner exists or the same statement promotes one (checked
    -- again after the statement by the constraint below).
    if owners_remaining < 1 then
      -- transfer_ownership promotes the target in the SAME update; its
      -- per-row trigger fires before that row is stored. Defer the
      -- decision to the statement-level check instead of failing here.
      return new;
    end if;
  end if;

  return coalesce(new, old);
end;
$$;

-- Statement-level assertion: after ANY mutating statement, every household
-- still has >= 1 owner. Catches concurrent multi-row deletions that row
-- triggers cannot see.
create or replace function public.assert_household_has_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  orphaned uuid;
begin
  select h.id into orphaned
  from public.households h
  where not exists (
    select 1 from public.household_members hm
    where hm.household_id = h.id and hm.role = 'owner'
  )
  -- Only households that currently have members can be ownerless.
  and exists (
    select 1 from public.household_members hm2
    where hm2.household_id = h.id
  )
  limit 1;

  if orphaned is not null then
    raise exception 'LAST_OWNER'
      using errcode = 'P0003',
            hint = 'Household ' || orphaned || ' would be left without an owner.';
  end if;

  return null; -- AFTER trigger table variant
end;
$$;

revoke all on function public.guard_household_ownership() from public;
revoke all on function public.assert_household_has_owner() from public;

-- Row-level guard on DELETE and UPDATE (replaces the 02A triggers).
drop trigger if exists household_members_last_owner_guard on public.household_members;

create trigger household_members_ownership_row_guard
  before delete or update on public.household_members
  for each row execute function public.guard_household_ownership();

-- Statement-level safety net for multi-row mutations.
create trigger household_members_ownership_stmt_guard
  after delete or update on public.household_members
  for each statement execute function public.assert_household_has_owner();

-- ============================================================
-- 6. Function privilege sweep (02D)
--
-- PostgreSQL: PUBLIC is a pseudo-role; grants to PUBLIC are inherited by
-- every role INCLUDING anon/authenticated, but revoking from PUBLIC alone
-- does NOT remove a direct grant to a specific role if one exists
-- (Supabase's default function ACLs grant EXECUTE to PUBLIC, which covers
-- anon; some project templates also add explicit anon grants). Revoke from
-- both PUBLIC and anon explicitly for every SECURITY DEFINER function.
-- ============================================================
revoke all on function public.is_household_member(uuid) from anon;
revoke all on function public.is_household_admin(uuid) from anon;
revoke all on function public.can_manage_member(uuid) from anon;
revoke all on function public.can_delete_member(uuid) from anon;
revoke all on function public.create_household(text) from anon;
revoke all on function public.accept_household_invitation(text) from anon;
revoke all on function public.transfer_ownership(uuid, uuid) from anon;
revoke all on function public.get_own_email() from anon;
revoke all on function public.create_household_invitation(uuid, interval) from anon;
revoke all on function public.guard_household_ownership() from anon;
revoke all on function public.assert_household_has_owner() from anon;
-- Also from authenticated where the function is trigger-internal only:
revoke all on function public.guard_household_ownership() from authenticated;
revoke all on function public.assert_household_has_owner() from authenticated;
revoke all on function public.protect_member_identity() from authenticated;
revoke all on function public.set_updated_at() from authenticated;
revoke all on function public.handle_new_user() from authenticated;
-- Effective result (verified via has_function_privilege in verify.sql):
--   authenticated EXECUTE: is_household_member, is_household_admin,
--     can_manage_member, can_delete_member, create_household,
--     accept_household_invitation, transfer_ownership, get_own_email,
--     create_household_invitation.
--   anon: EXECUTE on NOTHING in public schema.
--   Trigger functions: no direct EXECUTE for any client role.


-- MIGRATION 00006_hardened_profile_trigger.sql
-- Homi migration 00006: hardened handle_new_user (Prompt 02A, revised 02B/02D).
--
-- Requires 00004. Replaces the trigger function with a strict version:
--   * profile id always equals auth.users.id,
--   * full_name normalised (metadata fallbacks, trim, 120-char cap),
--   * duplicate-safe: ON CONFLICT (id) DO NOTHING already handles the
--     expected duplicate-profile condition deterministically (02D: the
--     broad unique_violation exception handler from 02B is removed — it
--     could mask a genuine unique violation on a DIFFERENT constraint),
--   * unexpected failures RAISE — profile creation is transactional with
--     signup: if insertion fails the whole signup transaction aborts
--     (auth.users insert rolls back), so no incomplete account is created.

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  raw_name text;
  safe_name text;
  user_email extensions.citext;
begin
  raw_name := coalesce(
    new.raw_user_meta_data ->> 'full_name',
    new.raw_user_meta_data ->> 'name',
    split_part(new.email, '@', 1)
  );
  safe_name := left(btrim(raw_name), 120);

  if safe_name is null or safe_name = '' then
    safe_name := 'homi user';
  end if;

  user_email := new.email;

  insert into public.profiles (id, full_name, email)
  values (new.id, safe_name, user_email)
  on conflict (id) do nothing;

  return new;
exception
  when others then
    -- 02D: fail loudly. Raising here aborts the auth.users insert too, so
    -- a "registered user without a profile" cannot exist. Supabase surfaces
    -- this as a signup error the user can retry.
    raise exception 'PROFILE_CREATION_FAILED'
      using errcode = 'P0001',
            hint = 'Could not create the profile for the new user; signup was rolled back.',
            detail = sqlerrm;
end;
$$;

revoke all on function public.handle_new_user() from public;


-- MIGRATION 00007_database_recovery.sql
-- Codex-assisted forward-only correction. Remote history is unverified.
-- All membership mutation RPCs lock household before membership rows.
do $$ begin
  if (select extnamespace from pg_extension where extname = 'pgcrypto')
     is distinct from 'extensions'::regnamespace then
    raise exception 'PGCRYPTO_SCHEMA_MUST_BE_EXTENSIONS';
  end if;
  if exists (select 1 from public.households h where
    (select count(*) from public.household_members m where m.household_id=h.id and m.role='owner') <> 1) then
    raise exception 'REPAIR_EXISTING_OWNERS_BEFORE_MIGRATION';
  end if;
end $$;

alter table public.household_invitations add column revoked_at timestamptz;
create unique index household_one_owner on public.household_members(household_id) where role='owner';

drop trigger household_members_ownership_row_guard on public.household_members;
drop trigger household_members_ownership_stmt_guard on public.household_members;
-- Deferred exact-one check permits the two steps of an atomic transfer.
create or replace function public.assert_household_has_owner()
returns trigger language plpgsql security definer set search_path='' as $$
declare hid uuid;
begin
  if tg_table_name='households' then hid:=new.id;
  elsif tg_op='DELETE' then hid:=old.household_id;
  else hid:=new.household_id; end if;
  if exists(select 1 from public.households where id=hid) and
     (select count(*) from public.household_members where household_id=hid and role='owner')<>1 then
    raise exception 'EXACTLY_ONE_OWNER_REQUIRED' using errcode='23514';
  end if;
  return null;
end $$;
create constraint trigger household_owner_required after insert or update or delete
on public.household_members deferrable initially deferred for each row
execute function public.assert_household_has_owner();
create constraint trigger new_household_owner_required after insert on public.households
deferrable initially deferred for each row execute function public.assert_household_has_owner();

create or replace function public.create_household_invitation(p_household_id uuid, p_expires_interval interval default '7 days')
returns text language plpgsql security definer set search_path='' as $$
declare code text; bytes bytea; i integer;
begin
  if auth.uid() is null then raise exception 'AUTHENTICATION_REQUIRED' using errcode='28000'; end if;
  if p_household_id is null then raise exception 'INVALID_HOUSEHOLD' using errcode='22023'; end if;
  perform 1 from public.households where id=p_household_id for update;
  if not public.is_household_admin(p_household_id) then raise exception 'NOT_AUTHORISED' using errcode='42501'; end if;
  if p_expires_interval is null or p_expires_interval<interval '1 minute' or p_expires_interval>interval '30 days' then
    raise exception 'INVALID_EXPIRY' using errcode='22023'; end if;
  if (select count(*) from public.household_invitations where household_id=p_household_id and created_at>clock_timestamp()-interval '1 hour')>=100 then
    raise exception 'INVITATION_RATE_LIMIT' using errcode='54000'; end if;
  for attempt in 1..5 loop
    code:=''; bytes:=extensions.gen_random_bytes(12);
    for i in 0..11 loop
      code:=code||substr('ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', (get_byte(bytes,i)&31)+1,1);
    end loop;
    insert into public.household_invitations(household_id,invitation_code,created_by,expires_at)
    values(p_household_id,code,auth.uid(),clock_timestamp()+p_expires_interval)
    on conflict(invitation_code) do nothing;
    if found then return code; end if;
  end loop;
  raise exception 'CODE_GENERATION_FAILED' using errcode='P0003';
end $$;

create or replace function public.revoke_household_invitation(p_invitation_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare hid uuid;
begin
  if auth.uid() is null then raise exception 'AUTHENTICATION_REQUIRED' using errcode='28000'; end if;
  select household_id into hid from public.household_invitations where id=p_invitation_id;
  perform 1 from public.households where id=hid for update;
  if hid is null or not public.is_household_admin(hid) then raise exception 'NOT_AUTHORISED' using errcode='42501'; end if;
  update public.household_invitations set revoked_at=coalesce(revoked_at,clock_timestamp()) where id=p_invitation_id;
end $$;

create or replace function public.accept_household_invitation(p_invitation_code text)
returns uuid language plpgsql security definer set search_path='' as $$
declare inv public.household_invitations; hid uuid;
begin
  if auth.uid() is null then raise exception 'AUTHENTICATION_REQUIRED' using errcode='28000'; end if;
  p_invitation_code:=upper(btrim(p_invitation_code));
  if p_invitation_code is null or p_invitation_code !~ '^[A-Z0-9]{6,12}$' then raise exception 'INVALID_INVITATION_CODE' using errcode='22023'; end if;
  select household_id into hid from public.household_invitations where invitation_code=p_invitation_code;
  if hid is null then raise exception 'INVITATION_NOT_FOUND' using errcode='P0002'; end if;
  perform 1 from public.households where id=hid for update;
  select * into inv from public.household_invitations where invitation_code=p_invitation_code for update;
  if inv.used_at is not null then raise exception 'INVITATION_ALREADY_USED' using errcode='23505'; end if;
  if inv.revoked_at is not null then raise exception 'INVITATION_REVOKED' using errcode='22023'; end if;
  if inv.expires_at<=clock_timestamp() then raise exception 'INVITATION_EXPIRED' using errcode='22023'; end if;
  if exists(select 1 from public.household_members where household_id=hid and user_id=auth.uid()) then raise exception 'ALREADY_A_MEMBER' using errcode='23505'; end if;
  insert into public.household_members(household_id,user_id,role) values(hid,auth.uid(),'member');
  update public.household_invitations set used_at=clock_timestamp() where id=inv.id;
  return hid;
end $$;

create or replace function public.transfer_ownership(p_household_id uuid,p_new_owner_user_id uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null then raise exception 'AUTHENTICATION_REQUIRED' using errcode='28000'; end if;
  perform 1 from public.households where id=p_household_id for update;
  if not exists(select 1 from public.household_members where household_id=p_household_id and user_id=auth.uid() and role='owner') then raise exception 'NOT_AUTHORISED' using errcode='42501'; end if;
  if p_new_owner_user_id is null or not exists(select 1 from public.household_members where household_id=p_household_id and user_id=p_new_owner_user_id) then raise exception 'TARGET_NOT_A_MEMBER' using errcode='23503'; end if;
  if p_new_owner_user_id=auth.uid() then return; end if;
  update public.household_members set role='admin' where household_id=p_household_id and user_id=auth.uid();
  update public.household_members set role='owner' where household_id=p_household_id and user_id=p_new_owner_user_id;
end $$;

create or replace function public.manage_household_member(p_membership_id uuid,p_role text default null,p_remove boolean default false)
returns void language plpgsql security definer set search_path='' as $$
declare hid uuid; target public.household_members;
begin
  if auth.uid() is null then raise exception 'AUTHENTICATION_REQUIRED' using errcode='28000'; end if;
  if p_remove is null or (not p_remove and (p_role is null or p_role not in ('admin','member'))) or (p_remove and p_role is not null) then raise exception 'INVALID_MEMBER_OPERATION' using errcode='22023'; end if;
  select household_id into hid from public.household_members where id=p_membership_id;
  perform 1 from public.households where id=hid for update;
  select * into target from public.household_members where id=p_membership_id for update;
  if not found then raise exception 'MEMBER_NOT_FOUND' using errcode='P0002'; end if;
  if target.role='owner' then raise exception 'LAST_OWNER' using errcode='P0003'; end if;
  if not public.is_household_admin(hid) and not (p_remove and target.user_id=auth.uid()) then raise exception 'NOT_AUTHORISED' using errcode='42501'; end if;
  if p_remove then delete from public.household_members where id=p_membership_id;
  else update public.household_members set role=p_role where id=p_membership_id; end if;
end $$;

-- Revoke both table and pre-existing column grants; table revokes alone do
-- not remove explicit UPDATE(role) grants left by migration 00005.
revoke all on public.household_members,public.household_invitations,public.households from public,anon,authenticated;
revoke update(role) on public.household_members from public,anon,authenticated;
grant select on public.household_members,public.household_invitations,public.households to authenticated;
grant update(name,address) on public.households to authenticated;
drop policy "household_members_update_admin" on public.household_members;
drop policy "household_members_delete_admin_or_self" on public.household_members;
drop policy "household_invitations_insert_admin" on public.household_invitations;
drop policy "household_invitations_update_admin" on public.household_invitations;
drop policy "household_invitations_delete_admin" on public.household_invitations;
revoke all on public.public_profiles from public,anon,authenticated;
grant select on public.public_profiles to authenticated;

-- Trigger-only functions never need client EXECUTE; restrict only Homi
-- functions, preserving unrelated extension and project functions.
do $$ declare f record; begin
  for f in select p.oid::regprocedure as signature from pg_proc p
  join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and
  p.proname=any(array['is_household_member','is_household_admin','can_manage_member','can_delete_member','create_household','accept_household_invitation','create_household_invitation','revoke_household_invitation','manage_household_member','transfer_ownership','get_own_email','handle_new_user','protect_member_identity','set_updated_at','guard_household_ownership','assert_household_has_owner']) loop
    execute format('revoke all on function %s from public,anon,authenticated', f.signature);
  end loop;
end $$;
grant execute on function public.is_household_member(uuid),public.is_household_admin(uuid),public.create_household(text),public.accept_household_invitation(text),public.create_household_invitation(uuid,interval),public.revoke_household_invitation(uuid),public.manage_household_member(uuid,text,boolean),public.transfer_ownership(uuid,uuid),public.get_own_email() to authenticated;

create or replace function public.create_household(p_household_name text)
returns uuid language plpgsql security definer set search_path='' as $$
declare hid uuid;
begin
  if auth.uid() is null then raise exception 'AUTHENTICATION_REQUIRED' using errcode='28000'; end if;
  if not exists(select 1 from public.profiles where id=auth.uid()) then raise exception 'PROFILE_REQUIRED' using errcode='23503'; end if;
  p_household_name:=btrim(regexp_replace(p_household_name,'\s+',' ','g'));
  if p_household_name is null or char_length(p_household_name) not between 1 and 120 then raise exception 'INVALID_HOUSEHOLD_NAME' using errcode='22023'; end if;
  insert into public.households(name,created_by) values(p_household_name,auth.uid()) returning id into hid;
  insert into public.household_members(household_id,user_id,role) values(hid,auth.uid(),'owner');
  return hid;
end $$;


-- MIGRATION 00010_finance_expenses.sql
-- Homi migration 00010: Finance expenses and allocations (PROPOSAL — NOT DEPLOYED).
-- Developer 02 Finance. Requires 00001–00007 applied. Reserved Finance range 00010–00019.
--
-- Design notes:
-- - All monetary amounts are integer sen (RM 1.00 = 100 sen). No floating point.
-- - Allocations reconcile exactly with their source expense: a deferred trigger
--   validates sum(allocated_sen) = total_sen at transaction completion.
-- - userId references auth.users (via profiles.id); participant identity uses
--   user_id per SHARED_CONTRACTS.md (payer semantics), membership-scoped data
--   stays household-scoped.
-- - RLS: household scoping via public.is_household_member(household_id) helpers
--   established by Core policies (00003/00005 pattern).

-- ---------------------------------------------------------------- expenses
create table public.finance_expenses (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id),
  created_by uuid not null references public.profiles (id),
  paid_by_user_id uuid not null references public.profiles (id),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  description text check (description is null or char_length(description) <= 500),
  total_sen integer not null check (total_sen >= 0 and total_sen <= 9223372036854775807 / 2),
  currency text not null default 'MYR' check (currency = 'MYR'),
  category text not null check (category in (
    'rent', 'utilities', 'internet', 'groceries', 'household_supplies',
    'cleaning', 'maintenance', 'other')),
  expense_date date not null,
  due_date date check (due_date is null or due_date >= expense_date),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, household_id)
);

comment on table public.finance_expenses is
  'Finance expense obligations. Integer sen amounts; household-scoped (PROPOSED, not deployed).';

create index finance_expenses_household_idx on public.finance_expenses (household_id, expense_date desc);
create index finance_expenses_created_by_idx on public.finance_expenses (created_by);
create index finance_expenses_paid_by_idx on public.finance_expenses (paid_by_user_id);

-- ------------------------------------------------------- expense allocations
create table public.finance_expense_allocations (
  id uuid primary key default gen_random_uuid(),
  expense_id uuid not null references public.finance_expenses (id) on delete cascade,
  household_id uuid not null references public.households (id),
  user_id uuid not null references public.profiles (id),
  allocated_sen integer not null check (allocated_sen >= 0),
  allocation_method text not null check (allocation_method in (
    'equal', 'custom', 'percentage', 'weighted', 'occupancy', 'hybrid')),
  created_at timestamptz not null default now(),
  unique (expense_id, user_id)
);

comment on table public.finance_expense_allocations is
  'Per-member allocation shares for an expense. Exact reconciliation enforced by trigger (PROPOSED).';

create index finance_expense_allocations_expense_idx on public.finance_expense_allocations (expense_id);
create index finance_expense_allocations_household_idx on public.finance_expense_allocations (household_id);

-- Exact reconciliation: allocation sum must equal the expense total.
create or replace function public.finance_check_allocation_reconciliation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  expense_total integer;
  allocated_total bigint;
begin
  select total_sen into expense_total
    from public.finance_expenses where id = coalesce(new.expense_id, old.expense_id);
  select coalesce(sum(allocated_sen), 0) into allocated_total
    from public.finance_expense_allocations
    where expense_id = coalesce(new.expense_id, old.expense_id);
  if allocated_total <> expense_total then
    raise exception 'FINANCE_ALLOCATION_MISMATCH: allocations total % sen but expense is % sen',
      allocated_total, expense_total
      using errcode = 'P0003';
  end if;
  return null;
end;
$$;

create constraint trigger finance_allocation_reconciliation_trigger
  after insert or update or delete on public.finance_expense_allocations
  deferrable initially deferred
  for each row execute function public.finance_check_allocation_reconciliation();

-- Allocation members must be participants we can verify household-wise: the
-- allocation's household must match its expense's household.
alter table public.finance_expense_allocations
  add constraint finance_allocation_household_matches
  foreign key (expense_id, household_id)
  references public.finance_expenses (id, household_id)
  on delete cascade;

-- SECURITY DEFINER hardening (Core 00005 convention): trigger functions are
-- internal, never client APIs.
revoke all on function public.finance_check_allocation_reconciliation() from public, anon;

-- Fail closed between individually applied migrations. Policies arrive in 00013.
alter table public.finance_expenses enable row level security;
revoke all on table public.finance_expenses from public, anon;
alter table public.finance_expense_allocations enable row level security;
revoke all on table public.finance_expense_allocations from public, anon;


-- MIGRATION 00011_finance_utility_bills.sql
-- Homi migration 00011: Finance utility bills (PROPOSAL — NOT DEPLOYED).
-- Separate obligation type from expenses — never merged with finance_expenses.

create table public.finance_utility_bills (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id),
  created_by uuid not null references public.profiles (id),
  utility_type text not null check (utility_type in ('electricity', 'water', 'internet', 'other')),
  description text not null check (char_length(btrim(description)) between 1 and 120),
  total_sen integer not null check (total_sen >= 0),
  period_start date not null,
  period_end date not null check (period_end >= period_start),
  issue_date date not null,
  due_date date check (due_date is null or due_date >= issue_date),
  paid_by_user_id uuid not null references public.profiles (id),
  status text not null default 'pending' check (status in ('pending', 'partially_settled', 'settled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, household_id)
);

comment on table public.finance_utility_bills is
  'Finance utility-bill obligations. Status is derived from payments by the application layer and maintained transactionally (PROPOSED, not deployed).';

create index finance_utility_bills_household_idx on public.finance_utility_bills (household_id, issue_date desc);
create index finance_utility_bills_payer_idx on public.finance_utility_bills (paid_by_user_id);

-- Bill participants (who shares the cost).
create table public.finance_utility_bill_participants (
  bill_id uuid not null references public.finance_utility_bills (id) on delete cascade,
  household_id uuid not null references public.households (id),
  user_id uuid not null references public.profiles (id),
  occupancy_days integer check (occupancy_days is null or occupancy_days > 0),
  primary key (bill_id, user_id)
);

create index finance_utility_bill_participants_household_idx on public.finance_utility_bill_participants (household_id);

-- Bill allocations, reconciling exactly with the bill total.
create table public.finance_utility_bill_allocations (
  id uuid primary key default gen_random_uuid(),
  bill_id uuid not null references public.finance_utility_bills (id) on delete cascade,
  household_id uuid not null references public.households (id),
  user_id uuid not null references public.profiles (id),
  allocated_sen integer not null check (allocated_sen >= 0),
  allocation_method text not null check (allocation_method in (
    'equal', 'custom', 'percentage', 'weighted', 'occupancy', 'hybrid')),
  created_at timestamptz not null default now(),
  unique (bill_id, user_id)
);

create index finance_utility_bill_allocations_bill_idx on public.finance_utility_bill_allocations (bill_id);

create or replace function public.finance_check_bill_allocation_reconciliation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  bill_total integer;
  allocated_total bigint;
begin
  select total_sen into bill_total
    from public.finance_utility_bills where id = coalesce(new.bill_id, old.bill_id);
  select coalesce(sum(allocated_sen), 0) into allocated_total
    from public.finance_utility_bill_allocations
    where bill_id = coalesce(new.bill_id, old.bill_id);
  if allocated_total <> bill_total then
    raise exception 'FINANCE_BILL_ALLOCATION_MISMATCH: allocations total % sen but bill is % sen',
      allocated_total, bill_total
      using errcode = 'P0003';
  end if;
  return null;
end;
$$;

create constraint trigger finance_bill_allocation_reconciliation_trigger
  after insert or update or delete on public.finance_utility_bill_allocations
  deferrable initially deferred
  for each row execute function public.finance_check_bill_allocation_reconciliation();

-- SECURITY DEFINER hardening (Core 00005 convention): trigger functions are
-- internal, never client APIs.
revoke all on function public.finance_check_bill_allocation_reconciliation() from public, anon;

-- Fail closed between individually applied migrations. Policies arrive in 00013.
alter table public.finance_utility_bills enable row level security;
revoke all on table public.finance_utility_bills from public, anon;
alter table public.finance_utility_bill_participants enable row level security;
revoke all on table public.finance_utility_bill_participants from public, anon;
alter table public.finance_utility_bill_allocations enable row level security;
revoke all on table public.finance_utility_bill_allocations from public, anon;


-- MIGRATION 00012_finance_payments.sql
-- Homi migration 00012: Finance payments (PROPOSAL — NOT DEPLOYED).
-- A payment is money already paid toward ONE obligation (expense or utility
-- bill). Duplicate prevention is enforced by a unique constraint on the
-- semantic identity (obligation, payer, amount, date) plus an idempotency key.
-- Overpayment is rejected by a transactional RPC (00013).

create table public.finance_payments (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id),
  obligation_type text not null check (obligation_type in ('expense', 'utility_bill')),
  expense_id uuid references public.finance_expenses (id),
  bill_id uuid references public.finance_utility_bills (id),
  -- Exactly one obligation reference must be set, matching the type.
  constraint finance_payment_single_obligation check (
    (obligation_type = 'expense' and expense_id is not null and bill_id is null)
    or (obligation_type = 'utility_bill' and bill_id is not null and expense_id is null)
  ),
  payer_user_id uuid not null references public.profiles (id),
  recipient_user_id uuid references public.profiles (id),
  amount_sen integer not null check (amount_sen > 0),
  payment_date date not null,
  method text check (method is null or char_length(method) <= 40),
  note text check (note is null or char_length(note) <= 200),
  status text not null default 'confirmed' check (status = 'confirmed'),
  idempotency_key uuid not null default gen_random_uuid() unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- NULLS in the non-applicable obligation column must not weaken duplicate
-- prevention. Separate partial indexes make the semantic key fully unique.
create unique index finance_payments_expense_semantic_unique
  on public.finance_payments (household_id, expense_id, payer_user_id, amount_sen, payment_date)
  where obligation_type = 'expense';

create unique index finance_payments_bill_semantic_unique
  on public.finance_payments (household_id, bill_id, payer_user_id, amount_sen, payment_date)
  where obligation_type = 'utility_bill';

comment on table public.finance_payments is
  'Recorded payments toward finance obligations. Authoritative for settlement status (PROPOSED, not deployed).';

create index finance_payments_household_idx on public.finance_payments (household_id, payment_date desc);
create index finance_payments_expense_idx on public.finance_payments (expense_id) where expense_id is not null;
create index finance_payments_bill_idx on public.finance_payments (bill_id) where bill_id is not null;
create index finance_payments_payer_idx on public.finance_payments (payer_user_id);

-- Fail closed between individually applied migrations. Policies arrive in 00013.
alter table public.finance_payments enable row level security;
revoke all on table public.finance_payments from public, anon;


-- MIGRATION 00013_finance_budgets_and_rpc.sql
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


-- MIGRATION 00014_finance_transactional_edits.sql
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


-- MIGRATION 00015_finance_integrity_repairs.sql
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


-- MIGRATION 00020_chores_schema.sql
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


-- MIGRATION 00021_chores_rpc_core.sql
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
--   P0003 already completed          55000 archived / retired / wrong state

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
    raise exception 'CHORE_ARCHIVED' using errcode = '55000';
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
-- refused. The caller MUST provide the last-seen assignee; NULL explicitly
-- means "I saw it unassigned". The value is compared with the locked row on
-- every call (stale-write protection). Reallocating ANOTHER member's open occurrence
-- requires owner/admin. A date that is not an occurrence of the current
-- recurrence is accepted only when its record already exists (an earlier,
-- validated commitment kept after a recurrence edit, as in the client).
create function public.assign_chore_occurrence(
  p_chore_id uuid,
  p_due_date date,
  p_assignee_id uuid,
  p_expected_assignee_id uuid,
  p_source text default 'manual')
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
     or p_source is null or p_source not in ('manual', 'automatic') then
    raise exception 'INVALID_ASSIGNMENT' using errcode = '22023';
  end if;

  select household_id into v_household from public.chores where id = p_chore_id;
  if v_household is null then
    raise exception 'CHORE_NOT_FOUND' using errcode = 'P0002';
  end if;
  perform public.chores_lock_household(v_household);
  select * into v_chore from public.chores where id = p_chore_id for update;
  if v_chore.archived_at is not null then
    raise exception 'CHORE_ARCHIVED' using errcode = '55000';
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
      raise exception 'OCCURRENCE_RETIRED' using errcode = '55000';
    end if;
    v_current := v_row.assignee_id;
  else
    v_current := null;
  end if;

  if v_current is distinct from p_expected_assignee_id then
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
    raise exception 'CHORE_ARCHIVED' using errcode = '55000';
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
revoke all on function public.assign_chore_occurrence(uuid, date, uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.complete_chore_assignment(uuid) from public, anon, authenticated;
revoke all on function public.get_chore_contribution_totals(uuid) from public, anon, authenticated;

grant execute on function
  public.create_chore(uuid, text, text, integer, date, text, uuid),
  public.update_chore(uuid, text, text, integer, date, text, uuid, timestamptz),
  public.assign_chore_occurrence(uuid, date, uuid, uuid, text),
  public.complete_chore_assignment(uuid),
  public.get_chore_contribution_totals(uuid)
to authenticated;


-- MIGRATION 00022_chores_rpc_availability.sql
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


-- MIGRATION 00023_chores_archive.sql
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


-- MIGRATION 00024_chores_exchange.sql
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


-- MIGRATION 00030_household_resources.sql
-- Household Resources foundation. Additive only; never replay on an existing schema.
create table public.household_items (
  id uuid primary key default gen_random_uuid(), household_id uuid not null references public.households(id),
  name text not null check (char_length(btrim(name)) between 1 and 120), description text not null default '' check (char_length(description)<=2000),
  category text not null check (category in ('Kitchen','Cleaning','Electronics','Furniture','Bathroom','Other')),
  location text not null default '' check (char_length(location)<=120),
  item_kind text not null check (item_kind in ('asset','consumable')),
  quantity integer not null check(quantity>=0), available_quantity integer not null check(available_quantity between 0 and quantity),
  minimum_stock integer not null default 0 check(minimum_stock>=0),
  archived_at timestamptz, created_by uuid not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique(id,household_id)
);
create table public.item_requests (
  id uuid primary key default gen_random_uuid(), household_id uuid not null references public.households(id), item_id uuid not null,
  requested_by uuid not null, quantity integer not null check(quantity>0), note text not null default '' check(char_length(note)<=1000),
  status text not null default 'pending' check(status in ('pending','approved','rejected','cancelled','borrowed','fulfilled','returned','lost')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  foreign key(item_id,household_id) references public.household_items(id,household_id)
);
create table public.household_issues (
  id uuid primary key default gen_random_uuid(), household_id uuid not null references public.households(id),
  title text not null check(char_length(btrim(title)) between 1 and 120), description text not null check(char_length(btrim(description)) between 1 and 4000),
  category text not null check(category in ('Plumbing','Electrical','Appliance','Furniture','Pest','Internet','Other')),
  priority text not null check(priority in ('low','medium','high','urgent')), status text not null default 'open' check(status in ('open','in_progress','resolved','closed')),
  reported_by uuid not null, assigned_to uuid, resolved_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(id,household_id)
);
create table public.household_resource_activity (
  id uuid primary key default gen_random_uuid(), household_id uuid not null references public.households(id),
  actor_id uuid not null, actor_name text not null, action text not null, entity_id uuid,
  details jsonb not null default '{}'::jsonb, created_at timestamptz not null default now()
);
create table public.shopping_lists (
  id uuid primary key default gen_random_uuid(), household_id uuid not null references public.households(id),
  name text not null check(char_length(btrim(name)) between 1 and 120), archived_at timestamptz,
  created_by uuid not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(id,household_id)
);
create table public.shopping_items (
  id uuid primary key default gen_random_uuid(), household_id uuid not null references public.households(id), list_id uuid not null,
  name text not null check(char_length(btrim(name)) between 1 and 120), quantity integer not null check(quantity>0),
  unit text not null default 'units' check(char_length(btrim(unit)) between 1 and 30),
  estimated_price_sen integer check(estimated_price_sen>=0), category text check(category in ('Kitchen','Cleaning','Electronics','Furniture','Bathroom','Other')), notes text not null default '' check(char_length(notes)<=1000),
  status text not null default 'needed' check(status in ('needed','purchased','unavailable')),
  added_by uuid not null, claimed_by uuid, purchased_by uuid, purchased_at timestamptz, archived_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  foreign key(list_id,household_id) references public.shopping_lists(id,household_id),
  check((status='purchased')=(purchased_by is not null and purchased_at is not null))
);
create table public.household_facilities (
  id uuid primary key default gen_random_uuid(), household_id uuid not null references public.households(id),
  name text not null check(char_length(btrim(name)) between 1 and 120), description text not null default '' check(char_length(description)<=2000),
  available boolean not null default true, created_by uuid not null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(id,household_id)
);
create table public.facility_bookings (
  id uuid primary key default gen_random_uuid(), household_id uuid not null references public.households(id), facility_id uuid not null,
  booking_date date not null, start_hour integer not null check(start_hour between 9 and 21), booked_by uuid not null,
  notes text not null default '' check(char_length(notes)<=1000), cancelled_at timestamptz, cancelled_by uuid,
  cancellation_reason text check(char_length(cancellation_reason)<=1000),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  foreign key(facility_id,household_id) references public.household_facilities(id,household_id),
  check((cancelled_at is null)=(cancelled_by is null))
);
create unique index facility_bookings_active_slot on public.facility_bookings(facility_id,booking_date,start_hour) where cancelled_at is null;
create table public.household_rules (
  id uuid primary key default gen_random_uuid(), household_id uuid not null references public.households(id),
  revision integer not null default 1 check(revision>0), archived_at timestamptz, created_by uuid not null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(id,household_id)
);
create table public.household_rule_revisions (
  id uuid primary key default gen_random_uuid(), household_id uuid not null references public.households(id), rule_id uuid not null,
  revision integer not null check(revision>0), title text not null check(char_length(btrim(title)) between 1 and 120),
  body text not null check(char_length(btrim(body)) between 1 and 4000),
  category text not null check(category in ('Cleaning and hygiene','Kitchen and food','Noise and quiet hours','Shared facilities','Guests and visitors','Safety and security','General household conduct')),
  priority text not null check(priority in ('normal','important')), effective_date date not null,
  explanation text not null default '' check(char_length(explanation)<=1000), edited_by uuid not null,
  created_at timestamptz not null default now(), foreign key(rule_id,household_id) references public.household_rules(id,household_id),
  unique(rule_id,revision), unique(rule_id,revision,household_id)
);
create table public.household_rule_acknowledgements (
  id uuid primary key default gen_random_uuid(), household_id uuid not null references public.households(id), rule_id uuid not null,
  revision integer not null, user_id uuid not null, created_at timestamptz not null default now(), unique(rule_id,revision,user_id),
  foreign key(rule_id,revision,household_id) references public.household_rule_revisions(rule_id,revision,household_id)
);

-- Actor UUIDs deliberately have no membership/profile FK: departure and account
-- deletion cannot destroy history or block Core membership administration.
-- All client writes are denied. RPCs below perform both changes and history.
do $$ declare t text; begin
  foreach t in array array['household_items','item_requests','household_issues','household_resource_activity','shopping_lists','shopping_items','household_facilities','facility_bookings','household_rules','household_rule_revisions','household_rule_acknowledgements'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public, anon, authenticated',t);
    execute format('grant select on public.%I to authenticated',t);
    execute format('create policy %I on public.%I for select to authenticated using (public.is_household_member(household_id))',t||'_member_read',t);
    execute format('create index %I on public.%I(household_id)',t||'_household_idx',t);
  end loop;
  foreach t in array array['household_items','item_requests','household_issues','shopping_lists','shopping_items','household_facilities','facility_bookings','household_rules'] loop
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()',t||'_updated_at',t);
  end loop;
end $$;


-- MIGRATION 00031_household_resource_actions.sql
-- A closed action vocabulary, one household-first transaction boundary, no
-- caller-supplied actor/role, no dynamic SQL or direct client writes.
create function public.household_resource_action(p_household_id uuid, p_action text, p_input jsonb default '{}'::jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid(); admin boolean; result_id uuid; entity uuid;
  name_snapshot text; expected timestamptz; actual timestamptz;
  item public.household_items%rowtype; req public.item_requests%rowtype;
  issue public.household_issues%rowtype; shopping public.shopping_items%rowtype;
  facility public.household_facilities%rowtype; booking public.facility_bookings%rowtype;
  rule public.household_rules%rowtype; list public.shopping_lists%rowtype;
  next_status text; qty integer; target uuid; date_myt date := (now() at time zone 'Asia/Kuala_Lumpur')::date;
  target_date date; target_hour integer; borrowed integer;
  history_details jsonb := '{}'::jsonb;
begin
  if actor is null then raise exception 'AUTHENTICATION_REQUIRED' using errcode='42501'; end if;
  if jsonb_typeof(p_input) is distinct from 'object' or octet_length(p_input::text)>20000 then
    raise exception 'INVALID_INPUT' using errcode='22023';
  end if;
  perform 1 from public.households where id=p_household_id for update;
  if not found or not public.is_household_member(p_household_id) then
    raise exception 'NOT_AUTHORISED' using errcode='42501';
  end if;
  admin := public.is_household_admin(p_household_id);
  select full_name into name_snapshot from public.profiles where id=actor;
  name_snapshot := coalesce(name_snapshot,'Household member');
  entity := nullif(p_input->>'id','')::uuid;

  -- Edits use the last-seen timestamp to reject stale forms after concurrent
  -- updates. State transitions independently re-check their allowed predecessor.
  if p_action in ('item.update','facility.update','list.rename','shopping.update','booking.update','rule.update') then
    expected := nullif(p_input->>'expectedUpdatedAt','')::timestamptz;
    if expected is null then raise exception 'EXPECTED_VERSION_REQUIRED' using errcode='22023'; end if;
  end if;

  if p_action in ('item.create','item.update','item.archive','item.stock','item.correct') then
    if not admin then raise exception 'ADMIN_REQUIRED' using errcode='42501'; end if;
    if p_action<>'item.create' then
      select * into item from public.household_items where id=entity and household_id=p_household_id for update;
      if not found then raise exception 'ITEM_NOT_FOUND' using errcode='P0002'; end if;
      if item.archived_at is not null then raise exception 'ITEM_ARCHIVED' using errcode='55000'; end if;
      result_id:=item.id;
    end if;
    if p_action='item.create' then
      qty:=(p_input->>'quantity')::integer;
      insert into public.household_items(household_id,name,description,category,location,item_kind,quantity,available_quantity,minimum_stock,created_by)
      values(p_household_id,btrim(p_input->>'name'),coalesce(p_input->>'description',''),p_input->>'category',coalesce(p_input->>'location',''),p_input->>'itemKind',qty,qty,coalesce((p_input->>'minimumStock')::integer,0),actor)
      returning id into result_id;
    elsif p_action='item.update' then
      if item.updated_at<>expected then raise exception 'STALE_VERSION' using errcode='40001'; end if;
      if p_input ? 'itemKind' and p_input->>'itemKind' is distinct from item.item_kind then raise exception 'ITEM_KIND_IMMUTABLE' using errcode='22023'; end if;
      if p_input ? 'quantity' and (p_input->>'quantity')::integer is distinct from item.quantity then
        if item.item_kind<>'asset' then raise exception 'USE_STOCK_ADJUSTMENT' using errcode='22023'; end if;
        qty:=(p_input->>'quantity')::integer; borrowed:=item.quantity-item.available_quantity;
        if qty is null or qty<borrowed then raise exception 'QUANTITY_BELOW_BORROWED' using errcode='22023'; end if;
        update public.household_items set quantity=qty,available_quantity=qty-borrowed where id=item.id;
      end if;
      update public.household_items set name=btrim(p_input->>'name'),description=coalesce(p_input->>'description',''),category=p_input->>'category',location=coalesce(p_input->>'location',''),minimum_stock=coalesce((p_input->>'minimumStock')::integer,0) where id=item.id;
    elsif p_action='item.archive' then
      if exists(select 1 from public.item_requests where item_id=item.id and status in ('pending','approved','borrowed')) then
        raise exception 'ITEM_HAS_OUTSTANDING_REQUESTS' using errcode='55000';
      end if;
      update public.household_items set archived_at=now() where id=item.id;
    elsif p_action='item.stock' then
      if item.item_kind<>'consumable' then raise exception 'CONSUMABLE_REQUIRED' using errcode='22023'; end if;
      qty:=(p_input->>'delta')::integer;
      if qty is null or qty=0 then raise exception 'INVALID_STOCK_ADJUSTMENT' using errcode='22023'; end if;
      update public.household_items set quantity=quantity+qty,available_quantity=quantity+qty where id=item.id;
    else
      if item.item_kind<>'asset' then raise exception 'ASSET_REQUIRED' using errcode='22023'; end if;
      qty:=(p_input->>'quantity')::integer; borrowed:=item.quantity-item.available_quantity;
      if qty is null or qty<borrowed then raise exception 'QUANTITY_BELOW_BORROWED' using errcode='22023'; end if;
      update public.household_items set quantity=qty,available_quantity=qty-borrowed where id=item.id;
    end if;

  elsif p_action in ('request.create','request.status','request.reconcile') then
    if p_action='request.create' then
      select * into item from public.household_items where id=(p_input->>'itemId')::uuid and household_id=p_household_id for update;
      if not found or item.archived_at is not null then raise exception 'ITEM_NOT_FOUND' using errcode='P0002'; end if;
      qty:=(p_input->>'quantity')::integer;
      if qty is null or qty<=0 or qty>item.quantity then raise exception 'INVALID_QUANTITY' using errcode='22023'; end if;
      insert into public.item_requests(household_id,item_id,requested_by,quantity,note)
      values(p_household_id,item.id,actor,qty,coalesce(p_input->>'note','')) returning id into result_id;
    else
      select * into req from public.item_requests where id=entity and household_id=p_household_id for update;
      if not found then raise exception 'REQUEST_NOT_FOUND' using errcode='P0002'; end if;
      select * into item from public.household_items where id=req.item_id and household_id=p_household_id for update;
      next_status:=p_input->>'status'; result_id:=req.id;
      if p_action='request.reconcile' then
        if not admin then raise exception 'ADMIN_REQUIRED' using errcode='42501'; end if;
        if req.status<>'borrowed' or item.item_kind<>'asset' then raise exception 'REQUEST_NOT_OUTSTANDING' using errcode='55000'; end if;
        if exists(select 1 from public.household_members where household_id=p_household_id and user_id=req.requested_by) then raise exception 'MEMBER_STILL_ACTIVE' using errcode='55000'; end if;
        next_status:=p_input->>'resolution';
        if next_status is null or next_status not in ('returned','lost') or nullif(btrim(p_input->>'note'),'') is null then raise exception 'RECONCILIATION_DETAILS_REQUIRED' using errcode='22023'; end if;
        -- Departure is not evidence of physical return. Only an explicit admin
        -- decision restores stock; a loss reduces total units, never availability.
        if next_status='returned' then
          update public.household_items set available_quantity=available_quantity+req.quantity where id=item.id;
        else
          update public.household_items set quantity=quantity-req.quantity where id=item.id;
        end if;
        history_details:=jsonb_build_object('requestedBy',req.requested_by,'itemId',req.item_id,'quantity',req.quantity,'resolution',next_status);
      elsif next_status='cancelled' then
        if req.requested_by<>actor or req.status<>'pending' then raise exception 'REQUEST_NOT_CANCELLABLE' using errcode='42501'; end if;
      elsif next_status in ('approved','rejected') then
        if not admin then raise exception 'ADMIN_REQUIRED' using errcode='42501'; end if;
        if req.status<>'pending' then raise exception 'REQUEST_ALREADY_RESOLVED' using errcode='55000'; end if;
      elsif next_status in ('borrowed','fulfilled') then
        if not admin then raise exception 'ADMIN_REQUIRED' using errcode='42501'; end if;
        if req.status<>'approved' or item.archived_at is not null then raise exception 'REQUEST_NOT_OUTSTANDING' using errcode='55000'; end if;
        if not exists(select 1 from public.household_members where household_id=p_household_id and user_id=req.requested_by) then raise exception 'REQUESTER_DEPARTED' using errcode='55000'; end if;
        if next_status='borrowed' and item.item_kind='asset' then
          if item.available_quantity<req.quantity then raise exception 'INSUFFICIENT_ASSET_STOCK' using errcode='55000'; end if;
          update public.household_items set available_quantity=available_quantity-req.quantity where id=item.id;
        elsif next_status='fulfilled' and item.item_kind='consumable' then
          if item.quantity<req.quantity then raise exception 'INSUFFICIENT_CONSUMABLE_STOCK' using errcode='55000'; end if;
          update public.household_items set quantity=quantity-req.quantity,available_quantity=quantity-req.quantity where id=item.id;
        else raise exception 'INVALID_REQUEST_TRANSITION' using errcode='22023'; end if;
      elsif next_status='returned' then
        if not admin and req.requested_by<>actor then raise exception 'NOT_AUTHORISED' using errcode='42501'; end if;
        if req.status<>'borrowed' or item.item_kind<>'asset' then raise exception 'REQUEST_NOT_OUTSTANDING' using errcode='55000'; end if;
        if not exists(select 1 from public.household_members where household_id=p_household_id and user_id=req.requested_by) then raise exception 'USE_DEPARTURE_RECONCILIATION' using errcode='55000'; end if;
        update public.household_items set available_quantity=available_quantity+req.quantity where id=item.id;
      else raise exception 'INVALID_REQUEST_TRANSITION' using errcode='22023'; end if;
      update public.item_requests set status=next_status where id=req.id;
    end if;

  elsif p_action in ('issue.create','issue.assign','issue.status','issue.comment') then
    if p_action='issue.create' then
      insert into public.household_issues(household_id,title,description,category,priority,reported_by)
      values(p_household_id,btrim(p_input->>'title'),btrim(p_input->>'description'),p_input->>'category',p_input->>'priority',actor) returning id into result_id;
    else
      select * into issue from public.household_issues where id=entity and household_id=p_household_id for update;
      if not found then raise exception 'ISSUE_NOT_FOUND' using errcode='P0002'; end if;
      result_id:=issue.id;
      if p_action='issue.assign' then
        if not admin then raise exception 'ADMIN_REQUIRED' using errcode='42501'; end if;
        target:=nullif(p_input->>'assigneeId','')::uuid;
        if target is not null and not exists(select 1 from public.household_members where household_id=p_household_id and user_id=target) then raise exception 'ASSIGNEE_NOT_MEMBER' using errcode='22023'; end if;
        update public.household_issues set assigned_to=target where id=issue.id;
      elsif p_action='issue.status' then
        if not admin and issue.assigned_to is distinct from actor then raise exception 'NOT_AUTHORISED' using errcode='42501'; end if;
        next_status:=p_input->>'status';
        if not ((issue.status='open' and next_status='in_progress') or (issue.status='in_progress' and next_status='resolved') or (issue.status='resolved' and next_status in ('closed','in_progress'))) then raise exception 'INVALID_ISSUE_TRANSITION' using errcode='55000'; end if;
        if next_status='resolved' and nullif(btrim(p_input->>'note'),'') is null then raise exception 'RESOLUTION_NOTE_REQUIRED' using errcode='22023'; end if;
        update public.household_issues set status=next_status,resolved_at=case when next_status in ('resolved','closed') then now() else null end where id=issue.id;
      else
        if issue.status='closed' or nullif(btrim(p_input->>'note'),'') is null or char_length(p_input->>'note')>2000 then raise exception 'INVALID_COMMENT' using errcode='22023'; end if;
      end if;
    end if;

  elsif p_action in ('list.create','list.rename','list.archive') then
    if p_action='list.create' then
      insert into public.shopping_lists(household_id,name,created_by) values(p_household_id,btrim(p_input->>'name'),actor) returning id into result_id;
    else
      select * into list from public.shopping_lists where id=entity and household_id=p_household_id for update;
      if not found or list.archived_at is not null then raise exception 'LIST_NOT_FOUND' using errcode='P0002'; end if;
      if not admin and list.created_by<>actor then raise exception 'NOT_AUTHORISED' using errcode='42501'; end if;
      result_id:=list.id;
      if p_action='list.rename' then
        if list.updated_at<>expected then raise exception 'STALE_VERSION' using errcode='40001'; end if;
        update public.shopping_lists set name=btrim(p_input->>'name') where id=list.id;
      else update public.shopping_lists set archived_at=now() where id=list.id; end if;
    end if;

  elsif p_action in ('shopping.create','shopping.update','shopping.archive','shopping.claim','shopping.status') then
    if p_action='shopping.create' then
      select * into list from public.shopping_lists where id=(p_input->>'listId')::uuid and household_id=p_household_id and archived_at is null for update;
      if not found then raise exception 'LIST_NOT_FOUND' using errcode='P0002'; end if;
      insert into public.shopping_items(household_id,list_id,name,quantity,unit,estimated_price_sen,category,notes,added_by)
      values(p_household_id,list.id,btrim(p_input->>'name'),(p_input->>'quantity')::integer,coalesce(nullif(btrim(p_input->>'unit'),''),'units'),nullif(p_input->>'estimatedPriceSen','')::integer,nullif(p_input->>'category',''),coalesce(p_input->>'notes',''),actor) returning id into result_id;
    else
      select * into shopping from public.shopping_items where id=entity and household_id=p_household_id for update;
      if not found or shopping.archived_at is not null then raise exception 'SHOPPING_ITEM_NOT_FOUND' using errcode='P0002'; end if;
      if not exists(select 1 from public.shopping_lists where id=shopping.list_id and archived_at is null) then raise exception 'LIST_ARCHIVED' using errcode='55000'; end if;
      result_id:=shopping.id;
      if p_action='shopping.claim' then
        if shopping.status<>'needed' then raise exception 'ITEM_NOT_NEEDED' using errcode='55000'; end if;
        if shopping.claimed_by is not null and shopping.claimed_by<>actor then raise exception 'ITEM_CLAIMED_BY_OTHER' using errcode='55000'; end if;
        update public.shopping_items set claimed_by=case when claimed_by=actor then null else actor end where id=shopping.id;
      else
        if not admin and shopping.added_by<>actor and shopping.claimed_by is distinct from actor then raise exception 'NOT_AUTHORISED' using errcode='42501'; end if;
        if shopping.claimed_by is not null and shopping.claimed_by<>actor and not admin then raise exception 'ITEM_CLAIMED_BY_OTHER' using errcode='55000'; end if;
        if p_action='shopping.update' then
          if shopping.updated_at<>expected then raise exception 'STALE_VERSION' using errcode='40001'; end if;
          update public.shopping_items set name=btrim(p_input->>'name'),quantity=(p_input->>'quantity')::integer,unit=coalesce(nullif(btrim(p_input->>'unit'),''),'units'),estimated_price_sen=nullif(p_input->>'estimatedPriceSen','')::integer,category=nullif(p_input->>'category',''),notes=coalesce(p_input->>'notes','') where id=shopping.id;
        elsif p_action='shopping.archive' then update public.shopping_items set archived_at=now() where id=shopping.id;
        else
          next_status:=p_input->>'status';
          if next_status not in ('needed','purchased','unavailable') or next_status is null then raise exception 'INVALID_STATUS' using errcode='22023'; end if;
          if shopping.status='purchased' and next_status<>'purchased' then
            history_details:=jsonb_build_object('previousStatus',shopping.status,'previousPurchasedBy',shopping.purchased_by,'previousPurchasedAt',shopping.purchased_at,'itemId',shopping.id);
          end if;
          update public.shopping_items set status=next_status,purchased_by=case when next_status='purchased' then actor end,purchased_at=case when next_status='purchased' then now() end,claimed_by=case when next_status='needed' then claimed_by else null end where id=shopping.id;
        end if;
      end if;
    end if;

  elsif p_action in ('facility.create','facility.update','facility.availability') then
    if not admin then raise exception 'ADMIN_REQUIRED' using errcode='42501'; end if;
    if p_action='facility.create' then
      insert into public.household_facilities(household_id,name,description,created_by) values(p_household_id,btrim(p_input->>'name'),coalesce(p_input->>'description',''),actor) returning id into result_id;
    else
      select * into facility from public.household_facilities where id=entity and household_id=p_household_id for update;
      if not found then raise exception 'FACILITY_NOT_FOUND' using errcode='P0002'; end if;
      result_id:=facility.id;
      if p_action='facility.update' then
        if facility.updated_at<>expected then raise exception 'STALE_VERSION' using errcode='40001'; end if;
        update public.household_facilities set name=btrim(p_input->>'name'),description=coalesce(p_input->>'description','') where id=facility.id;
      else update public.household_facilities set available=(p_input->>'available')::boolean where id=facility.id; end if;
    end if;

  elsif p_action in ('booking.create','booking.update','booking.cancel') then
    if p_action<>'booking.create' then
      select * into booking from public.facility_bookings where id=entity and household_id=p_household_id for update;
      if not found then raise exception 'BOOKING_NOT_FOUND' using errcode='P0002'; end if;
      if booking.cancelled_at is not null or (booking.booking_date+make_interval(hours=>booking.start_hour))<=now() at time zone 'Asia/Kuala_Lumpur' then raise exception 'BOOKING_NOT_UPCOMING' using errcode='55000'; end if;
      if booking.booked_by<>actor and not admin then raise exception 'NOT_AUTHORISED' using errcode='42501'; end if;
      result_id:=booking.id;
    end if;
    if p_action='booking.cancel' then
      if nullif(btrim(p_input->>'reason'),'') is null then raise exception 'CANCELLATION_REASON_REQUIRED' using errcode='22023'; end if;
      update public.facility_bookings set cancelled_at=now(),cancelled_by=actor,cancellation_reason=p_input->>'reason' where id=booking.id;
    else
      target_date:=(p_input->>'date')::date; target_hour:=(p_input->>'startHour')::integer;
      if target_date is null or target_hour is null or target_hour not between 9 and 21 or (target_date+make_interval(hours=>target_hour))<=now() at time zone 'Asia/Kuala_Lumpur' then raise exception 'INVALID_BOOKING_TIME' using errcode='22023'; end if;
      select * into facility from public.household_facilities where id=case when p_action='booking.create' then (p_input->>'facilityId')::uuid else booking.facility_id end and household_id=p_household_id for update;
      if not found or not facility.available then raise exception 'FACILITY_UNAVAILABLE' using errcode='55000'; end if;
      if p_action='booking.create' then
        insert into public.facility_bookings(household_id,facility_id,booking_date,start_hour,booked_by,notes)
        values(p_household_id,facility.id,target_date,target_hour,actor,coalesce(p_input->>'notes','')) returning id into result_id;
      else
        if booking.updated_at<>expected then raise exception 'STALE_VERSION' using errcode='40001'; end if;
        update public.facility_bookings set booking_date=target_date,start_hour=target_hour,notes=coalesce(p_input->>'notes','') where id=booking.id;
      end if;
    end if;

  elsif p_action in ('rule.create','rule.update','rule.archive','rule.restore','rule.acknowledge') then
    if p_action<>'rule.acknowledge' and not admin then raise exception 'ADMIN_REQUIRED' using errcode='42501'; end if;
    if p_action='rule.create' then
      insert into public.household_rules(household_id,created_by) values(p_household_id,actor) returning * into rule;
    else
      select * into rule from public.household_rules where id=entity and household_id=p_household_id for update;
      if not found then raise exception 'RULE_NOT_FOUND' using errcode='P0002'; end if;
    end if;
    result_id:=rule.id;
    if p_action in ('rule.create','rule.update') then
      if p_action='rule.update' then
        if rule.archived_at is not null then raise exception 'RULE_ARCHIVED' using errcode='55000'; end if;
        if rule.updated_at<>expected then raise exception 'STALE_VERSION' using errcode='40001'; end if;
        update public.household_rules set revision=revision+1 where id=rule.id returning * into rule;
      end if;
      insert into public.household_rule_revisions(household_id,rule_id,revision,title,body,category,priority,effective_date,explanation,edited_by)
      values(p_household_id,rule.id,rule.revision,btrim(p_input->>'title'),btrim(p_input->>'body'),p_input->>'category',p_input->>'priority',(p_input->>'effectiveDate')::date,coalesce(p_input->>'explanation',''),actor);
    elsif p_action='rule.archive' then
      if rule.archived_at is not null then raise exception 'RULE_ARCHIVED' using errcode='55000'; end if;
      update public.household_rules set archived_at=now() where id=rule.id;
    elsif p_action='rule.restore' then
      if rule.archived_at is null then raise exception 'RULE_NOT_ARCHIVED' using errcode='55000'; end if;
      update public.household_rules set archived_at=null where id=rule.id;
    else
      if rule.archived_at is not null or rule.revision is distinct from (p_input->>'revision')::integer then raise exception 'REVISION_SUPERSEDED' using errcode='55000'; end if;
      insert into public.household_rule_acknowledgements(household_id,rule_id,revision,user_id)
      values(p_household_id,rule.id,rule.revision,actor) on conflict(rule_id,revision,user_id) do nothing;
      if not found then return result_id; end if;
    end if;

  elsif p_action='member.recover' then
    if not admin then raise exception 'ADMIN_REQUIRED' using errcode='42501'; end if;
    target:=nullif(p_input->>'userId','')::uuid;
    if target is null or exists(select 1 from public.household_members where household_id=p_household_id and user_id=target) then raise exception 'MEMBER_STILL_ACTIVE' using errcode='55000'; end if;
    for req in select * from public.item_requests where household_id=p_household_id and requested_by=target and status in ('pending','approved') order by item_id,id for update loop
      update public.item_requests set status='cancelled' where id=req.id;
    end loop;
    update public.household_issues set assigned_to=null where household_id=p_household_id and assigned_to=target;
    update public.shopping_items set claimed_by=null where household_id=p_household_id and claimed_by=target;
    update public.facility_bookings set cancelled_at=now(),cancelled_by=actor,cancellation_reason='Departed-member recovery' where household_id=p_household_id and booked_by=target and cancelled_at is null and (booking_date+make_interval(hours=>start_hour))>now() at time zone 'Asia/Kuala_Lumpur';
    result_id:=target;
  else raise exception 'UNKNOWN_RESOURCE_ACTION' using errcode='22023';
  end if;

  insert into public.household_resource_activity(household_id,actor_id,actor_name,action,entity_id,details)
  values(p_household_id,actor,name_snapshot,p_action,result_id,
    -- Only server-selected business fields enter immutable history. Never store
    -- arbitrary payloads, credentials, claimed actor names or roles.
    jsonb_strip_nulls(jsonb_build_object('note',left(coalesce(p_input->>'note',p_input->>'reason',p_input->>'explanation'),2000),'status',p_input->>'status','name',left(coalesce(p_input->>'name',p_input->>'title'),120),'delta',p_input->>'delta','assigneeId',p_input->>'assigneeId') || history_details));
  return result_id;
end $$;
revoke all on function public.household_resource_action(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.household_resource_action(uuid,text,jsonb) to authenticated;

create function public.household_resource_snapshot(p_household_id uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
begin
  if auth.uid() is null or not public.is_household_member(p_household_id) then raise exception 'NOT_AUTHORISED' using errcode='42501'; end if;
  return jsonb_build_object(
    'items',(select coalesce(jsonb_agg(t order by t.created_at),'[]'::jsonb) from public.household_items t where household_id=p_household_id),
    'requests',(select coalesce(jsonb_agg(t order by t.created_at desc),'[]'::jsonb) from public.item_requests t where household_id=p_household_id),
    'issues',(select coalesce(jsonb_agg(t order by t.created_at desc),'[]'::jsonb) from public.household_issues t where household_id=p_household_id),
    'activity',(select coalesce(jsonb_agg(t order by t.created_at desc),'[]'::jsonb) from (select * from public.household_resource_activity where household_id=p_household_id order by created_at desc limit 200) t),
    'lists',(select coalesce(jsonb_agg(t order by t.created_at),'[]'::jsonb) from public.shopping_lists t where household_id=p_household_id),
    'shopping',(select coalesce(jsonb_agg(t order by t.created_at),'[]'::jsonb) from public.shopping_items t where household_id=p_household_id),
    'facilities',(select coalesce(jsonb_agg(t order by t.created_at),'[]'::jsonb) from public.household_facilities t where household_id=p_household_id),
    'bookings',(select coalesce(jsonb_agg(t order by t.booking_date,t.start_hour),'[]'::jsonb) from public.facility_bookings t where household_id=p_household_id),
    'rules',(select coalesce(jsonb_agg(t order by t.created_at),'[]'::jsonb) from public.household_rules t where household_id=p_household_id),
    'revisions',(select coalesce(jsonb_agg(t order by t.revision),'[]'::jsonb) from public.household_rule_revisions t where household_id=p_household_id),
    'acknowledgements',(select coalesce(jsonb_agg(t order by t.created_at),'[]'::jsonb) from public.household_rule_acknowledgements t where household_id=p_household_id)
  );
end $$;
revoke all on function public.household_resource_snapshot(uuid) from public,anon,authenticated;
grant execute on function public.household_resource_snapshot(uuid) to authenticated;

COMMIT;
