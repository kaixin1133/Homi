-- LOCAL DISPOSABLE PostgreSQL ONLY. Never run on the managed Supabase project.
-- Behavioural checks for Chores migrations 00020-00023. Run after
-- supabase/tests/local_bootstrap.sql and ALL migrations (00001-00024) in a
-- dedicated, empty test database. Everything runs in one transaction and is
-- rolled back. Single-session only: true multi-session concurrency is NOT
-- exercised here.
begin;

create function pg_temp.chores_expect_error(statement text, expected_state text, expected_message text default null)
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

create function pg_temp.chores_as(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
    case when p_user is null then '' else json_build_object('sub', p_user, 'role', 'authenticated')::text end, true)
$$;

create function pg_temp.chores_check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if p_ok is distinct from true then raise exception 'CHECK_FAILED: %', p_label; end if;
end $$;

-- Users: owner O, members M and L (L later leaves), outsider X.
insert into auth.users(id, email) values
  ('20000000-0000-0000-0000-00000000000a', 'chores-owner@example.invalid'),
  ('20000000-0000-0000-0000-00000000000b', 'chores-member@example.invalid'),
  ('20000000-0000-0000-0000-00000000000c', 'chores-leaver@example.invalid'),
  ('20000000-0000-0000-0000-00000000000d', 'chores-outsider@example.invalid');

set local role authenticated;
select pg_temp.chores_as('20000000-0000-0000-0000-00000000000a');
select set_config('t.h', public.create_household('Chores test')::text, true);
reset role;
insert into public.household_members(household_id, user_id, role) values
  (current_setting('t.h')::uuid, '20000000-0000-0000-0000-00000000000b', 'member'),
  (current_setting('t.h')::uuid, '20000000-0000-0000-0000-00000000000c', 'member');
set local role authenticated;

-- ---------------------------------------------------------------- auth and isolation
select pg_temp.chores_as(null);
select pg_temp.chores_expect_error(format(
  'select public.create_chore(%L::uuid, ''Dishes'', null, 10, date ''2026-12-07'', ''weekly'')',
  current_setting('t.h')), '28000', 'AUTHENTICATION_REQUIRED');

select pg_temp.chores_as('20000000-0000-0000-0000-00000000000d');
select pg_temp.chores_expect_error(format(
  'select public.create_chore(%L::uuid, ''Dishes'', null, 10, date ''2026-12-07'', ''weekly'')',
  current_setting('t.h')), '42501', 'NOT_AUTHORISED');

-- ---------------------------------------------------------------- create + field validation
select pg_temp.chores_as('20000000-0000-0000-0000-00000000000b');
select pg_temp.chores_expect_error(format('select public.create_chore(%L::uuid, %L, null, 10, date ''2026-12-07'', ''weekly'')', current_setting('t.h'), '   '), '22023', 'INVALID_CHORE_TITLE');
select pg_temp.chores_expect_error(format('select public.create_chore(%L::uuid, %L, null, 10, date ''2026-12-07'', ''weekly'')', current_setting('t.h'), repeat('x', 81)), '22023', 'INVALID_CHORE_TITLE');
select pg_temp.chores_expect_error(format('select public.create_chore(%L::uuid, ''T'', %L, 10, date ''2026-12-07'', ''weekly'')', current_setting('t.h'), repeat('d', 501)), '22023', 'INVALID_CHORE_DESCRIPTION');
select pg_temp.chores_expect_error(format('select public.create_chore(%L::uuid, ''T'', null, -1, date ''2026-12-07'', ''weekly'')', current_setting('t.h')), '22023', 'INVALID_WORKLOAD_POINTS');
select pg_temp.chores_expect_error(format('select public.create_chore(%L::uuid, ''T'', null, 1, date ''2026-12-07'', ''custom'')', current_setting('t.h')), '22023', 'INVALID_RECURRENCE');
select pg_temp.chores_expect_error(format('select public.create_chore(%L::uuid, ''T'', null, 1, date ''2026-12-07'', ''weekly'', %L::uuid)', current_setting('t.h'), '20000000-0000-0000-0000-00000000000d'), '23503', 'ASSIGNEE_NOT_A_MEMBER');

