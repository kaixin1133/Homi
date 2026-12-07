-- LOCAL DISPOSABLE PostgreSQL ONLY. Never run on the managed Supabase project.
-- Behavioural checks for Chore Exchange migration 00024 (cases B01-B22 of
-- docs/CHORES_EXCHANGE_00024_IMPLEMENTATION_PLAN.md). Run after
-- supabase/tests/local_bootstrap.sql and ALL migrations (00001-00024) in a
-- dedicated, empty test database. Everything runs in one transaction and is
-- rolled back. Single-session only: concurrency cases R01-R17 run from
-- scripts/validate-postgresql.mjs.
begin;

-- ---------------------------------------------------------------- helpers
create function pg_temp.x_expect_error(statement text, expected_state text, expected_message text default null)
returns void language plpgsql as $$
declare actual_state text; actual_message text;
begin
  begin execute statement;
  exception when others then
    get stacked diagnostics actual_state = returned_sqlstate, actual_message = message_text;
    if actual_state = expected_state and (expected_message is null or actual_message = expected_message) then return; end if;
    raise exception 'WRONG_ERROR for %: got % %, expected % %', statement, actual_state, actual_message, expected_state, coalesce(expected_message, '');
  end;
  raise exception 'EXPECTED_ERROR_NOT_RAISED: %', statement;
end $$;

create function pg_temp.x_check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if p_ok is distinct from true then raise exception 'CHECK_FAILED: %', p_label; end if;
end $$;

-- Named values live in transaction-local settings x.<name>.
create function pg_temp.v(p_name text) returns uuid language sql as $$
  select current_setting('x.' || p_name)::uuid
$$;
create function pg_temp.setv(p_name text, p_value uuid) returns uuid language sql as $$
  select set_config('x.' || p_name, p_value::text, true)::uuid
$$;

-- Act as a named user (null = unauthenticated).
create function pg_temp.as_(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
    case when p_user is null then '' else json_build_object('sub', pg_temp.v(p_user), 'role', 'authenticated')::text end, true)
$$;

-- One-time chore in a household, created by its owner, assigned to p_assignee
-- on p_date. Returns the occurrence (assignment) id.
create function pg_temp.mk(p_assignee text, p_date date, p_points integer default 10,
                           p_household text default 'H1', p_actor text default 'O')
returns uuid language plpgsql as $$
declare v_chore uuid; v_id uuid;
begin
  perform pg_temp.as_(p_actor);
  v_chore := public.create_chore(pg_temp.v(p_household), 'Exchange fixture', null, p_points, p_date,
                                 'one-time', case when p_assignee is null then null else pg_temp.v(p_assignee) end);
  select id into v_id from public.chore_assignments where chore_id = v_chore;
  return v_id;
end $$;

-- Availability period for p_member in H1, driven through the 00022 RPCs to
-- the requested final state: pending, approved, rejected, withdrawn, revoked.
create function pg_temp.avail(p_member text, p_from date, p_to date, p_mode text, p_state text)
returns uuid language plpgsql as $$
declare v_id uuid;
begin
  perform pg_temp.as_(p_member);
  v_id := public.submit_availability(pg_temp.v('H1'), p_from, p_to, p_mode,
                                     case when p_mode = 'other' then 'Family matter' end);
  if p_state = 'withdrawn' then
    perform public.withdraw_availability(v_id);
  elsif p_state in ('approved', 'rejected', 'revoked') then
    perform pg_temp.as_('O');
    perform public.decide_availability(v_id, p_state <> 'rejected');
    if p_state = 'revoked' then perform public.revoke_availability(v_id); end if;
  end if;
  return v_id;
end $$;

-- Read helpers. They are called after `reset role` (superuser), so they see
-- every row regardless of RLS.
create function pg_temp.owner_of(p_assignment uuid) returns uuid language sql as $$
  select assignee_id from public.chore_assignments where id = p_assignment
$$;
create function pg_temp.status_of(p_exchange uuid) returns text language sql as $$
  select status from public.chore_exchanges where id = p_exchange
$$;

-- ---------------------------------------------------------------- fixture
-- H1: owner O, admin A, members M1-M5. H2: owner X.
select pg_temp.setv('O',  '30000000-0000-0000-0000-0000000000a0');
select pg_temp.setv('A',  '30000000-0000-0000-0000-0000000000a1');
select pg_temp.setv('M1', '30000000-0000-0000-0000-000000000001');
select pg_temp.setv('M2', '30000000-0000-0000-0000-000000000002');
select pg_temp.setv('M3', '30000000-0000-0000-0000-000000000003');
select pg_temp.setv('M4', '30000000-0000-0000-0000-000000000004');
select pg_temp.setv('M5', '30000000-0000-0000-0000-000000000005');
select pg_temp.setv('X',  '30000000-0000-0000-0000-0000000000e0');

insert into auth.users(id, email)
select pg_temp.v(n), lower(n) || '-exchange@example.invalid'
  from unnest(array['O', 'A', 'M1', 'M2', 'M3', 'M4', 'M5', 'X']) as n;

set local role authenticated;
select pg_temp.as_('O');
select pg_temp.setv('H1', public.create_household('Exchange test'));
select pg_temp.as_('X');
select pg_temp.setv('H2', public.create_household('Exchange other'));
reset role;
insert into public.household_members(household_id, user_id, role)
select pg_temp.v('H1'), pg_temp.v(n), case when n = 'A' then 'admin' else 'member' end
  from unnest(array['A', 'M1', 'M2', 'M3', 'M4', 'M5']) as n;
set local role authenticated;

-- ================================================================ B01 + B21: hand-over, captured facts
select pg_temp.setv('a01', pg_temp.mk('M1', '2099-01-05', 10));
reset role;
select set_config('x.a01_source', (select source from public.chore_assignments where id = pg_temp.v('a01')), true);
set local role authenticated;
select pg_temp.as_('M1');
select pg_temp.setv('e01', public.request_chore_exchange(pg_temp.v('a01'), pg_temp.v('M2')));
reset role;
select pg_temp.x_check((select status = 'pending' and requester_id = pg_temp.v('M1') and target_member_id = pg_temp.v('M2')
    and offered_assignment_id = pg_temp.v('a01') and wanted_assignment_id is null
    and offered_due_date = '2099-01-05' and offered_workload_points = 10
    and wanted_due_date is null and wanted_workload_points is null
    and requested_date = public.chores_today_myt() and decided_date is null and decided_at is null
  from public.chore_exchanges where id = pg_temp.v('e01')), 'B21 hand-over row and captured facts');
