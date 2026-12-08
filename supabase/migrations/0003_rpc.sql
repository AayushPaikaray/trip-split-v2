-- TripSplit 0003: RPC API.
-- Custom SQLSTATEs: TS401 not signed in, TS403 not allowed, TS404 not found,
-- TS409 version conflict, TS410 trip closed, TS422 validation failed.
-- Functions whose name starts with "_" are internal (not executable by clients).

-- ================================================================ internals

create or replace function _uid() returns uuid
language plpgsql stable
set search_path = public
as $$
declare
  v uuid := auth.uid();
begin
  if v is null then
    raise exception using errcode = 'TS401', message = 'Not signed in';
  end if;
  return v;
end;
$$;

create or replace function _today(p_tz text) returns date
language sql stable
set search_path = public
as $$
  select (now() at time zone p_tz)::date;
$$;

create or replace function _fmt_date(p_d date) returns text
language sql immutable
set search_path = public
as $$
  select to_char(p_d, 'FMDD Mon');
$$;

-- Minor units -> display string. Exponent 2 for everything except JPY (0).
create or replace function _fmt_money(p_minor bigint, p_currency text) returns text
language sql immutable
set search_path = public
as $$
  select
    case when p_minor < 0 then '-' else '' end
    || case upper(coalesce(p_currency, ''))
         when 'INR' then '₹' when 'USD' then '$' when 'EUR' then '€'
         when 'GBP' then '£' when 'JPY' then '¥' when 'THB' then '฿'
         when 'SGD' then 'S$' when 'AUD' then 'A$'
         else upper(coalesce(p_currency, '')) || ' '
       end
    || case
         when upper(coalesce(p_currency, '')) = 'JPY'
           then to_char(abs(p_minor), 'FM999,999,999,999,990')
         when abs(p_minor) % 100 = 0
           then to_char(abs(p_minor) / 100, 'FM999,999,999,999,990')
         else to_char(abs(p_minor) / 100.0, 'FM999,999,999,999,990.00')
       end;
$$;

create or replace function _member_color(p_seq int) returns text
language sql immutable
set search_path = public
as $$
  select (array['#2563EB', '#DB2777', '#059669', '#D97706', '#7C3AED',
                '#DC2626', '#0891B2', '#65A30D', '#C026D3', '#EA580C'])[((p_seq - 1) % 10) + 1];
$$;

-- 6 chars from ABCDEFGHJKMNPQRSTUVWXYZ23456789, drawn from gen_random_uuid()
-- (cryptographically strong; bytes 0-5 of a v4 uuid are fully random).
create or replace function _gen_join_code() returns text
language sql volatile
set search_path = public
as $$
  select string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', (get_byte(b.bytes, i) % 31) + 1, 1), '')
  from (select uuid_send(gen_random_uuid()) as bytes) b, generate_series(0, 5) as i;
$$;

create or replace function _log(p_trip uuid, p_member uuid, p_kind text, p_summary text) returns void
language sql volatile
set search_path = public
as $$
  insert into activity_log (trip_id, member_id, kind, summary)
  values (p_trip, p_member, p_kind, p_summary);
$$;

-- Invariant: a trip always has at least one active admin who is a real user.
create or replace function _assert_active_admin(p_trip uuid) returns void
language plpgsql volatile
set search_path = public
as $$
begin
  if not exists (
    select 1 from members m
    where m.trip_id = p_trip and m.role = 'admin'
      and m.active_until is null and m.user_id is not null
  ) then
    raise exception using errcode = 'TS422',
      message = 'A trip needs at least one active admin. Make someone else an admin first.';
  end if;
end;
$$;

-- Expenses where the member holds a non-override share dated outside their window.
create or replace function _affected_expenses(p_member uuid) returns jsonb
language sql volatile
set search_path = public
as $$
  select jsonb_build_object('affected_expense_ids', coalesce((
    select jsonb_agg(e.id order by e.expense_date, e.created_at, e.id)
    from expense_shares s
    join expenses e on e.id = s.expense_id
    join members m on m.id = s.member_id
    where s.member_id = p_member
      and not s.is_override
      and (e.expense_date < m.active_from
           or (m.active_until is not null and e.expense_date > m.active_until))
  ), '[]'::jsonb));
$$;

-- {"lat": n, "lng": n} | null  ->  validated pair (both or neither).
create or replace function _geo(p_geo jsonb, out o_lat double precision, out o_lng double precision)
language plpgsql immutable
set search_path = public
as $$
begin
  if p_geo is null or jsonb_typeof(p_geo) = 'null' then
    return;
  end if;
  begin
    o_lat := (p_geo ->> 'lat')::double precision;
    o_lng := (p_geo ->> 'lng')::double precision;
  exception when invalid_text_representation or numeric_value_out_of_range then
    raise exception using errcode = 'TS422', message = 'Invalid coordinates';
  end;
  if (o_lat is null) <> (o_lng is null) then
    raise exception using errcode = 'TS422', message = 'Coordinates need both lat and lng';
  end if;
  if o_lat is not null and (o_lat < -90 or o_lat > 90 or o_lng < -180 or o_lng > 180) then
    raise exception using errcode = 'TS422', message = 'Coordinates out of range';
  end if;
end;
$$;

create or replace function _renumber_stops(p_trip uuid) returns void
language sql volatile
set search_path = public
as $$
  update stops s
  set position = r.rn * 1000
  from (
    select x.id, row_number() over (order by x.position, x.id) as rn
    from stops x where x.trip_id = p_trip
  ) r
  where s.id = r.id and s.position is distinct from (r.rn * 1000)::double precision;
$$;

-- Position(s) for p_count new/moved stops placed right after p_after
-- (null = at the start). Caller must hold the trip row lock.
-- Returns the first position, the step between consecutive positions, and the
-- current successor's leg mode (null when inserting at the end).
create or replace function _stop_slot(
  p_trip uuid, p_after uuid, p_exclude uuid, p_count int,
  out o_first double precision, out o_step double precision, out o_succ_mode travel_mode
)
language plpgsql volatile
set search_path = public
as $$
declare
  v_lo double precision;
  v_hi double precision;
begin
  for attempt in 1..2 loop
    v_hi := null;
    o_succ_mode := null;
    if p_after is null then
      v_lo := 0;
      select s.position, s.mode_from_prev into v_hi, o_succ_mode
      from stops s
      where s.trip_id = p_trip and s.id is distinct from p_exclude
      order by s.position, s.id limit 1;
    else
      select s.position into v_lo
      from stops s where s.id = p_after and s.trip_id = p_trip;
      if not found then
        raise exception using errcode = 'TS404', message = 'That stop no longer exists';
      end if;
      select s.position, s.mode_from_prev into v_hi, o_succ_mode
      from stops s
      where s.trip_id = p_trip and s.position > v_lo and s.id is distinct from p_exclude
      order by s.position, s.id limit 1;
    end if;

    if v_hi is null then
      o_step := 1000;
      exit;
    end if;
    o_step := (v_hi - v_lo) / (p_count + 1);
    if o_step >= 1e-6 then
      exit;
    end if;
    if attempt = 2 then
      raise exception using errcode = 'TS422', message = 'Could not place the stop';
    end if;
    perform _renumber_stops(p_trip);
  end loop;
  o_first := v_lo + o_step;
