-- DISPOSABLE DATABASE ONLY. Auth API signup still requires a separate test.
begin;
insert into auth.users(id,email,raw_user_meta_data) values
('10000000-0000-0000-0000-000000000001','owner@example.invalid','{"full_name":" Owner "}'),
('10000000-0000-0000-0000-000000000002','member@example.invalid','{}'),
('10000000-0000-0000-0000-000000000003','outsider@example.invalid','{}');
create function pg_temp.expect_error(statement text, expected_state text, expected_message text default null)
returns void language plpgsql as $$
declare actual_state text; actual_message text;
begin
  begin execute statement;
  exception when others then
    get stacked diagnostics actual_state=returned_sqlstate,actual_message=message_text;
    if actual_state=expected_state and (expected_message is null or actual_message=expected_message) then return; end if;
    raise;
  end;
  raise exception 'EXPECTED_ERROR_NOT_RAISED: %',statement;
end $$;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-000000000001","role":"authenticated"}',true);
select pg_temp.expect_error($q$select public.create_household(' ')$q$,'22023','INVALID_HOUSEHOLD_NAME');
select set_config('test.household',public.create_household(' Recovery test ')::text,true);
select set_config('test.code',public.create_household_invitation(current_setting('test.household')::uuid),true);
select pg_temp.expect_error('select public.create_household(null)','22023','INVALID_HOUSEHOLD_NAME');
select pg_temp.expect_error(format('select public.create_household_invitation(%L::uuid,null)',current_setting('test.household')),'22023','INVALID_EXPIRY');
select pg_temp.expect_error(format('select public.create_household_invitation(%L::uuid,interval ''31 days'')',current_setting('test.household')),'22023','INVALID_EXPIRY');
select set_config('test.revoked_code',public.create_household_invitation(current_setting('test.household')::uuid),true);
select public.revoke_household_invitation((select id from public.household_invitations where invitation_code=current_setting('test.revoked_code')));
reset role;
insert into public.household_invitations(household_id,invitation_code,created_by,created_at,expires_at)
values(current_setting('test.household')::uuid,'EXPIRED12345','10000000-0000-0000-0000-000000000001',now()-interval '2 days',now()-interval '1 day');
set local role authenticated;
do $$ begin
 if current_setting('test.code') !~ '^[A-Z2-7]{12}$' or not exists(select 1 from public.household_invitations where invitation_code=current_setting('test.code')) then raise exception 'INVALID_PERSISTED_CODE'; end if;
end $$;
select pg_temp.expect_error('delete from public.household_invitations','42501');
select pg_temp.expect_error('update public.profiles set email=''x@example.invalid''','42501');
select pg_temp.expect_error('update public.household_members set role=''owner''','42501');
select pg_temp.expect_error(format('select public.manage_household_member(%L::uuid,null,true)',(select id from public.household_members where household_id=current_setting('test.household')::uuid)),'P0003','LAST_OWNER');
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-000000000002","role":"authenticated"}',true);
select pg_temp.expect_error(format('select public.accept_household_invitation(%L)',current_setting('test.revoked_code')),'22023','INVITATION_REVOKED');
select pg_temp.expect_error('select public.accept_household_invitation(''EXPIRED12345'')','22023','INVITATION_EXPIRED');
select pg_temp.expect_error('select public.accept_household_invitation(null)','22023','INVALID_INVITATION_CODE');
select public.accept_household_invitation(current_setting('test.code'));
select pg_temp.expect_error(format('select public.accept_household_invitation(%L)',current_setting('test.code')),'23505','INVITATION_ALREADY_USED');
select pg_temp.expect_error(format('select public.create_household_invitation(%L::uuid)',current_setting('test.household')),'42501','NOT_AUTHORISED');
select pg_temp.expect_error('select email from public.profiles','42501');
select pg_temp.expect_error('insert into public.household_members(household_id,user_id) values(gen_random_uuid(),gen_random_uuid())','42501');
select pg_temp.expect_error('update public.household_members set user_id=gen_random_uuid()','42501');
select pg_temp.expect_error(format('select public.transfer_ownership(%L::uuid,''10000000-0000-0000-0000-000000000002'')',current_setting('test.household')),'42501','NOT_AUTHORISED');
do $$ begin
 if exists(select 1 from public.household_invitations) then raise exception 'MEMBER_CAN_READ_CODES'; end if;
 if (select count(*) from public.public_profiles)<>2 then raise exception 'PUBLIC_PROFILE_ACCESS_WRONG'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-000000000003","role":"authenticated"}',true);
do $$ begin if exists(select 1 from public.households) then raise exception 'UNRELATED_HOUSEHOLD_VISIBLE'; end if; end $$;
select set_config('request.jwt.claims','{"sub":"10000000-0000-0000-0000-000000000001","role":"authenticated"}',true);
select pg_temp.expect_error(format('select public.transfer_ownership(%L::uuid,''10000000-0000-0000-0000-000000000003'')',current_setting('test.household')),'23503','TARGET_NOT_A_MEMBER');
select public.transfer_ownership(current_setting('test.household')::uuid,'10000000-0000-0000-0000-000000000002');
set constraints all immediate;
set local role anon;
select pg_temp.expect_error('select * from public.households','42501');
reset role;
do $$ begin
 if has_column_privilege('authenticated','public.profiles','email','SELECT') or has_column_privilege('authenticated','public.households','id','UPDATE') or has_column_privilege('authenticated','public.household_members','role','UPDATE') or has_table_privilege('authenticated','public.household_invitations','DELETE') then raise exception 'EXCESSIVE_CLIENT_PRIVILEGE'; end if;
 if has_function_privilege('anon','public.create_household(text)','EXECUTE') or has_function_privilege('authenticated','public.handle_new_user()','EXECUTE') then raise exception 'EXCESSIVE_FUNCTION_PRIVILEGE'; end if;
end $$;
select pg_temp.expect_error('insert into auth.users(id,email) values(''10000000-0000-0000-0000-000000000004'',null)','P0001','PROFILE_CREATION_FAILED');
select pg_temp.expect_error(format('delete from public.household_members where household_id=%L::uuid and role=''owner''; set constraints all immediate',current_setting('test.household')),'23514','EXACTLY_ONE_OWNER_REQUIRED');
do $$ begin
 if exists(select 1 from auth.users where id='10000000-0000-0000-0000-000000000004') then raise exception 'FAILED_SIGNUP_NOT_ROLLED_BACK'; end if;
 if (select full_name from public.profiles where id='10000000-0000-0000-0000-000000000001')<>'Owner' then raise exception 'PROFILE_NAME_NOT_NORMALISED'; end if;
 if (select count(*) from public.profiles where id::text like '10000000-%')<>3 then raise exception 'PROFILE_CREATION_FAILED'; end if;
 if (select count(*) from public.household_members where household_id=current_setting('test.household')::uuid and role='owner')<>1 then raise exception 'OWNER_INTEGRITY_FAILED'; end if;
end $$;
rollback;
