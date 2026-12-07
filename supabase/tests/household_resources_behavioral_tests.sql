-- LOCAL DISPOSABLE DATABASE ONLY; rolls back all test fixtures.
begin;
create function pg_temp.resource_check(ok boolean, label text) returns void language plpgsql as $$ begin if ok is distinct from true then raise exception 'RESOURCE_ASSERTION: %',label; end if; end $$;
create function pg_temp.resource_error(statement text, expected text) returns void language plpgsql as $$
declare code text; begin
  begin execute statement; exception when others then get stacked diagnostics code=returned_sqlstate; if code=expected then return; end if; raise exception 'RESOURCE_WRONG_ERROR: % expected %',code,expected; end;
  raise exception 'RESOURCE_EXPECTED_ERROR: %',statement;
end $$;
select set_config('r.owner',gen_random_uuid()::text,true),set_config('r.member',gen_random_uuid()::text,true),set_config('r.other',gen_random_uuid()::text,true),set_config('r.house',gen_random_uuid()::text,true),set_config('r.foreign',gen_random_uuid()::text,true);
insert into auth.users(id,email) select current_setting(k)::uuid,k||'-resources@example.invalid' from unnest(array['r.owner','r.member','r.other']) k;
insert into public.households(id,name,created_by) values(current_setting('r.house')::uuid,'Resources test',current_setting('r.owner')::uuid),(current_setting('r.foreign')::uuid,'Foreign resources',current_setting('r.other')::uuid);
insert into public.household_members(household_id,user_id,role) values(current_setting('r.house')::uuid,current_setting('r.owner')::uuid,'owner'),(current_setting('r.house')::uuid,current_setting('r.member')::uuid,'member'),(current_setting('r.foreign')::uuid,current_setting('r.other')::uuid,'owner');
set local role authenticated;
select set_config('request.jwt.claims',json_build_object('sub',current_setting('r.owner'),'role','authenticated')::text,true);
select set_config('r.item',public.household_resource_action(current_setting('r.house')::uuid,'item.create','{"name":"Borrowable lamp","category":"Electronics","itemKind":"asset","quantity":1}')::text,true);
select pg_temp.resource_check((select available_quantity=1 from public.household_items where id=current_setting('r.item')::uuid),'asset created with full availability');
select pg_temp.resource_error('insert into public.household_items(household_id) values (null)','42501');
select set_config('request.jwt.claims',json_build_object('sub',current_setting('r.member'),'role','authenticated')::text,true);
select pg_temp.resource_error(format('select public.household_resource_action(%L::uuid,''item.create'',''{}'')',current_setting('r.house')),'42501');
select set_config('r.req',public.household_resource_action(current_setting('r.house')::uuid,'request.create',jsonb_build_object('itemId',current_setting('r.item'),'quantity',1))::text,true);
select pg_temp.resource_error(format('select public.household_resource_action(%L::uuid,''request.status'',%L::jsonb)',current_setting('r.house'),jsonb_build_object('id',current_setting('r.req'),'status','approved')),'42501');
select set_config('request.jwt.claims',json_build_object('sub',current_setting('r.owner'),'role','authenticated')::text,true);
select public.household_resource_action(current_setting('r.house')::uuid,'request.status',jsonb_build_object('id',current_setting('r.req'),'status','approved'));
select public.household_resource_action(current_setting('r.house')::uuid,'request.status',jsonb_build_object('id',current_setting('r.req'),'status','borrowed'));
select pg_temp.resource_check((select available_quantity=0 from public.household_items where id=current_setting('r.item')::uuid),'borrow subtracts exactly once');
select pg_temp.resource_error(format('select public.household_resource_action(%L::uuid,''request.status'',%L::jsonb)',current_setting('r.house'),jsonb_build_object('id',current_setting('r.req'),'status','borrowed')),'55000');
select pg_temp.resource_error(format('select public.household_resource_action(%L::uuid,''item.correct'',%L::jsonb)',current_setting('r.house'),jsonb_build_object('id',current_setting('r.item'),'quantity',0)),'22023');
select pg_temp.resource_error(format('select public.household_resource_action(%L::uuid,''item.archive'',%L::jsonb)',current_setting('r.house'),jsonb_build_object('id',current_setting('r.item'))),'55000');
select set_config('request.jwt.claims',json_build_object('sub',current_setting('r.member'),'role','authenticated')::text,true);
select public.household_resource_action(current_setting('r.house')::uuid,'request.status',jsonb_build_object('id',current_setting('r.req'),'status','returned'));
select pg_temp.resource_error(format('select public.household_resource_action(%L::uuid,''request.status'',%L::jsonb)',current_setting('r.house'),jsonb_build_object('id',current_setting('r.req'),'status','returned')),'55000');
select pg_temp.resource_check((select available_quantity=1 from public.household_items where id=current_setting('r.item')::uuid),'return restores once');
select set_config('r.list',public.household_resource_action(current_setting('r.house')::uuid,'list.create','{"name":"Groceries"}')::text,true);
select set_config('r.shopping',public.household_resource_action(current_setting('r.house')::uuid,'shopping.create',jsonb_build_object('listId',current_setting('r.list'),'name','Rice','quantity',1,'unit','bag','estimatedPriceSen',1200))::text,true);
select public.household_resource_action(current_setting('r.house')::uuid,'shopping.claim',jsonb_build_object('id',current_setting('r.shopping')));
select public.household_resource_action(current_setting('r.house')::uuid,'shopping.status',jsonb_build_object('id',current_setting('r.shopping'),'status','purchased'));
select pg_temp.resource_check((select purchased_by=current_setting('r.member')::uuid from public.shopping_items where id=current_setting('r.shopping')::uuid),'purchase attribution is server identity');
select set_config('r.issue',public.household_resource_action(current_setting('r.house')::uuid,'issue.create','{"title":"Tap","description":"Leaking","category":"Plumbing","priority":"high"}')::text,true);
select set_config('request.jwt.claims',json_build_object('sub',current_setting('r.owner'),'role','authenticated')::text,true);
select public.household_resource_action(current_setting('r.house')::uuid,'issue.assign',jsonb_build_object('id',current_setting('r.issue'),'assigneeId',current_setting('r.member')));
select set_config('request.jwt.claims',json_build_object('sub',current_setting('r.member'),'role','authenticated')::text,true);
select public.household_resource_action(current_setting('r.house')::uuid,'issue.status',jsonb_build_object('id',current_setting('r.issue'),'status','in_progress'));
select pg_temp.resource_error(format('select public.household_resource_action(%L::uuid,''issue.status'',%L::jsonb)',current_setting('r.house'),jsonb_build_object('id',current_setting('r.issue'),'status','resolved')),'22023');
select public.household_resource_action(current_setting('r.house')::uuid,'issue.status',jsonb_build_object('id',current_setting('r.issue'),'status','resolved','note','Washer replaced'));
select set_config('request.jwt.claims',json_build_object('sub',current_setting('r.owner'),'role','authenticated')::text,true);
select set_config('r.facility',public.household_resource_action(current_setting('r.house')::uuid,'facility.create','{"name":"Study room"}')::text,true);
select set_config('r.booking',public.household_resource_action(current_setting('r.house')::uuid,'booking.create',jsonb_build_object('facilityId',current_setting('r.facility'),'date','2099-01-01','startHour',9))::text,true);
select pg_temp.resource_error(format('select public.household_resource_action(%L::uuid,''booking.create'',%L::jsonb)',current_setting('r.house'),jsonb_build_object('facilityId',current_setting('r.facility'),'date','2099-01-01','startHour',9)),'23505');
select public.household_resource_action(current_setting('r.house')::uuid,'booking.cancel',jsonb_build_object('id',current_setting('r.booking'),'reason','Changed plans'));
select public.household_resource_action(current_setting('r.house')::uuid,'booking.create',jsonb_build_object('facilityId',current_setting('r.facility'),'date','2099-01-01','startHour',9));
select set_config('r.rule',public.household_resource_action(current_setting('r.house')::uuid,'rule.create','{"title":"Quiet time","body":"After 10pm","category":"Noise and quiet hours","priority":"normal","effectiveDate":"2026-12-07"}')::text,true);
select set_config('request.jwt.claims',json_build_object('sub',current_setting('r.member'),'role','authenticated')::text,true);
select public.household_resource_action(current_setting('r.house')::uuid,'rule.acknowledge',jsonb_build_object('id',current_setting('r.rule'),'revision',1));
select public.household_resource_action(current_setting('r.house')::uuid,'rule.acknowledge',jsonb_build_object('id',current_setting('r.rule'),'revision',1));
select pg_temp.resource_check((select count(*)=1 from public.household_rule_acknowledgements where rule_id=current_setting('r.rule')::uuid),'acknowledgement is idempotent');
-- Idempotent replay must not create a duplicate acknowledgement NOR a
-- duplicate/misleading activity-history entry (intended behaviour, kept):
-- the second call writes no history row for the same actor+action+entity.
select pg_temp.resource_check(
  (select count(*)=1 from public.household_resource_activity
    where action='rule.acknowledge' and entity_id=current_setting('r.rule')::uuid
      and actor_id=current_setting('r.member')::uuid),
  'repeated acknowledgement writes exactly one history entry');
