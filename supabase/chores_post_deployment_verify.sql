-- Homi Chores 00020-00024: read-only post-deployment catalogue/privilege verification.
-- Run ONLY after Developer 01 has explicitly approved and deployed 00020-00024.
-- Safe for Supabase SQL Editor: this script performs no DDL, DML, account creation,
-- migration-ledger writes, or test-fixture mutations. It does not prove GoTrue,
-- PostgREST, real-user RLS behaviour, or replace the real-account acceptance plan.

do $verify$
declare
  v_table text;
  v_priv text;
  v_fn text;
  v_oid oid;
  v_viewdef text;
  v_qual text;
  v_trigger text;
  v_expected_table text;
  v_constraint text;
begin
  -- Required relations and RLS.
  foreach v_table in array array[
    'chores', 'chore_assignments', 'chore_availability', 'chore_exchanges'
  ] loop
    v_oid := to_regclass(format('public.%I', v_table));
    if v_oid is null then
      raise exception 'CHORES_VERIFY_MISSING_TABLE: public.%', v_table;
    end if;
    if not exists (
      select 1 from pg_class c
      where c.oid = v_oid and c.relkind = 'r' and c.relrowsecurity
    ) then
      raise exception 'CHORES_VERIFY_RLS_NOT_ENABLED: public.%', v_table;
    end if;
  end loop;

  -- Availability must be read through the reason-masked security-barrier view.
  v_oid := to_regclass('public.chore_availability_visible');
  if v_oid is null then
    raise exception 'CHORES_VERIFY_MISSING_VIEW: public.chore_availability_visible';
  end if;
  if not coalesce((
    select c.reloptions @> array['security_barrier=true']
    from pg_class c where c.oid = v_oid and c.relkind = 'v'
  ), false) then
    raise exception 'CHORES_VERIFY_VIEW_NOT_SECURITY_BARRIER';
  end if;
  v_viewdef := pg_get_viewdef(v_oid, true);
  if v_viewdef not ilike '%auth.uid()%'
     or v_viewdef not ilike '%is_household_admin%'
     or v_viewdef not ilike '%is_household_member%'
     or v_viewdef not ilike '%else null%' then
    raise exception 'CHORES_VERIFY_AVAILABILITY_REASON_MASKING_MISMATCH';
  end if;

  -- Required RLS policies.
  for v_table, v_fn in
    select * from (values
      ('chores', 'chores_select_member'),
      ('chore_assignments', 'chore_assignments_select_member'),
      ('chore_availability', 'chore_availability_select_member'),
      ('chore_exchanges', 'chore_exchanges_select_participant')
    ) as expected(table_name, policy_name)
  loop
    select p.qual into v_qual
    from pg_policies p
    where p.schemaname = 'public'
      and p.tablename = v_table
      and p.policyname = v_fn
      and p.cmd = 'SELECT'
      and 'authenticated' = any(p.roles);
    if v_qual is null or v_qual not ilike '%is_household_member%' then
      raise exception 'CHORES_VERIFY_MISSING_OR_UNSAFE_POLICY: %.%', v_table, v_fn;
    end if;
    if v_table = 'chore_exchanges'
       and (v_qual not ilike '%requester_id%' or v_qual not ilike '%target_member_id%') then
      raise exception 'CHORES_VERIFY_EXCHANGE_POLICY_NOT_PARTICIPANT_SCOPED';
    end if;
  end loop;

  -- No application role may write directly to the Chores base tables.
  foreach v_table in array array[
    'chores', 'chore_assignments', 'chore_availability', 'chore_exchanges'
  ] loop
    foreach v_priv in array array[
      'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'
    ] loop
      if has_table_privilege('anon', format('public.%I', v_table), v_priv)
         or has_table_privilege('authenticated', format('public.%I', v_table), v_priv) then
        raise exception 'CHORES_VERIFY_DIRECT_WRITE_PRIVILEGE: %.%', v_table, v_priv;
      end if;
    end loop;
    if has_table_privilege('anon', format('public.%I', v_table), 'SELECT') then
      raise exception 'CHORES_VERIFY_ANON_SELECT: public.%', v_table;
    end if;
  end loop;

  -- The reason-masked availability view is a read surface only as well.
  foreach v_priv in array array[
    'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'
  ] loop
    if has_table_privilege('anon', 'public.chore_availability_visible', v_priv)
       or has_table_privilege('authenticated', 'public.chore_availability_visible', v_priv) then
      raise exception 'CHORES_VERIFY_VIEW_WRITE_PRIVILEGE: public.chore_availability_visible.%', v_priv;
    end if;
  end loop;

  -- Authenticated users read the two ordinary tables, exchange rows under RLS,
  -- and the safe availability view; they cannot read the base availability table.
  if not has_table_privilege('authenticated', 'public.chores', 'SELECT')
     or not has_table_privilege('authenticated', 'public.chore_assignments', 'SELECT')
     or not has_table_privilege('authenticated', 'public.chore_exchanges', 'SELECT')
     or not has_table_privilege('authenticated', 'public.chore_availability_visible', 'SELECT') then
    raise exception 'CHORES_VERIFY_EXPECTED_SELECT_GRANT_MISSING';
  end if;
  if has_table_privilege('authenticated', 'public.chore_availability', 'SELECT')
     or has_table_privilege('anon', 'public.chore_availability_visible', 'SELECT') then
    raise exception 'CHORES_VERIFY_AVAILABILITY_READ_GRANT_MISMATCH';
  end if;

  -- Public business RPCs: authenticated EXECUTE, no anon/PUBLIC-inherited EXECUTE.
  for v_fn in
    select unnest(array[
      'public.create_chore(uuid, text, text, integer, date, text, uuid)',
      'public.update_chore(uuid, text, text, integer, date, text, uuid, timestamp with time zone)',
      'public.assign_chore_occurrence(uuid, date, uuid, uuid, text)',
      'public.complete_chore_assignment(uuid)',
      'public.get_chore_contribution_totals(uuid)',
      'public.submit_availability(uuid, date, date, text, text)',
      'public.decide_availability(uuid, boolean)',
      'public.withdraw_availability(uuid)',
      'public.revoke_availability(uuid)',
      'public.archive_chore(uuid)',
      'public.request_chore_exchange(uuid, uuid, uuid)',
      'public.accept_chore_exchange(uuid)',
      'public.reject_chore_exchange(uuid)',
      'public.cancel_chore_exchange(uuid)'
    ])
  loop
    v_oid := to_regprocedure(v_fn);
    if v_oid is null then
      raise exception 'CHORES_VERIFY_MISSING_RPC: %', v_fn;
    end if;
    if has_function_privilege('anon', v_oid, 'EXECUTE')
       or not has_function_privilege('authenticated', v_oid, 'EXECUTE') then
      raise exception 'CHORES_VERIFY_RPC_GRANT_MISMATCH: %', v_fn;
    end if;
    if not exists (
      select 1 from pg_proc p
      where p.oid = v_oid
        and p.prosecdef
        and coalesce(p.proconfig, array[]::text[]) @> array['search_path=""']
    ) then
      raise exception 'CHORES_VERIFY_RPC_NOT_SECURITY_DEFINER_WITH_EMPTY_SEARCH_PATH: %', v_fn;
    end if;
  end loop;

  -- Internal and trigger helpers must not be client-callable.
  for v_fn in
    select unnest(array[
      'public.chores_lock_household(uuid)',
      'public.chores_occurs_on(date, text, date)',
      'public.chores_member_excluded_on(uuid, uuid, date)',
      'public.chores_today_myt()',
      'public.chores_clean_text(text)',
      'public.chores_assert_chore_fields(text, text, integer, date, text)',
      'public.chores_guard()',
      'public.chore_assignments_guard()',
      'public.chore_availability_guard()',
      'public.chores_release_departed_member()',
      'public.chore_exchanges_guard()',
      'public.chores_expire_departed_member_exchanges()'
    ])
  loop
    v_oid := to_regprocedure(v_fn);
    if v_oid is null then
      raise exception 'CHORES_VERIFY_MISSING_INTERNAL_FUNCTION: %', v_fn;
    end if;
    if has_function_privilege('anon', v_oid, 'EXECUTE')
       or has_function_privilege('authenticated', v_oid, 'EXECUTE') then
      raise exception 'CHORES_VERIFY_CLIENT_EXECUTE_ON_INTERNAL_FUNCTION: %', v_fn;
    end if;
  end loop;

  -- Expected active triggers and their target relations.
  for v_trigger, v_expected_table in
    select * from (values
      ('chores_set_updated_at', 'chores'),
      ('chore_assignments_set_updated_at', 'chore_assignments'),
      ('chore_availability_set_updated_at', 'chore_availability'),
      ('chores_guard_row', 'chores'),
      ('chore_assignments_guard_row', 'chore_assignments'),
      ('chore_availability_guard_row', 'chore_availability'),
      ('household_members_release_chores', 'household_members'),
      ('chore_exchanges_guard_row', 'chore_exchanges'),
      ('chore_exchanges_set_updated_at', 'chore_exchanges'),
      ('household_members_expire_chore_exchanges', 'household_members')
    ) as expected(trigger_name, table_name)
  loop
    if not exists (
      select 1
      from pg_trigger t
      join pg_class c on c.oid = t.tgrelid
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relname = v_expected_table
        and t.tgname = v_trigger
        and not t.tgisinternal
        and t.tgenabled <> 'D'
    ) then
      raise exception 'CHORES_VERIFY_MISSING_OR_DISABLED_TRIGGER: % on public.%', v_trigger, v_expected_table;
    end if;
  end loop;

  -- Key uniqueness and household-composite constraints.
  for v_constraint, v_table in
    select * from (values
      ('chore_assignments_occurrence_uq', 'chore_assignments'),
      ('chore_assignments_id_household_uq', 'chore_assignments'),
      ('chore_exchanges_offered_fk', 'chore_exchanges'),
      ('chore_exchanges_wanted_fk', 'chore_exchanges')
    ) as expected(constraint_name, table_name)
  loop
    if not exists (
      select 1
      from pg_constraint c
      join pg_class r on r.oid = c.conrelid
      join pg_namespace n on n.oid = r.relnamespace
      where n.nspname = 'public'
        and r.relname = v_table
        and c.conname = v_constraint
        and c.convalidated
    ) then
      raise exception 'CHORES_VERIFY_MISSING_OR_UNVALIDATED_CONSTRAINT: % on public.%', v_constraint, v_table;
    end if;
  end loop;

  raise notice 'PASS: Chores tables, RLS, policies, view, grants, RPC signatures, helper privileges, triggers and key constraints verified.';
end
$verify$;

-- Informational only. The migration history has a separate reconciliation gate.
select to_regclass('supabase_migrations.schema_migrations') as migration_ledger_relation;
