-- Homi hosted Finance ACL hardening proposal.
-- STATUS: NOT EXECUTED. This file is an operator-reviewed proposal only.
-- Target inspected: Homi / PostgreSQL 17.12.
--
-- Purpose:
-- Remove excessive TRUNCATE, REFERENCES, TRIGGER and MAINTAIN privileges
-- from client-facing/service roles on the seven existing Finance tables.
--
-- Safety:
-- - Does not change row data, table definitions, RLS, policies, functions,
--   sequences, or SELECT/INSERT/UPDATE/DELETE grants.
-- - Requires a schema-only backup and independent review first.
-- - Run only against the verified Homi project after explicit approval.
-- - Stop if any expected relation is missing, is not a table, is not owned
--   by postgres, or no longer has RLS enabled.
-- - PostgreSQL 17+ is required for the MAINTAIN privilege.

begin;

do $preflight$
declare
  v_table text;
  v_owner text;
  v_rls boolean;
  v_expected text[] := array[
    'finance_expenses',
    'finance_expense_allocations',
    'finance_utility_bills',
    'finance_utility_bill_participants',
    'finance_utility_bill_allocations',
    'finance_payments',
    'finance_budgets'
  ];
begin
  if current_user <> 'postgres' then
    raise exception 'FINANCE_ACL_PREFLIGHT: expected current_user postgres, got %', current_user;
  end if;

  foreach v_table in array v_expected loop
    select pg_get_userbyid(c.relowner), c.relrowsecurity
      into v_owner, v_rls
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and c.relname = v_table
       and c.relkind = 'r';

    if not found then
      raise exception 'FINANCE_ACL_PREFLIGHT: expected public.% table is missing or not a table', v_table;
    end if;

    if v_owner <> 'postgres' then
      raise exception 'FINANCE_ACL_PREFLIGHT: public.% owner changed to %', v_table, v_owner;
    end if;

    if v_rls is distinct from true then
      raise exception 'FINANCE_ACL_PREFLIGHT: RLS is not enabled on public.%', v_table;
    end if;
  end loop;
end
$preflight$;

revoke truncate, references, trigger, maintain
  on table
    public.finance_expenses,
    public.finance_expense_allocations,
    public.finance_utility_bills,
    public.finance_utility_bill_participants,
    public.finance_utility_bill_allocations,
    public.finance_payments,
    public.finance_budgets
  from public, anon, authenticated, service_role;

do $verify$
declare
  v_table text;
  v_privilege text;
  v_role text;
  v_tables text[] := array[
    'finance_expenses',
    'finance_expense_allocations',
    'finance_utility_bills',
    'finance_utility_bill_participants',
    'finance_utility_bill_allocations',
    'finance_payments',
    'finance_budgets'
  ];
  v_roles text[] := array['anon', 'authenticated', 'service_role'];
  v_privileges text[] := array['TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN'];
begin
  foreach v_table in array v_tables loop
    foreach v_role in array v_roles loop
      foreach v_privilege in array v_privileges loop
        if has_table_privilege(v_role, format('public.%I', v_table), v_privilege) then
          raise exception 'FINANCE_ACL_VERIFY_FAILED: role % retains % on public.%', v_role, v_privilege, v_table;
        end if;
      end loop;
    end loop;
  end loop;
end
$verify$;

commit;
