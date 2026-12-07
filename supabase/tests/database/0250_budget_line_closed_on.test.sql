-- Closing a budget line (20261203100000_budget_line_closed_on.sql): its
-- own date, never its information state; only ever explicit; and a
-- closed line takes no new money.
--
-- Invented trip: a museum pass line planned at 25,000 / 28,750 / 35,000
-- CRC, confirmed with a source, paid in full at 25,000.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(25);

set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000001', true);

insert into trips (id, owner_id, name, status) values
  ('f2500000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'pgTAP closing trip', 'planning');

insert into scenarios (id, owner_id, trip_id, name) values (
  'f2500000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001',
  'f2500000-0000-0000-0000-000000000001', 'pgTAP closing scenario'
);

insert into sources (id, owner_id, provider, tier, observed_on) values (
  'f2500000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001',
  'pgTAP invented museum', 1, '2026-10-01'
);

-- Line 4: confirmed with a source, one payment covering all of it.
-- Line 5: two payments, for the "last unsettled payment" rule.
insert into budget_lines (
  id, owner_id, trip_id, scenario_id, category, description,
  amount_min, amount_target, amount_conservative, currency, information_state, source_id
) values
  ('f2500000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001',
   'f2500000-0000-0000-0000-000000000001', 'f2500000-0000-0000-0000-000000000002',
   'F', 'pgTAP museum pass', 25000, 28750, 35000, 'CRC', 'confirmed', 'f2500000-0000-0000-0000-000000000003'),
  ('f2500000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000001',
   'f2500000-0000-0000-0000-000000000001', 'f2500000-0000-0000-0000-000000000002',
   'C', 'pgTAP guesthouse', 400, 500, 600, 'USD', 'estimate', null);

select set_config('pgtap.pass', (create_payment(
  'f2500000-0000-0000-0000-000000000001', 'f2500000-0000-0000-0000-000000000002',
  'f2500000-0000-0000-0000-000000000004', null,
  'pgTAP museum pass payment', 'CRC', null, 1, 'unknown', null, 'due_on_date', '2027-01-31'
)).id::text, true);

select set_config('pgtap.room_deposit', (create_payment(
  'f2500000-0000-0000-0000-000000000001', 'f2500000-0000-0000-0000-000000000002',
  'f2500000-0000-0000-0000-000000000005', null,
  'pgTAP guesthouse deposit', 'USD', null, 0.3, 'unknown', null, 'due_on_date', '2027-01-15'
)).id::text, true);

select set_config('pgtap.room_balance', (create_payment(
  'f2500000-0000-0000-0000-000000000001', 'f2500000-0000-0000-0000-000000000002',
  'f2500000-0000-0000-0000-000000000005', null,
  'pgTAP guesthouse balance', 'USD', null, 0.7, 'unknown', null, 'pay_at_property', '2027-02-12'
)).id::text, true);

-- Closing needs the settle, and only the line's last unsettled payment
-- can finish it.
select throws_like(
  $$ select record_payment(current_setting('pgtap.pass')::uuid, 25000, '2026-11-30', false, true, false, 'pgTAP: deposit') $$,
  '%Only a payment that settles%',
  'finishing the line without settling the payment is refused'
);

select throws_like(
  $$ select record_payment(current_setting('pgtap.room_deposit')::uuid, 150, '2026-11-30', true, true, false, 'pgTAP: deposit') $$,
  '%Other payments on this budget line%',
  'a payment that isn''t the line''s last unsettled one can''t finish it'
);

-- Settling without the tick leaves the line open: done is never inferred.
select lives_ok(
  $$ select record_payment(current_setting('pgtap.room_deposit')::uuid, 150, '2026-11-30', true, false, false, 'pgTAP: deposit paid') $$,
  'settling a payment without finishing its line'
);

select is(
  (select closed_on from budget_lines where id = 'f2500000-0000-0000-0000-000000000005'),
  null::date,
  'settling a payment doesn''t close its line'
);

-- Settled at its real price, and finished.
select lives_ok(
  $$ select record_payment(current_setting('pgtap.pass')::uuid, 25000, '2026-11-30', true, true, false, 'pgTAP: paid in full, line done') $$,
  'settling the line''s last payment and finishing the line'
);

select results_eq(
  $$ select closed_on, information_state::text, source_id from budget_lines where id = 'f2500000-0000-0000-0000-000000000004' $$,
  $$ values ('2026-11-30'::date, 'confirmed'::text, 'f2500000-0000-0000-0000-000000000003'::uuid) $$,
  'the line closes on the day the money moved, and stays confirmed with its source'
);

select results_eq(
  $$ select amount_min, amount_target, amount_conservative from budget_lines where id = 'f2500000-0000-0000-0000-000000000004' $$,
  $$ values (25000::numeric, 28750::numeric, 35000::numeric) $$,
  'its planned figures are untouched'
);

select is(
  (select reason from change_log
   where table_name = 'budget_lines' and action = 'update'
     and row_id = 'f2500000-0000-0000-0000-000000000004'
     and (new_data ->> 'closed_on') is not null),
  'pgTAP: paid in full, line done',
  'closing is in change_log with its reason'
);

-- A closed line takes no new money, by any path.
select throws_like(
  $$ select create_payment(
       'f2500000-0000-0000-0000-000000000001', 'f2500000-0000-0000-0000-000000000002',
       'f2500000-0000-0000-0000-000000000004', null,
       'pgTAP late fee', 'CRC', null, 0.1, 'unknown', null, 'due_on_date', null
     ) $$,
  '%closed on 2026-11-30: it takes no new payments%',
  'a new payment on a closed line is refused, pointing at a new line'
);

select throws_like(
  $$ update payments set budget_line_id = 'f2500000-0000-0000-0000-000000000004'
     where id = current_setting('pgtap.room_balance')::uuid $$,
  '%it takes no new payments%',
  'a raw write moving a payment onto a closed line is refused too'
);

select throws_like(
  $$ update payments set paid_amount = 26000 where id = current_setting('pgtap.pass')::uuid $$,
  '%it takes no new payments%',
  'what was paid on a closed line can''t change'
);

-- Changing a closed line's payment's status is not new money.
select lives_ok(
  $$ select update_payment_details(
       current_setting('pgtap.pass')::uuid, 'pgTAP museum pass, renamed', 25000, null, 'CRC', '2027-01-31', null,
       'estimate', null, 'due_on_date', 'confirmed', null, 'non_refundable', 'pgTAP: rename'
     ) $$,
  'describing a closed line''s payment is still allowed'
);

-- close_budget_line / reopen_budget_line.
select throws_like(
  $$ select close_budget_line('f2500000-0000-0000-0000-000000000004', '2026-11-30', 'pgTAP: again') $$,
  '%already closed%',
  'closing a closed line is refused'
);

select throws_like(
  $$ select reopen_budget_line('f2500000-0000-0000-0000-000000000005', 'pgTAP: not closed') $$,
  '%isn''t closed%',
  'reopening an open line is refused'
);

select throws_like(
  $$ select reopen_budget_line('f2500000-0000-0000-0000-000000000004', '') $$,
  '%reason is required%',
  'reopening needs a reason'
);

select lives_ok(
  $$ select reopen_budget_line('f2500000-0000-0000-0000-000000000004', 'pgTAP: a correction') $$,
  'reopening a closed line'
);

select results_eq(
  $$ select closed_on, information_state::text from budget_lines where id = 'f2500000-0000-0000-0000-000000000004' $$,
  $$ values (null::date, 'confirmed'::text) $$,
  'reopened: no closed date, still confirmed'
);

select throws_like(
  $$ select close_budget_line('f2500000-0000-0000-0000-000000000005', current_date + 1, 'pgTAP: tomorrow') $$,
  '%can''t be in the future%',
  'a line can''t be closed on a future day'
);

select throws_like(
  $$ select close_budget_line('f2500000-0000-0000-0000-000000000005', '2026-12-01', '') $$,
  '%reason is required%',
  'closing needs a reason'
);

select lives_ok(
  $$ select close_budget_line('f2500000-0000-0000-0000-000000000005', '2026-12-01', 'pgTAP: guesthouse done') $$,
  'close_budget_line closes a line on the day given, unsettled payment and all'
);

select is(
  (select closed_on from budget_lines where id = 'f2500000-0000-0000-0000-000000000005'),
  '2026-12-01'::date,
  'closed on the day it was finished, not the day it was typed'
);

-- Grants.
select ok(has_function_privilege('authenticated', 'close_budget_line(uuid, date, text)', 'EXECUTE'),
  'authenticated can execute close_budget_line');
select ok(not has_function_privilege('anon', 'close_budget_line(uuid, date, text)', 'EXECUTE'),
  'anon cannot execute close_budget_line');
select ok(has_function_privilege('authenticated', 'reopen_budget_line(uuid, text)', 'EXECUTE'),
  'authenticated can execute reopen_budget_line');
select ok(not has_function_privilege('anon', 'reopen_budget_line(uuid, text)', 'EXECUTE'),
  'anon cannot execute reopen_budget_line');

select * from finish();
rollback;