end;
$$;

-- Validates p_fields and inserts one stop at the given position.
create or replace function _insert_stop(
  p_trip uuid, p_fields jsonb, p_position double precision,
  p_default_mode travel_mode, p_member uuid
) returns stops
language plpgsql volatile
set search_path = public
as $$
declare
  v_name text;
  v_lat double precision;
  v_lng double precision;
  v_mode travel_mode;
  v_arrive timestamptz;
  v_depart timestamptz;
  v_stay int;
  v_notes text;
  v_row stops;
begin
  if p_fields is null or jsonb_typeof(p_fields) <> 'object' then
    raise exception using errcode = 'TS422', message = 'Stop details are missing';
  end if;
  v_name := btrim(coalesce(p_fields ->> 'name', ''));
  if char_length(v_name) not between 1 and 80 then
    raise exception using errcode = 'TS422', message = 'Stop name must be 1 to 80 characters';
  end if;
  begin
    v_lat := (p_fields ->> 'lat')::double precision;
    v_lng := (p_fields ->> 'lng')::double precision;
    v_mode := coalesce((p_fields ->> 'mode_from_prev')::travel_mode, p_default_mode, 'car');
    v_arrive := (p_fields ->> 'arrive_at')::timestamptz;
    v_depart := (p_fields ->> 'depart_at')::timestamptz;
    v_stay := (p_fields ->> 'stay_minutes')::int;
  exception
    when invalid_text_representation or invalid_datetime_format
      or datetime_field_overflow or numeric_value_out_of_range then
      raise exception using errcode = 'TS422', message = 'Invalid stop details: ' || sqlerrm;
  end;
  v_notes := nullif(p_fields ->> 'notes', '');
  if (v_lat is null) <> (v_lng is null) then
    raise exception using errcode = 'TS422', message = 'Coordinates need both lat and lng';
  end if;
  if v_lat is not null and (v_lat < -90 or v_lat > 90 or v_lng < -180 or v_lng > 180) then
    raise exception using errcode = 'TS422', message = 'Coordinates out of range';
  end if;
  if v_stay is not null and v_stay < 0 then
    raise exception using errcode = 'TS422', message = 'Stay time cannot be negative';
  end if;
  if v_notes is not null and char_length(v_notes) > 1000 then
    raise exception using errcode = 'TS422', message = 'Notes must be 1000 characters or fewer';
  end if;

  insert into stops (trip_id, name, lat, lng, position, mode_from_prev,
                     arrive_at, depart_at, stay_minutes, notes, created_by)
  values (p_trip, v_name, v_lat, v_lng, p_position, v_mode,
          v_arrive, v_depart, v_stay, v_notes, p_member)
  returning * into v_row;
  return v_row;
end;
$$;

create or replace function _check_currency(p_currency text) returns text
language plpgsql immutable
set search_path = public
as $$
declare
  v text := upper(btrim(coalesce(p_currency, 'INR')));
begin
  if v not in ('INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'THB', 'AUD', 'JPY') then
    raise exception using errcode = 'TS422', message = 'Unsupported currency';
  end if;
  return v;
end;
$$;

create or replace function _check_display_name(p_name text) returns text
language plpgsql immutable
set search_path = public
as $$
declare
  v text := btrim(coalesce(p_name, ''));
begin
  if char_length(v) not between 1 and 40 then
    raise exception using errcode = 'TS422', message = 'Name must be 1 to 40 characters';
  end if;
  return v;
end;
$$;

-- ================================================================ 7.1 trips and members

create or replace function create_trip(
  p_name text, p_origin text, p_destination text,
  p_start date, p_end date, p_currency text, p_timezone text,
  p_display_name text,
  p_origin_geo jsonb default null, p_dest_geo jsonb default null,
  p_budget_minor bigint default null
) returns uuid
language plpgsql security definer
set search_path = public
as $$
declare
  v_uid uuid := _uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_origin text := btrim(coalesce(p_origin, ''));
  v_dest text := btrim(coalesce(p_destination, ''));
  v_display text := _check_display_name(p_display_name);
  v_currency text := _check_currency(p_currency);
  v_tz text := coalesce(nullif(btrim(p_timezone), ''), 'Asia/Kolkata');
  v_o record;
  v_d record;
  v_trip uuid;
  v_member uuid;
  v_tries int := 0;
begin
  if char_length(v_name) not between 1 and 80 then
    raise exception using errcode = 'TS422', message = 'Trip name must be 1 to 80 characters';
  end if;
  if char_length(v_origin) not between 1 and 80 or char_length(v_dest) not between 1 and 80 then
    raise exception using errcode = 'TS422', message = 'Origin and destination must be 1 to 80 characters';
  end if;
  if p_start is null or p_end is null then
    raise exception using errcode = 'TS422', message = 'Start and end dates are required';
  end if;
  if p_end < p_start then
    raise exception using errcode = 'TS422', message = 'End date cannot be before the start date';
  end if;
  if not exists (select 1 from pg_timezone_names where name = v_tz) then
    raise exception using errcode = 'TS422', message = 'Unknown timezone';
  end if;
  if p_budget_minor is not null and p_budget_minor <= 0 then
    raise exception using errcode = 'TS422', message = 'Budget must be greater than zero';
  end if;
  select * into v_o from _geo(p_origin_geo);
  select * into v_d from _geo(p_dest_geo);

  loop
    begin
      insert into trips (name, origin, destination, start_date, end_date, base_currency,
                         budget_per_person_minor, timezone, join_code, created_by)
      values (v_name, v_origin, v_dest, p_start, p_end, v_currency,
              p_budget_minor, v_tz, _gen_join_code(), v_uid)
      returning id into v_trip;
      exit;
    exception when unique_violation then
      v_tries := v_tries + 1;
      if v_tries >= 10 then
        raise;
      end if;
    end;
  end loop;

  insert into members (trip_id, user_id, seq, display_name, role, active_from, color)
  values (v_trip, v_uid, 1, v_display, 'admin', least(_today(v_tz), p_start), _member_color(1))
  returning id into v_member;

  insert into stops (trip_id, name, lat, lng, position, created_by)
  values (v_trip, v_origin, v_o.o_lat, v_o.o_lng, 1000, v_member),
         (v_trip, v_dest, v_d.o_lat, v_d.o_lng, 2000, v_member);

  perform _log(v_trip, v_member, 'trip.created', v_display || ' created the trip ' || v_name);
  return v_trip;
end;
$$;

create or replace function get_trip_preview(p_code text) returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  v_uid uuid := _uid();
  v_trip trips;
begin
  select * into v_trip from trips where join_code = upper(btrim(coalesce(p_code, '')));
  if not found then
    raise exception using errcode = 'TS404', message = 'No trip found for that code';
  end if;
  return jsonb_build_object(
    'trip_id', v_trip.id,
    'name', v_trip.name,
    'start_date', v_trip.start_date,
    'end_date', v_trip.end_date,
    'status', v_trip.status,
    'member_count', (select count(*) from members m where m.trip_id = v_trip.id),
    'already_member', exists (
      select 1 from members m where m.trip_id = v_trip.id and m.user_id = v_uid),
    'placeholders', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'display_name', m.display_name) order by m.seq)
      from members m where m.trip_id = v_trip.id and m.user_id is null), '[]'::jsonb)
  );
