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
