-- Activities: what I do on the trip, and when -- the third member of the
-- stays/movements family. Stays say where I sleep, movements how I get
-- between places, budget lines what things cost; nothing held what I do
-- on a given day.
--
-- An activity is a LEAF. Nothing in the schema points at one (0320's
-- test fails CI the day something does), so deleting one is always a
-- single action that touches nothing else.
--
-- Only the scenario and the name are required. Everything else is
-- optional, and optional data never gains power:
--   * activity_date     -- empty means "not placed yet", not a problem.
--   * part_of_day       -- morning / afternoon / evening.
--   * start_time        -- for the few things that have one. Nothing
--                          compares it with part_of_day or the date.
--   * location_id       -- ON DELETE SET NULL; delete_location() clears
--                          it first, logged.
--   * budget_line_id    -- ON DELETE SET NULL; before_budget_line_delete()
--                          clears it first, logged.
--   * booking_reference, notes, source_id.
-- The only refusals: a blank name, a change with no reason, a budget
-- line from another scenario (the link would be false), and a confirmed
-- state with no source (the rule everywhere). Every other check is a
-- warning on Scenario Overview.
--
-- Belongs to a scenario, like stays and movements: the day plan and its
-- checks read one scenario's stays and travel window.

create type activity_part_of_day as enum ('morning', 'afternoon', 'evening');

create table activities (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id),
  scenario_id uuid not null references scenarios (id) on delete cascade,
  name text not null,
  activity_date date,
  part_of_day activity_part_of_day,
  start_time time,
  location_id uuid references locations (id) on delete set null,
  budget_line_id uuid references budget_lines (id) on delete set null,
  booking_reference text,
  information_state info_state not null default 'estimate',
  source_id uuid references sources (id),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint activities_name_not_blank check (trim(name) <> ''),
  constraint activities_confirmed_needs_source check (information_state <> 'confirmed' or source_id is not null)
);

create index activities_scenario_id_idx on activities (scenario_id);

create trigger trg_activities_set_updated_at
before update on activities
for each row execute function trigger_set_updated_at();

alter table activities enable row level security;

create policy "owner_all" on activities
  for all
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

revoke all on table activities from anon, authenticated, service_role;
grant select, insert, update, delete on table activities to authenticated, service_role;

create trigger trg_activities_audit after insert or update or delete on activities
  for each row execute function change_log_capture();

-- The same cross-scenario check stays and movements have. Fires only when
-- the link or the scenario itself changes, so editing an activity's name
-- or date is never held up by its budget line.
create function trg_activities_validate_scenario_fn()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_budget_line_scenario_id uuid;
begin
  if new.budget_line_id is not null then
    select scenario_id into v_budget_line_scenario_id from budget_lines where id = new.budget_line_id;
    perform assert_same_scenario(new.scenario_id, v_budget_line_scenario_id, 'This activity', 'its budget line');
  end if;
  return new;
end;
$$;

revoke execute on function trg_activities_validate_scenario_fn() from public, anon;

create trigger trg_activities_validate_scenario
before insert or update of budget_line_id, scenario_id on activities
for each row execute function trg_activities_validate_scenario_fn();

-- ---------------------------------------------------------------------
-- Writes: create, update and delete, each with a reason.
-- ---------------------------------------------------------------------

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
  p_notes text,
  p_reason text
)
returns activities
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_row activities;
begin
  if trim(coalesce(p_reason, '')) = '' then
    raise exception 'A reason is required for this change.';
  end if;
  if trim(coalesce(p_name, '')) = '' then
    raise exception 'An activity needs a name.';
  end if;

  perform set_config('app.change_reason', p_reason, true);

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
  uuid, text, date, activity_part_of_day, time, uuid, uuid, text, info_state, uuid, text, text
) from public, anon;
grant execute on function create_activity(
  uuid, text, date, activity_part_of_day, time, uuid, uuid, text, info_state, uuid, text, text
) to authenticated;

create function update_activity(
  p_id uuid,
  p_name text,
  p_activity_date date,
  p_part_of_day activity_part_of_day,
  p_start_time time,
  p_location_id uuid,
  p_budget_line_id uuid,
  p_booking_reference text,
  p_information_state info_state,
  p_source_id uuid,
  p_notes text,
  p_reason text
)
returns activities
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_row activities;
begin
  if trim(coalesce(p_reason, '')) = '' then
    raise exception 'A reason is required for this change.';
  end if;
  if trim(coalesce(p_name, '')) = '' then
    raise exception 'An activity needs a name.';
  end if;

  perform set_config('app.change_reason', p_reason, true);

  update activities
  set name = trim(p_name),
      activity_date = p_activity_date,
      part_of_day = p_part_of_day,
      start_time = p_start_time,
      location_id = p_location_id,
      budget_line_id = p_budget_line_id,
      booking_reference = p_booking_reference,
      information_state = p_information_state,
      source_id = p_source_id,
      notes = p_notes
  where id = p_id
  returning * into v_row;

  if v_row.id is null then
    raise exception 'Activity % not found (or not yours)', p_id;
  end if;

  return v_row;
end;
$$;

revoke execute on function update_activity(
  uuid, text, date, activity_part_of_day, time, uuid, uuid, text, info_state, uuid, text, text
) from public, anon;
grant execute on function update_activity(
  uuid, text, date, activity_part_of_day, time, uuid, uuid, text, info_state, uuid, text, text
) to authenticated;

create function delete_activity(p_id uuid, p_reason text)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_deleted_id uuid;
begin
  if trim(coalesce(p_reason, '')) = '' then
    raise exception 'A reason is required for this change.';
  end if;

  perform set_config('app.change_reason', p_reason, true);

  delete from activities where id = p_id
  returning id into v_deleted_id;

  if v_deleted_id is null then
    raise exception 'Activity % not found (or not yours)', p_id;
  end if;
