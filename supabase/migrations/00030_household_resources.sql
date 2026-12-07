-- Household Resources foundation. Additive only; never replay on an existing schema.
create table public.household_items (
  id uuid primary key default gen_random_uuid(), household_id uuid not null references public.households(id),
  name text not null check (char_length(btrim(name)) between 1 and 120), description text not null default '' check (char_length(description)<=2000),
  category text not null check (category in ('Kitchen','Cleaning','Electronics','Furniture','Bathroom','Other')),
  location text not null default '' check (char_length(location)<=120),
  item_kind text not null check (item_kind in ('asset','consumable')),
  quantity integer not null check(quantity>=0), available_quantity integer not null check(available_quantity between 0 and quantity),
  minimum_stock integer not null default 0 check(minimum_stock>=0),
  archived_at timestamptz, created_by uuid not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique(id,household_id)
);
create table public.item_requests (
  id uuid primary key default gen_random_uuid(), household_id uuid not null references public.households(id), item_id uuid not null,
  requested_by uuid not null, quantity integer not null check(quantity>0), note text not null default '' check(char_length(note)<=1000),
  status text not null default 'pending' check(status in ('pending','approved','rejected','cancelled','borrowed','fulfilled','returned','lost')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  foreign key(item_id,household_id) references public.household_items(id,household_id)
);
create table public.household_issues (
  id uuid primary key default gen_random_uuid(), household_id uuid not null references public.households(id),
  title text not null check(char_length(btrim(title)) between 1 and 120), description text not null check(char_length(btrim(description)) between 1 and 4000),
  category text not null check(category in ('Plumbing','Electrical','Appliance','Furniture','Pest','Internet','Other')),
  priority text not null check(priority in ('low','medium','high','urgent')), status text not null default 'open' check(status in ('open','in_progress','resolved','closed')),
  reported_by uuid not null, assigned_to uuid, resolved_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(id,household_id)
);
create table public.household_resource_activity (
  id uuid primary key default gen_random_uuid(), household_id uuid not null references public.households(id),
  actor_id uuid not null, actor_name text not null, action text not null, entity_id uuid,
  details jsonb not null default '{}'::jsonb, created_at timestamptz not null default now()
);
create table public.shopping_lists (
  id uuid primary key default gen_random_uuid(), household_id uuid not null references public.households(id),
  name text not null check(char_length(btrim(name)) between 1 and 120), archived_at timestamptz,
  created_by uuid not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(id,household_id)
);
create table public.shopping_items (
  id uuid primary key default gen_random_uuid(), household_id uuid not null references public.households(id), list_id uuid not null,
  name text not null check(char_length(btrim(name)) between 1 and 120), quantity integer not null check(quantity>0),
  unit text not null default 'units' check(char_length(btrim(unit)) between 1 and 30),
  estimated_price_sen integer check(estimated_price_sen>=0), category text check(category in ('Kitchen','Cleaning','Electronics','Furniture','Bathroom','Other')), notes text not null default '' check(char_length(notes)<=1000),
  status text not null default 'needed' check(status in ('needed','purchased','unavailable')),
  added_by uuid not null, claimed_by uuid, purchased_by uuid, purchased_at timestamptz, archived_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  foreign key(list_id,household_id) references public.shopping_lists(id,household_id),
  check((status='purchased')=(purchased_by is not null and purchased_at is not null))
);
create table public.household_facilities (
  id uuid primary key default gen_random_uuid(), household_id uuid not null references public.households(id),
  name text not null check(char_length(btrim(name)) between 1 and 120), description text not null default '' check(char_length(description)<=2000),
  available boolean not null default true, created_by uuid not null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(id,household_id)
);
create table public.facility_bookings (
  id uuid primary key default gen_random_uuid(), household_id uuid not null references public.households(id), facility_id uuid not null,
  booking_date date not null, start_hour integer not null check(start_hour between 9 and 21), booked_by uuid not null,
  notes text not null default '' check(char_length(notes)<=1000), cancelled_at timestamptz, cancelled_by uuid,
  cancellation_reason text check(char_length(cancellation_reason)<=1000),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  foreign key(facility_id,household_id) references public.household_facilities(id,household_id),
  check((cancelled_at is null)=(cancelled_by is null))
);
create unique index facility_bookings_active_slot on public.facility_bookings(facility_id,booking_date,start_hour) where cancelled_at is null;
create table public.household_rules (
  id uuid primary key default gen_random_uuid(), household_id uuid not null references public.households(id),
  revision integer not null default 1 check(revision>0), archived_at timestamptz, created_by uuid not null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(id,household_id)
);
create table public.household_rule_revisions (
  id uuid primary key default gen_random_uuid(), household_id uuid not null references public.households(id), rule_id uuid not null,
  revision integer not null check(revision>0), title text not null check(char_length(btrim(title)) between 1 and 120),
  body text not null check(char_length(btrim(body)) between 1 and 4000),
  category text not null check(category in ('Cleaning and hygiene','Kitchen and food','Noise and quiet hours','Shared facilities','Guests and visitors','Safety and security','General household conduct')),
  priority text not null check(priority in ('normal','important')), effective_date date not null,
  explanation text not null default '' check(char_length(explanation)<=1000), edited_by uuid not null,
  created_at timestamptz not null default now(), foreign key(rule_id,household_id) references public.household_rules(id,household_id),
  unique(rule_id,revision), unique(rule_id,revision,household_id)
);
create table public.household_rule_acknowledgements (
  id uuid primary key default gen_random_uuid(), household_id uuid not null references public.households(id), rule_id uuid not null,
  revision integer not null, user_id uuid not null, created_at timestamptz not null default now(), unique(rule_id,revision,user_id),
  foreign key(rule_id,revision,household_id) references public.household_rule_revisions(rule_id,revision,household_id)
);

-- Actor UUIDs deliberately have no membership/profile FK: departure and account
-- deletion cannot destroy history or block Core membership administration.
-- All client writes are denied. RPCs below perform both changes and history.
do $$ declare t text; begin
  foreach t in array array['household_items','item_requests','household_issues','household_resource_activity','shopping_lists','shopping_items','household_facilities','facility_bookings','household_rules','household_rule_revisions','household_rule_acknowledgements'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public, anon, authenticated',t);
    execute format('grant select on public.%I to authenticated',t);
    execute format('create policy %I on public.%I for select to authenticated using (public.is_household_member(household_id))',t||'_member_read',t);
    execute format('create index %I on public.%I(household_id)',t||'_household_idx',t);
  end loop;
  foreach t in array array['household_items','item_requests','household_issues','shopping_lists','shopping_items','household_facilities','facility_bookings','household_rules'] loop
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()',t||'_updated_at',t);
  end loop;
end $$;