set local role authenticated;
select pg_temp.as_('M2');
select pg_temp.x_check(public.accept_chore_exchange(pg_temp.v('e01')) = 'accepted', 'B01 accept returns accepted');
reset role;
select pg_temp.x_check((select assignee_id = pg_temp.v('M2') and due_date = '2099-01-05' and workload_points = 10
    and source = current_setting('x.a01_source') and completed_date is null
  from public.chore_assignments where id = pg_temp.v('a01')), 'B01 owner moved; facts and row id preserved');
select pg_temp.x_check((select status = 'accepted' and decided_date = public.chores_today_myt() and decided_at is not null
  from public.chore_exchanges where id = pg_temp.v('e01')), 'B01 exchange accepted with decision columns');
set local role authenticated;

-- ================================================================ B02: two-way swap
select pg_temp.setv('a02', pg_temp.mk('M1', '2099-01-06', 10));
select pg_temp.setv('w02', pg_temp.mk('M2', '2099-01-07', 20));
select pg_temp.as_('M1');
select pg_temp.setv('e02', public.request_chore_exchange(pg_temp.v('a02'), pg_temp.v('M2'), pg_temp.v('w02')));
reset role;
select pg_temp.x_check((select wanted_assignment_id = pg_temp.v('w02') and wanted_due_date = '2099-01-07'
    and wanted_workload_points = 20 from public.chore_exchanges where id = pg_temp.v('e02')), 'B21 swap captured facts');
set local role authenticated;
select pg_temp.as_('M2');
select pg_temp.x_check(public.accept_chore_exchange(pg_temp.v('e02')) = 'accepted', 'B02 swap accepted');
reset role;
select pg_temp.x_check(pg_temp.owner_of(pg_temp.v('a02')) = pg_temp.v('M2')
  and pg_temp.owner_of(pg_temp.v('w02')) = pg_temp.v('M1'), 'B02 both owners changed');
select pg_temp.x_check((select bool_and(workload_points = case when id = pg_temp.v('a02') then 10 else 20 end)
  from public.chore_assignments where id in (pg_temp.v('a02'), pg_temp.v('w02'))), 'B02 points unchanged');
set local role authenticated;

-- ================================================================ B03: reject and cancel are final
select pg_temp.setv('a03', pg_temp.mk('M1', '2099-01-08'));
select pg_temp.as_('M1');
select pg_temp.setv('e03', public.request_chore_exchange(pg_temp.v('a03'), pg_temp.v('M2')));
select pg_temp.as_('M2');
select public.reject_chore_exchange(pg_temp.v('e03'));
select pg_temp.x_expect_error(format('select public.reject_chore_exchange(%L)', pg_temp.v('e03')), '55000', 'EXCHANGE_NOT_PENDING');
select pg_temp.x_expect_error(format('select public.accept_chore_exchange(%L)', pg_temp.v('e03')), '55000', 'EXCHANGE_NOT_PENDING');
select pg_temp.as_('M1');
select pg_temp.x_expect_error(format('select public.cancel_chore_exchange(%L)', pg_temp.v('e03')), '55000', 'EXCHANGE_NOT_PENDING');
-- A new offer for the same occurrence is allowed once the old one is decided.
select pg_temp.setv('e03b', public.request_chore_exchange(pg_temp.v('a03'), pg_temp.v('M2')));
select public.cancel_chore_exchange(pg_temp.v('e03b'));
select pg_temp.x_expect_error(format('select public.cancel_chore_exchange(%L)', pg_temp.v('e03b')), '55000', 'EXCHANGE_NOT_PENDING');
reset role;
select pg_temp.x_check(pg_temp.status_of(pg_temp.v('e03')) = 'rejected' and pg_temp.status_of(pg_temp.v('e03b')) = 'cancelled',
  'B03 rejected and cancelled');
select pg_temp.x_check(pg_temp.owner_of(pg_temp.v('a03')) = pg_temp.v('M1'), 'B03 nothing moved');
set local role authenticated;

-- ================================================================ B04: wrong caller
select pg_temp.setv('a04', pg_temp.mk('M1', '2099-01-09'));
select pg_temp.as_('M1');
select pg_temp.setv('e04', public.request_chore_exchange(pg_temp.v('a04'), pg_temp.v('M2')));
select pg_temp.as_('M3');
select pg_temp.x_expect_error(format('select public.accept_chore_exchange(%L)', pg_temp.v('e04')), '42501', 'NOT_AUTHORISED');
select pg_temp.x_expect_error(format('select public.reject_chore_exchange(%L)', pg_temp.v('e04')), '42501', 'NOT_AUTHORISED');
select pg_temp.x_expect_error(format('select public.cancel_chore_exchange(%L)', pg_temp.v('e04')), '42501', 'NOT_AUTHORISED');
select pg_temp.as_('O');
select pg_temp.x_expect_error(format('select public.accept_chore_exchange(%L)', pg_temp.v('e04')), '42501', 'NOT_AUTHORISED');
select pg_temp.x_expect_error(format('select public.cancel_chore_exchange(%L)', pg_temp.v('e04')), '42501', 'NOT_AUTHORISED');
select pg_temp.as_('M2');
select pg_temp.x_expect_error(format('select public.cancel_chore_exchange(%L)', pg_temp.v('e04')), '42501', 'NOT_AUTHORISED');
select pg_temp.as_('M1');
select pg_temp.x_expect_error(format('select public.accept_chore_exchange(%L)', pg_temp.v('e04')), '42501', 'NOT_AUTHORISED');
select pg_temp.x_expect_error(format('select public.reject_chore_exchange(%L)', pg_temp.v('e04')), '42501', 'NOT_AUTHORISED');