end;
$$;

create or replace function join_trip(
  p_code text, p_display_name text, p_claim_member uuid default null
) returns uuid
language plpgsql security definer
set search_path = public
as $$
declare
  v_uid uuid := _uid();
  v_trip trips;
  v_m members;
  v_display text;
  v_seq int;
begin
  -- Lock the trip row so concurrent joins get distinct seq numbers.
  select * into v_trip from trips
  where join_code = upper(btrim(coalesce(p_code, ''))) for update;
  if not found then
    raise exception using errcode = 'TS404', message = 'No trip found for that code';
  end if;

  if exists (select 1 from members m where m.trip_id = v_trip.id and m.user_id = v_uid) then
    return v_trip.id;   -- idempotent
  end if;

  if p_claim_member is not null then
    select * into v_m from members m
    where m.id = p_claim_member and m.trip_id = v_trip.id for update;
    if not found then
      raise exception using errcode = 'TS404', message = 'That seat no longer exists';
    end if;
    if v_m.user_id is not null then
      raise exception using errcode = 'TS422', message = 'That seat has already been claimed';
    end if;
    update members set user_id = v_uid where id = v_m.id;
    perform _log(v_trip.id, v_m.id, 'member.claimed', v_m.display_name || ' joined the trip');
    return v_trip.id;
  end if;

  v_display := _check_display_name(p_display_name);
  select coalesce(max(m.seq), 0) + 1 into v_seq from members m where m.trip_id = v_trip.id;
  insert into members (trip_id, user_id, seq, display_name, role, active_from, color)
  values (v_trip.id, v_uid, v_seq, v_display, 'member', _today(v_trip.timezone), _member_color(v_seq))
  returning * into v_m;
  perform _log(v_trip.id, v_m.id, 'member.joined', v_display || ' joined the trip');
  return v_trip.id;
end;
$$;

create or replace function add_placeholder_member(
  p_trip uuid, p_display_name text, p_active_from date default null
) returns uuid
language plpgsql security definer
set search_path = public
as $$
declare
  v_uid uuid := _uid();
  v_trip trips;
  v_me members;
  v_display text;
  v_seq int;
  v_from date;
  v_id uuid;
begin
  select * into v_trip from trips where id = p_trip for update;
  if not found then
    raise exception using errcode = 'TS404', message = 'Trip not found';
  end if;
  v_me := my_member(p_trip);
  if v_me.id is null or v_me.role <> 'admin' or v_me.active_until is not null then
    raise exception using errcode = 'TS403', message = 'Only the trip admin can add members';
  end if;
  if v_trip.status = 'closed' then
    raise exception using errcode = 'TS410', message = 'This trip is closed';
  end if;
  v_display := _check_display_name(p_display_name);
  v_from := coalesce(p_active_from, _today(v_trip.timezone));

  select coalesce(max(m.seq), 0) + 1 into v_seq from members m where m.trip_id = p_trip;
  insert into members (trip_id, user_id, seq, display_name, role, active_from, color)
  values (p_trip, null, v_seq, v_display, 'member', v_from, _member_color(v_seq))
  returning id into v_id;
  perform _log(p_trip, v_me.id, 'member.added',
               v_me.display_name || ' added ' || v_display || ' (from ' || _fmt_date(v_from) || ')');
  return v_id;
end;
$$;

create or replace function update_member(p_member uuid, p_fields jsonb) returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  v_uid uuid := _uid();
  v_m members;
  v_trip trips;
  v_me members;
  v_admin boolean;
  v_self boolean;
  v_bad text;
  v_name text;
  v_role member_role;
  v_from date;
  v_until date;
  v_left timestamptz;
  v_upi text;
  v_summary text;
  v_who text;
begin
  select * into v_m from members where id = p_member;
  if not found then
    raise exception using errcode = 'TS404', message = 'Member not found';
  end if;
  select * into v_trip from trips where id = v_m.trip_id for update;
  select * into v_m from members where id = p_member for update;
  if not found then
    raise exception using errcode = 'TS404', message = 'Member not found';
  end if;
  v_me := my_member(v_m.trip_id);
  if v_me.id is null then
    raise exception using errcode = 'TS403', message = 'You are not a member of this trip';
  end if;
  v_admin := v_me.role = 'admin' and v_me.active_until is null;
  v_self := v_me.id = v_m.id;

  if p_fields is null or jsonb_typeof(p_fields) <> 'object' then
    raise exception using errcode = 'TS422', message = 'Nothing to update';
  end if;
  select string_agg(k, ', ') into v_bad
  from jsonb_object_keys(p_fields) k
  where k not in ('display_name', 'role', 'active_from', 'active_until', 'upi_id');
  if v_bad is not null then
    raise exception using errcode = 'TS422', message = 'Unknown member field: ' || v_bad;
  end if;

  if not v_admin then
    if not v_self or p_fields ?| array['role', 'active_from', 'active_until'] then
      raise exception using errcode = 'TS403', message = 'Only the trip admin can do that';
    end if;
  end if;
  if v_trip.status = 'closed' and p_fields ?| array['role', 'active_from', 'active_until'] then
    raise exception using errcode = 'TS410', message = 'This trip is closed';
  end if;

  v_name := v_m.display_name;
  v_role := v_m.role;
  v_from := v_m.active_from;
  v_until := v_m.active_until;
  v_left := v_m.left_at;
  v_upi := v_m.upi_id;

  if p_fields ? 'display_name' then
    v_name := _check_display_name(p_fields ->> 'display_name');
  end if;
  if p_fields ? 'role' then
    if coalesce(p_fields ->> 'role', '') not in ('admin', 'member') then
      raise exception using errcode = 'TS422', message = 'Role must be admin or member';
    end if;
    v_role := (p_fields ->> 'role')::member_role;
  end if;
  begin
    if p_fields ? 'active_from' then
      v_from := (p_fields ->> 'active_from')::date;
    end if;
    if p_fields ? 'active_until' then
      v_until := (p_fields ->> 'active_until')::date;
    end if;
  exception
    when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then
      raise exception using errcode = 'TS422', message = 'Invalid date';
  end;
  if v_from is null then
    raise exception using errcode = 'TS422', message = 'Joined-from date is required';
  end if;
  if v_until is not null and v_until < v_from then
    raise exception using errcode = 'TS422', message = 'Last day cannot be before the first day';
  end if;
  if p_fields ? 'active_until' then
    if v_until is null then
      v_left := null;
    else
      v_left := coalesce(v_left, now());
    end if;
  end if;
  if p_fields ? 'upi_id' then
    v_upi := nullif(btrim(coalesce(p_fields ->> 'upi_id', '')), '');
    if v_upi is not null and (char_length(v_upi) > 100 or v_upi !~ '^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+$') then
      raise exception using errcode = 'TS422', message = 'UPI ID should look like name@bank';
    end if;
  end if;

  update members
  set display_name = v_name, role = v_role, active_from = v_from,
      active_until = v_until, left_at = v_left, upi_id = v_upi
  where id = v_m.id;

  perform _assert_active_admin(v_m.trip_id);

  v_who := case when v_self then v_name else v_me.display_name end;
  if v_role is distinct from v_m.role then
    v_summary := v_who || ' made ' || case when v_self then 'themselves' else v_name end
                 || case when v_role = 'admin' then ' an admin' else ' a regular member' end;
  elsif v_from is distinct from v_m.active_from or v_until is distinct from v_m.active_until then
    v_summary := v_who || ' changed ' || case when v_self then 'their own' else v_name || '''s' end
                 || ' trip days to ' || _fmt_date(v_from) || ' – '
                 || coalesce(_fmt_date(v_until), 'end of trip');
  elsif v_name is distinct from v_m.display_name then
    v_summary := v_who || ' renamed ' || v_m.display_name || ' to ' || v_name;
  elsif v_self then
    v_summary := v_who || ' updated their details';
  else
    v_summary := v_who || ' updated ' || v_name || '''s details';
  end if;
  perform _log(v_m.trip_id, v_me.id, 'member.updated', v_summary);

  return _affected_expenses(v_m.id);
