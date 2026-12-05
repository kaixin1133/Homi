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
