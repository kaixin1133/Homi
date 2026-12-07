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

COMMIT;