-- Member M creates a weekly chore assigned to themself; first occurrence = start date.
select set_config('t.c', public.create_chore(current_setting('t.h')::uuid, '  Dishes  ', '   ', 10,
  date '2026-12-07', 'weekly', '20000000-0000-0000-0000-00000000000b')::text, true);
select pg_temp.chores_check(
  (select title = 'Dishes' and description is null from public.chores where id = current_setting('t.c')::uuid),
  'title trimmed and blank description stored as null');
select pg_temp.chores_check(
  (select count(*) = 1 from public.chore_assignments where chore_id = current_setting('t.c')::uuid
     and due_date = '2026-12-07' and assignee_id = '20000000-0000-0000-0000-00000000000b'),
  'first occurrence created on the start date');

-- ---------------------------------------------------------------- recurrence helper (server-side)
reset role;
select pg_temp.chores_check(public.chores_occurs_on('2026-01-31', 'monthly', '2026-02-28'), 'monthly clamps to Feb 28');
select pg_temp.chores_check(public.chores_occurs_on('2026-01-31', 'monthly', '2026-03-31'), 'monthly returns to day 31');
select pg_temp.chores_check(not public.chores_occurs_on('2026-01-31', 'monthly', '2026-03-28'), 'monthly rejects clamped date in a long month');
select pg_temp.chores_check(public.chores_occurs_on('2028-01-31', 'monthly', '2028-02-29'), 'monthly leap year');
select pg_temp.chores_check(public.chores_occurs_on('2026-12-07', 'weekly', '2026-12-21'), 'weekly +14');
select pg_temp.chores_check(not public.chores_occurs_on('2026-12-07', 'weekly', '2026-12-08'), 'weekly rejects +1');
select pg_temp.chores_check(not public.chores_occurs_on('2026-12-07', 'daily', '2026-12-06'), 'no occurrence before start');
select pg_temp.chores_check(public.chores_occurs_on('2026-12-07', 'one-time', '2026-12-07')
  and not public.chores_occurs_on('2026-12-07', 'one-time', '2026-12-14'), 'one-time');
set local role authenticated;

-- ---------------------------------------------------------------- assignment: permanent record, stale, R1
select pg_temp.chores_as('20000000-0000-0000-0000-00000000000b');
-- The expected-assignee argument is mandatory; omitting it cannot call the RPC.
select pg_temp.chores_expect_error(format(
  'select public.assign_chore_occurrence(%L::uuid, date ''2026-12-14'', %L::uuid)',
  current_setting('t.c'), '20000000-0000-0000-0000-00000000000b'), '42883');
select pg_temp.chores_expect_error(format(
  'select public.assign_chore_occurrence(%L::uuid, date ''2026-12-08'', %L::uuid, null)',
  current_setting('t.c'), '20000000-0000-0000-0000-00000000000b'), '22023', 'NOT_AN_OCCURRENCE');

-- Any member may assign an unassigned occurrence (to anyone eligible).
select set_config('t.a14', public.assign_chore_occurrence(current_setting('t.c')::uuid, date '2026-12-14',
  '20000000-0000-0000-0000-00000000000c', null, 'automatic')::text, true);

-- Stale: caller saw it unassigned, but it is now assigned to L.
select pg_temp.chores_expect_error(format(
  'select public.assign_chore_occurrence(%L::uuid, date ''2026-12-14'', %L::uuid, null, ''manual'')',
  current_setting('t.c'), '20000000-0000-0000-0000-00000000000b'), 'P0001', 'STALE_ASSIGNMENT');

-- Plain member M cannot take L's occurrence.
select pg_temp.chores_expect_error(format(
  'select public.assign_chore_occurrence(%L::uuid, date ''2026-12-14'', %L::uuid, %L::uuid, ''manual'')',
  current_setting('t.c'), '20000000-0000-0000-0000-00000000000b', '20000000-0000-0000-0000-00000000000c'),
  '42501', 'NOT_AUTHORISED_REALLOCATION');