end;
$$;

create or replace function mark_left(p_member uuid, p_last_day date default null) returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  v_uid uuid := _uid();
  v_m members;
  v_trip trips;
  v_me members;
  v_admin boolean;
  v_day date;
begin
  select * into v_m from members where id = p_member;
  if not found then
    raise exception using errcode = 'TS404', message = 'Member not found';
  end if;
  select * into v_trip from trips where id = v_m.trip_id for update;
  select * into v_m from members where id = p_member for update;
  if not found then
    raise exception using errcode = 'TS404', message = 'Member not found';
  end if;
  v_me := my_member(v_m.trip_id);
  if v_me.id is null then
    raise exception using errcode = 'TS403', message = 'You are not a member of this trip';
  end if;
  v_admin := v_me.role = 'admin' and v_me.active_until is null;
  if not v_admin and not (v_me.id = v_m.id and v_me.active_until is null) then
    raise exception using errcode = 'TS403', message = 'Only the trip admin can do that';
  end if;
  if v_trip.status = 'closed' then
    raise exception using errcode = 'TS410', message = 'This trip is closed';
  end if;
  v_day := coalesce(p_last_day, _today(v_trip.timezone));
  if v_day < v_m.active_from then
    raise exception using errcode = 'TS422',
      message = 'Last day cannot be before the day they joined (' || _fmt_date(v_m.active_from) || ')';
  end if;

  update members
  set active_until = v_day, left_at = coalesce(left_at, now())
  where id = v_m.id;

  perform _assert_active_admin(v_m.trip_id);

  perform _log(v_m.trip_id, v_me.id, 'member.left',
    case when v_me.id = v_m.id
      then v_m.display_name || ' left the trip (last day ' || _fmt_date(v_day) || ')'
      else v_me.display_name || ' marked ' || v_m.display_name || ' as left (last day ' || _fmt_date(v_day) || ')'
    end);
  return _affected_expenses(v_m.id);
end;
$$;

create or replace function mark_rejoined(p_member uuid) returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  v_uid uuid := _uid();
  v_m members;
  v_trip trips;
  v_me members;
begin
  select * into v_m from members where id = p_member;
  if not found then
    raise exception using errcode = 'TS404', message = 'Member not found';
  end if;
  select * into v_trip from trips where id = v_m.trip_id for update;
  select * into v_m from members where id = p_member for update;
  if not found then
    raise exception using errcode = 'TS404', message = 'Member not found';
  end if;
  v_me := my_member(v_m.trip_id);
  if v_me.id is null or v_me.role <> 'admin' or v_me.active_until is not null then
    raise exception using errcode = 'TS403', message = 'Only the trip admin can do that';
  end if;
  if v_trip.status = 'closed' then
    raise exception using errcode = 'TS410', message = 'This trip is closed';
  end if;

  update members set active_until = null, left_at = null where id = v_m.id;
  perform _log(v_m.trip_id, v_me.id, 'member.rejoined',
               v_me.display_name || ' marked ' || v_m.display_name || ' as back on the trip');
  return _affected_expenses(v_m.id);
end;
$$;

create or replace function remove_member(p_member uuid) returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_uid uuid := _uid();
  v_m members;
  v_trip trips;
  v_me members;
begin
  select * into v_m from members where id = p_member;
  if not found then
    raise exception using errcode = 'TS404', message = 'Member not found';
  end if;
  select * into v_trip from trips where id = v_m.trip_id for update;
  select * into v_m from members where id = p_member for update;
  if not found then
    raise exception using errcode = 'TS404', message = 'Member not found';
  end if;
  v_me := my_member(v_m.trip_id);
  if v_me.id is null or v_me.role <> 'admin' or v_me.active_until is not null then
    raise exception using errcode = 'TS403', message = 'Only the trip admin can remove members';
  end if;
  if v_trip.status = 'closed' then
    raise exception using errcode = 'TS410', message = 'This trip is closed';
  end if;
  if exists (select 1 from expenses e where e.paid_by = v_m.id or e.created_by = v_m.id)
     or exists (select 1 from expense_shares s where s.member_id = v_m.id)
     or exists (select 1 from settlement_payments p
                where p.from_member = v_m.id or p.to_member = v_m.id or p.created_by = v_m.id) then
    raise exception using errcode = 'TS422',
      message = v_m.display_name || ' has expenses or payments on this trip. Mark them as left instead.';
  end if;

  update stops set created_by = null where created_by = v_m.id;
  delete from members where id = v_m.id;
  perform _assert_active_admin(v_trip.id);

  perform _log(v_trip.id, case when v_me.id = v_m.id then null else v_me.id end, 'member.removed',
               v_me.display_name || ' removed ' ||
               case when v_me.id = v_m.id then 'themselves' else v_m.display_name end || ' from the trip');
