-- "Paid during the trip" as a payment timing
-- (20261207110000_payment_timing_paid_during_trip.sql).
--
-- Invented trip: cash for metro fares, spent on the trip.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(4);

set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000001', true);

select is(
  (select array_agg(e.enumlabel::text order by e.enumsortorder)
     from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = 'payment_timing'),
  array['paid_now', 'due_on_date', 'pay_before_arrival', 'pay_at_property', 'paid_during_trip', 'unknown', 'optional'],
  'paid_during_trip sits after pay_at_property'
);

insert into trips (id, owner_id, name, status) values
  ('f2900000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'pgTAP cash trip', 'planning');

insert into scenarios (id, owner_id, trip_id, name) values (
  'f2900000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001',
  'f2900000-0000-0000-0000-000000000001', 'pgTAP cash scenario'
);

insert into budget_lines (
  id, owner_id, trip_id, scenario_id, category, description,
  amount_min, amount_target, amount_conservative, currency, information_state
) values (
  'f2900000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001',
  'f2900000-0000-0000-0000-000000000001', 'f2900000-0000-0000-0000-000000000002',
  'D', 'pgTAP metro fares', 20, 30, 40, 'EUR', 'estimate'
);

select lives_ok(
  $$ select set_config('pgtap.metro', (create_payment(
       'f2900000-0000-0000-0000-000000000001', 'f2900000-0000-0000-0000-000000000002',
       'f2900000-0000-0000-0000-000000000003', null,
       'pgTAP metro fares, cash', 'EUR', null, 1, 'non_refundable', null, 'paid_during_trip', null
     )).id::text, true) $$,
  'a payment paid during the trip is created, with no due date'
);

select results_eq(
  $$ select timing_type::text, due_date from payments where id = current_setting('pgtap.metro')::uuid $$,
  $$ values ('paid_during_trip'::text, null::date) $$,
  'it keeps its timing and carries no due date'
);

select lives_ok(
  $$ select update_payment_details(
       current_setting('pgtap.metro')::uuid, 'pgTAP metro fares, cash', null, 1, 'EUR', null, null,
       'estimate', null, 'unknown', 'estimate', null, 'non_refundable', 'pgTAP: back to unknown'
     ) $$,
  'its timing can be changed like any other'
);

select * from finish();
rollback;