-- ================================================================ B05: non-member, unauthenticated, not found, invalid
select pg_temp.as_('X');
select pg_temp.x_expect_error(format('select public.accept_chore_exchange(%L)', pg_temp.v('e04')), '42501', 'NOT_AUTHORISED');
select pg_temp.x_expect_error(format('select public.reject_chore_exchange(%L)', pg_temp.v('e04')), '42501', 'NOT_AUTHORISED');
select pg_temp.x_expect_error(format('select public.cancel_chore_exchange(%L)', pg_temp.v('e04')), '42501', 'NOT_AUTHORISED');
select pg_temp.x_expect_error(format('select public.request_chore_exchange(%L, %L)', pg_temp.v('a04'), pg_temp.v('M2')), '42501', 'NOT_AUTHORISED');
select pg_temp.as_(null);
select pg_temp.x_expect_error(format('select public.request_chore_exchange(%L, %L)', pg_temp.v('a04'), pg_temp.v('M2')), '28000', 'AUTHENTICATION_REQUIRED');
select pg_temp.x_expect_error(format('select public.accept_chore_exchange(%L)', pg_temp.v('e04')), '28000', 'AUTHENTICATION_REQUIRED');
select pg_temp.x_expect_error(format('select public.reject_chore_exchange(%L)', pg_temp.v('e04')), '28000', 'AUTHENTICATION_REQUIRED');
select pg_temp.x_expect_error(format('select public.cancel_chore_exchange(%L)', pg_temp.v('e04')), '28000', 'AUTHENTICATION_REQUIRED');
select pg_temp.as_('M1');
select pg_temp.x_expect_error('select public.accept_chore_exchange(gen_random_uuid())', 'P0002', 'EXCHANGE_NOT_FOUND');
select pg_temp.x_expect_error('select public.reject_chore_exchange(gen_random_uuid())', 'P0002', 'EXCHANGE_NOT_FOUND');
select pg_temp.x_expect_error('select public.cancel_chore_exchange(gen_random_uuid())', 'P0002', 'EXCHANGE_NOT_FOUND');
select pg_temp.x_expect_error(format('select public.request_chore_exchange(gen_random_uuid(), %L)', pg_temp.v('M2')), 'P0002', 'ASSIGNMENT_NOT_FOUND');
select pg_temp.x_expect_error(format('select public.request_chore_exchange(null, %L)', pg_temp.v('M2')), '22023', 'INVALID_EXCHANGE');
select pg_temp.x_expect_error(format('select public.request_chore_exchange(%L, null)', pg_temp.v('a04')), '22023', 'INVALID_EXCHANGE');
select pg_temp.x_expect_error(format('select public.request_chore_exchange(%L, %L, %L)', pg_temp.v('a04'), pg_temp.v('M2'), pg_temp.v('a04')), '22023', 'INVALID_EXCHANGE');

-- ================================================================ B06: only the current assignee can offer
select pg_temp.setv('a06', pg_temp.mk('M1', '2099-01-10'));
reset role;
update public.chore_assignments set assignee_id = null where id = pg_temp.v('a06');  -- up for grabs
set local role authenticated;
select pg_temp.as_('M1');
select pg_temp.x_expect_error(format('select public.request_chore_exchange(%L, %L)', pg_temp.v('a06'), pg_temp.v('M2')), '42501', 'NOT_ASSIGNEE');
select pg_temp.setv('a06b', pg_temp.mk('M2', '2099-01-10'));
select pg_temp.as_('M1');
select pg_temp.x_expect_error(format('select public.request_chore_exchange(%L, %L)', pg_temp.v('a06b'), pg_temp.v('M3')), '42501', 'NOT_ASSIGNEE');

-- ================================================================ B07: self, outsider target, wanted not the target's
select pg_temp.setv('a07', pg_temp.mk('M1', '2099-01-11'));
select pg_temp.setv('w07', pg_temp.mk('M3', '2099-01-11'));
select pg_temp.as_('M1');
select pg_temp.x_expect_error(format('select public.request_chore_exchange(%L, %L)', pg_temp.v('a07'), pg_temp.v('M1')), '22023', 'SELF_EXCHANGE');
select pg_temp.x_expect_error(format('select public.request_chore_exchange(%L, %L)', pg_temp.v('a07'), pg_temp.v('X')), '23503', 'TARGET_NOT_A_MEMBER');
select pg_temp.x_expect_error(format('select public.request_chore_exchange(%L, %L, %L)', pg_temp.v('a07'), pg_temp.v('M2'), pg_temp.v('w07')), '22023', 'WANTED_NOT_TARGETS');

-- ================================================================ B08: completed, retired, archived at request
-- Completed offered and wanted.
select pg_temp.setv('a08c', pg_temp.mk('M1', '2099-01-12'));
select pg_temp.setv('w08c', pg_temp.mk('M2', '2099-01-12'));
select pg_temp.as_('M1');
select public.complete_chore_assignment(pg_temp.v('a08c'));
select pg_temp.x_expect_error(format('select public.request_chore_exchange(%L, %L)', pg_temp.v('a08c'), pg_temp.v('M2')), 'P0003', 'ALREADY_COMPLETED');
select pg_temp.as_('M2');
select public.complete_chore_assignment(pg_temp.v('w08c'));
select pg_temp.setv('a08', pg_temp.mk('M1', '2099-01-13'));
select pg_temp.as_('M1');
select pg_temp.x_expect_error(format('select public.request_chore_exchange(%L, %L, %L)', pg_temp.v('a08'), pg_temp.v('M2'), pg_temp.v('w08c')), 'P0003', 'ALREADY_COMPLETED');
-- Retired (archive retires open rows) offered and wanted.
select pg_temp.setv('a08r', pg_temp.mk('M1', '2099-01-14'));
select pg_temp.setv('w08r', pg_temp.mk('M2', '2099-01-14'));
select pg_temp.as_('O');
select public.archive_chore((select chore_id from public.chore_assignments where id = pg_temp.v('a08r')));
select public.archive_chore((select chore_id from public.chore_assignments where id = pg_temp.v('w08r')));
select pg_temp.as_('M1');
select pg_temp.x_expect_error(format('select public.request_chore_exchange(%L, %L)', pg_temp.v('a08r'), pg_temp.v('M2')), '55000', 'OCCURRENCE_RETIRED');
select pg_temp.x_expect_error(format('select public.request_chore_exchange(%L, %L, %L)', pg_temp.v('a08'), pg_temp.v('M2'), pg_temp.v('w08r')), '55000', 'OCCURRENCE_RETIRED');
-- Archived chore with an open row: not reachable through the RPCs (archive
-- retires open rows), so the row is inserted directly to exercise the check.
reset role;
select pg_temp.setv('a08a', gen_random_uuid());
select pg_temp.setv('w08a', gen_random_uuid());
insert into public.chore_assignments(id, household_id, chore_id, due_date, assignee_id, workload_points, source, created_by)
select pg_temp.v('a08a'), household_id, chore_id, '2099-01-15', pg_temp.v('M1'), 10, 'manual', pg_temp.v('O')
  from public.chore_assignments where id = pg_temp.v('a08r');
