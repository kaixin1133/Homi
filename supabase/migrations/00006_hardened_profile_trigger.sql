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
