-- TripSplit 0004: demo trip (spec 11.4).
-- Builds a fresh private "Rajasthan Trip (demo)" for the caller, who takes
-- Aman's seat as admin. Riya, Karan and Neha are claimable placeholders.
-- Day 1 = today - 5 (Asia/Kolkata), Day 6 = today. The trip is left active.
--
-- Expected results (minor units, INR):
--   total 1,930,000
--   net: Aman +581,666 · Riya -288,333 · Karan -313,333 · Neha +20,000

create or replace function create_demo_trip(p_display_name text default 'Aman') returns uuid
language plpgsql security definer
set search_path = public
as $$
declare
  c_tz constant text := 'Asia/Kolkata';
  v_uid uuid := _uid();
  v_display text := _check_display_name(coalesce(nullif(btrim(p_display_name), ''), 'Aman'));
  v_d1 date := _today(c_tz) - 5;
  v_trip uuid;
  v_tries int := 0;
  v_m uuid[] := array[null, null, null, null]::uuid[];   -- by seq: 1 Aman, 2 Riya, 3 Karan, 4 Neha
  v_names text[];
  v_s uuid[] := array[null, null, null, null, null]::uuid[];   -- 1 Delhi, 2 Jaipur, 3 Ajmer, 4 Pushkar, 5 Udaipur
  v_exp uuid;
  v_at timestamptz;
  r record;