end;
$$;

create or replace function update_trip(p_trip uuid, p_fields jsonb, p_expected_version int) returns trips
language plpgsql security definer
set search_path = public
as $$
declare
  v_uid uuid := _uid();
  v_trip trips;
  v_me members;
  v_bad text;
  v_name text;
  v_start date;
  v_end date;
  v_budget bigint;
  v_currency text;
begin
  select * into v_trip from trips where id = p_trip for update;
  if not found then
    raise exception using errcode = 'TS404', message = 'Trip not found';
  end if;
  v_me := my_member(p_trip);
  if v_me.id is null or v_me.role <> 'admin' or v_me.active_until is not null then
    raise exception using errcode = 'TS403', message = 'Only the trip admin can change trip settings';
  end if;
  if v_trip.status = 'closed' then
    raise exception using errcode = 'TS410', message = 'This trip is closed';
  end if;
  if p_expected_version is not null and v_trip.version <> p_expected_version then
    raise exception using errcode = 'TS409', message = 'The trip was changed by someone else';
  end if;
  if p_fields is null or jsonb_typeof(p_fields) <> 'object' then
    raise exception using errcode = 'TS422', message = 'Nothing to update';
  end if;
  select string_agg(k, ', ') into v_bad
  from jsonb_object_keys(p_fields) k
  where k not in ('name', 'start_date', 'end_date', 'budget_per_person_minor', 'base_currency');
  if v_bad is not null then
    raise exception using errcode = 'TS422', message = 'Unknown trip field: ' || v_bad;
  end if;

  v_name := v_trip.name;
  v_start := v_trip.start_date;
  v_end := v_trip.end_date;
  v_budget := v_trip.budget_per_person_minor;
  v_currency := v_trip.base_currency;

  if p_fields ? 'name' then
    v_name := btrim(coalesce(p_fields ->> 'name', ''));
    if char_length(v_name) not between 1 and 80 then
      raise exception using errcode = 'TS422', message = 'Trip name must be 1 to 80 characters';
    end if;
  end if;
  begin
    if p_fields ? 'start_date' then
      v_start := (p_fields ->> 'start_date')::date;
    end if;
    if p_fields ? 'end_date' then
      v_end := (p_fields ->> 'end_date')::date;
    end if;
    if p_fields ? 'budget_per_person_minor' then
      v_budget := (p_fields ->> 'budget_per_person_minor')::bigint;
    end if;
  exception
    when invalid_text_representation or invalid_datetime_format
      or datetime_field_overflow or numeric_value_out_of_range then
      raise exception using errcode = 'TS422', message = 'Invalid trip details';
  end;
  if v_start is null or v_end is null then
    raise exception using errcode = 'TS422', message = 'Start and end dates are required';
  end if;
  if v_end < v_start then
    raise exception using errcode = 'TS422', message = 'End date cannot be before the start date';
  end if;
  if v_budget is not null and v_budget <= 0 then
    raise exception using errcode = 'TS422', message = 'Budget must be greater than zero';
  end if;
  if p_fields ? 'base_currency' then
    v_currency := _check_currency(p_fields ->> 'base_currency');
    if v_currency <> v_trip.base_currency
       and exists (select 1 from expenses e where e.trip_id = p_trip) then
      raise exception using errcode = 'TS422',
        message = 'Currency cannot be changed once the trip has expenses';
    end if;
  end if;

  update trips
  set name = v_name, start_date = v_start, end_date = v_end,
      budget_per_person_minor = v_budget, base_currency = v_currency
  where id = p_trip
  returning * into v_trip;

  perform _log(p_trip, v_me.id, 'trip.updated', v_me.display_name || ' updated the trip settings');
  return v_trip;
end;
$$;

create or replace function close_trip(p_trip uuid) returns trips
language plpgsql security definer
set search_path = public
as $$
declare
  v_uid uuid := _uid();
  v_trip trips;
  v_me members;
begin
  select * into v_trip from trips where id = p_trip for update;
  if not found then
    raise exception using errcode = 'TS404', message = 'Trip not found';
  end if;
  v_me := my_member(p_trip);
  if v_me.id is null or v_me.role <> 'admin' or v_me.active_until is not null then
    raise exception using errcode = 'TS403', message = 'Only the trip admin can close the trip';
  end if;
  if v_trip.status = 'closed' then
    return v_trip;
  end if;
  update trips set status = 'closed', closed_at = now(), closed_by = v_me.id
  where id = p_trip returning * into v_trip;
  perform _log(p_trip, v_me.id, 'trip.closed', v_me.display_name || ' closed the trip');
  return v_trip;
end;
$$;

create or replace function reopen_trip(p_trip uuid) returns trips
language plpgsql security definer
set search_path = public
as $$
declare
  v_uid uuid := _uid();
  v_trip trips;
  v_me members;
begin
  select * into v_trip from trips where id = p_trip for update;
  if not found then
    raise exception using errcode = 'TS404', message = 'Trip not found';
  end if;
  v_me := my_member(p_trip);
  if v_me.id is null or v_me.role <> 'admin' or v_me.active_until is not null then
    raise exception using errcode = 'TS403', message = 'Only the trip admin can reopen the trip';
  end if;
  if v_trip.status = 'active' then
    return v_trip;
  end if;
  update trips set status = 'active', closed_at = null, closed_by = null
  where id = p_trip returning * into v_trip;
  perform _log(p_trip, v_me.id, 'trip.reopened', v_me.display_name || ' reopened the trip');
  return v_trip;
end;
$$;

create or replace function my_trips() returns setof jsonb
language sql stable security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', t.id,
    'trip_id', t.id,
    'name', t.name,
    'origin', t.origin,
    'destination', t.destination,
    'start_date', t.start_date,
    'end_date', t.end_date,
    'status', t.status,
    'is_demo', t.is_demo,
    'member_count', (select count(*) from members x where x.trip_id = t.id),
    'my_role', m.role,
    'my_member_id', m.id
  )
  from members m
  join trips t on t.id = m.trip_id
  where m.user_id = _uid()
  order by t.created_at desc, t.id;
$$;

-- ================================================================ 7.2 stops

-- Shared guard for stop RPCs: locks the trip, returns the caller's member row.
create or replace function _stop_guard(p_trip uuid) returns members
language plpgsql volatile
set search_path = public
as $$
declare
  v_trip trips;
  v_me members;
begin
  select * into v_trip from trips where id = p_trip for update;
  if not found then
    raise exception using errcode = 'TS404', message = 'Trip not found';
  end if;
  v_me := my_member(p_trip);
  if v_me.id is null or v_me.active_until is not null then
    raise exception using errcode = 'TS403', message = 'Only people currently on the trip can edit the route';
  end if;
  if v_trip.status = 'closed' then
    raise exception using errcode = 'TS410', message = 'This trip is closed';
  end if;
  return v_me;
