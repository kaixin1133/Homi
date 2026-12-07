-- A closed action vocabulary, one household-first transaction boundary, no
-- caller-supplied actor/role, no dynamic SQL or direct client writes.
create function public.household_resource_action(p_household_id uuid, p_action text, p_input jsonb default '{}'::jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid(); admin boolean; result_id uuid; entity uuid;
  name_snapshot text; expected timestamptz; actual timestamptz;
  item public.household_items%rowtype; req public.item_requests%rowtype;
  issue public.household_issues%rowtype; shopping public.shopping_items%rowtype;
  facility public.household_facilities%rowtype; booking public.facility_bookings%rowtype;
  rule public.household_rules%rowtype; list public.shopping_lists%rowtype;
  next_status text; qty integer; target uuid; date_myt date := (now() at time zone 'Asia/Kuala_Lumpur')::date;
  target_date date; target_hour integer; borrowed integer;
  history_details jsonb := '{}'::jsonb;
begin
  if actor is null then raise exception 'AUTHENTICATION_REQUIRED' using errcode='42501'; end if;
  if jsonb_typeof(p_input) is distinct from 'object' or octet_length(p_input::text)>20000 then
    raise exception 'INVALID_INPUT' using errcode='22023';
  end if;
  perform 1 from public.households where id=p_household_id for update;
  if not found or not public.is_household_member(p_household_id) then
    raise exception 'NOT_AUTHORISED' using errcode='42501';
  end if;
  admin := public.is_household_admin(p_household_id);
  select full_name into name_snapshot from public.profiles where id=actor;
  name_snapshot := coalesce(name_snapshot,'Household member');
  entity := nullif(p_input->>'id','')::uuid;

  -- Edits use the last-seen timestamp to reject stale forms after concurrent
  -- updates. State transitions independently re-check their allowed predecessor.
  if p_action in ('item.update','facility.update','list.rename','shopping.update','booking.update','rule.update') then
    expected := nullif(p_input->>'expectedUpdatedAt','')::timestamptz;
    if expected is null then raise exception 'EXPECTED_VERSION_REQUIRED' using errcode='22023'; end if;
  end if;

  if p_action in ('item.create','item.update','item.archive','item.stock','item.correct') then
    if not admin then raise exception 'ADMIN_REQUIRED' using errcode='42501'; end if;
    if p_action<>'item.create' then
      select * into item from public.household_items where id=entity and household_id=p_household_id for update;
      if not found then raise exception 'ITEM_NOT_FOUND' using errcode='P0002'; end if;
      if item.archived_at is not null then raise exception 'ITEM_ARCHIVED' using errcode='55000'; end if;
      result_id:=item.id;
    end if;
    if p_action='item.create' then
      qty:=(p_input->>'quantity')::integer;
      insert into public.household_items(household_id,name,description,category,location,item_kind,quantity,available_quantity,minimum_stock,created_by)
      values(p_household_id,btrim(p_input->>'name'),coalesce(p_input->>'description',''),p_input->>'category',coalesce(p_input->>'location',''),p_input->>'itemKind',qty,qty,coalesce((p_input->>'minimumStock')::integer,0),actor)
      returning id into result_id;
    elsif p_action='item.update' then
      if item.updated_at<>expected then raise exception 'STALE_VERSION' using errcode='40001'; end if;
      if p_input ? 'itemKind' and p_input->>'itemKind' is distinct from item.item_kind then raise exception 'ITEM_KIND_IMMUTABLE' using errcode='22023'; end if;
      if p_input ? 'quantity' and (p_input->>'quantity')::integer is distinct from item.quantity then
        if item.item_kind<>'asset' then raise exception 'USE_STOCK_ADJUSTMENT' using errcode='22023'; end if;
        qty:=(p_input->>'quantity')::integer; borrowed:=item.quantity-item.available_quantity;
        if qty is null or qty<borrowed then raise exception 'QUANTITY_BELOW_BORROWED' using errcode='22023'; end if;
        update public.household_items set quantity=qty,available_quantity=qty-borrowed where id=item.id;
      end if;
      update public.household_items set name=btrim(p_input->>'name'),description=coalesce(p_input->>'description',''),category=p_input->>'category',location=coalesce(p_input->>'location',''),minimum_stock=coalesce((p_input->>'minimumStock')::integer,0) where id=item.id;
    elsif p_action='item.archive' then
      if exists(select 1 from public.item_requests where item_id=item.id and status in ('pending','approved','borrowed')) then
        raise exception 'ITEM_HAS_OUTSTANDING_REQUESTS' using errcode='55000';
      end if;
      update public.household_items set archived_at=now() where id=item.id;
    elsif p_action='item.stock' then
      if item.item_kind<>'consumable' then raise exception 'CONSUMABLE_REQUIRED' using errcode='22023'; end if;
      qty:=(p_input->>'delta')::integer;
      if qty is null or qty=0 then raise exception 'INVALID_STOCK_ADJUSTMENT' using errcode='22023'; end if;
      update public.household_items set quantity=quantity+qty,available_quantity=quantity+qty where id=item.id;
    else
      if item.item_kind<>'asset' then raise exception 'ASSET_REQUIRED' using errcode='22023'; end if;
      qty:=(p_input->>'quantity')::integer; borrowed:=item.quantity-item.available_quantity;
      if qty is null or qty<borrowed then raise exception 'QUANTITY_BELOW_BORROWED' using errcode='22023'; end if;
      update public.household_items set quantity=qty,available_quantity=qty-borrowed where id=item.id;
    end if;

  elsif p_action in ('request.create','request.status','request.reconcile') then
    if p_action='request.create' then
      select * into item from public.household_items where id=(p_input->>'itemId')::uuid and household_id=p_household_id for update;
      if not found or item.archived_at is not null then raise exception 'ITEM_NOT_FOUND' using errcode='P0002'; end if;
      qty:=(p_input->>'quantity')::integer;
      if qty is null or qty<=0 or qty>item.quantity then raise exception 'INVALID_QUANTITY' using errcode='22023'; end if;
      insert into public.item_requests(household_id,item_id,requested_by,quantity,note)
      values(p_household_id,item.id,actor,qty,coalesce(p_input->>'note','')) returning id into result_id;
    else
      select * into req from public.item_requests where id=entity and household_id=p_household_id for update;
      if not found then raise exception 'REQUEST_NOT_FOUND' using errcode='P0002'; end if;
      select * into item from public.household_items where id=req.item_id and household_id=p_household_id for update;
      next_status:=p_input->>'status'; result_id:=req.id;
      if p_action='request.reconcile' then
        if not admin then raise exception 'ADMIN_REQUIRED' using errcode='42501'; end if;
        if req.status<>'borrowed' or item.item_kind<>'asset' then raise exception 'REQUEST_NOT_OUTSTANDING' using errcode='55000'; end if;
        if exists(select 1 from public.household_members where household_id=p_household_id and user_id=req.requested_by) then raise exception 'MEMBER_STILL_ACTIVE' using errcode='55000'; end if;
        next_status:=p_input->>'resolution';
        if next_status is null or next_status not in ('returned','lost') or nullif(btrim(p_input->>'note'),'') is null then raise exception 'RECONCILIATION_DETAILS_REQUIRED' using errcode='22023'; end if;
        -- Departure is not evidence of physical return. Only an explicit admin
        -- decision restores stock; a loss reduces total units, never availability.
        if next_status='returned' then
          update public.household_items set available_quantity=available_quantity+req.quantity where id=item.id;
        else
          update public.household_items set quantity=quantity-req.quantity where id=item.id;
        end if;
        history_details:=jsonb_build_object('requestedBy',req.requested_by,'itemId',req.item_id,'quantity',req.quantity,'resolution',next_status);
      elsif next_status='cancelled' then
        if req.requested_by<>actor or req.status<>'pending' then raise exception 'REQUEST_NOT_CANCELLABLE' using errcode='42501'; end if;
      elsif next_status in ('approved','rejected') then
        if not admin then raise exception 'ADMIN_REQUIRED' using errcode='42501'; end if;
        if req.status<>'pending' then raise exception 'REQUEST_ALREADY_RESOLVED' using errcode='55000'; end if;
      elsif next_status in ('borrowed','fulfilled') then
        if not admin then raise exception 'ADMIN_REQUIRED' using errcode='42501'; end if;
        if req.status<>'approved' or item.archived_at is not null then raise exception 'REQUEST_NOT_OUTSTANDING' using errcode='55000'; end if;
        if not exists(select 1 from public.household_members where household_id=p_household_id and user_id=req.requested_by) then raise exception 'REQUESTER_DEPARTED' using errcode='55000'; end if;
        if next_status='borrowed' and item.item_kind='asset' then
          if item.available_quantity<req.quantity then raise exception 'INSUFFICIENT_ASSET_STOCK' using errcode='55000'; end if;
          update public.household_items set available_quantity=available_quantity-req.quantity where id=item.id;
        elsif next_status='fulfilled' and item.item_kind='consumable' then
          if item.quantity<req.quantity then raise exception 'INSUFFICIENT_CONSUMABLE_STOCK' using errcode='55000'; end if;
          update public.household_items set quantity=quantity-req.quantity,available_quantity=quantity-req.quantity where id=item.id;
        else raise exception 'INVALID_REQUEST_TRANSITION' using errcode='22023'; end if;
      elsif next_status='returned' then
        if not admin and req.requested_by<>actor then raise exception 'NOT_AUTHORISED' using errcode='42501'; end if;
        if req.status<>'borrowed' or item.item_kind<>'asset' then raise exception 'REQUEST_NOT_OUTSTANDING' using errcode='55000'; end if;
        if not exists(select 1 from public.household_members where household_id=p_household_id and user_id=req.requested_by) then raise exception 'USE_DEPARTURE_RECONCILIATION' using errcode='55000'; end if;
        update public.household_items set available_quantity=available_quantity+req.quantity where id=item.id;
      else raise exception 'INVALID_REQUEST_TRANSITION' using errcode='22023'; end if;
      update public.item_requests set status=next_status where id=req.id;
    end if;

  elsif p_action in ('issue.create','issue.assign','issue.status','issue.comment') then
    if p_action='issue.create' then
      insert into public.household_issues(household_id,title,description,category,priority,reported_by)
      values(p_household_id,btrim(p_input->>'title'),btrim(p_input->>'description'),p_input->>'category',p_input->>'priority',actor) returning id into result_id;
    else
      select * into issue from public.household_issues where id=entity and household_id=p_household_id for update;
      if not found then raise exception 'ISSUE_NOT_FOUND' using errcode='P0002'; end if;
      result_id:=issue.id;
      if p_action='issue.assign' then
        if not admin then raise exception 'ADMIN_REQUIRED' using errcode='42501'; end if;
        target:=nullif(p_input->>'assigneeId','')::uuid;
        if target is not null and not exists(select 1 from public.household_members where household_id=p_household_id and user_id=target) then raise exception 'ASSIGNEE_NOT_MEMBER' using errcode='22023'; end if;
        update public.household_issues set assigned_to=target where id=issue.id;
      elsif p_action='issue.status' then
        if not admin and issue.assigned_to is distinct from actor then raise exception 'NOT_AUTHORISED' using errcode='42501'; end if;
        next_status:=p_input->>'status';
        if not ((issue.status='open' and next_status='in_progress') or (issue.status='in_progress' and next_status='resolved') or (issue.status='resolved' and next_status in ('closed','in_progress'))) then raise exception 'INVALID_ISSUE_TRANSITION' using errcode='55000'; end if;
        if next_status='resolved' and nullif(btrim(p_input->>'note'),'') is null then raise exception 'RESOLUTION_NOTE_REQUIRED' using errcode='22023'; end if;
        update public.household_issues set status=next_status,resolved_at=case when next_status in ('resolved','closed') then now() else null end where id=issue.id;
      else
        if issue.status='closed' or nullif(btrim(p_input->>'note'),'') is null or char_length(p_input->>'note')>2000 then raise exception 'INVALID_COMMENT' using errcode='22023'; end if;
      end if;
    end if;

  elsif p_action in ('list.create','list.rename','list.archive') then
    if p_action='list.create' then
      insert into public.shopping_lists(household_id,name,created_by) values(p_household_id,btrim(p_input->>'name'),actor) returning id into result_id;
    else
      select * into list from public.shopping_lists where id=entity and household_id=p_household_id for update;
      if not found or list.archived_at is not null then raise exception 'LIST_NOT_FOUND' using errcode='P0002'; end if;
      if not admin and list.created_by<>actor then raise exception 'NOT_AUTHORISED' using errcode='42501'; end if;
      result_id:=list.id;
      if p_action='list.rename' then
        if list.updated_at<>expected then raise exception 'STALE_VERSION' using errcode='40001'; end if;
        update public.shopping_lists set name=btrim(p_input->>'name') where id=list.id;
      else update public.shopping_lists set archived_at=now() where id=list.id; end if;
    end if;

  elsif p_action in ('shopping.create','shopping.update','shopping.archive','shopping.claim','shopping.status') then
    if p_action='shopping.create' then
      select * into list from public.shopping_lists where id=(p_input->>'listId')::uuid and household_id=p_household_id and archived_at is null for update;
      if not found then raise exception 'LIST_NOT_FOUND' using errcode='P0002'; end if;
      insert into public.shopping_items(household_id,list_id,name,quantity,unit,estimated_price_sen,category,notes,added_by)
      values(p_household_id,list.id,btrim(p_input->>'name'),(p_input->>'quantity')::integer,coalesce(nullif(btrim(p_input->>'unit'),''),'units'),nullif(p_input->>'estimatedPriceSen','')::integer,nullif(p_input->>'category',''),coalesce(p_input->>'notes',''),actor) returning id into result_id;
    else
      select * into shopping from public.shopping_items where id=entity and household_id=p_household_id for update;
      if not found or shopping.archived_at is not null then raise exception 'SHOPPING_ITEM_NOT_FOUND' using errcode='P0002'; end if;
      if not exists(select 1 from public.shopping_lists where id=shopping.list_id and archived_at is null) then raise exception 'LIST_ARCHIVED' using errcode='55000'; end if;
      result_id:=shopping.id;
      if p_action='shopping.claim' then
        if shopping.status<>'needed' then raise exception 'ITEM_NOT_NEEDED' using errcode='55000'; end if;
        if shopping.claimed_by is not null and shopping.claimed_by<>actor then raise exception 'ITEM_CLAIMED_BY_OTHER' using errcode='55000'; end if;
        update public.shopping_items set claimed_by=case when claimed_by=actor then null else actor end where id=shopping.id;
      else
        if not admin and shopping.added_by<>actor and shopping.claimed_by is distinct from actor then raise exception 'NOT_AUTHORISED' using errcode='42501'; end if;
        if shopping.claimed_by is not null and shopping.claimed_by<>actor and not admin then raise exception 'ITEM_CLAIMED_BY_OTHER' using errcode='55000'; end if;
        if p_action='shopping.update' then
          if shopping.updated_at<>expected then raise exception 'STALE_VERSION' using errcode='40001'; end if;
          update public.shopping_items set name=btrim(p_input->>'name'),quantity=(p_input->>'quantity')::integer,unit=coalesce(nullif(btrim(p_input->>'unit'),''),'units'),estimated_price_sen=nullif(p_input->>'estimatedPriceSen','')::integer,category=nullif(p_input->>'category',''),notes=coalesce(p_input->>'notes','') where id=shopping.id;
        elsif p_action='shopping.archive' then update public.shopping_items set archived_at=now() where id=shopping.id;
        else
          next_status:=p_input->>'status';
          if next_status not in ('needed','purchased','unavailable') or next_status is null then raise exception 'INVALID_STATUS' using errcode='22023'; end if;
          if shopping.status='purchased' and next_status<>'purchased' then
            history_details:=jsonb_build_object('previousStatus',shopping.status,'previousPurchasedBy',shopping.purchased_by,'previousPurchasedAt',shopping.purchased_at,'itemId',shopping.id);
          end if;
          update public.shopping_items set status=next_status,purchased_by=case when next_status='purchased' then actor end,purchased_at=case when next_status='purchased' then now() end,claimed_by=case when next_status='needed' then claimed_by else null end where id=shopping.id;
        end if;
      end if;
    end if;

  elsif p_action in ('facility.create','facility.update','facility.availability') then
    if not admin then raise exception 'ADMIN_REQUIRED' using errcode='42501'; end if;
    if p_action='facility.create' then
      insert into public.household_facilities(household_id,name,description,created_by) values(p_household_id,btrim(p_input->>'name'),coalesce(p_input->>'description',''),actor) returning id into result_id;
    else
      select * into facility from public.household_facilities where id=entity and household_id=p_household_id for update;
      if not found then raise exception 'FACILITY_NOT_FOUND' using errcode='P0002'; end if;
      result_id:=facility.id;
      if p_action='facility.update' then
        if facility.updated_at<>expected then raise exception 'STALE_VERSION' using errcode='40001'; end if;
        update public.household_facilities set name=btrim(p_input->>'name'),description=coalesce(p_input->>'description','') where id=facility.id;
      else update public.household_facilities set available=(p_input->>'available')::boolean where id=facility.id; end if;
    end if;

  elsif p_action in ('booking.create','booking.update','booking.cancel') then
    if p_action<>'booking.create' then
      select * into booking from public.facility_bookings where id=entity and household_id=p_household_id for update;
      if not found then raise exception 'BOOKING_NOT_FOUND' using errcode='P0002'; end if;
      if booking.cancelled_at is not null or (booking.booking_date+make_interval(hours=>booking.start_hour))<=now() at time zone 'Asia/Kuala_Lumpur' then raise exception 'BOOKING_NOT_UPCOMING' using errcode='55000'; end if;
      if booking.booked_by<>actor and not admin then raise exception 'NOT_AUTHORISED' using errcode='42501'; end if;
      result_id:=booking.id;
    end if;
    if p_action='booking.cancel' then
      if nullif(btrim(p_input->>'reason'),'') is null then raise exception 'CANCELLATION_REASON_REQUIRED' using errcode='22023'; end if;
      update public.facility_bookings set cancelled_at=now(),cancelled_by=actor,cancellation_reason=p_input->>'reason' where id=booking.id;
    else
      target_date:=(p_input->>'date')::date; target_hour:=(p_input->>'startHour')::integer;
      if target_date is null or target_hour is null or target_hour not between 9 and 21 or (target_date+make_interval(hours=>target_hour))<=now() at time zone 'Asia/Kuala_Lumpur' then raise exception 'INVALID_BOOKING_TIME' using errcode='22023'; end if;
      select * into facility from public.household_facilities where id=case when p_action='booking.create' then (p_input->>'facilityId')::uuid else booking.facility_id end and household_id=p_household_id for update;
      if not found or not facility.available then raise exception 'FACILITY_UNAVAILABLE' using errcode='55000'; end if;
      if p_action='booking.create' then
        insert into public.facility_bookings(household_id,facility_id,booking_date,start_hour,booked_by,notes)
        values(p_household_id,facility.id,target_date,target_hour,actor,coalesce(p_input->>'notes','')) returning id into result_id;
      else
        if booking.updated_at<>expected then raise exception 'STALE_VERSION' using errcode='40001'; end if;
        update public.facility_bookings set booking_date=target_date,start_hour=target_hour,notes=coalesce(p_input->>'notes','') where id=booking.id;
      end if;
    end if;

  elsif p_action in ('rule.create','rule.update','rule.archive','rule.restore','rule.acknowledge') then
    if p_action<>'rule.acknowledge' and not admin then raise exception 'ADMIN_REQUIRED' using errcode='42501'; end if;
    if p_action='rule.create' then
      insert into public.household_rules(household_id,created_by) values(p_household_id,actor) returning * into rule;
    else
      select * into rule from public.household_rules where id=entity and household_id=p_household_id for update;
      if not found then raise exception 'RULE_NOT_FOUND' using errcode='P0002'; end if;
    end if;
    result_id:=rule.id;
    if p_action in ('rule.create','rule.update') then
      if p_action='rule.update' then
        if rule.archived_at is not null then raise exception 'RULE_ARCHIVED' using errcode='55000'; end if;
        if rule.updated_at<>expected then raise exception 'STALE_VERSION' using errcode='40001'; end if;
        update public.household_rules set revision=revision+1 where id=rule.id returning * into rule;
      end if;
      insert into public.household_rule_revisions(household_id,rule_id,revision,title,body,category,priority,effective_date,explanation,edited_by)
      values(p_household_id,rule.id,rule.revision,btrim(p_input->>'title'),btrim(p_input->>'body'),p_input->>'category',p_input->>'priority',(p_input->>'effectiveDate')::date,coalesce(p_input->>'explanation',''),actor);
    elsif p_action='rule.archive' then
      if rule.archived_at is not null then raise exception 'RULE_ARCHIVED' using errcode='55000'; end if;
      update public.household_rules set archived_at=now() where id=rule.id;
    elsif p_action='rule.restore' then
      if rule.archived_at is null then raise exception 'RULE_NOT_ARCHIVED' using errcode='55000'; end if;
      update public.household_rules set archived_at=null where id=rule.id;
    else
      if rule.archived_at is not null or rule.revision is distinct from (p_input->>'revision')::integer then raise exception 'REVISION_SUPERSEDED' using errcode='55000'; end if;
      insert into public.household_rule_acknowledgements(household_id,rule_id,revision,user_id)
      values(p_household_id,rule.id,rule.revision,actor) on conflict(rule_id,revision,user_id) do nothing;
      if not found then return result_id; end if;
    end if;

  elsif p_action='member.recover' then
    if not admin then raise exception 'ADMIN_REQUIRED' using errcode='42501'; end if;
    target:=nullif(p_input->>'userId','')::uuid;
    if target is null or exists(select 1 from public.household_members where household_id=p_household_id and user_id=target) then raise exception 'MEMBER_STILL_ACTIVE' using errcode='55000'; end if;
    for req in select * from public.item_requests where household_id=p_household_id and requested_by=target and status in ('pending','approved') order by item_id,id for update loop
      update public.item_requests set status='cancelled' where id=req.id;
    end loop;
    update public.household_issues set assigned_to=null where household_id=p_household_id and assigned_to=target;
    update public.shopping_items set claimed_by=null where household_id=p_household_id and claimed_by=target;
    update public.facility_bookings set cancelled_at=now(),cancelled_by=actor,cancellation_reason='Departed-member recovery' where household_id=p_household_id and booked_by=target and cancelled_at is null and (booking_date+make_interval(hours=>start_hour))>now() at time zone 'Asia/Kuala_Lumpur';
    result_id:=target;
  else raise exception 'UNKNOWN_RESOURCE_ACTION' using errcode='22023';
  end if;

  insert into public.household_resource_activity(household_id,actor_id,actor_name,action,entity_id,details)
  values(p_household_id,actor,name_snapshot,p_action,result_id,
    -- Only server-selected business fields enter immutable history. Never store
    -- arbitrary payloads, credentials, claimed actor names or roles.
    jsonb_strip_nulls(jsonb_build_object('note',left(coalesce(p_input->>'note',p_input->>'reason',p_input->>'explanation'),2000),'status',p_input->>'status','name',left(coalesce(p_input->>'name',p_input->>'title'),120),'delta',p_input->>'delta','assigneeId',p_input->>'assigneeId') || history_details));
  return result_id;
end $$;
revoke all on function public.household_resource_action(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.household_resource_action(uuid,text,jsonb) to authenticated;

create function public.household_resource_snapshot(p_household_id uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
begin
  if auth.uid() is null or not public.is_household_member(p_household_id) then raise exception 'NOT_AUTHORISED' using errcode='42501'; end if;
  return jsonb_build_object(
    'items',(select coalesce(jsonb_agg(t order by t.created_at),'[]'::jsonb) from public.household_items t where household_id=p_household_id),
    'requests',(select coalesce(jsonb_agg(t order by t.created_at desc),'[]'::jsonb) from public.item_requests t where household_id=p_household_id),
    'issues',(select coalesce(jsonb_agg(t order by t.created_at desc),'[]'::jsonb) from public.household_issues t where household_id=p_household_id),
    'activity',(select coalesce(jsonb_agg(t order by t.created_at desc),'[]'::jsonb) from (select * from public.household_resource_activity where household_id=p_household_id order by created_at desc limit 200) t),
    'lists',(select coalesce(jsonb_agg(t order by t.created_at),'[]'::jsonb) from public.shopping_lists t where household_id=p_household_id),
    'shopping',(select coalesce(jsonb_agg(t order by t.created_at),'[]'::jsonb) from public.shopping_items t where household_id=p_household_id),
    'facilities',(select coalesce(jsonb_agg(t order by t.created_at),'[]'::jsonb) from public.household_facilities t where household_id=p_household_id),
    'bookings',(select coalesce(jsonb_agg(t order by t.booking_date,t.start_hour),'[]'::jsonb) from public.facility_bookings t where household_id=p_household_id),
    'rules',(select coalesce(jsonb_agg(t order by t.created_at),'[]'::jsonb) from public.household_rules t where household_id=p_household_id),
    'revisions',(select coalesce(jsonb_agg(t order by t.revision),'[]'::jsonb) from public.household_rule_revisions t where household_id=p_household_id),
    'acknowledgements',(select coalesce(jsonb_agg(t order by t.created_at),'[]'::jsonb) from public.household_rule_acknowledgements t where household_id=p_household_id)
  );
end $$;
revoke all on function public.household_resource_snapshot(uuid) from public,anon,authenticated;
grant execute on function public.household_resource_snapshot(uuid) to authenticated;
