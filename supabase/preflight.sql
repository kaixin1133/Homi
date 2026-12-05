-- Remote SQL Editor: READ ONLY. Run the entire script; share result grids,
-- not project credentials. This script creates/modifies no objects or rows.
begin read only;
select current_database() as database_name, current_setting('server_version') as postgres_version,
 current_setting('server_version_num')::integer >= 150000 as supports_security_invoker;
select n.nspname as schema_name,c.relname,c.relkind,c.relrowsecurity
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relname in
('profiles','households','household_members','household_invitations','public_profiles') order by c.relname;
select p.oid::regprocedure as signature,p.prosecdef,p.proconfig
from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'
and p.proname in ('set_updated_at','is_household_member','is_household_admin','can_manage_member','can_delete_member','create_household','accept_household_invitation','transfer_ownership','protect_member_identity','create_household_invitation','revoke_household_invitation','manage_household_member','get_own_email','guard_household_ownership','assert_household_has_owner','handle_new_user') order by p.proname;
select to_regclass('supabase_migrations.schema_migrations') as migration_history_table;
-- SQL Editor installations may have no CLI migration-history entries.
-- Absence of history alone NEVER establishes a fresh database.
select case when to_regclass('supabase_migrations.schema_migrations') is null
then null else query_to_xml('select version from supabase_migrations.schema_migrations order by version',true,false,'') end as applied_migration_versions;
select rolname,rolsuper,rolinherit,rolbypassrls from pg_roles
where rolname in ('anon','authenticated','service_role') order by rolname;
select parent.rolname as inherited_role,child.rolname as member_role
from pg_auth_members m join pg_roles parent on parent.oid=m.roleid join pg_roles child on child.oid=m.member
where child.rolname in ('anon','authenticated','service_role');
select a.name,a.default_version,a.installed_version,e.extnamespace::regnamespace as installed_schema
from pg_available_extensions a left join pg_extension e on e.extname=a.name
where a.name in ('citext','pgcrypto') order by a.name;
select count(*) as existing_auth_users from auth.users;
select schemaname,tablename from pg_tables where schemaname in ('public','supabase_migrations') order by schemaname,tablename;
select schemaname,tablename,policyname,cmd from pg_policies where schemaname='public' order by tablename,policyname;
select t.tgname,t.tgrelid::regclass,pg_get_triggerdef(t.oid) as definition
from pg_trigger t where not t.tgisinternal and
(t.tgrelid='auth.users'::regclass or t.tgrelid in
(select c.oid from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname in ('profiles','households','household_members','household_invitations')));
commit;