end;
$$;

create or replace function add_stop(p_trip uuid, p_after_stop uuid, p_fields jsonb) returns stops
language plpgsql security definer
set search_path = public
as $$
declare
  v_uid uuid := _uid();
  v_me members;
  v_slot record;
  v_row stops;
begin
  v_me := _stop_guard(p_trip);
  if (select count(*) from stops s where s.trip_id = p_trip) >= 100 then
    raise exception using errcode = 'TS422', message = 'A route can have at most 100 stops';
  end if;
  select * into v_slot from _stop_slot(p_trip, p_after_stop, null, 1);
  v_row := _insert_stop(p_trip, p_fields, v_slot.o_first, v_slot.o_succ_mode, v_me.id);
  perform _log(p_trip, v_me.id, 'stop.added', v_me.display_name || ' added the stop ' || v_row.name);
  return v_row;
end;
$$;

create or replace function add_stops_bulk(p_trip uuid, p_after_stop uuid, p_stops jsonb) returns setof stops
language plpgsql security definer
set search_path = public
as $$
declare
  v_uid uuid := _uid();
  v_me members;
  v_slot record;
  v_n int;
  v_item jsonb;
  v_i int := 0;
  v_row stops;
begin
  v_me := _stop_guard(p_trip);
  if p_stops is null or jsonb_typeof(p_stops) <> 'array' then
    raise exception using errcode = 'TS422', message = 'Stops must be a list';
  end if;
  v_n := jsonb_array_length(p_stops);
  if v_n < 1 then
    raise exception using errcode = 'TS422', message = 'No stops to add';
  end if;
  if v_n > 10 then
    raise exception using errcode = 'TS422', message = 'At most 10 stops can be added at once';
  end if;
  if (select count(*) from stops s where s.trip_id = p_trip) + v_n > 100 then
    raise exception using errcode = 'TS422', message = 'A route can have at most 100 stops';
  end if;

  select * into v_slot from _stop_slot(p_trip, p_after_stop, null, v_n);
  for v_item in select value from jsonb_array_elements(p_stops) with ordinality as a(value, ord) order by ord loop
    v_row := _insert_stop(p_trip, v_item, v_slot.o_first + v_i * v_slot.o_step,
                          v_slot.o_succ_mode, v_me.id);
    v_i := v_i + 1;
    return next v_row;
  end loop;

  perform _log(p_trip, v_me.id, 'stop.added_bulk',
               v_me.display_name || ' added ' || v_n || case when v_n = 1 then ' stop' else ' stops' end
               || ' from an AI draft');
  return;
end;
$$;

create or replace function move_stop(p_stop uuid, p_after_stop uuid) returns stops
language plpgsql security definer
set search_path = public
as $$
declare
  v_uid uuid := _uid();
  v_trip_id uuid;
  v_me members;
  v_row stops;
  v_prev uuid;
  v_after_name text;
  v_slot record;
begin
  select s.trip_id into v_trip_id from stops s where s.id = p_stop;
  if not found then
    raise exception using errcode = 'TS404', message = 'That stop no longer exists';
  end if;
  v_me := _stop_guard(v_trip_id);
  select * into v_row from stops where id = p_stop for update;   -- re-read under the lock
  if not found then
    raise exception using errcode = 'TS404', message = 'That stop no longer exists';
  end if;
  if p_after_stop is not distinct from p_stop then
    raise exception using errcode = 'TS422', message = 'A stop cannot be placed after itself';
  end if;
  if p_after_stop is not null then
    select s.name into v_after_name from stops s where s.id = p_after_stop and s.trip_id = v_trip_id;
    if not found then
      raise exception using errcode = 'TS404', message = 'That stop no longer exists';
    end if;
  end if;

  -- Already in that place? Nothing to do.
  select s.id into v_prev from stops s
  where s.trip_id = v_trip_id
    and (s.position, s.id) < (v_row.position, v_row.id)
  order by s.position desc, s.id desc limit 1;
  if v_prev is not distinct from p_after_stop then
    return v_row;
  end if;

  select * into v_slot from _stop_slot(v_trip_id, p_after_stop, p_stop, 1);
  update stops set position = v_slot.o_first where id = p_stop returning * into v_row;

  perform _log(v_trip_id, v_me.id, 'stop.moved',
               v_me.display_name || ' moved ' || v_row.name ||
               case when p_after_stop is null then ' to the start of the route'
                    else ' after ' || v_after_name end);
  return v_row;
end;
$$;

create or replace function delete_stop(p_stop uuid) returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_uid uuid := _uid();
  v_trip_id uuid;
  v_me members;
  v_row stops;
begin
  select s.trip_id into v_trip_id from stops s where s.id = p_stop;
  if not found then
    raise exception using errcode = 'TS404', message = 'That stop no longer exists';
  end if;
  v_me := _stop_guard(v_trip_id);
  select * into v_row from stops where id = p_stop for update;
  if not found then
    raise exception using errcode = 'TS404', message = 'That stop no longer exists';
  end if;
  if (select count(*) from stops s where s.trip_id = v_trip_id) <= 2 then
    raise exception using errcode = 'TS422', message = 'A route needs at least 2 stops';
  end if;
  delete from stops where id = p_stop;
  perform _log(v_trip_id, v_me.id, 'stop.deleted', v_me.display_name || ' removed the stop ' || v_row.name);
end;
$$;

-- ================================================================ 7.3 expenses and payments

create or replace function save_expense(
  p_trip uuid, p_expense jsonb, p_shares jsonb, p_expected_version int default null
) returns expenses
language plpgsql security definer
set search_path = public
as $$
declare
  v_uid uuid := _uid();
  v_trip trips;
  v_me members;
  v_admin boolean;
  v_id uuid;
  v_old expenses;
  v_is_update boolean := false;
  v_title text;
  v_amount bigint;
  v_cat expense_cat;
  v_date date;
  v_paid_by uuid;
  v_split split_type;
  v_fixed boolean;
  v_stop uuid;
  v_notes text;
  v_n int;
  v_distinct int;
  v_nulls int;
  v_in_trip int;
  v_sum numeric;
  v_min bigint;
  v_max bigint;
  v_blocked text;
  v_new jsonb;
  v_row expenses;
