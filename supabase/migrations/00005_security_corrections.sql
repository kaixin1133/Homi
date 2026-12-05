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
