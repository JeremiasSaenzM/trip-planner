-- The contingency reserve is computed, never stored
-- (20261215090000_budget_lines_contingency_is_computed.sql): a category
-- J budget line is refused on insert and on update, every other
-- category is not.
--
-- Invented trip: a hill village with a single scenario.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(4);

set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000001', true);

insert into trips (id, owner_id, name, status) values
  ('f6000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'pgTAP contingency trip', 'planning');

insert into scenarios (id, owner_id, trip_id, name) values
  ('f6000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001',
   'f6000000-0000-0000-0000-000000000001', 'pgTAP contingency scenario');

select throws_like(
  $$ insert into budget_lines (
       owner_id, trip_id, scenario_id, category, description,
       amount_min, amount_target, amount_conservative, currency, information_state
     ) values (
       '10000000-0000-0000-0000-000000000001', 'f6000000-0000-0000-0000-000000000001',
       'f6000000-0000-0000-0000-000000000002', 'J', 'pgTAP typed reserve', 40, 50, 70, 'USD', 'estimate'
     ) $$,
  '%budget_lines_contingency_is_computed%',
  'a J line is refused: the contingency reserve is computed, never stored'
);

select throws_like(
  $$ insert into budget_lines (
       owner_id, trip_id, scenario_id, category, description,
       amount_min, amount_target, amount_conservative, currency, information_state
     ) values (
       '10000000-0000-0000-0000-000000000001', 'f6000000-0000-0000-0000-000000000001',
       null, 'J', 'pgTAP shared typed reserve', 40, 50, 70, 'USD', 'estimate'
     ) $$,
  '%budget_lines_contingency_is_computed%',
  'a trip-wide J line is refused too'
);

select lives_ok(
  $$ insert into budget_lines (
       id, owner_id, trip_id, scenario_id, category, description,
       amount_min, amount_target, amount_conservative, currency, information_state
     ) values (
       'f6000000-0000-0000-0000-000000000010', '10000000-0000-0000-0000-000000000001',
       'f6000000-0000-0000-0000-000000000001', 'f6000000-0000-0000-0000-000000000002',
       'I', 'pgTAP pre-trip documents', 40, 50, 70, 'USD', 'estimate'
     ) $$,
  'every other category is stored as before'
);

select throws_like(
  $$ select update_budget_line('f6000000-0000-0000-0000-000000000010', 'J', 'pgTAP pre-trip documents',
       40, 50, 70, 'USD', 'estimate', null, null, null, null, null, 'pgTAP: turn it into the reserve') $$,
  '%budget_lines_contingency_is_computed%',
  'an existing line can''t be moved into J either'
);

select * from finish();
rollback;
