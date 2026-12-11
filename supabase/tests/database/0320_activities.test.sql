-- Activities (20261210090000_activities.sql; 20261211090000 for creating
-- without a reason and the named scenario refusal): a leaf, with only a
-- scenario and a name required, whose optional fields never make it --
-- or anything it points at -- harder to change or delete.
--
-- Invented trip: a harbour town with a boat tour, a concert and a wish
-- list.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(33);

set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000001', true);

insert into trips (id, owner_id, name, status) values
  ('f5000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'pgTAP activities trip', 'planning');

insert into scenarios (id, owner_id, trip_id, name) values
  ('f5000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001',
   'f5000000-0000-0000-0000-000000000001', 'pgTAP activities scenario'),
  ('f5000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001',
   'f5000000-0000-0000-0000-000000000001', 'pgTAP other scenario');

insert into locations (id, owner_id, name) values
  ('f5000000-0000-0000-0000-000000000010', '10000000-0000-0000-0000-000000000001', 'Harbourtown'),
  ('f5000000-0000-0000-0000-000000000011', '10000000-0000-0000-0000-000000000001', 'Old pier');

insert into budget_lines (
  id, owner_id, trip_id, scenario_id, category, description,
  amount_min, amount_target, amount_conservative, currency, information_state
) values
  ('f5000000-0000-0000-0000-000000000020', '10000000-0000-0000-0000-000000000001',
   'f5000000-0000-0000-0000-000000000001', 'f5000000-0000-0000-0000-000000000002',
   'F', 'pgTAP boat tour', 30, 35, 40, 'EUR', 'estimate'),
  ('f5000000-0000-0000-0000-000000000021', '10000000-0000-0000-0000-000000000001',
   'f5000000-0000-0000-0000-000000000001', 'f5000000-0000-0000-0000-000000000003',
   'F', 'pgTAP other scenario''s tour', 30, 35, 40, 'EUR', 'estimate');

-- ---------------------------------------------------------------------
-- Only the scenario and the name are required.
-- ---------------------------------------------------------------------

select lives_ok(
  $$ select create_activity('f5000000-0000-0000-0000-000000000002', 'pgTAP lighthouse walk',
       null, null, null, null, null, null, 'estimate', null, null) $$,
  'an activity with only a name is created: no date, no time, no place, no line'
);

select results_eq(
  $$ select activity_date, part_of_day::text, start_time, location_id, budget_line_id
     from activities where name = 'pgTAP lighthouse walk' $$,
  $$ values (null::date, null::text, null::time, null::uuid, null::uuid) $$,
  'and it is stored with everything else empty'
);

select throws_like(
  $$ select create_activity('f5000000-0000-0000-0000-000000000002', '   ',
       null, null, null, null, null, null, 'estimate', null, null) $$,
  '%An activity needs a name.%',
  'a blank name is refused'
);

select lives_ok(
  $$ select create_activity('f5000000-0000-0000-0000-000000000003', 'pgTAP quick capture',
       null, null, null, null, null, null, 'estimate', null, null) $$,
  'creating takes no reason, the same as a stay or a movement'
);

select throws_like(
  $$ insert into activities (owner_id, scenario_id, name) values
       ('10000000-0000-0000-0000-000000000001', 'f5000000-0000-0000-0000-000000000002', '') $$,
  '%activities_name_not_blank%',
  'the table refuses a blank name on a direct insert too'
);

-- ---------------------------------------------------------------------
-- Every optional field filled in.
-- ---------------------------------------------------------------------

select lives_ok(
  $$ select create_activity('f5000000-0000-0000-0000-000000000002', 'pgTAP boat tour',
       '2027-09-03', 'morning', '09:30', 'f5000000-0000-0000-0000-000000000011',
       'f5000000-0000-0000-0000-000000000020', 'PGT-BOAT-7', 'estimate', null, 'Bring a jacket') $$,
  'an activity with every field is created'
);

select results_eq(
  $$ select action::text, reason from change_log where table_name = 'activities'
       and new_data ->> 'name' = 'pgTAP boat tour' and action = 'insert' $$,
  $$ values ('insert'::text, null::text) $$,
  'the creation is still logged, with no reason'
);

select lives_ok(
  $$ select create_activity('f5000000-0000-0000-0000-000000000002', 'pgTAP concert',
       '2027-09-03', 'morning', '21:00', null, null, null, 'estimate', null, null) $$,
  'a time that disagrees with the part of day is nobody''s business but mine'
);

select throws_like(
  $$ select create_activity('f5000000-0000-0000-0000-000000000002', 'pgTAP wrong line',
       null, null, null, null, 'f5000000-0000-0000-0000-000000000021', null, 'estimate', null, null) $$,
  '%This activity%its budget line%',
  'a budget line from another scenario is refused: the link would be false'
);

select throws_like(
  $$ select create_activity('f5000000-0000-0000-0000-000000000002', 'pgTAP confirmed, no source',
       null, null, null, null, null, null, 'confirmed', null, null) $$,
  '%activities_confirmed_needs_source%',
  'a confirmed state needs a source, as everywhere'
);

-- ---------------------------------------------------------------------
-- Update and delete, each with a reason.
-- ---------------------------------------------------------------------

select lives_ok(
  $$ select update_activity(
       (select id from activities where name = 'pgTAP lighthouse walk'), 'pgTAP lighthouse walk',
       '2027-09-04', 'afternoon', null, 'f5000000-0000-0000-0000-000000000010', null, null,
       'estimate', null, null, 'pgTAP: placed it') $$,
  'update_activity places a wish-list item on a day'
);

select results_eq(
  $$ select activity_date, part_of_day::text, location_id from activities where name = 'pgTAP lighthouse walk' $$,
  $$ values ('2027-09-04'::date, 'afternoon'::text, 'f5000000-0000-0000-0000-000000000010'::uuid) $$,
  'the activity was actually updated'
);

select lives_ok(
  $$ select update_activity(
       (select id from activities where name = 'pgTAP lighthouse walk'), 'pgTAP lighthouse walk',
       null, null, null, null, null, null, 'estimate', null, null, 'pgTAP: unplaced again') $$,
  'and back to the wish list: clearing every optional field is as easy as filling it'
);

select throws_like(
  $$ select update_activity(
       (select id from activities where name = 'pgTAP lighthouse walk'), 'pgTAP lighthouse walk',
       null, null, null, null, null, null, 'estimate', null, null, '') $$,
  '%reason is required%',
  'update_activity rejects a blank reason'
);

select throws_like(
  $$ select delete_activity((select id from activities where name = 'pgTAP concert'), '') $$,
  '%reason is required%',
  'delete_activity rejects a blank reason'
);

select lives_ok(
  $$ select delete_activity((select id from activities where name = 'pgTAP concert'), 'pgTAP: sold out') $$,
  'delete_activity deletes with a reason'
);

select is(
  (select count(*)::int from activities where name = 'pgTAP concert'),
  0,
  'the activity is gone'
);

-- ---------------------------------------------------------------------
-- Its optional pointers never hold up their parents.
-- ---------------------------------------------------------------------

select lives_ok(
  $$ select delete_budget_line('f5000000-0000-0000-0000-000000000020', null, 'pgTAP: tour is free now') $$,
  'deleting the budget line an activity points at succeeds'
);

select results_eq(
  $$ select budget_line_id, activity_date, location_id, booking_reference from activities where name = 'pgTAP boat tour' $$,
  $$ values (null::uuid, '2027-09-03'::date, 'f5000000-0000-0000-0000-000000000011'::uuid, 'PGT-BOAT-7'::text) $$,
  'the activity keeps its date, place and booking reference and loses the cost link'
);

select is(
  (select count(*)::int from change_log where table_name = 'activities' and action = 'update'
     and reason = 'pgTAP: tour is free now (link removed: budget line "pgTAP boat tour" was deleted)'),
  1,
  'the unlink is logged with its own reason'
);

select lives_ok(
  $$ select delete_location('f5000000-0000-0000-0000-000000000011', 'pgTAP: pier closed') $$,
  'deleting a location only an activity uses succeeds'
);

select results_eq(
  $$ select location_id, activity_date from activities where name = 'pgTAP boat tour' $$,
  $$ values (null::uuid, '2027-09-03'::date) $$,
  'the activity keeps its date and loses the place'
);

select is(
  (select count(*)::int from change_log where table_name = 'activities' and action = 'update'
     and reason = 'pgTAP: pier closed (link removed: location "Old pier" was deleted)'),
  1,
  'that unlink is logged with its own reason'
);

-- ---------------------------------------------------------------------
-- It belongs to its scenario.
-- ---------------------------------------------------------------------

select throws_ok(
  $$ select delete_scenario('f5000000-0000-0000-0000-000000000002', 'pgTAP: plain delete') $$,
  'Scenario "pgTAP activities scenario" still has 2 activities. Activities (Scenario Overview): "pgTAP boat tour" (3 Sep 2027, morning); "pgTAP lighthouse walk" (not placed yet). Delete them first, or delete the scenario together with everything in it ("Delete everything in this scenario").',
  'the plain scenario delete refuses over activities, naming each one with its day'
);

select lives_ok(
  $$ select delete_scenario_cascade('f5000000-0000-0000-0000-000000000002', 'pgTAP: dropping the plan') $$,
  'the cascade takes them'
);

select is(
  (select count(*)::int from activities where scenario_id = 'f5000000-0000-0000-0000-000000000002'),
  0,
  'its activities are gone'
);

select is(
  (select count(*)::int from change_log where table_name = 'activities' and action = 'delete'
     and reason = 'pgTAP: dropping the plan'),
  2,
  'each is logged under the scenario''s reason'
);

-- ---------------------------------------------------------------------
-- A leaf: nothing points at it.
-- ---------------------------------------------------------------------

select is_empty(
  $$ select conrelid::regclass::text || '.' || conname from pg_constraint
     where contype = 'f' and confrelid = 'activities'::regclass $$,
  'no foreign key anywhere references activities'
);

select results_eq(
  $$ select conname::text collate "default", confdeltype::text from pg_constraint
     where conrelid = 'activities'::regclass and contype = 'f'
       and conname in ('activities_location_id_fkey', 'activities_budget_line_id_fkey', 'activities_scenario_id_fkey')
     order by 1 $$,
  $$ values
       ('activities_budget_line_id_fkey'::text, 'n'::text),
       ('activities_location_id_fkey', 'n'),
       ('activities_scenario_id_fkey', 'c') $$,
  'its optional pointers unlink; the required one goes with its scenario'
);

-- ---------------------------------------------------------------------
-- Only mine.
-- ---------------------------------------------------------------------

select lives_ok(
  $$ select create_activity('f5000000-0000-0000-0000-000000000003', 'pgTAP market',
       null, 'morning', null, null, null, null, 'estimate', null, null) $$,
  'one more, in the surviving scenario'
);

select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000002', true);
select is_empty(
  $$ select id from activities where name = 'pgTAP market' $$,
  'another user cannot see my activities'
);
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000001', true);

select ok(
  has_function_privilege('authenticated', 'create_activity(uuid, text, date, activity_part_of_day, time, uuid, uuid, text, info_state, uuid, text)', 'EXECUTE')
  and has_function_privilege('authenticated', 'update_activity(uuid, text, date, activity_part_of_day, time, uuid, uuid, text, info_state, uuid, text, text)', 'EXECUTE')
  and has_function_privilege('authenticated', 'delete_activity(uuid, text)', 'EXECUTE'),
  'authenticated can execute create, update and delete'
);
select ok(
  not has_function_privilege('anon', 'create_activity(uuid, text, date, activity_part_of_day, time, uuid, uuid, text, info_state, uuid, text)', 'EXECUTE')
  and not has_function_privilege('anon', 'update_activity(uuid, text, date, activity_part_of_day, time, uuid, uuid, text, info_state, uuid, text, text)', 'EXECUTE')
  and not has_function_privilege('anon', 'delete_activity(uuid, text)', 'EXECUTE'),
  'anon can execute none of them'
);

select * from finish();
rollback;