-- Owner O can, and the SAME record is updated.
select pg_temp.chores_as('20000000-0000-0000-0000-00000000000a');
select pg_temp.chores_check(
  public.assign_chore_occurrence(current_setting('t.c')::uuid, date '2026-12-14',
    '20000000-0000-0000-0000-00000000000b', '20000000-0000-0000-0000-00000000000c', 'manual')
  = current_setting('t.a14')::uuid, 'admin reallocation keeps the same record id');
select pg_temp.chores_check(
  (select count(*) = 1 from public.chore_assignments where chore_id = current_setting('t.c')::uuid and due_date = '2026-12-14'),
  'one permanent record per occurrence');

-- A member may reassign their OWN open occurrence.
select pg_temp.chores_as('20000000-0000-0000-0000-00000000000b');
select public.assign_chore_occurrence(current_setting('t.c')::uuid, date '2026-12-14', '20000000-0000-0000-0000-00000000000c', '20000000-0000-0000-0000-00000000000b');

-- ---------------------------------------------------------------- availability / Lifestyle Mode
select pg_temp.chores_as('20000000-0000-0000-0000-00000000000c');
select pg_temp.chores_expect_error(format('select public.submit_availability(%L::uuid, date ''2026-12-27'', date ''2026-12-21'', ''away'', null)', current_setting('t.h')), '22023', 'INVALID_AVAILABILITY_DATES');
select pg_temp.chores_expect_error(format('select public.submit_availability(%L::uuid, date ''2026-12-21'', date ''2026-12-27'', ''holiday'', null)', current_setting('t.h')), '22023', 'INVALID_LIFESTYLE_MODE');
select pg_temp.chores_expect_error(format('select public.submit_availability(%L::uuid, date ''2026-12-21'', date ''2026-12-27'', ''other'', %L)', current_setting('t.h'), '   '), '22023', 'AVAILABILITY_REASON_REQUIRED');
select pg_temp.chores_expect_error(format('select public.submit_availability(%L::uuid, date ''2026-12-21'', date ''2026-12-27'', ''away'', %L)', current_setting('t.h'), repeat('r', 121)), '22023', 'INVALID_AVAILABILITY_REASON');
select set_config('t.away', public.submit_availability(current_setting('t.h')::uuid, date '2026-12-21', date '2026-12-27', 'away', null)::text, true);
select pg_temp.chores_check(
  (select status = 'pending' and member_id = '20000000-0000-0000-0000-00000000000c' from public.chore_availability_visible where id = current_setting('t.away')::uuid),
  'request stored pending for the caller');

-- Pending never excludes.
select pg_temp.chores_as('20000000-0000-0000-0000-00000000000b');
select set_config('t.a21', public.assign_chore_occurrence(current_setting('t.c')::uuid, date '2026-12-21', '20000000-0000-0000-0000-00000000000c', null)::text, true);
-- Members cannot decide; owner approves; decided once only.
select pg_temp.chores_expect_error(format('select public.decide_availability(%L::uuid, true)', current_setting('t.away')), '42501', 'NOT_AUTHORISED');
select pg_temp.chores_as('20000000-0000-0000-0000-00000000000a');
select public.decide_availability(current_setting('t.away')::uuid, true);
select pg_temp.chores_expect_error(format('select public.decide_availability(%L::uuid, false)', current_setting('t.away')), '55000', 'AVAILABILITY_NOT_PENDING');
-- Approved Away excludes L (create, edit and assignment are all revalidated).
select pg_temp.chores_expect_error(format(
  'select public.assign_chore_occurrence(%L::uuid, date ''2026-12-21'', %L::uuid, %L::uuid)',
  current_setting('t.c'), '20000000-0000-0000-0000-00000000000c', '20000000-0000-0000-0000-00000000000c'), '22023', 'ASSIGNEE_UNAVAILABLE');
select pg_temp.chores_expect_error(format(
  'select public.create_chore(%L::uuid, ''Bins'', null, 5, date ''2026-12-23'', ''one-time'', %L::uuid)',
  current_setting('t.h'), '20000000-0000-0000-0000-00000000000c'), '22023', 'ASSIGNEE_UNAVAILABLE');
