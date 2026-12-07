-- Dates that can't contradict the dates they depend on
-- (20261207100000_date_guards.sql).
--
-- Invented trip: a ferry line paid in two goes, and a line with nothing
-- paid at all.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(18);

set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000001', true);

insert into trips (id, owner_id, name, status) values
  ('f2800000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'pgTAP dates trip', 'planning');

insert into scenarios (id, owner_id, trip_id, name) values (
  'f2800000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001',
  'f2800000-0000-0000-0000-000000000001', 'pgTAP dates scenario'
);

insert into sources (id, owner_id, provider, tier, observed_on) values (
  'f2800000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001',
  'pgTAP invented ferry operator', 1, '2026-10-01'
);

insert into budget_lines (
  id, owner_id, trip_id, scenario_id, category, description,
  amount_min, amount_target, amount_conservative, currency, information_state
) values
  ('f2800000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001',
   'f2800000-0000-0000-0000-000000000001', 'f2800000-0000-0000-0000-000000000002',
   'D', 'pgTAP ferry', 80, 100, 120, 'EUR', 'estimate'),
  ('f2800000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000001',
   'f2800000-0000-0000-0000-000000000001', 'f2800000-0000-0000-0000-000000000002',
   'G', 'pgTAP SIM card', 10, 15, 20, 'EUR', 'estimate');

select set_config('pgtap.ferry', (create_payment(
  'f2800000-0000-0000-0000-000000000001', 'f2800000-0000-0000-0000-000000000002',
  'f2800000-0000-0000-0000-000000000004', null,
  'pgTAP ferry tickets', 'EUR', null, 1, 'unknown', null, 'due_on_date', '2027-05-01'
)).id::text, true);

-- ---------------------------------------------------------------------
-- record_payment finishing a line closes it on the payment's own latest
-- date paid, even when the settling receipt is older.
-- ---------------------------------------------------------------------
select lives_ok(
  $$ select record_payment(current_setting('pgtap.ferry')::uuid, 60, '2026-11-25', false, false, false, 'pgTAP: first half') $$,
  'first half paid on 25 Nov'
);
select lives_ok(
  $$ select record_payment(current_setting('pgtap.ferry')::uuid, 40, '2026-11-10', true, true, false, 'pgTAP: older receipt, settles') $$,
  'an older receipt recorded last settles the payment and finishes the line'
);
select results_eq(
  $$ select p.paid_on, b.closed_on from payments p join budget_lines b on b.id = p.budget_line_id
     where p.id = current_setting('pgtap.ferry')::uuid $$,
  $$ values ('2026-11-25'::date, '2026-11-25'::date) $$,
  'the line closes on the payment''s latest date paid, not the older receipt''s'
);

-- ---------------------------------------------------------------------
-- The reverse: a date paid can't move past the day its line closed.
-- ---------------------------------------------------------------------
select throws_like(
  $$ select set_payment_paid_on(current_setting('pgtap.ferry')::uuid, '2026-11-28', 'pgTAP: later') $$,
  '%closed on 25 Nov 2026, before 28 Nov 2026. Reopen the line first%',
  'a date paid after its line''s closing day is refused, in words'
);
select lives_ok(
  $$ select set_payment_paid_on(current_setting('pgtap.ferry')::uuid, '2026-11-20', 'pgTAP: earlier, from the statement') $$,
  'a date paid on or before the closing day is accepted'
);

-- New money on a closed line keeps its own refusal.
select throws_like(
  $$ update payments set paid_amount = 101 where id = current_setting('pgtap.ferry')::uuid $$,
  '%it takes no new payments%',
  'new money on a closed line still gets "takes no new payments", not the date message'
);

-- ---------------------------------------------------------------------
-- close_budget_line: not before the last money paid.
-- ---------------------------------------------------------------------
select lives_ok(
  $$ select reopen_budget_line('f2800000-0000-0000-0000-000000000004', 'pgTAP: closed on the wrong day') $$,
  'reopen to correct the closing day'
);
select throws_like(
  $$ select close_budget_line('f2800000-0000-0000-0000-000000000004', '2026-03-11', 'pgTAP: a typo') $$,
  '%can''t be closed on 11 Mar 2026: "pgTAP ferry tickets" was paid on 20 Nov 2026, after it%',
  'a closing day before the last date paid is refused, naming the payment and its date'
);
select throws_like(
  $$ update budget_lines set closed_on = '2026-03-11' where id = 'f2800000-0000-0000-0000-000000000004' $$,
  '%can''t be closed on 11 Mar 2026%',
  'a direct write is held to the same rule'
);
select lives_ok(
  $$ select close_budget_line('f2800000-0000-0000-0000-000000000004', '2026-11-20', 'pgTAP: the right day') $$,
  'closing on the last date paid is accepted'
);

-- A payment with money paid but no date can't be checked against.
insert into payments (id, owner_id, budget_line_id, description, total_amount, paid_amount, currency, status)
values ('f2800000-0000-0000-0000-000000000006', '10000000-0000-0000-0000-000000000001',
        'f2800000-0000-0000-0000-000000000005', 'pgTAP old SIM receipt', 15, 15, 'EUR', 'paid');
select throws_like(
  $$ select close_budget_line('f2800000-0000-0000-0000-000000000005', '2026-12-01', 'pgTAP: done') $$,
  '%Add the date paid to "pgTAP old SIM receipt" first%',
  'closing is refused while a paid payment has no date, saying which one'
);
delete from payments where id = 'f2800000-0000-0000-0000-000000000006';

-- A line with no payments: only "not in the future".
select throws_like(
  $$ select close_budget_line('f2800000-0000-0000-0000-000000000005', ((now() at time zone 'utc')::date + 1), 'pgTAP: tomorrow') $$,
  '%can''t be in the future%',
  'a line with no payments still can''t close in the future'
);
select lives_ok(
  $$ select close_budget_line('f2800000-0000-0000-0000-000000000005', '2026-01-15', 'pgTAP: never needed it') $$,
  'a line with no payments closes on any past day'
);

-- ---------------------------------------------------------------------
-- Observation dates can't be in the future.
-- ---------------------------------------------------------------------
select throws_like(
  $$ insert into sources (owner_id, provider, tier, observed_on)
     values ('10000000-0000-0000-0000-000000000001', 'pgTAP future source', 3, (now() at time zone 'utc')::date + 1) $$,
  '%sources_observed_on_not_future%',
  'a source observed tomorrow is refused'
);
select throws_like(
  $$ insert into fx_rates (owner_id, currency, rate_to_usd, rate_date, rate_kind, source_id)
     values ('10000000-0000-0000-0000-000000000001', 'EUR', 1.1, (now() at time zone 'utc')::date + 1, 'observed',
             'f2800000-0000-0000-0000-000000000003') $$,
  '%fx_rates_observed_rate_date_not_future%',
  'an observed rate dated tomorrow is refused'
);
select lives_ok(
  $$ insert into fx_rates (owner_id, currency, rate_to_usd, rate_date, rate_kind, source_id)
     values ('10000000-0000-0000-0000-000000000001', 'EUR', 1.1, '2027-06-30', 'planning_base',
             'f2800000-0000-0000-0000-000000000003') $$,
  'a planning rate may be dated ahead: it''s an assumption, not an observation'
);
select ok(
  exists (select 1 from pg_constraint where conname = 'flight_options_observed_on_not_future'),
  'flight options carry the not-in-the-future rule'
);
select ok(
  exists (select 1 from pg_constraint where conname = 'accommodation_options_observed_on_not_future'),
  'accommodation options carry the not-in-the-future rule'
);

select * from finish();
rollback;