select set_config('request.jwt.claims',json_build_object('sub',current_setting('r.owner'),'role','authenticated')::text,true);
select public.household_resource_action(current_setting('r.house')::uuid,'rule.update',jsonb_build_object('id',current_setting('r.rule'),'expectedUpdatedAt',(select updated_at from public.household_rules where id=current_setting('r.rule')::uuid),'title','Quiet time','body','After 11pm','category','Noise and quiet hours','priority','normal','effectiveDate','2026-12-07'));
select pg_temp.resource_check((select count(*)=2 from public.household_rule_revisions where rule_id=current_setting('r.rule')::uuid),'rule revisions preserved');
select pg_temp.resource_error(format('select public.household_resource_action(%L::uuid,''rule.acknowledge'',%L::jsonb)',current_setting('r.house'),jsonb_build_object('id',current_setting('r.rule'),'revision',1)),'55000');
select pg_temp.resource_check(public.household_resource_snapshot(current_setting('r.house')::uuid)->'items' is not null,'snapshot reads real resources');
select set_config('request.jwt.claims',json_build_object('sub',current_setting('r.other'),'role','authenticated')::text,true);
select pg_temp.resource_check((select count(*)=0 from public.household_items),'outsider reads zero items');
select pg_temp.resource_check((select count(*)=0 from public.household_resource_activity),'outsider reads zero history');
select pg_temp.resource_error(format('select public.household_resource_snapshot(%L::uuid)',current_setting('r.house')),'42501');
select pg_temp.resource_error(format('select public.household_resource_action(%L::uuid,''request.create'',%L::jsonb)',current_setting('r.foreign'),jsonb_build_object('itemId',current_setting('r.item'),'quantity',1)),'P0002');
set local role anon;
select pg_temp.resource_error('select * from public.household_items','42501');
select pg_temp.resource_error(format('select public.household_resource_snapshot(%L::uuid)',current_setting('r.house')),'42501');
reset role;
select 'HOUSEHOLD RESOURCES BEHAVIOURAL TESTS PASSED' as result;
rollback;