insert into public.chore_assignments(id, household_id, chore_id, due_date, assignee_id, workload_points, source, created_by)
select pg_temp.v('w08a'), household_id, chore_id, '2099-01-15', pg_temp.v('M2'), 10, 'manual', pg_temp.v('O')
  from public.chore_assignments where id = pg_temp.v('w08r');
set local role authenticated;
select pg_temp.as_('M1');
select pg_temp.x_expect_error(format('select public.request_chore_exchange(%L, %L)', pg_temp.v('a08a'), pg_temp.v('M2')), '55000', 'CHORE_ARCHIVED');
select pg_temp.x_expect_error(format('select public.request_chore_exchange(%L, %L, %L)', pg_temp.v('a08'), pg_temp.v('M2'), pg_temp.v('w08a')), '55000', 'CHORE_ARCHIVED');

-- ================================================================ B09: stale offers expire at acceptance (committed, nothing moves)
-- Completed after the request.
select pg_temp.setv('a09c', pg_temp.mk('M1', '2099-02-01'));
select pg_temp.as_('M1');
select pg_temp.setv('e09c', public.request_chore_exchange(pg_temp.v('a09c'), pg_temp.v('M2')));
select public.complete_chore_assignment(pg_temp.v('a09c'));
select pg_temp.as_('M2');
select pg_temp.x_check(public.accept_chore_exchange(pg_temp.v('e09c')) = 'expired', 'B09 completed -> expired');
-- Retired (chore archived) after the request.
select pg_temp.setv('a09r', pg_temp.mk('M1', '2099-02-02'));
select pg_temp.as_('M1');
select pg_temp.setv('e09r', public.request_chore_exchange(pg_temp.v('a09r'), pg_temp.v('M2')));
select pg_temp.as_('O');
select public.archive_chore((select chore_id from public.chore_assignments where id = pg_temp.v('a09r')));
select pg_temp.as_('M2');
select pg_temp.x_check(public.accept_chore_exchange(pg_temp.v('e09r')) = 'expired', 'B09 archived -> expired');
-- Reassigned by an admin after the request.
select pg_temp.setv('a09a', pg_temp.mk('M1', '2099-02-03'));
select pg_temp.as_('M1');
select pg_temp.setv('e09a', public.request_chore_exchange(pg_temp.v('a09a'), pg_temp.v('M2')));
select pg_temp.as_('O');
select public.assign_chore_occurrence((select chore_id from public.chore_assignments where id = pg_temp.v('a09a')),
  date '2099-02-03', pg_temp.v('M3'), pg_temp.v('M1'), 'manual');
select pg_temp.as_('M2');
select pg_temp.x_check(public.accept_chore_exchange(pg_temp.v('e09a')) = 'expired', 'B09 reassigned -> expired');
-- Points edited after the request.
select pg_temp.setv('a09p', pg_temp.mk('M1', '2099-02-04', 10));
select pg_temp.setv('c09p', (select chore_id from public.chore_assignments where id = pg_temp.v('a09p')));
select pg_temp.as_('M1');
select pg_temp.setv('e09p', public.request_chore_exchange(pg_temp.v('a09p'), pg_temp.v('M2')));
select public.update_chore(pg_temp.v('c09p'), 'Exchange fixture', null, 15, date '2099-02-04', 'one-time', pg_temp.v('M1'),
  (select updated_at from public.chores where id = pg_temp.v('c09p')));
select pg_temp.as_('M2');
select pg_temp.x_check(public.accept_chore_exchange(pg_temp.v('e09p')) = 'expired', 'B09 points edited -> expired');
-- One-time due date moved after the request.
select pg_temp.setv('a09d', pg_temp.mk('M1', '2099-02-05'));
select pg_temp.setv('c09d', (select chore_id from public.chore_assignments where id = pg_temp.v('a09d')));
select pg_temp.as_('M1');
select pg_temp.setv('e09d', public.request_chore_exchange(pg_temp.v('a09d'), pg_temp.v('M2')));
select public.update_chore(pg_temp.v('c09d'), 'Exchange fixture', null, 10, date '2099-02-06', 'one-time', pg_temp.v('M1'),
  (select updated_at from public.chores where id = pg_temp.v('c09d')));
select pg_temp.as_('M2');
select pg_temp.x_check(public.accept_chore_exchange(pg_temp.v('e09d')) = 'expired', 'B09 due date moved -> expired');
-- Swap: the wanted occurrence reassigned after the request.
select pg_temp.setv('a09w', pg_temp.mk('M1', '2099-02-07'));
select pg_temp.setv('w09w', pg_temp.mk('M2', '2099-02-07'));
select pg_temp.as_('M1');
select pg_temp.setv('e09w', public.request_chore_exchange(pg_temp.v('a09w'), pg_temp.v('M2'), pg_temp.v('w09w')));
select pg_temp.as_('O');
select public.assign_chore_occurrence((select chore_id from public.chore_assignments where id = pg_temp.v('w09w')),
  date '2099-02-07', pg_temp.v('M3'), pg_temp.v('M2'), 'manual');
select pg_temp.as_('M2');
select pg_temp.x_check(public.accept_chore_exchange(pg_temp.v('e09w')) = 'expired', 'B09 wanted reassigned -> expired');
reset role;
select pg_temp.x_check((select bool_and(status = 'expired' and decided_date is not null and decided_at is not null)
  from public.chore_exchanges where id in (pg_temp.v('e09c'), pg_temp.v('e09r'), pg_temp.v('e09a'),
                                           pg_temp.v('e09p'), pg_temp.v('e09d'), pg_temp.v('e09w'))),
  'B09 every stale offer stored as expired with decision columns');
select pg_temp.x_check(pg_temp.owner_of(pg_temp.v('a09a')) = pg_temp.v('M3')
  and pg_temp.owner_of(pg_temp.v('a09p')) = pg_temp.v('M1')
  and pg_temp.owner_of(pg_temp.v('a09w')) = pg_temp.v('M1')
  and pg_temp.owner_of(pg_temp.v('w09w')) = pg_temp.v('M3'), 'B09 no assignment moved by an expired offer');
