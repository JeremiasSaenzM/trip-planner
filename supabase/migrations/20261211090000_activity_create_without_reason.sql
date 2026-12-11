-- Two follow-ups to 20261210090000_activities.sql.
--
-- 1. create_activity() no longer takes a reason, the same as creating a
--    stay or a movement. Creating something new destroys no information;
--    changing or removing something that existed is where the audit log
--    earns its keep, so update_activity() and delete_activity() keep
--    theirs. Activities are for quick capture -- entering a ten-item
--    itinerary shouldn't be ten reasons typed. The insert is still logged
--    in change_log (the audit trigger is unchanged), with no reason.
--
-- 2. delete_scenario() names everything in the way instead of only
--    saying there are some. The scenario pointer is required, so the
--    plain delete still refuses -- but "Scenario <id> still has stays --
--    delete them first" didn't say which, or where to go, and stopped at
--    the first kind it found. Now one refusal lists every budget line,
--    payment, flight option, stay, movement and activity in the way, each
--    by name, grouped by kind with the page it's managed on -- the way
--    delete_location() names the stays and movements that use a place.
--    delete_scenario_cascade() is unchanged.
--
-- Both live bodies were checked identical to 20261210090000's before
-- this was written.

drop function create_activity(
  uuid, text, date, activity_part_of_day, time, uuid, uuid, text, info_state, uuid, text, text
);

create function create_activity(
  p_scenario_id uuid,
  p_name text,
  p_activity_date date,
  p_part_of_day activity_part_of_day,
  p_start_time time,
  p_location_id uuid,
  p_budget_line_id uuid,
  p_booking_reference text,
  p_information_state info_state,
  p_source_id uuid,
  p_notes text
)
returns activities
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_row activities;
begin
  if trim(coalesce(p_name, '')) = '' then
    raise exception 'An activity needs a name.';
  end if;

  insert into activities (
    scenario_id, name, activity_date, part_of_day, start_time, location_id,
    budget_line_id, booking_reference, information_state, source_id, notes
  ) values (
    p_scenario_id, trim(p_name), p_activity_date, p_part_of_day, p_start_time, p_location_id,
    p_budget_line_id, p_booking_reference, p_information_state, p_source_id, p_notes
  )
  returning * into v_row;

  return v_row;
end;
$$;

revoke execute on function create_activity(
  uuid, text, date, activity_part_of_day, time, uuid, uuid, text, info_state, uuid, text
) from public, anon;
grant execute on function create_activity(
  uuid, text, date, activity_part_of_day, time, uuid, uuid, text, info_state, uuid, text
) to authenticated;

create or replace function delete_scenario(p_id uuid, p_reason text)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_deleted_id uuid;
  v_in_the_way text;
  v_count int;
begin
  if trim(coalesce(p_reason, '')) = '' then
    raise exception 'A reason is required for this change.';
  end if;

  perform set_config('app.change_reason', p_reason, true);

  -- Everything that points at the scenario through a required pointer,
  -- each by name: one group per kind, saying where it's managed, in the
  -- order each page lists it.
  with in_the_way as (
    select 1 as kind_order, 'budget line' as one, 'budget lines' as many, 'Budget page' as page,
           b.description as sort_key,
           format('"%s"', b.description) as item
    from budget_lines b
    where b.scenario_id = p_id
    union all
    select 2, 'payment', 'payments', 'Payments page',
           coalesce(pa.due_date::text, '9999-12-31') || pa.description,
           format('"%s" (%s)', pa.description, pa.status)
    from payments pa
    where pa.scenario_id = p_id
    union all
    select 3, 'flight option', 'flight options', 'Scenario Overview',
           f.label,
           format('"%s"', f.label)
    from flight_options f
    where f.scenario_id = p_id
    union all
    select 4, 'stay', 'stays', 'Scenario Overview',
           s.start_date::text,
           format(
             'the stay from %s (%s %s) in %s',
             to_char(s.start_date, 'FMDD Mon YYYY'),
             s.nights,
             case when s.nights = 1 then 'night' else 'nights' end,
             l.name
           )
    from stays s
    join locations l on l.id = s.location_id
    where s.scenario_id = p_id
    union all
    select 5, 'movement', 'movements', 'Scenario Overview',
           lpad(m.sequence::text, 5, '0'),
           format('movement %s: %s → %s, %s', m.sequence, lf.name, lt.name, to_char(m.depart_date, 'FMDD Mon YYYY'))
    from movements m
    join locations lf on lf.id = m.from_location_id
    join locations lt on lt.id = m.to_location_id
    where m.scenario_id = p_id
    union all
    -- By day, then part of day, then time, the ones not placed yet last
    -- -- the Activities card's order.
    select 6, 'activity', 'activities', 'Scenario Overview',
           coalesce(a.activity_date::text, '9999-12-31')
             || coalesce(array_position(enum_range(null::activity_part_of_day), a.part_of_day)::text, '9')
             || coalesce(a.start_time::text, '99:99:99')
             || a.name,
           format(
             '"%s" (%s)',
             a.name,
             case
               when a.activity_date is null then 'not placed yet'
               when a.part_of_day is null then to_char(a.activity_date, 'FMDD Mon YYYY')
               else to_char(a.activity_date, 'FMDD Mon YYYY') || ', ' || a.part_of_day::text
             end
           )
    from activities a
    where a.scenario_id = p_id
  ),
  kinds as (
    select kind_order,
           count(*) as n,
           format(
             '%s %s (%s): %s',
             count(*),
             case when count(*) = 1 then min(one) else min(many) end,
             min(page),
             string_agg(item, '; ' order by sort_key, item)
           ) as kind_text
    from in_the_way
    group by kind_order
  )
  select string_agg(kind_text, '. ' order by kind_order), sum(n)
  into v_in_the_way, v_count
  from kinds;

  if v_count > 0 then
    raise exception 'Scenario "%" still has %. Delete % first, or delete the scenario together with everything in it.',
      (select name from scenarios where id = p_id),
      v_in_the_way,
      case when v_count = 1 then 'it' else 'them' end;
  end if;

  delete from scenarios where id = p_id
  returning id into v_deleted_id;

  if v_deleted_id is null then
    raise exception 'Scenario % not found (or not yours)', p_id;
  end if;
end;
$$;