begin
  -- 1. caller is an active member
  select * into v_trip from trips where id = p_trip for update;
  if not found then
    raise exception using errcode = 'TS404', message = 'Trip not found';
  end if;
  v_me := my_member(p_trip);
  if v_me.id is null or v_me.active_until is not null then
    raise exception using errcode = 'TS403', message = 'Only people currently on the trip can add or edit expenses';
  end if;
  v_admin := v_me.role = 'admin';

  -- 2. trip open
  if v_trip.status = 'closed' then
    raise exception using errcode = 'TS410', message = 'This trip is closed';
  end if;

  if p_expense is null or jsonb_typeof(p_expense) <> 'object' then
    raise exception using errcode = 'TS422', message = 'Expense details are missing';
  end if;

  -- 3. on update: permission, then version
  begin
    v_id := nullif(p_expense ->> 'id', '')::uuid;
  exception when invalid_text_representation then
    raise exception using errcode = 'TS422', message = 'Invalid expense id';
  end;
  if v_id is not null then
    select * into v_old from expenses where id = v_id and trip_id = p_trip for update;
    if not found then
      raise exception using errcode = 'TS404', message = 'This expense was deleted by someone else';
    end if;
    v_is_update := true;
    if not (v_admin or v_old.created_by = v_me.id or v_old.paid_by = v_me.id) then
      raise exception using errcode = 'TS403',
        message = 'Only the admin, the person who added it or the payer can edit this expense';
    end if;
    if p_expected_version is not null and v_old.version <> p_expected_version then
      raise exception using errcode = 'TS409', message = 'This expense was changed by someone else';
    end if;
  end if;

  -- 4. field validation
  begin
    v_title := btrim(coalesce(p_expense ->> 'title', ''));
    v_amount := (p_expense ->> 'amount_minor')::bigint;
    v_cat := coalesce(nullif(p_expense ->> 'category', ''), 'other')::expense_cat;
    v_date := (p_expense ->> 'expense_date')::date;
    v_paid_by := nullif(p_expense ->> 'paid_by', '')::uuid;
    v_split := coalesce(nullif(p_expense ->> 'split', ''), 'equal')::split_type;
    v_fixed := coalesce((p_expense ->> 'is_fixed_cost')::boolean, false);
    v_stop := nullif(p_expense ->> 'stop_id', '')::uuid;
    v_notes := nullif(btrim(coalesce(p_expense ->> 'notes', '')), '');
  exception
    when invalid_text_representation or invalid_datetime_format
      or datetime_field_overflow or numeric_value_out_of_range then
      raise exception using errcode = 'TS422', message = 'Invalid expense details: ' || sqlerrm;
  end;
  if char_length(v_title) not between 1 and 80 then
    raise exception using errcode = 'TS422', message = 'Title must be 1 to 80 characters';
  end if;
  if v_amount is null or v_amount <= 0 then
    raise exception using errcode = 'TS422', message = 'Amount must be greater than zero';
  end if;
  if v_amount > 1000000000 then
    raise exception using errcode = 'TS422', message = 'Amount is too large';
  end if;
  if v_date is null then
    raise exception using errcode = 'TS422', message = 'Expense date is required';
  end if;
  if v_notes is not null and char_length(v_notes) > 1000 then
    raise exception using errcode = 'TS422', message = 'Notes must be 1000 characters or fewer';
  end if;
  if v_paid_by is null
     or not exists (select 1 from members m where m.id = v_paid_by and m.trip_id = p_trip) then
    raise exception using errcode = 'TS422', message = 'The payer must be a member of this trip';
  end if;
  if v_stop is not null
     and not exists (select 1 from stops s where s.id = v_stop and s.trip_id = p_trip) then
    raise exception using errcode = 'TS422', message = 'That stop is not part of this trip';
  end if;

  -- 5. shares
  if p_shares is null or jsonb_typeof(p_shares) <> 'array' then
    raise exception using errcode = 'TS422', message = 'Pick at least one person to split with';
  end if;
  begin
    select count(*), count(distinct x.member_id),
           count(*) filter (where x.member_id is null or x.share_minor is null),
           count(*) filter (where m.id is not null),
           coalesce(sum(x.share_minor), 0), min(x.share_minor), max(x.share_minor)
      into v_n, v_distinct, v_nulls, v_in_trip, v_sum, v_min, v_max
    from jsonb_to_recordset(p_shares) as x(member_id uuid, share_minor bigint)
    left join members m on m.id = x.member_id and m.trip_id = p_trip;
  exception
    when invalid_text_representation or numeric_value_out_of_range or invalid_parameter_value then
      raise exception using errcode = 'TS422', message = 'Invalid shares';
  end;
  if v_n < 1 then
    raise exception using errcode = 'TS422', message = 'Pick at least one person to split with';
  end if;
  if v_nulls > 0 then
    raise exception using errcode = 'TS422', message = 'Invalid shares';
  end if;
  if v_in_trip <> v_n then
    raise exception using errcode = 'TS422', message = 'Everyone in the split must be a member of this trip';
  end if;
  if v_distinct <> v_n then
    raise exception using errcode = 'TS422', message = 'A person appears twice in the split';
  end if;
  if v_min <= 0 then
    raise exception using errcode = 'TS422', message = 'Every share must be greater than zero';
  end if;
  if v_sum <> v_amount then
    raise exception using errcode = 'TS422',
      message = 'Shares add up to ' || _fmt_money(v_sum::bigint, v_trip.base_currency)
                || ' but the expense is ' || _fmt_money(v_amount, v_trip.base_currency);
  end if;
  if v_split = 'equal' and v_max - v_min > 1 then
    raise exception using errcode = 'TS422', message = 'Equal shares may differ by at most one minor unit';
  end if;

  -- 6. eligibility. An ineligible member needs an admin (stored as override).
  --    A non-admin editing an existing expense may keep people who already
  --    hold a share on it (their override flag is preserved).
  select string_agg(m.display_name, ', ' order by m.seq) into v_blocked
  from jsonb_to_recordset(p_shares) as x(member_id uuid, share_minor bigint)
  join members m on m.id = x.member_id
  where not (m.active_from <= v_date and (m.active_until is null or v_date <= m.active_until))
    and not v_admin
    and not exists (select 1 from expense_shares o
                    where v_is_update and o.expense_id = v_id and o.member_id = m.id);
  if v_blocked is not null then
    raise exception using errcode = 'TS403',
      message = v_blocked || ' was not on the trip that day. Only the admin can include them.';
  end if;

  select jsonb_agg(jsonb_build_object(
           'member_id', m.id,
           'share_minor', x.share_minor,
           'is_override',
             case
               when m.active_from <= v_date and (m.active_until is null or v_date <= m.active_until) then false
               when v_admin then true
               else coalesce(o.is_override, false)
             end))
    into v_new
  from jsonb_to_recordset(p_shares) as x(member_id uuid, share_minor bigint)
  join members m on m.id = x.member_id
  left join expense_shares o on v_is_update and o.expense_id = v_id and o.member_id = m.id;

  -- 7. write expense + shares atomically
  if v_is_update then
    update expenses
    set title = v_title, amount_minor = v_amount, category = v_cat, expense_date = v_date,
        paid_by = v_paid_by, split = v_split, is_fixed_cost = v_fixed, stop_id = v_stop, notes = v_notes
    where id = v_id
    returning * into v_row;
    delete from expense_shares where expense_id = v_id;
  else
    insert into expenses (trip_id, title, amount_minor, category, expense_date, paid_by,
                          split, is_fixed_cost, stop_id, notes, created_by)
    values (p_trip, v_title, v_amount, v_cat, v_date, v_paid_by,
            v_split, v_fixed, v_stop, v_notes, v_me.id)
    returning * into v_row;
  end if;

  insert into expense_shares (expense_id, trip_id, member_id, share_minor, is_override)
  select v_row.id, p_trip, n.member_id, n.share_minor, n.is_override
  from jsonb_to_recordset(v_new) as n(member_id uuid, share_minor bigint, is_override boolean);

  perform _log(p_trip, v_me.id,
               case when v_is_update then 'expense.updated' else 'expense.created' end,
               v_me.display_name || case when v_is_update then ' edited ' else ' added ' end
               || v_title || ' · ' || _fmt_money(v_amount, v_trip.base_currency));
  return v_row;