begin
  v_names := array[v_display, 'Riya', 'Karan', 'Neha'];

  loop
    begin
      insert into trips (name, origin, destination, start_date, end_date, base_currency,
                         budget_per_person_minor, timezone, join_code, is_demo, created_by)
      values ('Rajasthan Trip (demo)', 'Delhi', 'Udaipur', v_d1, v_d1 + 5, 'INR',
              800000, c_tz, _gen_join_code(), true, v_uid)
      returning id into v_trip;
      exit;
    exception when unique_violation then
      v_tries := v_tries + 1;
      if v_tries >= 10 then
        raise;
      end if;
    end;
  end loop;

  -- Members. joined_at is backdated to match active_from (Neha joins on Day 4).
  for r in
    select * from (values
      (1, 'admin'::member_role,  0, time '05:00'),
      (2, 'member'::member_role, 0, time '05:10'),
      (3, 'member'::member_role, 0, time '05:20'),
      (4, 'member'::member_role, 3, time '09:00')
    ) as t(seq, role, day_off, at_time)
  loop
    insert into members (trip_id, user_id, seq, display_name, role, joined_at, active_from, color)
    values (v_trip,
            case when r.seq = 1 then v_uid else null end,
            r.seq, v_names[r.seq], r.role,
            ((v_d1 + r.day_off) + r.at_time) at time zone c_tz,
            v_d1 + r.day_off,
            _member_color(r.seq))
    returning id into v_exp;
    v_m[r.seq] := v_exp;
    insert into activity_log (trip_id, member_id, kind, summary, created_at)
    values (v_trip, v_exp,
            case when r.seq = 1 then 'trip.created' else 'member.joined' end,
            case when r.seq = 1 then v_names[1] || ' created the trip Rajasthan Trip (demo)'
                 else v_names[r.seq] || ' joined the trip' end,
            ((v_d1 + r.day_off) + r.at_time) at time zone c_tz);
  end loop;

  -- Route: Delhi -train-> Jaipur -car-> Ajmer -car-> Pushkar -bus-> Udaipur.
  for r in
    select * from (values
      (1, 'Delhi',   28.6139::float8, 77.2090::float8, 'car'::travel_mode,   0, time '05:30', 0, time '06:05'),
      (2, 'Jaipur',  26.9124,         75.7873,         'train'::travel_mode, 0, time '10:45', 2, time '16:00'),
      (3, 'Ajmer',   26.4499,         74.6399,         'car'::travel_mode,   2, time '18:30', 3, time '10:00'),
      (4, 'Pushkar', 26.4897,         74.5511,         'car'::travel_mode,   3, time '10:45', 4, time '09:00'),
      (5, 'Udaipur', 24.5854,         73.7125,         'bus'::travel_mode,   4, time '15:00', 5, time '18:00')
    ) as t(idx, name, lat, lng, mode, arr_off, arr_time, dep_off, dep_time)
  loop
    insert into stops (trip_id, name, lat, lng, position, mode_from_prev, arrive_at, depart_at, created_by)
    values (v_trip, r.name, r.lat, r.lng, r.idx * 1000, r.mode,
            ((v_d1 + r.arr_off) + r.arr_time) at time zone c_tz,
            ((v_d1 + r.dep_off) + r.dep_time) at time zone c_tz,
            v_m[1])
    returning id into v_exp;
    v_s[r.idx] := v_exp;
  end loop;

  -- Expenses. shares = [[seq, share_minor], ...]; equal-split remainder paise go to the lowest seq.
  for r in
    select * from (values
      (1, 0, 'Jaipur hotel',         'stay'::expense_cat,       900000::bigint, 1, 'equal'::split_type, true,  2, time '12:30', '[[1,300000],[2,300000],[3,300000]]'::jsonb),
      (2, 0, 'Train Delhi → Jaipur', 'transport'::expense_cat,  135000::bigint, 3, 'equal'::split_type, false, 2, time '11:15', '[[1,45000],[2,45000],[3,45000]]'::jsonb),
      (3, 1, 'Dinner in Jaipur',     'food'::expense_cat,       240000::bigint, 2, 'equal'::split_type, false, 2, time '21:30', '[[1,80000],[2,80000],[3,80000]]'::jsonb),
      (4, 2, 'Amber Fort tickets',   'activities'::expense_cat, 100000::bigint, 1, 'equal'::split_type, false, 2, time '10:15', '[[1,33334],[2,33333],[3,33333]]'::jsonb),
      (5, 3, 'Scooter rental',       'transport'::expense_cat,  120000::bigint, 3, 'equal'::split_type, false, 3, time '09:30', '[[1,30000],[2,30000],[3,30000],[4,30000]]'::jsonb),
      (6, 4, 'Pushkar café',         'food'::expense_cat,       185000::bigint, 4, 'exact'::split_type, false, 4, time '08:15', '[[1,50000],[2,45000],[3,40000],[4,50000]]'::jsonb),
      (7, 4, 'Souvenirs',            'shopping'::expense_cat,    90000::bigint, 2, 'equal'::split_type, false, 4, time '08:45', '[[2,45000],[4,45000]]'::jsonb),
      (8, 5, 'Udaipur boat ride',    'activities'::expense_cat, 160000::bigint, 1, 'equal'::split_type, false, 5, time '11:00', '[[1,40000],[2,40000],[3,40000],[4,40000]]'::jsonb)
    ) as t(n, day_off, title, cat, amount, payer_seq, split, fixed, stop_idx, at_time, shares)
    order by n
  loop
    -- Never stamp a row in the future (Day 6 is today).
    v_at := least(((v_d1 + r.day_off) + r.at_time) at time zone c_tz, now());

    insert into expenses (trip_id, title, amount_minor, category, expense_date, paid_by, split,
                          is_fixed_cost, stop_id, created_by, created_at, updated_at)
    values (v_trip, r.title, r.amount, r.cat, v_d1 + r.day_off, v_m[r.payer_seq], r.split,
            r.fixed, v_s[r.stop_idx], v_m[r.payer_seq], v_at, v_at)
    returning id into v_exp;

    insert into expense_shares (expense_id, trip_id, member_id, share_minor, is_override)
    select v_exp, v_trip, v_m[(e ->> 0)::int], (e ->> 1)::bigint, false
    from jsonb_array_elements(r.shares) as e;

    insert into activity_log (trip_id, member_id, kind, summary, created_at)
    values (v_trip, v_m[r.payer_seq], 'expense.created',
            v_names[r.payer_seq] || ' added ' || r.title || ' · ' || _fmt_money(r.amount, 'INR'),
            v_at);
  end loop;

  return v_trip;
end;
$$;

revoke all on function create_demo_trip(text) from public, anon;
grant execute on function create_demo_trip(text) to authenticated;
