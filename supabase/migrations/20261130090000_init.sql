-- Kotova demo: substitute planning for home cleaning.
-- All data in this database is fictional demo data.

create table cleaners (
  id text primary key,
  name text not null,
  home_lat double precision not null,
  home_lng double precision not null,
  work_days smallint[] not null default '{1,2,3,4,5}',
  shift_start time not null default '08:00',
  shift_end time not null default '17:00'
);

create table customers (
  id text primary key,
  name text not null,
  district text not null,
  lat double precision not null,
  lng double precision not null,
  access text not null check (access in ('key_office', 'door_code', 'customer_opens')),
  has_pets boolean not null default false,
  pet_allergy boolean not null default false,
  regular_cleaner_id text references cleaners (id),
  notify_preference text not null default 'sms' check (notify_preference in ('sms', 'email', 'none')),
  constraint pets_or_allergy check (not (has_pets and pet_allergy))
);

create table visits (
  id text primary key,
  customer_id text not null references customers (id) on delete cascade,
  cleaner_id text references cleaners (id),
  date date not null,
  start_time time not null,
  duration_min integer not null check (duration_min > 0),
  price numeric(8, 2) not null,
  type text not null check (type in ('regular', 'one_off', 'move_out', 'windows')),
  status text not null default 'scheduled'
    check (status in ('scheduled', 'done', 'unassigned', 'needs_reschedule')),
  -- Filled in when a substitute takes over, so the change can be explained and undone
  original_cleaner_id text references cleaners (id),
  original_start_time time,
  needs_door_confirmation boolean not null default false,
  updated_at timestamptz not null default now()
);
create index visits_date_cleaner on visits (date, cleaner_id);

-- How many times a cleaner has visited a customer (familiarity bonus in the planner)
create table visit_history (
  cleaner_id text not null references cleaners (id) on delete cascade,
  customer_id text not null references customers (id) on delete cascade,
  visit_count integer not null,
  primary key (cleaner_id, customer_id)
);

create table absences (
  id uuid primary key default gen_random_uuid(),
  cleaner_id text not null references cleaners (id),
  date date not null,
  reason text,
  source text not null check (source in ('ui', 'webhook', 'sms')),
  created_at timestamptz not null default now()
);

-- Messages are never actually sent in the demo; they are stored here and shown in the UI.
create table outbox (
  id uuid primary key default gen_random_uuid(),
  visit_id text references visits (id) on delete cascade,
  channel text not null check (channel in ('sms', 'email', 'internal')),
  recipient text not null,
  body text not null,
  created_at timestamptz not null default now()
);

create table audit_log (
  id bigint generated always as identity primary key,
  actor text not null,
  action text not null,
  payload jsonb not null default '{}',
  created_at timestamptz not null default now()
);

-- Demo users: which role each auth user has, and which cleaner a cleaner-user is.
create table profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role text not null check (role in ('supervisor', 'cleaner')),
  cleaner_id text references cleaners (id)
);

-- ---------------------------------------------------------------------------------------
-- Row level security.
-- Reads: supervisors see everything, a cleaner sees only their own visits.
-- Writes: only through server routes using the service role key (bypasses RLS), so all
-- changes go through the planner and are written to the audit log.
-- ---------------------------------------------------------------------------------------
create function app_role() returns text
language sql stable security definer set search_path = public as $$
  select role from profiles where user_id = auth.uid()
$$;

create function app_cleaner_id() returns text
language sql stable security definer set search_path = public as $$
  select cleaner_id from profiles where user_id = auth.uid()
$$;

alter table cleaners enable row level security;
alter table customers enable row level security;
alter table visits enable row level security;
alter table visit_history enable row level security;
alter table absences enable row level security;
alter table outbox enable row level security;
alter table audit_log enable row level security;
alter table profiles enable row level security;

create policy "supervisor reads all" on cleaners for select using (app_role() = 'supervisor');
create policy "cleaner reads colleagues" on cleaners for select using (app_role() = 'cleaner');

create policy "supervisor reads all" on customers for select using (app_role() = 'supervisor');
create policy "cleaner reads own customers" on customers for select using (
  app_role() = 'cleaner'
  and exists (select 1 from visits v where v.customer_id = customers.id and v.cleaner_id = app_cleaner_id())
);

create policy "supervisor reads all" on visits for select using (app_role() = 'supervisor');
create policy "cleaner reads own visits" on visits for select using (
  app_role() = 'cleaner' and cleaner_id = app_cleaner_id()
);

create policy "supervisor reads all" on visit_history for select using (app_role() = 'supervisor');
create policy "supervisor reads all" on absences for select using (app_role() = 'supervisor');
create policy "supervisor reads all" on outbox for select using (app_role() = 'supervisor');
create policy "supervisor reads all" on audit_log for select using (app_role() = 'supervisor');
create policy "own profile" on profiles for select using (user_id = auth.uid());

-- Realtime: the cleaner's phone view updates when the supervisor accepts a plan.
alter publication supabase_realtime add table visits;
