-- A settled payment's amount is confirmed, evidenced by its own recording
-- (20261204090000_settled_payment_confirmed.sql); and a mistyped
-- settlement can be corrected from the screen, end to end.
--
-- Invented trip: a ferry pass line planned at 18,000 / 20,000 / 24,000
-- CRC, confirmed with a source.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(28);

set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000001', true);

insert into trips (id, owner_id, name, status) values
  ('f2600000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'pgTAP settled trip', 'planning');

insert into scenarios (id, owner_id, trip_id, name) values (
  'f2600000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001',
  'f2600000-0000-0000-0000-000000000001', 'pgTAP settled scenario'
);

insert into sources (id, owner_id, provider, tier, observed_on) values (
  'f2600000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001',
  'pgTAP invented ferry operator', 1, '2026-10-01'
);

-- Line 4: the ferry pass, for settling and the correction chain.
-- Line 5: a museum line, for rows written directly to mimic data that
-- predates this migration.
insert into budget_lines (
  id, owner_id, trip_id, scenario_id, category, description,
  amount_min, amount_target, amount_conservative, currency, information_state, source_id
) values
  ('f2600000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001',
   'f2600000-0000-0000-0000-000000000001', 'f2600000-0000-0000-0000-000000000002',
   'D', 'pgTAP ferry pass', 18000, 20000, 24000, 'CRC', 'confirmed', 'f2600000-0000-0000-0000-000000000003'),
  ('f2600000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000001',
   'f2600000-0000-0000-0000-000000000001', 'f2600000-0000-0000-0000-000000000002',
   'F', 'pgTAP museum', 40, 50, 60, 'EUR', 'estimate', null);

select set_config('pgtap.ferry', (create_payment(
  'f2600000-0000-0000-0000-000000000001', 'f2600000-0000-0000-0000-000000000002',
  'f2600000-0000-0000-0000-000000000004', null,
  'pgTAP ferry pass payment', 'CRC', null, 1, 'unknown', null, 'due_on_date', '2027-03-01'
)).id::text, true);

-- ---------------------------------------------------------------------
-- Settling confirms the amount, with no source row invented.
-- ---------------------------------------------------------------------

-- A part-payment changes nothing about what's known of the figure.
select lives_ok(
  $$ select record_payment(current_setting('pgtap.ferry')::uuid, 5000, '2026-11-20', false, false, false, 'pgTAP: deposit') $$,
  'a part-payment is recorded'
);
select is(
  (select information_state::text from payments where id = current_setting('pgtap.ferry')::uuid),
  'estimate',
  'a part-payment leaves the amount''s state alone'
);

-- The typo: 250,000 instead of 25,000, finishing the line.
select lives_ok(
  $$ select record_payment(current_setting('pgtap.ferry')::uuid, 245000, '2026-11-30', true, true, false, 'pgTAP: paid in full (mistyped)') $$,
  'a mistyped settlement that also finishes the line'
);
select results_eq(
  $$ select status::text, paid_amount, information_state::text, source_id, paid_on
     from payments where id = current_setting('pgtap.ferry')::uuid $$,
  $$ values ('paid'::text, 250000::numeric, 'confirmed'::text, null::uuid, '2026-11-30'::date) $$,
  'settling confirms the amount, evidenced by the recording -- no source row'
);
select is(
  (select closed_on from budget_lines where id = 'f2600000-0000-0000-0000-000000000004'),
  '2026-11-30'::date,
  'the line closed on the mistyped settlement'
);

-- ---------------------------------------------------------------------
-- A settled payment's state is a fact: it doesn't change, and the
-- payment can't leave paid on the recording's evidence alone.
-- ---------------------------------------------------------------------

select throws_like(
  $$ select update_payment_details(
       current_setting('pgtap.ferry')::uuid, 'pgTAP ferry pass payment', 250000, null, 'CRC', '2027-03-01', null,
       'estimate', null, 'due_on_date', 'estimate', null, 'unknown', 'pgTAP: call it a guess'
     ) $$,
  '%information state can''t change%',
  'a settled payment''s state can''t be changed'
);
select throws_like(
  $$ select update_payment_status(current_setting('pgtap.ferry')::uuid, 'committed', 250000, null, 'pgTAP: un-settle') $$,
  '%can''t leave Paid. Attach a source%',
  'a payment confirmed only by its settlement can''t leave paid, and is told to attach a source'
);
select lives_ok(
  $$ select update_payment_details(
       current_setting('pgtap.ferry')::uuid, 'pgTAP ferry pass payment', 250000, null, 'CRC', '2027-03-01', null,
       'estimate', null, 'due_on_date', 'confirmed', 'f2600000-0000-0000-0000-000000000003', 'unknown', 'pgTAP: the receipt'
     ) $$,
  'a source can be attached to a settled payment'
);
select is(
  (select source_id from payments where id = current_setting('pgtap.ferry')::uuid),
  'f2600000-0000-0000-0000-000000000003'::uuid,
  'the source is attached, the state still confirmed'
);

-- ---------------------------------------------------------------------
-- The correction path for a mistyped settlement: reopen the line,
-- delete the payment, add a replacement, settle it correctly.
-- ---------------------------------------------------------------------

select lives_ok(
  $$ select reopen_budget_line('f2600000-0000-0000-0000-000000000004', 'pgTAP: settled at a mistyped amount') $$,
  '1. reopen the line'
);
select lives_ok(
  $$ select delete_payment(current_setting('pgtap.ferry')::uuid, 'pgTAP: mistyped settlement, re-entering it') $$,
  '2. delete the mistyped payment'
);
select is(
  (select count(*) from budget_lines where id = 'f2600000-0000-0000-0000-000000000004')::int,
  1,
  'the line survives its only payment being deleted (not auto-created)'
);

select set_config('pgtap.ferry_again', (create_payment(
  'f2600000-0000-0000-0000-000000000001', 'f2600000-0000-0000-0000-000000000002',
  'f2600000-0000-0000-0000-000000000004', null,
  'pgTAP ferry pass payment', 'CRC', null, 1, 'unknown', null, 'due_on_date', '2027-03-01'
)).id::text, true);
select isnt(current_setting('pgtap.ferry_again'), '', '3. a replacement payment is added to the reopened line');

select lives_ok(
  $$ select record_payment(current_setting('pgtap.ferry_again')::uuid, 25000, '2026-11-30', true, true, false, 'pgTAP: paid in full, line done') $$,
  '4. settle it at the right amount, finishing the line'
);
select results_eq(
  $$ select b.closed_on, p.paid_amount, p.information_state::text, b.information_state::text, b.source_id
     from budget_lines b join payments p on p.budget_line_id = b.id
     where b.id = 'f2600000-0000-0000-0000-000000000004' $$,
  $$ values ('2026-11-30'::date, 25000::numeric, 'confirmed'::text, 'confirmed'::text,
             'f2600000-0000-0000-0000-000000000003'::uuid) $$,
  'corrected: one payment of 25,000, the line closed on the day paid, its own state and source untouched'
);
select is(
  (select count(*) from change_log where table_name = 'payments' and action = 'delete'
     and row_id = current_setting('pgtap.ferry')::uuid)::int,
  1,
  'the mistyped settlement stays in change_log'
);

-- The other order works too: deleting stays allowed on a closed line.
select lives_ok(
  $$ select delete_payment(current_setting('pgtap.ferry_again')::uuid, 'pgTAP: deleting from a closed line') $$,
  'a payment on a still-closed line can be deleted (reopen first or after)'
);

-- ---------------------------------------------------------------------
-- A paid row from before this migration: no date, not confirmed.
-- ---------------------------------------------------------------------

insert into payments (id, owner_id, budget_line_id, description, total_amount, paid_amount, currency, status, information_state)
values ('f2600000-0000-0000-0000-000000000006', '10000000-0000-0000-0000-000000000001',
        'f2600000-0000-0000-0000-000000000005', 'pgTAP older paid ticket', 48, 48, 'EUR', 'paid', 'estimate');

-- The migration's backfill condition leaves it alone rather than setting
-- it into a state the constraint forbids.
select lives_ok(
  $$ update payments set information_state = 'confirmed'
     where status = 'paid' and paid_on is not null and information_state <> 'confirmed'
       and id = 'f2600000-0000-0000-0000-000000000006' $$,
  'the backfill condition runs cleanly'
);
select is(
  (select information_state::text from payments where id = 'f2600000-0000-0000-0000-000000000006'),
  'estimate',
  'the backfill doesn''t touch a paid row with no date'
);

select throws_like(
  $$ update payments set information_state = 'confirmed' where id = 'f2600000-0000-0000-0000-000000000006' $$,
  '%payments_confirmed_needs_source%',
  'a paid row with no date and no source can''t be confirmed'
);

-- The date that can't be cleared, because confirmation rests on it.
select throws_like(
  $$ select set_payment_paid_on('f2600000-0000-0000-0000-000000000006', null, 'pgTAP: clear it') $$,
  '%Say when the money was paid%',
  'the date paid can''t be cleared'
);

select lives_ok(
  $$ select set_payment_paid_on('f2600000-0000-0000-0000-000000000006', '2026-11-30', 'pgTAP: from the bank statement') $$,
  'adding the date paid to the older paid row'
);
select results_eq(
  $$ select paid_on, information_state::text from payments where id = 'f2600000-0000-0000-0000-000000000006' $$,
  $$ values ('2026-11-30'::date, 'confirmed'::text) $$,
  'adding the date to a settled payment confirms its amount'
);

-- Adding the date to a part-paid payment confirms nothing.
select set_config('pgtap.part', (create_payment(
  'f2600000-0000-0000-0000-000000000001', 'f2600000-0000-0000-0000-000000000002',
  'f2600000-0000-0000-0000-000000000005', null,
  'pgTAP museum deposit', 'EUR', null, 0.5, 'unknown', null, 'due_on_date', '2027-03-01'
)).id::text, true);
select lives_ok(
  $$ select record_payment(current_setting('pgtap.part')::uuid, 10, '2026-11-01', false, false, false, 'pgTAP: part') $$,
  'a part-payment on the museum line'
);
select lives_ok(
  $$ select set_payment_paid_on(current_setting('pgtap.part')::uuid, '2026-11-02', 'pgTAP: correct the day') $$,
  'correcting a part-payment''s date'
);
select is(
  (select information_state::text from payments where id = current_setting('pgtap.part')::uuid),
  'estimate',
  'a part-paid payment''s state is left alone'
);

-- Grants.
select ok(has_function_privilege('authenticated', 'set_payment_paid_on(uuid, date, text)', 'EXECUTE'),
  'authenticated can execute set_payment_paid_on');
select ok(not has_function_privilege('anon', 'update_payment_status(uuid, payment_status, numeric, numeric, text)', 'EXECUTE'),
  'anon cannot execute update_payment_status');

select * from finish();
rollback;