set local role authenticated;

-- ================================================================ B10: one pending exchange per occurrence, either side
select pg_temp.setv('a10',  pg_temp.mk('M1', '2099-02-10'));
select pg_temp.setv('a10b', pg_temp.mk('M1', '2099-02-11'));
select pg_temp.setv('w10',  pg_temp.mk('M2', '2099-02-10'));
select pg_temp.setv('w10b', pg_temp.mk('M2', '2099-02-11'));
select pg_temp.setv('o10',  pg_temp.mk('M3', '2099-02-10'));
select pg_temp.as_('M1');
select pg_temp.setv('e10',  public.request_chore_exchange(pg_temp.v('a10'), pg_temp.v('M2')));
select pg_temp.setv('e10b', public.request_chore_exchange(pg_temp.v('a10b'), pg_temp.v('M2'), pg_temp.v('w10')));
-- Same occurrence offered twice.
select pg_temp.x_expect_error(format('select public.request_chore_exchange(%L, %L)', pg_temp.v('a10'), pg_temp.v('M3')), '23505', 'EXCHANGE_CONFLICT');
-- Same occurrence wanted twice.
select pg_temp.as_('M3');
select pg_temp.x_expect_error(format('select public.request_chore_exchange(%L, %L, %L)', pg_temp.v('o10'), pg_temp.v('M2'), pg_temp.v('w10')), '23505', 'EXCHANGE_CONFLICT');
-- Offered in one pending exchange, wanted in another.
select pg_temp.as_('M2');
select pg_temp.x_expect_error(format('select public.request_chore_exchange(%L, %L, %L)', pg_temp.v('w10b'), pg_temp.v('M1'), pg_temp.v('a10')), '23505', 'EXCHANGE_CONFLICT');
-- Wanted in one pending exchange, offered in another.
select pg_temp.x_expect_error(format('select public.request_chore_exchange(%L, %L)', pg_temp.v('w10'), pg_temp.v('M3')), '23505', 'EXCHANGE_CONFLICT');
reset role;
select pg_temp.x_check((select count(*) = 2 from public.chore_exchanges
  where status = 'pending' and pg_temp.v('a10') in (offered_assignment_id, wanted_assignment_id)
     or status = 'pending' and pg_temp.v('w10') in (offered_assignment_id, wanted_assignment_id)), 'B10 no duplicate inserted');
set local role authenticated;

-- ================================================================ B11: excluded modes refused at request
select pg_temp.avail('M2', '2099-03-01', '2099-03-01', 'away', 'approved');
select pg_temp.avail('M2', '2099-03-02', '2099-03-02', 'semester-break', 'approved');
select pg_temp.avail('M2', '2099-03-03', '2099-03-03', 'other', 'approved');
select pg_temp.avail('M2', '2099-03-04', '2099-03-04', null, 'approved');
select pg_temp.setv('a11_1', pg_temp.mk('M1', '2099-03-01'));
select pg_temp.setv('a11_2', pg_temp.mk('M1', '2099-03-02'));
select pg_temp.setv('a11_3', pg_temp.mk('M1', '2099-03-03'));
select pg_temp.setv('a11_4', pg_temp.mk('M1', '2099-03-04'));
select pg_temp.as_('M1');
select pg_temp.x_expect_error(format('select public.request_chore_exchange(%L, %L)', pg_temp.v('a11_' || n), pg_temp.v('M2')), '22023', 'ASSIGNEE_UNAVAILABLE')
  from generate_series(1, 4) as n;
-- Swap: requester excluded on the wanted date.
select pg_temp.avail('M1', '2099-03-05', '2099-03-05', 'away', 'approved');
select pg_temp.setv('a11_5', pg_temp.mk('M1', '2099-03-06'));
select pg_temp.setv('w11_5', pg_temp.mk('M2', '2099-03-05'));
select pg_temp.as_('M1');
select pg_temp.x_expect_error(format('select public.request_chore_exchange(%L, %L, %L)', pg_temp.v('a11_5'), pg_temp.v('M2'), pg_temp.v('w11_5')), '22023', 'ASSIGNEE_UNAVAILABLE');

-- ================================================================ B12: reduced-load and inactive periods never block
select pg_temp.avail('M2', '2099-04-01', '2099-04-01', 'exam', 'approved');
select pg_temp.avail('M2', '2099-04-02', '2099-04-02', 'assignment', 'approved');
select pg_temp.avail('M2', '2099-04-03', '2099-04-03', 'away', 'pending');
select pg_temp.avail('M2', '2099-04-04', '2099-04-04', 'away', 'rejected');
select pg_temp.avail('M2', '2099-04-05', '2099-04-05', 'away', 'withdrawn');
select pg_temp.avail('M2', '2099-04-06', '2099-04-06', 'away', 'revoked');
select pg_temp.setv('a12_' || n, pg_temp.mk('M1', date '2099-03-31' + n)) from generate_series(1, 6) as n;
select pg_temp.as_('M1');
select pg_temp.setv('e12_' || n, public.request_chore_exchange(pg_temp.v('a12_' || n), pg_temp.v('M2'))) from generate_series(1, 6) as n;
select pg_temp.as_('M2');
select pg_temp.x_check(public.accept_chore_exchange(pg_temp.v('e12_' || n)) = 'accepted', 'B12 accepted on day ' || n)
  from generate_series(1, 6) as n;

-- ================================================================ B13: exclusion before mutation (separate from B19)
-- Target excluded on the offered date, approved after the request.
select pg_temp.setv('a13', pg_temp.mk('M1', '2099-05-01'));
select pg_temp.setv('w13', pg_temp.mk('M2', '2099-05-02'));
select pg_temp.as_('M1');
select pg_temp.setv('e13', public.request_chore_exchange(pg_temp.v('a13'), pg_temp.v('M2'), pg_temp.v('w13')));
reset role;
select set_config('x.u13', (select string_agg(id || ':' || assignee_id || ':' || updated_at, ',' order by id)
  from public.chore_assignments where id in (pg_temp.v('a13'), pg_temp.v('w13'))), true);