end;
$$;

create or replace function delete_expense(p_expense uuid, p_expected_version int default null) returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_uid uuid := _uid();
  v_trip_id uuid;
  v_trip trips;
  v_me members;
  v_old expenses;
begin
  select e.trip_id into v_trip_id from expenses e where e.id = p_expense;
  if not found then
    raise exception using errcode = 'TS404', message = 'This expense was already deleted';
  end if;
  select * into v_trip from trips where id = v_trip_id for update;
  v_me := my_member(v_trip_id);
  if v_me.id is null or v_me.active_until is not null then
    raise exception using errcode = 'TS403', message = 'Only people currently on the trip can delete expenses';
  end if;
  if v_trip.status = 'closed' then
    raise exception using errcode = 'TS410', message = 'This trip is closed';
  end if;
  select * into v_old from expenses where id = p_expense for update;
  if not found then
    raise exception using errcode = 'TS404', message = 'This expense was already deleted';
  end if;
  if not (v_me.role = 'admin' or v_old.created_by = v_me.id or v_old.paid_by = v_me.id) then
    raise exception using errcode = 'TS403',
      message = 'Only the admin, the person who added it or the payer can delete this expense';
  end if;
  if p_expected_version is not null and v_old.version <> p_expected_version then
    raise exception using errcode = 'TS409', message = 'This expense was changed by someone else';
  end if;

  delete from expenses where id = p_expense;   -- shares cascade
  perform _log(v_trip_id, v_me.id, 'expense.deleted',
               v_me.display_name || ' deleted ' || v_old.title || ' · '
               || _fmt_money(v_old.amount_minor, v_trip.base_currency));
end;
$$;

create or replace function record_payment(
  p_trip uuid, p_from uuid, p_to uuid, p_amount_minor bigint
) returns settlement_payments
language plpgsql security definer
set search_path = public
as $$
declare
  v_uid uuid := _uid();
  v_trip trips;
  v_me members;
  v_from members;
  v_to members;
  v_row settlement_payments;
begin
  select * into v_trip from trips where id = p_trip;
  if not found then
    raise exception using errcode = 'TS404', message = 'Trip not found';
  end if;
  v_me := my_member(p_trip);
  if v_me.id is null then
    raise exception using errcode = 'TS403', message = 'You are not a member of this trip';
  end if;
  if not ((v_me.role = 'admin' and v_me.active_until is null)
          or v_me.id = p_from or v_me.id = p_to) then
    raise exception using errcode = 'TS403',
      message = 'Only the admin, the payer or the receiver can record this payment';
  end if;
  select * into v_from from members where id = p_from and trip_id = p_trip;
  select * into v_to from members where id = p_to and trip_id = p_trip;
  if v_from.id is null or v_to.id is null then
    raise exception using errcode = 'TS422', message = 'Both people must be members of this trip';
  end if;
  if v_from.id = v_to.id then
    raise exception using errcode = 'TS422', message = 'A payment needs two different people';
  end if;
  if p_amount_minor is null or p_amount_minor <= 0 then
    raise exception using errcode = 'TS422', message = 'Amount must be greater than zero';
  end if;
  if p_amount_minor > 1000000000 then
    raise exception using errcode = 'TS422', message = 'Amount is too large';
  end if;

  insert into settlement_payments (trip_id, from_member, to_member, amount_minor, created_by)
  values (p_trip, p_from, p_to, p_amount_minor, v_me.id)
  returning * into v_row;

  perform _log(p_trip, v_me.id, 'payment.recorded',
               case when v_me.id in (p_from, p_to) then ''
                    else v_me.display_name || ' recorded: ' end
               || v_from.display_name || ' paid ' || v_to.display_name || ' '
               || _fmt_money(p_amount_minor, v_trip.base_currency));
  return v_row;
end;
$$;

create or replace function delete_payment(p_payment uuid) returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_uid uuid := _uid();
  v_p settlement_payments;
  v_trip trips;
  v_me members;
begin
  select * into v_p from settlement_payments where id = p_payment for update;
  if not found then
    raise exception using errcode = 'TS404', message = 'This payment was already removed';
  end if;
  select * into v_trip from trips where id = v_p.trip_id;
  v_me := my_member(v_p.trip_id);
  if v_me.id is null then
    raise exception using errcode = 'TS403', message = 'You are not a member of this trip';
  end if;
  if not ((v_me.role = 'admin' and v_me.active_until is null) or v_p.created_by = v_me.id) then
    raise exception using errcode = 'TS403',
      message = 'Only the admin or the person who recorded it can remove this payment';
  end if;

  delete from settlement_payments where id = p_payment;
  perform _log(v_p.trip_id, v_me.id, 'payment.deleted',
               v_me.display_name || ' removed the payment '
               || (select m.display_name from members m where m.id = v_p.from_member) || ' → '
               || (select m.display_name from members m where m.id = v_p.to_member) || ' '
               || _fmt_money(v_p.amount_minor, v_trip.base_currency));
end;
$$;

-- ================================================================ privileges
-- Supabase grants EXECUTE on new public functions to anon / authenticated by
-- default. Lock everything down, then open the public RPCs to authenticated.
do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as sig, p.proname
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in (
        '_uid', '_today', '_fmt_date', '_fmt_money', '_member_color', '_gen_join_code', '_log',
        '_assert_active_admin', '_affected_expenses', '_geo', '_renumber_stops', '_stop_slot',
        '_insert_stop', '_check_currency', '_check_display_name', '_stop_guard',
        'create_trip', 'get_trip_preview', 'join_trip', 'add_placeholder_member', 'update_member',
        'mark_left', 'mark_rejoined', 'remove_member', 'update_trip', 'close_trip', 'reopen_trip',
        'my_trips', 'add_stop', 'add_stops_bulk', 'move_stop', 'delete_stop',
        'save_expense', 'delete_expense', 'record_payment', 'delete_payment')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
    if left(r.proname, 1) <> '_' then
      execute format('grant execute on function %s to authenticated', r.sig);
    end if;
  end loop;
end;
$$;
