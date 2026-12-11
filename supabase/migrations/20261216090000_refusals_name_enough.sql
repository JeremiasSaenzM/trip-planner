-- A refusal exists to get me to the thing in the way, so it names
-- enough to find it and stops. 20261211090000 made delete_scenario()
-- name everything in the way -- on a real scenario that was 29, 47 or
-- 11 items, about 2,000 characters: a wall, not directions. Completeness
-- in a refusal is not a virtue past the point where I can act on it.
--
-- in_the_way_summary() is the one place that shapes it: the count of
-- each kind, then each kind's page and its first two by name, with
-- "and N more" after. delete_scenario() and delete_location() both
-- build their list of what's in the way and hand it here.
--
-- Both live bodies were checked identical to the repo's
-- (20261211090000 and 20261210090000) before this was written.

-- p_items: a jsonb array of objects, one per row in the way --
--   kind_order  int   groups and orders the kinds
--   one, many   text  the kind's name, singular and plural ("stay", "stays")
--   page        text  where that kind is managed ("Scenario Overview")
--   sort_key    text  order within the kind; the first two are named
--   item        text  how that row is named
create function in_the_way_summary(
  p_items jsonb,
  out counts text,
  out details text,
  out total int
)
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  with items as (
    select (e ->> 'kind_order')::int as kind_order,
           e ->> 'one' as one,
           e ->> 'many' as many,
           e ->> 'page' as page,
           coalesce(e ->> 'sort_key', '') as sort_key,
           e ->> 'item' as item
    from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) e
  ),
  ranked as (
    select *,
           row_number() over (partition by kind_order order by sort_key, item) as rn,
           count(*) over (partition by kind_order) as n
    from items
  ),
  labelled as (
    select kind_order,
           n,
           case when n = 1 then min(one) else min(many) end as label,
           min(page) as page,
           string_agg(item, '; ' order by rn) filter (where rn <= 2) as named
    from ranked
    group by kind_order, n
  ),
  kinds as (
    select kind_order,
           n,
           format('%s %s', n, label) as count_text,
           format(
             '%s (%s)%s: %s%s',
             upper(left(label, 1)) || substr(label, 2),
             page,
             case when n > 2 then ' include' else '' end,
             named,
             case when n > 2 then format(' and %s more', n - 2) else '' end
           ) as detail_text
    from labelled
  ),
  together as (
    select array_agg(count_text order by kind_order) as c,
           string_agg(detail_text, '. ' order by kind_order) as d,
           coalesce(sum(n), 0)::int as t
    from kinds
  )
  select case
           when cardinality(c) is null then null
           when cardinality(c) = 1 then c[1]
           else array_to_string(c[1:cardinality(c) - 1], ', ') || ' and ' || c[cardinality(c)]
         end,
         d,
         t
  from together;
$$;

revoke execute on function in_the_way_summary(jsonb) from public, anon;
grant execute on function in_the_way_summary(jsonb) to authenticated;

create or replace function delete_scenario(p_id uuid, p_reason text)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_deleted_id uuid;
  v_summary record;
begin
  if trim(coalesce(p_reason, '')) = '' then
    raise exception 'A reason is required for this change.';
  end if;

  perform set_config('app.change_reason', p_reason, true);

  -- Everything that points at the scenario through a required pointer,
  -- grouped by kind, each kind in the order its page lists it.
  select * into v_summary
  from in_the_way_summary((
    select jsonb_agg(to_jsonb(in_the_way))
    from (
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
      -- By day, then part of day, then time, the ones not placed yet
      -- last -- the Activities card's order.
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
    ) in_the_way
  ));

  if v_summary.total > 0 then
    raise exception 'Scenario "%" still has %. %. Delete % first, or delete the scenario together with everything in it ("Delete everything in this scenario").',
      (select name from scenarios where id = p_id),
      v_summary.counts,
      v_summary.details,
      case when v_summary.total = 1 then 'it' else 'them' end;
  end if;

  delete from scenarios where id = p_id
  returning id into v_deleted_id;

  if v_deleted_id is null then
    raise exception 'Scenario % not found (or not yours)', p_id;
  end if;
end;
$$;

create or replace function delete_location(p_id uuid, p_reason text)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_name text;
  v_summary record;
  v_deleted_id uuid;
begin
  if trim(coalesce(p_reason, '')) = '' then
    raise exception 'A reason is required for this change.';
  end if;

  select name into v_name from locations where id = p_id;
  if v_name is null then
    raise exception 'Location % not found (or not yours)', p_id;
  end if;

  -- Stays and movements need a place (required pointers), so they
  -- refuse; activities don't, so they unlink below.
  select * into v_summary
  from in_the_way_summary((
    select jsonb_agg(to_jsonb(in_the_way))
    from (
      select 1 as kind_order, 'stay' as one, 'stays' as many, 'Scenario Overview' as page,
             s.start_date::text as sort_key,
             format(
               'the stay from %s (%s %s) in %s — %s',
               to_char(s.start_date, 'FMDD Mon YYYY'),
               s.nights,
               case when s.nights = 1 then 'night' else 'nights' end,
               t.name,
               sc.name
             ) as item
      from stays s
      join scenarios sc on sc.id = s.scenario_id
      join trips t on t.id = sc.trip_id
      where s.location_id = p_id
      union all
      select 2, 'movement', 'movements', 'Scenario Overview',
             m.depart_date::text || lpad(m.sequence::text, 5, '0'),
             format(
               'movement %s: %s → %s, %s in %s — %s',
               m.sequence,
               coalesce(lf.name, m.from_location),
               coalesce(lt.name, m.to_location),
               to_char(m.depart_date, 'FMDD Mon YYYY'),
               t.name,
               sc.name
             )
      from movements m
      join scenarios sc on sc.id = m.scenario_id
      join trips t on t.id = sc.trip_id
      left join locations lf on lf.id = m.from_location_id
      left join locations lt on lt.id = m.to_location_id
      where m.from_location_id = p_id or m.to_location_id = p_id
    ) in_the_way
  ));

  if v_summary.total > 0 then
    raise exception '"%" is still used by %. %. Point % at another place, or remove %, first -- a stay or movement can''t exist without one.',
      v_name,
      v_summary.counts,
      v_summary.details,
      case when v_summary.total = 1 then 'it' else 'them' end,
      case when v_summary.total = 1 then 'it' else 'them' end;
  end if;

  perform set_config(
    'app.change_reason',
    format('%s (link removed: location "%s" was deleted)', p_reason, v_name),
    true
  );
  update activities set location_id = null where location_id = p_id;

  perform set_config('app.change_reason', p_reason, true);

  delete from locations where id = p_id
  returning id into v_deleted_id;

  if v_deleted_id is null then
    raise exception 'Location % not found (or not yours)', p_id;
  end if;
end;
$$;
