-- Phase B: read-only post-deployment catalogue and effective privilege audit.
-- Behavioural tests are separate; this file does not assert that RLS works.
select c.relname,c.relrowsecurity from pg_class c where c.oid in
('public.profiles'::regclass,'public.households'::regclass,'public.household_members'::regclass,'public.household_invitations'::regclass);
select tablename,policyname,cmd,roles,qual,with_check from pg_policies where schemaname='public' order by tablename,policyname;
-- Expected 6 policies: profiles SELECT/UPDATE; households SELECT/UPDATE;
-- household_members SELECT; household_invitations SELECT.
select conrelid::regclass,conname,pg_get_constraintdef(oid) from pg_constraint where connamespace='public'::regnamespace;
select indexname,indexdef from pg_indexes where schemaname='public';
select tgrelid::regclass,tgname,pg_get_triggerdef(oid) from pg_trigger where not tgisinternal and tgrelid in ('public.profiles'::regclass,'public.households'::regclass,'public.household_members'::regclass,'auth.users'::regclass);
select r,t,has_table_privilege(r,'public.'||t,'SELECT') as table_select,
 has_table_privilege(r,'public.'||t,'INSERT') as table_insert,
 has_table_privilege(r,'public.'||t,'UPDATE') as table_update,
 has_table_privilege(r,'public.'||t,'DELETE') as table_delete
from unnest(array['anon','authenticated','service_role']) r cross join
unnest(array['profiles','households','household_members','household_invitations']) t;
select r,c,has_column_privilege(r,'public.profiles',c,'SELECT') as can_read,
has_column_privilege(r,'public.profiles',c,'UPDATE') as can_update
from unnest(array['anon','authenticated']) r cross join unnest(array['id','full_name','email','avatar_url','created_at','updated_at']) c;
select p.oid::regprocedure,p.prosecdef,p.proconfig,
has_function_privilege('authenticated',p.oid,'EXECUTE') as authenticated_execute,
has_function_privilege('anon',p.oid,'EXECUTE') as anon_execute,
exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where a.grantee=0 and a.privilege_type='EXECUTE') as public_execute
from pg_proc p where p.pronamespace='public'::regnamespace;
-- PUBLIC is ACL grantee 0, not a role name passed to has_function_privilege.
select viewname,definition from pg_views where schemaname='public' and viewname='public_profiles';

-- Executable assertions; catalogue output above remains useful for review.
do $$
declare actual text[]; expected text[]:=array[
 'household_invitations.household_invitations_select_admin',
 'household_members.household_members_select_member',
 'households.households_select_member','households.households_update_admin',
 'profiles.profiles_select_own_or_housemate','profiles.profiles_update_own'];
begin
 select array_agg(tablename||'.'||policyname order by tablename,policyname)
 into actual from pg_policies where schemaname='public' and tablename in
 ('profiles','households','household_members','household_invitations');
 if actual is distinct from expected then raise exception 'POLICY_MATRIX_MISMATCH: %',actual; end if;
 if exists(select 1 from pg_class where oid in ('public.profiles'::regclass,
 'public.households'::regclass,'public.household_members'::regclass,
 'public.household_invitations'::regclass) and not relrowsecurity) then
   raise exception 'RLS_DISABLED'; end if;
 if has_column_privilege('authenticated','public.profiles','email','SELECT') or
 has_column_privilege('authenticated','public.households','created_by','UPDATE') or
 has_column_privilege('authenticated','public.household_members','role','UPDATE') or
 has_table_privilege('authenticated','public.household_invitations','INSERT') or
 has_table_privilege('authenticated','public.household_invitations','DELETE') then
   raise exception 'CLIENT_PRIVILEGES_TOO_BROAD'; end if;
 if not has_column_privilege('authenticated','public.profiles','full_name','UPDATE') or
 not has_column_privilege('authenticated','public.households','name','UPDATE') then
   raise exception 'EXPECTED_CLIENT_PRIVILEGES_MISSING'; end if;
 if exists(select 1 from pg_proc where pronamespace='public'::regnamespace and prosecdef
 and proname in ('create_household','accept_household_invitation','transfer_ownership','manage_household_member','revoke_household_invitation')
 and (has_function_privilege('anon',oid,'EXECUTE') or not coalesce(proconfig @> array['search_path=""'],false))) then
   raise exception 'UNSAFE_RPC_CONFIGURATION'; end if;
end $$;