-- Approval does not retroactively reassign the already-assigned 21 Dec occurrence.
select pg_temp.chores_check(
  (select assignee_id = '20000000-0000-0000-0000-00000000000c' from public.chore_assignments where id = current_setting('t.a21')::uuid),
  'approval keeps existing open occurrences');

-- Reduced-load Exam mode never blocks assignment.
select pg_temp.chores_as('20000000-0000-0000-0000-00000000000b');
select set_config('t.exam', public.submit_availability(current_setting('t.h')::uuid, date '2027-01-01', date '2027-01-31', 'exam', null)::text, true);
select pg_temp.chores_as('20000000-0000-0000-0000-00000000000a');
select public.decide_availability(current_setting('t.exam')::uuid, true);
select public.assign_chore_occurrence(current_setting('t.c')::uuid, date '2027-01-04', '20000000-0000-0000-0000-00000000000b', null);

-- Withdraw (owner of the request only), revoke (admin; approved only).
select pg_temp.chores_expect_error(format('select public.withdraw_availability(%L::uuid)', current_setting('t.exam')), '42501', 'NOT_AUTHORISED');
select pg_temp.chores_as('20000000-0000-0000-0000-00000000000b');
select pg_temp.chores_expect_error(format('select public.revoke_availability(%L::uuid)', current_setting('t.away')), '42501', 'NOT_AUTHORISED');
select public.withdraw_availability(current_setting('t.exam')::uuid);
select public.withdraw_availability(current_setting('t.exam')::uuid); -- idempotent
select pg_temp.chores_as('20000000-0000-0000-0000-00000000000a');
select pg_temp.chores_expect_error(format('select public.revoke_availability(%L::uuid)', current_setting('t.exam')), '55000', 'AVAILABILITY_NOT_APPROVED');
select public.revoke_availability(current_setting('t.away')::uuid);
select public.revoke_availability(current_setting('t.away')::uuid); -- idempotent
select pg_temp.chores_as('20000000-0000-0000-0000-00000000000c');
select pg_temp.chores_expect_error(format('select public.withdraw_availability(%L::uuid)', current_setting('t.away')), '55000', 'AVAILABILITY_NOT_ACTIVE');
-- Revoked no longer excludes; "other" with a reason excludes.
select pg_temp.chores_as('20000000-0000-0000-0000-00000000000a');
select public.assign_chore_occurrence(current_setting('t.c')::uuid, date '2026-12-21', '20000000-0000-0000-0000-00000000000c', '20000000-0000-0000-0000-00000000000c');
select pg_temp.chores_as('20000000-0000-0000-0000-00000000000c');
select set_config('t.other', public.submit_availability(current_setting('t.h')::uuid, date '2027-02-01', date '2027-02-07', 'other', ' Family matter ')::text, true);

-- Ordinary members receive allocation metadata but not another member's reason.
select pg_temp.chores_as('20000000-0000-0000-0000-00000000000b');
select pg_temp.chores_check(
  (select reason is null and start_date = date '2027-02-01' and end_date = date '2027-02-07'
      and mode = 'other' and status = 'pending'
     from public.chore_availability_visible where id = current_setting('t.other')::uuid),
  'ordinary member sees availability metadata but not another member reason');
select pg_temp.chores_as('20000000-0000-0000-0000-00000000000c');
select pg_temp.chores_check(
  (select reason = 'Family matter' from public.chore_availability_visible where id = current_setting('t.other')::uuid),
  'requester sees own availability reason');

-- Establish an open assignment while the request is pending; approval does not
-- retroactively reassign it, but every later edit must revalidate availability.
select pg_temp.chores_as('20000000-0000-0000-0000-00000000000a');
select public.assign_chore_occurrence(current_setting('t.c')::uuid, date '2027-02-01',
  '20000000-0000-0000-0000-00000000000c', null);
select set_config('t.other_version',
  (select updated_at::text from public.chores where id = current_setting('t.c')::uuid), true);
select public.decide_availability(current_setting('t.other')::uuid, true);
select pg_temp.chores_check(
  (select reason = 'Family matter' from public.chore_availability_visible where id = current_setting('t.other')::uuid),
  'household owner sees another member reason');