set local role authenticated;
select pg_temp.avail('M2', '2099-05-01', '2099-05-01', 'away', 'approved');
select pg_temp.as_('M2');
select pg_temp.x_expect_error(format('select public.accept_chore_exchange(%L)', pg_temp.v('e13')), '22023', 'ASSIGNEE_UNAVAILABLE');
-- Requester excluded on the wanted date, approved after the request.
select pg_temp.setv('a13b', pg_temp.mk('M1', '2099-05-03'));
select pg_temp.setv('w13b', pg_temp.mk('M2', '2099-05-04'));
select pg_temp.as_('M1');
select pg_temp.setv('e13b', public.request_chore_exchange(pg_temp.v('a13b'), pg_temp.v('M2'), pg_temp.v('w13b')));
select pg_temp.avail('M1', '2099-05-04', '2099-05-04', 'away', 'approved');
select pg_temp.as_('M2');
select pg_temp.x_expect_error(format('select public.accept_chore_exchange(%L)', pg_temp.v('e13b')), '22023', 'ASSIGNEE_UNAVAILABLE');
reset role;
select pg_temp.x_check((select string_agg(id || ':' || assignee_id || ':' || updated_at, ',' order by id)
  from public.chore_assignments where id in (pg_temp.v('a13'), pg_temp.v('w13'))) = current_setting('x.u13'),
  'B13 assignments untouched');
select pg_temp.x_check(pg_temp.owner_of(pg_temp.v('a13b')) = pg_temp.v('M1') and pg_temp.owner_of(pg_temp.v('w13b')) = pg_temp.v('M2'),
  'B13 requester-side assignments untouched');
select pg_temp.x_check((select bool_and(status = 'pending' and decided_at is null and decided_date is null)
  from public.chore_exchanges where id in (pg_temp.v('e13'), pg_temp.v('e13b'))), 'B13 offers stay pending');
set local role authenticated;

-- ================================================================ B14 + B20: membership removal expires pending exchanges
select pg_temp.setv('a14_m4', pg_temp.mk('M4', '2099-06-01'));
select pg_temp.setv('a14_m1', pg_temp.mk('M1', '2099-06-02'));
select pg_temp.setv('a14_m1b', pg_temp.mk('M1', '2099-06-03'));
select pg_temp.setv('a14_m1c', pg_temp.mk('M1', '2099-06-04'));
select pg_temp.setv('a14_m4open', pg_temp.mk('M4', '2099-06-05'));
select pg_temp.as_('M4');
select pg_temp.setv('e14_from_m4', public.request_chore_exchange(pg_temp.v('a14_m4'), pg_temp.v('M1')));
select pg_temp.as_('M1');
select pg_temp.setv('e14_to_m4', public.request_chore_exchange(pg_temp.v('a14_m1'), pg_temp.v('M4')));
select pg_temp.setv('e14_to_m5', public.request_chore_exchange(pg_temp.v('a14_m1b'), pg_temp.v('M5')));
select pg_temp.setv('e14_other', public.request_chore_exchange(pg_temp.v('a14_m1c'), pg_temp.v('M2')));
-- Requester side and target side: remove M4 through the supported Core RPC.
select pg_temp.as_('O');
select public.manage_household_member(
  (select id from public.household_members where household_id = pg_temp.v('H1') and user_id = pg_temp.v('M4')), null, true);
reset role;
select pg_temp.x_check((select bool_and(status = 'expired' and decided_date is not null and decided_at is not null)
  from public.chore_exchanges where id in (pg_temp.v('e14_from_m4'), pg_temp.v('e14_to_m4'))),
  'B14 both directions expired on removal');
select pg_temp.x_check(not exists (select 1 from public.household_members where household_id = pg_temp.v('H1') and user_id = pg_temp.v('M4')),
  'B14 removal succeeded');
select pg_temp.x_check(pg_temp.owner_of(pg_temp.v('a14_m4open')) is null, 'B14 D1 still releases open rows');
select pg_temp.x_check(pg_temp.status_of(pg_temp.v('e14_to_m5')) = 'pending' and pg_temp.status_of(pg_temp.v('e14_other')) = 'pending',
  'B20 exchanges not involving the departed member untouched');
set local role authenticated;
-- An offer to the departed member can no longer be accepted.
select pg_temp.as_('M1');
select pg_temp.x_expect_error(format('select public.cancel_chore_exchange(%L)', pg_temp.v('e14_to_m4')), '55000', 'EXCHANGE_NOT_PENDING');
-- Target side, member leaving by themself.
select pg_temp.as_('M5');
select public.manage_household_member(
  (select id from public.household_members where household_id = pg_temp.v('H1') and user_id = pg_temp.v('M5')), null, true);
reset role;
select pg_temp.x_check(pg_temp.status_of(pg_temp.v('e14_to_m5')) = 'expired' and pg_temp.status_of(pg_temp.v('e14_other')) = 'pending',
  'B14 self-removal expires only that member''s exchanges');
set local role authenticated;

-- ================================================================ B15: guard, as the table owner (superuser)
reset role;
select pg_temp.x_expect_error(format('update public.chore_exchanges set status = %L where id = %L', 'rejected', pg_temp.v('e01')), '55000', 'CHORE_EXCHANGE_DECIDED');
select pg_temp.x_expect_error(format('update public.chore_exchanges set decided_at = now() where id = %L', pg_temp.v('e01')), '55000', 'CHORE_EXCHANGE_DECIDED');
select pg_temp.x_expect_error(format('update public.chore_exchanges set household_id = %L where id = %L', pg_temp.v('H2'), pg_temp.v('e14_other')), '42501', 'CHORE_EXCHANGE_IDENTITY_IMMUTABLE');
select pg_temp.x_expect_error(format('update public.chore_exchanges set target_member_id = %L where id = %L', pg_temp.v('M3'), pg_temp.v('e14_other')), '42501', 'CHORE_EXCHANGE_IDENTITY_IMMUTABLE');
select pg_temp.x_expect_error(format('update public.chore_exchanges set offered_workload_points = 99 where id = %L', pg_temp.v('e14_other')), '42501', 'CHORE_EXCHANGE_IDENTITY_IMMUTABLE');
select pg_temp.x_expect_error(format('update public.chore_exchanges set wanted_due_date = date ''2099-01-01'' where id = %L', pg_temp.v('e10b')), '42501', 'CHORE_EXCHANGE_IDENTITY_IMMUTABLE');
select pg_temp.x_expect_error(format('update public.chore_exchanges set requested_date = date ''2000-01-01'' where id = %L', pg_temp.v('e14_other')), '42501', 'CHORE_EXCHANGE_IDENTITY_IMMUTABLE');
select pg_temp.x_expect_error(format('update public.chore_exchanges set status = ''pending'' where id = %L', pg_temp.v('e14_other')), '55000', 'CHORE_EXCHANGE_INVALID_TRANSITION');
select pg_temp.x_expect_error(format('delete from public.chore_exchanges where id = %L', pg_temp.v('e14_other')), '42501', 'CHORE_EXCHANGE_DELETE_FORBIDDEN');
select pg_temp.x_expect_error(format('delete from public.chore_exchanges where id = %L', pg_temp.v('e01')), '42501', 'CHORE_EXCHANGE_DELETE_FORBIDDEN');
select pg_temp.x_check(pg_temp.status_of(pg_temp.v('e14_other')) = 'pending', 'B15 guarded row unchanged');
set local role authenticated;

