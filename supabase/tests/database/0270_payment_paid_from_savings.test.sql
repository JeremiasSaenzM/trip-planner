-- Money set aside counts down only by what the traveller said came out of
-- it (20261207090000_payment_paid_from_savings.sql).
--
-- Invented trip: a 120 EUR walking tour, paid in instalments.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(13);

set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000001', true);

insert into trips (id, owner_id, name, status) values
  ('f2700000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'pgTAP savings trip', 'planning');

insert into scenarios (id, owner_id, trip_id, name) values (
  'f2700000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001',
  'f2700000-0000-0000-0000-000000000001', 'pgTAP savings scenario'
);

insert into budget_lines (
  id, owner_id, trip_id, scenario_id, category, description,
  amount_min, amount_target, amount_conservative, currency, information_state
) values (
  'f2700000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001',
  'f2700000-0000-0000-0000-000000000001', 'f2700000-0000-0000-0000-000000000002',
  'F', 'pgTAP walking tour', 100, 120, 140, 'EUR', 'estimate'
);

select set_config('pgtap.tour', (create_payment(
  'f2700000-0000-0000-0000-000000000001', 'f2700000-0000-0000-0000-000000000002',
  'f2700000-0000-0000-0000-000000000003', null,
  'pgTAP walking tour payment', 'EUR', null, 1, 'unknown', null, 'due_on_date', '2027-04-01'
)).id::text, true);

select is(
  (select paid_from_savings from payments where id = current_setting('pgtap.tour')::uuid),
  0::numeric,
  'a new payment has nothing paid from savings'
);

-- No savings recorded: there's no pot it could have come from.
select throws_like(
  $$ select record_payment(current_setting('pgtap.tour')::uuid, 30, '2026-11-01', false, false, true, 'pgTAP: from savings?') $$,
  '%No money set aside is recorded for this trip%',
  'from savings is refused while the trip has no savings recorded'
);

select throws_like(
  $$ select record_payment(current_setting('pgtap.tour')::uuid, 30, '2026-11-01', false, false, null, 'pgTAP: unsaid') $$,
  '%Say whether this came out of money set aside%',
  'where the money came from must be said'
);

select lives_ok(
  $$ select record_payment(current_setting('pgtap.tour')::uuid, 30, '2026-11-01', false, false, false, 'pgTAP: out of pocket') $$,
  'paid from elsewhere, with no savings recorded'
);

select results_eq(
  $$ select paid_amount, paid_from_savings from payments where id = current_setting('pgtap.tour')::uuid $$,
  $$ values (30::numeric, 0::numeric) $$,
  'paid from elsewhere: paid, but nothing from savings'
);

-- Savings recorded: now the pot exists, per recording.
insert into savings_entries (owner_id, trip_id, amount, currency, recorded_on) values
  ('10000000-0000-0000-0000-000000000001', 'f2700000-0000-0000-0000-000000000001', 200, 'USD', '2026-11-15');

select lives_ok(
  $$ select record_payment(current_setting('pgtap.tour')::uuid, 50, '2026-11-20', false, false, true, 'pgTAP: from the pot') $$,
  'a part-payment from savings'
);

select lives_ok(
  $$ select record_payment(current_setting('pgtap.tour')::uuid, 40, '2026-11-25', true, false, false, 'pgTAP: the rest, from elsewhere') $$,
  'the settling payment, from elsewhere'
);

select results_eq(
  $$ select paid_amount, paid_from_savings, status::text from payments where id = current_setting('pgtap.tour')::uuid $$,
  $$ values (120::numeric, 50::numeric, 'paid'::text) $$,
  'each instalment says where its own money came from: 50 of the 120 from savings'
);

select results_eq(
  $$ select (new_data ->> 'paid_from_savings')::numeric - (old_data ->> 'paid_from_savings')::numeric
     from change_log
     where table_name = 'payments' and action = 'update'
       and row_id = current_setting('pgtap.tour')::uuid
       and (new_data ->> 'paid_amount') is distinct from (old_data ->> 'paid_amount')
     order by (new_data ->> 'paid_amount')::numeric $$,
  $$ values (0::numeric), (50::numeric), (0::numeric) $$,
  'change_log holds where each instalment''s money came from'
);

-- Never more than was paid, never negative.
select throws_like(
  $$ update payments set paid_from_savings = 121 where id = current_setting('pgtap.tour')::uuid $$,
  '%payments_paid_from_savings_within_paid%',
  'more from savings than was paid is refused'
);

select throws_like(
  $$ update payments set paid_from_savings = -1 where id = current_setting('pgtap.tour')::uuid $$,
  '%payments_paid_from_savings_within_paid%',
  'a negative amount from savings is refused'
);

-- Grants.
select ok(has_function_privilege('authenticated', 'record_payment(uuid, numeric, date, boolean, boolean, boolean, text)', 'EXECUTE'),
  'authenticated can execute record_payment');
select ok(not has_function_privilege('anon', 'record_payment(uuid, numeric, date, boolean, boolean, boolean, text)', 'EXECUTE'),
  'anon cannot execute record_payment');

select * from finish();
rollback;