select pg_temp.chores_expect_error(format(
  'select public.update_chore(%L::uuid, ''Dishes'', null, 10, date ''2026-12-07'', ''weekly'', %L::uuid, %L::timestamptz)',
  current_setting('t.c'), '20000000-0000-0000-0000-00000000000c', current_setting('t.other_version')),
  '22023', 'ASSIGNEE_UNAVAILABLE');
select pg_temp.chores_expect_error(format(
  'select public.assign_chore_occurrence(%L::uuid, date ''2027-02-01'', %L::uuid, %L::uuid)',
  current_setting('t.c'), '20000000-0000-0000-0000-00000000000c', '20000000-0000-0000-0000-00000000000c'), '22023', 'ASSIGNEE_UNAVAILABLE');

-- ---------------------------------------------------------------- update_chore
select public.assign_chore_occurrence(current_setting('t.c')::uuid, date '2027-02-01', '20000000-0000-0000-0000-00000000000b', '20000000-0000-0000-0000-00000000000c');
select set_config('t.v', (select updated_at::text from public.chores where id = current_setting('t.c')::uuid), true);
select pg_temp.chores_as('20000000-0000-0000-0000-00000000000c');
select pg_temp.chores_expect_error(format(
  'select public.update_chore(%L::uuid, ''Dishes'', null, 12, date ''2026-12-07'', ''weekly'', %L::uuid, %L::timestamptz)',
  current_setting('t.c'), '20000000-0000-0000-0000-00000000000c', current_setting('t.v')), '42501', 'NOT_AUTHORISED_REALLOCATION');
select pg_temp.chores_expect_error(format(
  'select public.update_chore(%L::uuid, ''Dishes'', null, 12, date ''2026-12-07'', ''weekly'', %L::uuid, %L::timestamptz)',
  current_setting('t.c'), '20000000-0000-0000-0000-00000000000b', '2000-01-01T00:00:00Z'), 'P0001', 'STALE_CHORE');
select pg_temp.chores_as('20000000-0000-0000-0000-00000000000a');
select pg_temp.chores_expect_error(format(
  'select public.update_chore(%L::uuid, ''Dishes'', null, 12, date ''2026-12-07'', ''weekly'', %L::uuid, %L::timestamptz)',
  current_setting('t.c'), '20000000-0000-0000-0000-00000000000c', current_setting('t.v')), '22023', 'ASSIGNEE_UNAVAILABLE');
select public.update_chore(current_setting('t.c')::uuid, 'Dishes', 'Rinse first', 12, date '2026-12-07', 'weekly',
  '20000000-0000-0000-0000-00000000000b', current_setting('t.v')::timestamptz);
select pg_temp.chores_check(
  (select bool_and(workload_points = 12 and assignee_id = '20000000-0000-0000-0000-00000000000b')
     from public.chore_assignments where chore_id = current_setting('t.c')::uuid and completed_date is null and retired_date is null),
  'edit updates open occurrences');

-- One-time chore: open occurrence moves with the date.
select set_config('t.one', public.create_chore(current_setting('t.h')::uuid, 'Fridge', null, 30, date '2026-12-10', 'one-time', '20000000-0000-0000-0000-00000000000b')::text, true);
select public.update_chore(current_setting('t.one')::uuid, 'Fridge', null, 30, date '2026-12-12', 'one-time',
  '20000000-0000-0000-0000-00000000000b', (select updated_at from public.chores where id = current_setting('t.one')::uuid));
select pg_temp.chores_check(
  (select due_date = '2026-12-12' from public.chore_assignments where chore_id = current_setting('t.one')::uuid),
  'one-time occurrence rescheduled');

-- ---------------------------------------------------------------- completion (exactly once, MYT)
select pg_temp.chores_as('20000000-0000-0000-0000-00000000000c');
select pg_temp.chores_expect_error(format('select public.complete_chore_assignment(%L::uuid)', current_setting('t.a14')), '42501', 'NOT_AUTHORISED');
select pg_temp.chores_as('20000000-0000-0000-0000-00000000000b');
select pg_temp.chores_check(public.complete_chore_assignment(current_setting('t.a14')::uuid) = 12, 'completion returns the points');
select pg_temp.chores_expect_error(format('select public.complete_chore_assignment(%L::uuid)', current_setting('t.a14')), 'P0003', 'ALREADY_COMPLETED');
select pg_temp.chores_check(
  (select completed_date = (now() at time zone 'Asia/Kuala_Lumpur')::date
      and credited_member_id = '20000000-0000-0000-0000-00000000000b'
     from public.chore_assignments where id = current_setting('t.a14')::uuid),
  'server-generated MYT completion date and fixed credit');