-- ================================================================ B16: RLS, participants only (E2)
select pg_temp.as_('M1');
select pg_temp.x_check((select count(*) = 1 from public.chore_exchanges where id = pg_temp.v('e14_other')), 'B16 requester reads');
select pg_temp.as_('M2');
select pg_temp.x_check((select count(*) = 1 from public.chore_exchanges where id = pg_temp.v('e14_other')), 'B16 target reads');
select pg_temp.as_('O');
select pg_temp.x_check((select count(*) = 0 from public.chore_exchanges), 'B16 owner reads none (not a participant anywhere)');
select pg_temp.as_('A');
select pg_temp.x_check((select count(*) = 0 from public.chore_exchanges), 'B16 admin reads none');
select pg_temp.as_('M3');
select pg_temp.x_check((select count(*) = 0 from public.chore_exchanges where id = pg_temp.v('e14_other')), 'B16 other member reads nothing');
select pg_temp.as_('X');
select pg_temp.x_check((select count(*) = 0 from public.chore_exchanges), 'B16 other household reads nothing');
select pg_temp.as_('M4');
select pg_temp.x_check((select count(*) = 0 from public.chore_exchanges), 'B16 former member reads nothing');
reset role;
set local role anon;
select pg_temp.x_expect_error('select 1 from public.chore_exchanges', '42501');
reset role;
set local role authenticated;

-- ================================================================ B17: cross-household wanted occurrence
select pg_temp.setv('x17', pg_temp.mk('X', '2099-07-01', 10, 'H2', 'X'));
select pg_temp.setv('a17', pg_temp.mk('M1', '2099-07-01'));
reset role;
select set_config('x.n17', (select count(*)::text from public.chore_exchanges), true);
set local role authenticated;
select pg_temp.as_('M1');
select pg_temp.x_expect_error(format('select public.request_chore_exchange(%L, %L, %L)', pg_temp.v('a17'), pg_temp.v('M2'), pg_temp.v('x17')), 'P0002', 'ASSIGNMENT_NOT_FOUND');
-- An H2 occurrence cannot be offered by a non-member of H2.
select pg_temp.x_expect_error(format('select public.request_chore_exchange(%L, %L)', pg_temp.v('x17'), pg_temp.v('M2')), '42501', 'NOT_AUTHORISED');
reset role;
select pg_temp.x_check((select count(*)::text from public.chore_exchanges) = current_setting('x.n17'), 'B17 nothing inserted');
set local role authenticated;

-- ================================================================ B18: direct application-role writes refused
select pg_temp.as_('M1');
select pg_temp.x_expect_error(format(
  'insert into public.chore_exchanges(household_id, requester_id, target_member_id, offered_assignment_id, offered_due_date, offered_workload_points, requested_date) values (%L, %L, %L, %L, date ''2099-01-01'', 1, date ''2099-01-01'')',
  pg_temp.v('H1'), pg_temp.v('M1'), pg_temp.v('M2'), pg_temp.v('a17')), '42501');
select pg_temp.x_expect_error(format('update public.chore_exchanges set status = ''accepted'' where id = %L', pg_temp.v('e14_other')), '42501');
select pg_temp.x_expect_error(format('delete from public.chore_exchanges where id = %L', pg_temp.v('e14_other')), '42501');
select pg_temp.x_expect_error(format('update public.chore_assignments set assignee_id = %L where id = %L', pg_temp.v('M2'), pg_temp.v('a17')), '42501');
select pg_temp.x_expect_error(format(
  'insert into public.chore_assignments(household_id, chore_id, due_date, assignee_id, workload_points, source, created_by) select household_id, chore_id, date ''2099-07-02'', assignee_id, 1, ''manual'', created_by from public.chore_assignments where id = %L',
  pg_temp.v('a17')), '42501');
select pg_temp.x_expect_error(format('delete from public.chore_assignments where id = %L', pg_temp.v('a17')), '42501');
reset role;
set local role anon;
select pg_temp.x_expect_error(format('update public.chore_exchanges set status = ''accepted'' where id = %L', pg_temp.v('e14_other')), '42501');
select pg_temp.x_expect_error(format('delete from public.chore_exchanges where id = %L', pg_temp.v('e14_other')), '42501');
select pg_temp.x_expect_error(format('update public.chore_assignments set assignee_id = null where id = %L', pg_temp.v('a17')), '42501');
select pg_temp.x_expect_error(format('select public.request_chore_exchange(%L, %L)', pg_temp.v('a17'), pg_temp.v('M2')), '42501');
reset role;
select pg_temp.x_check(pg_temp.status_of(pg_temp.v('e14_other')) = 'pending' and pg_temp.owner_of(pg_temp.v('a17')) = pg_temp.v('M1'),
  'B18 nothing changed by direct writes');
set local role authenticated;

-- ================================================================ B19: genuine failure during the second assignment update
select pg_temp.setv('a19', pg_temp.mk('M1', '2099-08-01'));
select pg_temp.setv('w19', pg_temp.mk('M2', '2099-08-02'));
select pg_temp.as_('M1');
select pg_temp.setv('e19', public.request_chore_exchange(pg_temp.v('a19'), pg_temp.v('M2'), pg_temp.v('w19')));
reset role;
select set_config('x.u19', (select string_agg(id || ':' || assignee_id || ':' || updated_at || ':' || due_date || ':' || workload_points, ',' order by id)
  from public.chore_assignments where id in (pg_temp.v('a19'), pg_temp.v('w19'))), true);
