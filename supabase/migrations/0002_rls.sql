-- TripSplit 0002: RLS helper functions, policies and table grants.

-- ---------------------------------------------------------------- helpers
-- security definer so policies on `members` do not recurse into themselves.

create or replace function my_member(p_trip uuid) returns members
language sql stable security definer
set search_path = public
as $$
  select m.* from members m
  where m.trip_id = p_trip and m.user_id = auth.uid()
  limit 1;
$$;

create or replace function is_trip_member(p_trip uuid) returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from members m
    where m.trip_id = p_trip and m.user_id = auth.uid()
  );
$$;

create or replace function is_active_member(p_trip uuid) returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from members m
    where m.trip_id = p_trip and m.user_id = auth.uid() and m.active_until is null
  );
$$;

create or replace function is_trip_admin(p_trip uuid) returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from members m
    where m.trip_id = p_trip and m.user_id = auth.uid()
      and m.active_until is null and m.role = 'admin'
  );
$$;

create or replace function trip_is_open(p_trip uuid) returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (select 1 from trips t where t.id = p_trip and t.status = 'active');
$$;

revoke all on function my_member(uuid)        from public, anon;
revoke all on function is_trip_member(uuid)   from public, anon;
revoke all on function is_active_member(uuid) from public, anon;
revoke all on function is_trip_admin(uuid)    from public, anon;
revoke all on function trip_is_open(uuid)     from public, anon;
grant execute on function my_member(uuid)        to authenticated;
grant execute on function is_trip_member(uuid)   to authenticated;
grant execute on function is_active_member(uuid) to authenticated;
grant execute on function is_trip_admin(uuid)    to authenticated;
grant execute on function trip_is_open(uuid)     to authenticated;

-- ---------------------------------------------------------------- RLS on
alter table trips               enable row level security;
alter table members             enable row level security;
alter table stops               enable row level security;
alter table expenses            enable row level security;
alter table expense_shares      enable row level security;
alter table settlement_payments enable row level security;
alter table activity_log        enable row level security;

-- ---------------------------------------------------------------- grants
-- Supabase grants ALL on new public tables to anon and authenticated by
-- default; take that away and hand back only what the client needs.
revoke all on table trips, members, stops, expenses, expense_shares,
                    settlement_payments, activity_log
  from public, anon, authenticated;

grant select on table trips, members, stops, expenses, expense_shares,
                      settlement_payments, activity_log
  to authenticated;

-- Stops: field edits are direct table updates (optimistic `version` check in
-- the WHERE clause). position, trip_id, version, created_by, updated_at and id
-- are not updatable; insert / delete / reorder go through RPCs.
grant update (name, lat, lng, mode_from_prev, arrive_at, depart_at, stay_minutes,
              notes, ai_suggestions, ai_for_name)
  on table stops to authenticated;

-- ---------------------------------------------------------------- policies
drop policy if exists trips_select on trips;
create policy trips_select on trips
  for select to authenticated using (is_trip_member(id));

drop policy if exists members_select on members;
create policy members_select on members
  for select to authenticated using (is_trip_member(trip_id));

drop policy if exists stops_select on stops;
create policy stops_select on stops
  for select to authenticated using (is_trip_member(trip_id));

drop policy if exists stops_update on stops;
create policy stops_update on stops
  for update to authenticated
  using (is_active_member(trip_id) and trip_is_open(trip_id))
  with check (is_active_member(trip_id) and trip_is_open(trip_id));

drop policy if exists expenses_select on expenses;
create policy expenses_select on expenses
  for select to authenticated using (is_trip_member(trip_id));

drop policy if exists expense_shares_select on expense_shares;
create policy expense_shares_select on expense_shares
  for select to authenticated using (is_trip_member(trip_id));

drop policy if exists settlement_payments_select on settlement_payments;
create policy settlement_payments_select on settlement_payments
  for select to authenticated using (is_trip_member(trip_id));

drop policy if exists activity_log_select on activity_log;
create policy activity_log_select on activity_log
  for select to authenticated using (is_trip_member(trip_id));