select pg_temp.chores_expect_error(format(
  'select public.assign_chore_occurrence(%L::uuid, date ''2026-12-14'', %L::uuid, %L::uuid)',
  current_setting('t.c'), '20000000-0000-0000-0000-00000000000b', '20000000-0000-0000-0000-00000000000b'), 'P0003', 'ALREADY_COMPLETED');
reset role;
set local timezone = 'America/Los_Angeles';
select pg_temp.chores_check(public.chores_today_myt() = (now() at time zone 'Asia/Kuala_Lumpur')::date, 'MYT date independent of session time zone');
reset timezone;
select pg_temp.chores_expect_error(format('update public.chore_assignments set credited_member_id = %L::uuid where id = %L::uuid',
  '20000000-0000-0000-0000-00000000000c', current_setting('t.a14')), 'P0001', 'CHORE_OCCURRENCE_IMMUTABLE');
select pg_temp.chores_expect_error(format('delete from public.chore_assignments where id = %L::uuid', current_setting('t.a14')), '42501', 'CHORE_OCCURRENCE_DELETE_FORBIDDEN');
set local role authenticated;

-- ---------------------------------------------------------------- no direct client writes
select pg_temp.chores_as('20000000-0000-0000-0000-00000000000a');
select pg_temp.chores_expect_error(format('insert into public.chores(household_id, title, workload_points, start_date, recurrence_pattern, created_by) values (%L::uuid, ''x'', 1, current_date, ''daily'', auth.uid())', current_setting('t.h')), '42501');
select pg_temp.chores_expect_error('update public.chore_assignments set workload_points = 0', '42501');
select pg_temp.chores_expect_error('delete from public.chore_availability', '42501');
select pg_temp.chores_expect_error('select reason from public.chore_availability', '42501');
select pg_temp.chores_expect_error('select public.chores_lock_household(gen_random_uuid())', '42501');

-- ---------------------------------------------------------------- D1: departure releases open work, keeps history
-- L completes one occurrence so they have history, then leaves.
select pg_temp.chores_as('20000000-0000-0000-0000-00000000000a');
select set_config('t.a35', public.assign_chore_occurrence(current_setting('t.c')::uuid, date '2027-01-11', '20000000-0000-0000-0000-00000000000c', null)::text, true);
select set_config('t.a18', public.assign_chore_occurrence(current_setting('t.c')::uuid, date '2027-01-18', '20000000-0000-0000-0000-00000000000c', null)::text, true);
select pg_temp.chores_as('20000000-0000-0000-0000-00000000000c');
select public.complete_chore_assignment(current_setting('t.a35')::uuid);
select public.manage_household_member(
  (select id from public.household_members where household_id = current_setting('t.h')::uuid
      and user_id = '20000000-0000-0000-0000-00000000000c'), null, true);
-- Former member L can no longer read the household's chores.
select pg_temp.chores_check((select count(*) = 0 from public.chore_assignments), 'former member loses read access');
select pg_temp.chores_as('20000000-0000-0000-0000-00000000000a');
select pg_temp.chores_check(
  (select count(*) = 0 from public.chore_assignments
    where household_id = current_setting('t.h')::uuid and assignee_id = '20000000-0000-0000-0000-00000000000c'
      and completed_date is null and retired_date is null),
  'departed member has no open occurrences');
select pg_temp.chores_check(
  (select assignee_id is null and completed_date is null from public.chore_assignments where id = current_setting('t.a18')::uuid),
  'open occurrence released, record kept');
select pg_temp.chores_check(
  (select credited_member_id = '20000000-0000-0000-0000-00000000000c' from public.chore_assignments where id = current_setting('t.a35')::uuid),
  'former member completed history kept and readable');