end;
$$;

revoke execute on function delete_activity(uuid, text) from public, anon;
grant execute on function delete_activity(uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- before_budget_line_delete(): activities unlink too. Same signature.
-- ---------------------------------------------------------------------

create or replace function before_budget_line_delete(p_line_id uuid, p_reason text)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_description text;
  v_previous_reason text := current_setting('app.change_reason', true);
begin
  select description into v_description from budget_lines where id = p_line_id;
  if v_description is null then
    return;
  end if;

  perform set_config(
    'app.change_reason',
    format('%s (link removed: budget line "%s" was deleted)', p_reason, v_description),
    true
  );

  update stays set budget_line_id = null where budget_line_id = p_line_id;
  update movements set budget_line_id = null where budget_line_id = p_line_id;
  update activities set budget_line_id = null where budget_line_id = p_line_id;
  update open_items set related_budget_line_id = null where related_budget_line_id = p_line_id;

  perform set_config('app.change_reason', coalesce(v_previous_reason, ''), true);
end;
$$;

-- ---------------------------------------------------------------------
-- delete_location(): stays and movements still refuse (their location
-- is required); activities unlink (theirs is optional). Same signature.
-- ---------------------------------------------------------------------

create or replace function delete_location(p_id uuid, p_reason text)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_name text;
  v_in_the_way text;
  v_deleted_id uuid;
begin
  if trim(coalesce(p_reason, '')) = '' then
    raise exception 'A reason is required for this change.';
  end if;

  select name into v_name from locations where id = p_id;
  if v_name is null then
    raise exception 'Location % not found (or not yours)', p_id;
  end if;

  select string_agg(item, '; ' order by kind_order, sort_key)
  into v_in_the_way
  from (
    select 1 as kind_order,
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
    select 2,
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
  ) in_the_way;

  if v_in_the_way is not null then
    raise exception '"%" is still used by %. Point those at another place, or remove them, first -- a stay or movement can''t exist without one.',
      v_name, v_in_the_way;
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

-- ---------------------------------------------------------------------
-- delete_scenario(): activities belong to the scenario (a required
-- pointer), so the plain delete refuses over them as it does over stays
-- and movements; delete_scenario_cascade() takes them. Same signatures.
-- ---------------------------------------------------------------------

create or replace function delete_scenario(p_id uuid, p_reason text)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_deleted_id uuid;
begin
  if trim(coalesce(p_reason, '')) = '' then
    raise exception 'A reason is required for this change.';
  end if;

  perform set_config('app.change_reason', p_reason, true);

  if exists (select 1 from budget_lines where scenario_id = p_id) then
    raise exception 'Scenario % still has budget lines -- delete them first.', p_id;
  end if;

  if exists (select 1 from payments where scenario_id = p_id) then
    raise exception 'Scenario % still has payments -- delete them first.', p_id;
  end if;

  if exists (select 1 from flight_options where scenario_id = p_id) then
    raise exception 'Scenario % still has flight options -- delete them first.', p_id;
  end if;

  if exists (select 1 from stays where scenario_id = p_id) then
    raise exception 'Scenario % still has stays -- delete them first.', p_id;
  end if;

  if exists (select 1 from movements where scenario_id = p_id) then
    raise exception 'Scenario % still has movements -- delete them first.', p_id;
  end if;

  if exists (select 1 from activities where scenario_id = p_id) then
    raise exception 'Scenario % still has activities -- delete them first.', p_id;
  end if;

  delete from scenarios where id = p_id
  returning id into v_deleted_id;

  if v_deleted_id is null then
    raise exception 'Scenario % not found (or not yours)', p_id;
  end if;
end;
$$;

create or replace function delete_scenario_cascade(p_id uuid, p_reason text)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_scenario scenarios;
  v_row_id uuid;
begin
  if trim(coalesce(p_reason, '')) = '' then
    raise exception 'A reason is required for this change.';
  end if;

  select * into v_scenario from scenarios where id = p_id;
  if v_scenario.id is null then
    raise exception 'Scenario % not found (or not yours)', p_id;
  end if;

  perform set_config('app.change_reason', p_reason, true);

  -- The scenario's own stays, movements and activities go with it (they
  -- belong to it), before its budget lines so they're deleted, not just
  -- unlinked.
  delete from stays where scenario_id = p_id;
  delete from movements where scenario_id = p_id;
  delete from activities where scenario_id = p_id;

  -- Every payment this deletes: the scenario's own (including one on a
  -- *shared* line -- scenario_id null on the line, this scenario_id on
  -- the payment), and every payment on one of this scenario's own lines,
  -- whatever its own scenario_id.
  for v_row_id in
    select id from payments
    where scenario_id = p_id
       or budget_line_id in (select id from budget_lines where scenario_id = p_id)
  loop
    perform before_payment_delete(v_row_id, p_reason);
  end loop;
  delete from payments where scenario_id = p_id;
  delete from payments
  where budget_line_id in (select id from budget_lines where scenario_id = p_id);

  -- Cascades flight_segments.
  delete from flight_options where scenario_id = p_id;

  -- Open items are trip-level and survive the scenario: their pointers
  -- at its lines are cleared, each logged.
  for v_row_id in select id from budget_lines where scenario_id = p_id loop
    perform before_budget_line_delete(v_row_id, p_reason);
  end loop;
  delete from budget_lines where scenario_id = p_id;

  delete from scenarios where id = p_id;
end;
$$;
