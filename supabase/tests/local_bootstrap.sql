-- LOCAL DISPOSABLE PostgreSQL ONLY. Not a replacement for Supabase Auth.
-- Run as cluster administrator in a dedicated, empty test database.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create schema extensions;
create table auth.users (
 id uuid primary key,
 email text,
 raw_user_meta_data jsonb not null default '{}'::jsonb
);
create or replace function auth.uid() returns uuid language sql stable as $$
 select (nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid
$$;
grant usage on schema public,auth,extensions to anon,authenticated,service_role;
grant execute on function auth.uid() to anon,authenticated,service_role;
alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
alter default privileges in schema public grant all on functions to anon,authenticated,service_role;
-- Roles are cluster-wide: on a second database skip CREATE ROLE statements.
-- No JWT verification, GoTrue, REST, Storage or signup API is simulated.