select pg_temp.chores_check(
  (select count(*) = 0 from public.chore_availability_visible where member_id = '20000000-0000-0000-0000-00000000000c'),
  'availability removed by cascade');
select pg_temp.chores_check(
  (select completed_points = 12 and completed_count = 1
     from public.get_chore_contribution_totals(current_setting('t.h')::uuid)
    where member_id = '20000000-0000-0000-0000-00000000000c'),
  'totals include the former member');
select pg_temp.chores_expect_error(format(
  'select public.assign_chore_occurrence(%L::uuid, date ''2027-01-18'', %L::uuid, null)',
  current_setting('t.c'), '20000000-0000-0000-0000-00000000000c'), '23503', 'ASSIGNEE_NOT_A_MEMBER');
-- Released occurrence can be reassigned by any member (unassigned now).
select pg_temp.chores_as('20000000-0000-0000-0000-00000000000b');
select pg_temp.chores_check(
  public.assign_chore_occurrence(current_setting('t.c')::uuid, date '2027-01-18', '20000000-0000-0000-0000-00000000000b', null, 'manual')
  = current_setting('t.a18')::uuid, 'released occurrence reassigned in place');

-- ---------------------------------------------------------------- archive
select pg_temp.chores_expect_error(format('select public.archive_chore(%L::uuid)', current_setting('t.c')), '42501', 'NOT_AUTHORISED');
select pg_temp.chores_as('20000000-0000-0000-0000-00000000000a');
select set_config('t.open_before', (select count(*)::text from public.chore_assignments
  where chore_id = current_setting('t.c')::uuid and completed_date is null and retired_date is null), true);
select pg_temp.chores_check(public.archive_chore(current_setting('t.c')::uuid) = current_setting('t.open_before')::integer, 'archive retires every open occurrence');
select pg_temp.chores_check(public.archive_chore(current_setting('t.c')::uuid) = 0, 'archive is idempotent');
select pg_temp.chores_check(
  (select count(*) = 0 from public.chore_assignments where chore_id = current_setting('t.c')::uuid and completed_date is null and retired_date is null),
  'no open occurrences after archive');
select pg_temp.chores_check(
  (select count(*) = 2 from public.chore_assignments where chore_id = current_setting('t.c')::uuid and completed_date is not null and retired_date is null),
  'completed history untouched by archive');
select pg_temp.chores_expect_error(format('select public.assign_chore_occurrence(%L::uuid, date ''2027-03-01'', %L::uuid, null)', current_setting('t.c'), '20000000-0000-0000-0000-00000000000b'), '55000', 'CHORE_ARCHIVED');
select pg_temp.chores_expect_error(format('select public.complete_chore_assignment(%L::uuid)', current_setting('t.a21')), '55000', 'CHORE_ARCHIVED');
select pg_temp.chores_expect_error(format(
  'select public.update_chore(%L::uuid, ''Dishes'', null, 1, date ''2026-12-07'', ''weekly'', null, now())', current_setting('t.c')), '55000', 'CHORE_ARCHIVED');

-- ---------------------------------------------------------------- RLS isolation and privileges
select pg_temp.chores_as('20000000-0000-0000-0000-00000000000d');
select pg_temp.chores_check(
  (select count(*) from public.chores) + (select count(*) from public.chore_assignments) + (select count(*) from public.chore_availability_visible) = 0,
  'outsider sees no Chores rows');
select pg_temp.chores_expect_error(format('select * from public.get_chore_contribution_totals(%L::uuid)', current_setting('t.h')), '42501', 'NOT_AUTHORISED');
-- Outsider (X, member of no household holding these rows) is denied on EVERY
-- write RPC, not only create_chore: each one locks the household and requires
-- membership before touching a row. These pin the cross-household write
-- boundary for the non-exchange RPCs (exchange coverage is in
-- chores_exchange_behavioral_tests.sql).
select pg_temp.chores_expect_error(format(
  'select public.update_chore(%L::uuid, ''Dishes'', null, 1, date ''2026-12-07'', ''weekly'', null, now())',
  current_setting('t.c')), '42501', 'NOT_AUTHORISED');
