-- TripSplit 0001: enums, tables, indexes, triggers, realtime.
-- Run in order: 0001_schema, 0002_rls, 0003_rpc, 0004_demo.

-- ---------------------------------------------------------------- enums
create type trip_status as enum ('active', 'closed');
create type member_role as enum ('admin', 'member');
create type travel_mode as enum ('car', 'bus', 'train', 'flight', 'bike', 'walk');
create type expense_cat as enum ('stay', 'food', 'transport', 'activities', 'shopping', 'other');
create type split_type  as enum ('equal', 'exact');

-- ---------------------------------------------------------------- tables
create table trips (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  origin text not null,
  destination text not null,
  start_date date not null,
  end_date date not null check (end_date >= start_date),
  base_currency text not null default 'INR',
  budget_per_person_minor bigint check (budget_per_person_minor > 0),   -- null = no budget
  timezone text not null default 'Asia/Kolkata',
  join_code text not null unique,            -- 6 chars from ABCDEFGHJKMNPQRSTUVWXYZ23456789
  status trip_status not null default 'active',
  closed_at timestamptz,
  closed_by uuid,                            -- member id of the admin who closed it
  is_demo boolean not null default false,
  version int not null default 1,
  created_by uuid not null references auth.users,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table members (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references trips on delete cascade,
  user_id uuid references auth.users,        -- null = placeholder, claimable
  seq int not null,                          -- 1,2,3... join order within the trip
  display_name text not null check (char_length(display_name) between 1 and 40),
  role member_role not null default 'member',
  joined_at timestamptz not null default now(),   -- recorded, immutable
  active_from date not null,
  active_until date,                         -- inclusive last charged day; null = still on trip
  left_at timestamptz,
  upi_id text,
  color text not null,                       -- avatar colour from a fixed palette by seq
  unique (trip_id, seq),
  unique (trip_id, user_id),
  check (active_until is null or active_until >= active_from)
);
create index members_user_idx on members (user_id);

create table stops (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references trips on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  lat double precision,
  lng double precision,                          -- null when free text
  position double precision not null,            -- fractional ordering
  mode_from_prev travel_mode not null default 'car',  -- how the group reaches this stop; ignored for the first stop
  arrive_at timestamptz,
  depart_at timestamptz,
  stay_minutes int check (stay_minutes >= 0),
  notes text check (char_length(notes) <= 1000),
  ai_suggestions jsonb,
  ai_for_name text,
  version int not null default 1,
  created_by uuid,                               -- member id
  updated_at timestamptz not null default now()
);
create index stops_trip_position_idx on stops (trip_id, position);

create table expenses (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references trips on delete cascade,
  title text not null check (char_length(title) between 1 and 80),
  amount_minor bigint not null check (amount_minor > 0),
  category expense_cat not null default 'other',
  expense_date date not null,
  paid_by uuid not null references members,
  split split_type not null default 'equal',
  is_fixed_cost boolean not null default false,
  stop_id uuid references stops on delete set null,   -- where it was spent
  notes text,
  version int not null default 1,
  created_by uuid not null references members,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index expenses_trip_date_idx on expenses (trip_id, expense_date);
create index expenses_paid_by_idx on expenses (paid_by);
create index expenses_stop_idx on expenses (stop_id);

create table expense_shares (
  expense_id uuid not null references expenses on delete cascade,
  trip_id uuid not null references trips on delete cascade,   -- denormalised for RLS and realtime filters
  member_id uuid not null references members,
  share_minor bigint not null check (share_minor > 0),
  is_override boolean not null default false,
  primary key (expense_id, member_id)
);
create index expense_shares_trip_idx on expense_shares (trip_id);
create index expense_shares_member_idx on expense_shares (member_id);

create table settlement_payments (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references trips on delete cascade,
  from_member uuid not null references members,
  to_member uuid not null references members check (to_member <> from_member),
  amount_minor bigint not null check (amount_minor > 0),
  created_by uuid not null references members,
  paid_at timestamptz not null default now()
);
create index settlement_payments_trip_idx on settlement_payments (trip_id);

create table activity_log (
  id bigint generated always as identity primary key,
  trip_id uuid not null references trips on delete cascade,
  member_id uuid references members on delete set null,
  kind text not null,       -- e.g. expense.created, stop.moved, member.left, trip.closed
  summary text not null,    -- human sentence
  created_at timestamptz not null default now()
);
create index activity_log_trip_idx on activity_log (trip_id, created_at desc);

-- ---------------------------------------------------------------- triggers

-- trips, expenses: every update bumps the optimistic-lock version.
create or replace function bump_version() returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.version := old.version + 1;
  new.updated_at := now();
  return new;
end;
$$;

-- stops: same, except that changes which touch only the server-computed
-- position or the AI suggestion cache do not bump the version, so a reorder
-- (or a background suggestions save) never conflicts with an open edit sheet.
create or replace function bump_stop_version() returns trigger
language plpgsql
set search_path = public
as $$
declare
  k text[] := array['position', 'ai_suggestions', 'ai_for_name', 'version', 'updated_at'];
begin
  if (to_jsonb(new) - k) is distinct from (to_jsonb(old) - k) then
    new.version := old.version + 1;
  else
    new.version := old.version;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger trips_bump_version before update on trips
  for each row execute function bump_version();
create trigger expenses_bump_version before update on expenses
  for each row execute function bump_version();
create trigger stops_bump_version before update on stops
  for each row execute function bump_stop_version();

-- Activity log for direct stop field edits (the only direct table write the
-- client performs). Inserts, moves and deletes go through RPCs, which write
-- their own activity rows.
create or replace function log_stop_change() returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_member_id uuid;
  v_who text;
  v_kind text := 'stop.updated';
  v_summary text;
begin
  if new.name is not distinct from old.name
     and new.mode_from_prev is not distinct from old.mode_from_prev
     and new.arrive_at is not distinct from old.arrive_at
     and new.depart_at is not distinct from old.depart_at
     and new.stay_minutes is not distinct from old.stay_minutes
     and new.notes is not distinct from old.notes
     and new.lat is not distinct from old.lat
     and new.lng is not distinct from old.lng then
    return null;   -- position-only or AI-cache-only change
  end if;

  select m.id, m.display_name into v_member_id, v_who
  from members m
  where m.trip_id = new.trip_id and m.user_id = auth.uid();
  v_who := coalesce(v_who, 'Someone');

  if new.name is distinct from old.name then
    v_summary := v_who || ' renamed ' || old.name || ' to ' || new.name;
  elsif new.mode_from_prev is distinct from old.mode_from_prev then
    v_kind := 'stop.mode_changed';
    v_summary := v_who || ' set travel to ' || new.name || ' by ' || new.mode_from_prev::text;
  elsif new.arrive_at is distinct from old.arrive_at
     or new.depart_at is distinct from old.depart_at
     or new.stay_minutes is distinct from old.stay_minutes then
    v_summary := v_who || ' updated the timing for ' || new.name;
  else
    v_summary := v_who || ' updated ' || new.name;
  end if;

  insert into activity_log (trip_id, member_id, kind, summary)
  values (new.trip_id, v_member_id, v_kind, v_summary);
  return null;
end;
$$;

create trigger stops_log_change after update on stops
  for each row execute function log_stop_change();

revoke all on function bump_version() from public, anon, authenticated;
revoke all on function bump_stop_version() from public, anon, authenticated;
revoke all on function log_stop_change() from public, anon, authenticated;

-- ---------------------------------------------------------------- realtime
alter table trips               replica identity full;
alter table members             replica identity full;
alter table stops               replica identity full;
alter table expenses            replica identity full;
alter table expense_shares      replica identity full;
alter table settlement_payments replica identity full;
alter table activity_log        replica identity full;

do $$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  foreach t in array array['trips', 'members', 'stops', 'expenses', 'expense_shares',
                           'settlement_payments', 'activity_log'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end;
$$;