select set_config('x.ue19', (select updated_at::text from public.chore_exchanges where id = pg_temp.v('e19')), true);
-- Test-only fault injection. Never part of a migration or a hosted database.
create schema homi_test;
create function homi_test.fail_second_update() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.id = current_setting('x.w19')::uuid and new.assignee_id is distinct from old.assignee_id then
    if (select assignee_id from public.chore_assignments where id = current_setting('x.a19')::uuid)
       = current_setting('x.M2')::uuid then
      raise exception 'TEST_FAULT_SECOND_UPDATE' using errcode = 'P0001';
    end if;
    raise exception 'TEST_FAULT_WRONG_ORDER' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger zz_test_fail_second_update before update on public.chore_assignments
  for each row execute function homi_test.fail_second_update();
set local role authenticated;
select pg_temp.as_('M2');
select pg_temp.x_expect_error(format('select public.accept_chore_exchange(%L)', pg_temp.v('e19')), 'P0001', 'TEST_FAULT_SECOND_UPDATE');
reset role;
select pg_temp.x_check((select string_agg(id || ':' || assignee_id || ':' || updated_at || ':' || due_date || ':' || workload_points, ',' order by id)
  from public.chore_assignments where id in (pg_temp.v('a19'), pg_temp.v('w19'))) = current_setting('x.u19'),
  'B19 both assignments keep original owners and facts');
select pg_temp.x_check((select status = 'pending' and decided_at is null and decided_date is null
    and updated_at::text = current_setting('x.ue19')
  from public.chore_exchanges where id = pg_temp.v('e19')), 'B19 exchange still pending, no decision');
drop trigger zz_test_fail_second_update on public.chore_assignments;
drop schema homi_test cascade;
set local role authenticated;
select pg_temp.as_('M2');
select pg_temp.x_check(public.accept_chore_exchange(pg_temp.v('e19')) = 'accepted', 'B19 same swap succeeds without the fault');
reset role;
select pg_temp.x_check(pg_temp.owner_of(pg_temp.v('a19')) = pg_temp.v('M2') and pg_temp.owner_of(pg_temp.v('w19')) = pg_temp.v('M1'),
  'B19 swap applied after fault removed');
set local role authenticated;

-- ================================================================ B22: constraint shape and household FKs
reset role;
select pg_temp.x_expect_error(format(
  'insert into public.chore_exchanges(household_id, requester_id, target_member_id, offered_assignment_id, offered_due_date, offered_workload_points, requested_date) values (%L, %L, %L, %L, date ''2099-01-01'', 1, date ''2099-01-01'')',
  pg_temp.v('H1'), pg_temp.v('M1'), pg_temp.v('M1'), pg_temp.v('a17')), '23514');
select pg_temp.x_expect_error(format(
  'insert into public.chore_exchanges(household_id, requester_id, target_member_id, offered_assignment_id, wanted_assignment_id, offered_due_date, offered_workload_points, requested_date) values (%L, %L, %L, %L, %L, date ''2099-01-01'', 1, date ''2099-01-01'')',
  pg_temp.v('H1'), pg_temp.v('M1'), pg_temp.v('M2'), pg_temp.v('a17'), pg_temp.v('w19')), '23514');
select pg_temp.x_expect_error(format(
  'insert into public.chore_exchanges(household_id, requester_id, target_member_id, offered_assignment_id, offered_due_date, offered_workload_points, requested_date, status) values (%L, %L, %L, %L, date ''2099-01-01'', 1, date ''2099-01-01'', ''accepted'')',
  pg_temp.v('H1'), pg_temp.v('M1'), pg_temp.v('M2'), pg_temp.v('a17')), '23514');
-- Composite household FK: an H2 occurrence cannot sit in an H1 exchange.
select pg_temp.x_expect_error(format(
  'insert into public.chore_exchanges(household_id, requester_id, target_member_id, offered_assignment_id, wanted_assignment_id, offered_due_date, offered_workload_points, wanted_due_date, wanted_workload_points, requested_date) values (%L, %L, %L, %L, %L, date ''2099-01-01'', 1, date ''2099-01-01'', 1, date ''2099-01-01'')',
  pg_temp.v('H1'), pg_temp.v('M1'), pg_temp.v('M2'), pg_temp.v('a17'), pg_temp.v('x17')), '23503');

-- ================================================================ catalogue: privileges and RLS
do $$
begin
  if not (select relrowsecurity from pg_class where oid = 'public.chore_exchanges'::regclass) then
    raise exception 'EXCHANGE_RLS_DISABLED';
  end if;
  if has_table_privilege('authenticated', 'public.chore_exchanges', 'INSERT')
     or has_table_privilege('authenticated', 'public.chore_exchanges', 'UPDATE')
     or has_table_privilege('authenticated', 'public.chore_exchanges', 'DELETE')
     or not has_table_privilege('authenticated', 'public.chore_exchanges', 'SELECT')
     or has_table_privilege('anon', 'public.chore_exchanges', 'SELECT') then
    raise exception 'INVALID_EXCHANGE_TABLE_PRIVILEGES';
  end if;
  if has_function_privilege('anon', 'public.request_chore_exchange(uuid,uuid,uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'public.accept_chore_exchange(uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.chore_exchanges_guard()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.chores_expire_departed_member_exchanges()', 'EXECUTE') then
    raise exception 'EXCESSIVE_EXCHANGE_FUNCTION_PRIVILEGE';
  end if;
  if not (has_function_privilege('authenticated', 'public.request_chore_exchange(uuid,uuid,uuid)', 'EXECUTE')
      and has_function_privilege('authenticated', 'public.accept_chore_exchange(uuid)', 'EXECUTE')
      and has_function_privilege('authenticated', 'public.reject_chore_exchange(uuid)', 'EXECUTE')
      and has_function_privilege('authenticated', 'public.cancel_chore_exchange(uuid)', 'EXECUTE')) then
    raise exception 'MISSING_EXCHANGE_RPC_GRANT';
  end if;
end $$;

select 'CHORE EXCHANGE BEHAVIOURAL TESTS PASSED' as result;
rollback;