select pg_temp.chores_expect_error(format(
  'select public.assign_chore_occurrence(%L::uuid, date ''2026-12-21'', %L::uuid, null)',
  current_setting('t.c'), '20000000-0000-0000-0000-00000000000b'), '42501', 'NOT_AUTHORISED');
select pg_temp.chores_expect_error(format(
  'select public.complete_chore_assignment(%L::uuid)', current_setting('t.a14')), '42501', 'NOT_AUTHORISED');
select pg_temp.chores_expect_error(format(
  'select public.archive_chore(%L::uuid)', current_setting('t.c')), '42501', 'NOT_AUTHORISED');
select pg_temp.chores_expect_error(format(
  'select public.submit_availability(%L::uuid, date ''2026-12-20'', date ''2026-12-21'', null, null)',
  current_setting('t.h')), '42501', 'NOT_AUTHORISED');
-- Availability RPCs resolve the request row FIRST (it is invisible to an
-- outsider through RLS), so the outsider gets NOT_FOUND — equally secure:
-- no household data is revealed and no state can change. update/assign/
-- complete/archive/submit lock the household first and yield NOT_AUTHORISED.
select pg_temp.chores_expect_error(format(
  'select public.decide_availability(%L::uuid, true)', current_setting('t.away')), 'P0002', 'AVAILABILITY_NOT_FOUND');
select pg_temp.chores_expect_error(format(
  'select public.withdraw_availability(%L::uuid)', current_setting('t.away')), 'P0002', 'AVAILABILITY_NOT_FOUND');
select pg_temp.chores_expect_error(format(
  'select public.revoke_availability(%L::uuid)', current_setting('t.away')), 'P0002', 'AVAILABILITY_NOT_FOUND');
set local role anon;
select pg_temp.chores_expect_error('select * from public.chores', '42501');
reset role;
do $$ begin
  if has_table_privilege('authenticated', 'public.chores', 'INSERT')
     or has_table_privilege('authenticated', 'public.chore_assignments', 'UPDATE')
     or has_table_privilege('authenticated', 'public.chore_availability', 'DELETE')
     or has_table_privilege('anon', 'public.chores', 'SELECT') then
    raise exception 'EXCESSIVE_CHORES_TABLE_PRIVILEGE';
  end if;
  if not has_table_privilege('authenticated', 'public.chore_assignments', 'SELECT')
     or has_table_privilege('authenticated', 'public.chore_availability', 'SELECT')
     or not has_table_privilege('authenticated', 'public.chore_availability_visible', 'SELECT') then
    raise exception 'INVALID_AVAILABILITY_READ_PRIVILEGES';
  end if;
  if has_function_privilege('anon', 'public.create_chore(uuid,text,text,integer,date,text,uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.chores_lock_household(uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.chores_release_departed_member()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.chores_member_excluded_on(uuid,uuid,date)', 'EXECUTE') then
    raise exception 'EXCESSIVE_CHORES_FUNCTION_PRIVILEGE';
  end if;
  if not has_function_privilege('authenticated', 'public.archive_chore(uuid)', 'EXECUTE') then
    raise exception 'MISSING_CHORES_RPC_GRANT';
  end if;
  -- Chore Exchange is created only by 00024 (approved decision E1); the static
  -- test keeps it out of 00020-00023. Here: it must be RLS-protected and
  -- client-read-only. Its behaviour is in chores_exchange_behavioral_tests.sql.
  if not exists (select 1 from pg_class where oid = 'public.chore_exchanges'::regclass and relrowsecurity)
     or has_table_privilege('authenticated', 'public.chore_exchanges', 'INSERT')
     or has_table_privilege('authenticated', 'public.chore_exchanges', 'UPDATE')
     or has_table_privilege('authenticated', 'public.chore_exchanges', 'DELETE')
     or has_table_privilege('anon', 'public.chore_exchanges', 'SELECT') then
    raise exception 'EXCHANGE_TABLE_NOT_PROTECTED';
  end if;
end $$;

select 'CHORES BEHAVIOURAL TESTS PASSED' as result;
rollback;
