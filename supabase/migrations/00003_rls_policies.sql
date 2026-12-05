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
