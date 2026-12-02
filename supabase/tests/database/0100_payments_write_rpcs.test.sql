-- create_payment / record_payment / update_payment_status /
-- update_payment_details / delete_payment
-- (20261015093000_payments_writes.sql, reshaped by
-- 20261202090000_payment_share.sql: a planned payment stores a share of
-- its budget line, a committed/paid/confirmed one its real amount).
--
-- A few assertions here stash a value with set_config() and read it
-- back in a *separate* statement, rather than re-querying a table in
-- the very same statement that just wrote to it via create_payment():
-- all FROM-clause items in one statement see the same MVCC snapshot,
-- so a table scan in that statement cannot see a row create_payment()
-- itself just inserted as a side effect of evaluating that statement.
-- A later statement does not have that problem.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(44);

set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000001', true);

insert into trips (id, owner_id, name, status) values
  ('f0000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'pgTAP fixture trip', 'planning');

insert into scenarios (id, owner_id, trip_id, name) values (
  'f0000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001',
  'f0000000-0000-0000-0000-000000000001', 'pgTAP fixture scenario'
);

-- A pre-existing budget line (not auto_created), to prove create_payment
-- can attach to one instead of always making a new one, and that
-- delete_payment never removes a line it didn't create -- even once
-- nothing references it either. In CRC, so attaching to it shows the
-- payment taking the line's currency.
insert into budget_lines (
  id, owner_id, trip_id, scenario_id, category, description,
  amount_min, amount_target, amount_conservative, currency, information_state, auto_created
) values (
  'f0000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001',
  'f0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000002',
  'H', 'pgTAP existing line', 25000, 28750, 35000, 'CRC', 'estimate', false
);

-- create_payment: attaches to an existing line with a share of it --
-- reads the fields straight off the function's own return value, not a
-- re-query, so there's no same-statement visibility concern here.
select results_eq(
  $$ select budget_line_id, share, total_amount, currency from create_payment(
       'f0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000002',
       'f0000000-0000-0000-0000-000000000003', null,
       'pgTAP existing-line deposit', 'USD', null, 0.3, 'refundable', null, 'due_on_date', '2029-01-01'
     ) $$,
  $$ values ('f0000000-0000-0000-0000-000000000003'::uuid, 0.3::numeric, null::numeric, 'CRC'::text) $$,
  'create_payment on an existing line stores a share and no amount, in the line''s currency'
);

select is(
  (select count(*) from budget_lines where trip_id = 'f0000000-0000-0000-0000-000000000001')::int,
  1,
  'no extra budget line was created for the attach-to-existing payment'
);

select throws_like(
  $$ select create_payment(
       'f0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000002',
       'f0000000-0000-0000-0000-000000000003', null,
       'pgTAP copied figure', 'CRC', 28750, null, 'refundable', null, 'due_on_date', '2029-01-01'
     ) $$,
  '%takes a share of that line, not an amount%',
  'create_payment refuses an amount against an existing line'
);

select throws_like(
  $$ select create_payment(
       'f0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000002',
       'f0000000-0000-0000-0000-000000000003', null,
       'pgTAP no share', 'CRC', null, null, 'refundable', null, 'due_on_date', '2029-01-01'
     ) $$,
  '%what share of the budget line%',
  'create_payment needs a share when attaching to an existing line'
);

select throws_like(
  $$ select create_payment(
       'f0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000002',
       'f0000000-0000-0000-0000-000000000003', null,
       'pgTAP too much', 'CRC', null, 1.5, 'refundable', null, 'due_on_date', '2029-01-01'
     ) $$,
  '%payments_share_range%',
  'a share over 1 is refused'
);

select throws_like(
  $$ select create_payment(
       'f0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000002', null, null,
       'pgTAP missing category', 'USD', 10, null, 'refundable', null, 'due_on_date', '2029-01-01'
     ) $$,
  '%budget category is required%',
  'create_payment requires a category when not attaching to an existing line'
);

-- create_payment: auto-creates a budget line when none is given. Stash
-- the new payment's own id (read straight off the return value, no
-- re-query) -- this is also the record/status/edit/delete target for
-- every test below.
select set_config(
  'pgtap.target_payment',
  (create_payment(
    'f0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000002', null, 'A',
    'pgTAP record/update/delete target', 'USD', 500, null, 'refundable', null, 'due_on_date', '2029-02-01'
  )).id::text,
  true
);

select is(
  (select count(*) from budget_lines where trip_id = 'f0000000-0000-0000-0000-000000000001')::int,
  2,
  'exactly one new budget line exists now (plus the pre-existing one)'
);

select results_eq(
  $$ select bl.auto_created, bl.information_state::text, bl.amount_target, p.share, p.total_amount
     from budget_lines bl
     join payments p on p.budget_line_id = bl.id
     where p.id = current_setting('pgtap.target_payment')::uuid $$,
  $$ values (true, 'estimate'::text, 500::numeric, 1::numeric, null::numeric) $$,
  'the auto-created line carries the amount; the payment covers all of it (share 1, no amount of its own)'
);

-- The table itself refuses a planned estimate that stores an amount.
select throws_like(
  $$ insert into payments (budget_line_id, description, total_amount, currency)
     values ('f0000000-0000-0000-0000-000000000003', 'pgTAP stored copy', 28750, 'CRC') $$,
  '%payments_share%',
  'a planned estimate payment storing an amount instead of a share is refused'
);

select throws_like(
  $$ insert into payments (budget_line_id, description, total_amount, share, currency)
     values ('f0000000-0000-0000-0000-000000000003', 'pgTAP both', 28750, 1, 'CRC') $$,
  '%payments_share%',
  'a payment storing both an amount and a share is refused'
);

select throws_like(
  $$ select record_payment(current_setting('pgtap.target_payment')::uuid, 100, '') $$,
  '%reason is required%',
  'record_payment rejects a blank reason'
);

select is(
  (select paid_amount from payments where id = current_setting('pgtap.target_payment')::uuid),
  0::numeric,
  'paid_amount is unchanged after the rejected reason'
);

select lives_ok(
  $$ select record_payment(current_setting('pgtap.target_payment')::uuid, 100, 'pgTAP: partial payment') $$,
  'record_payment succeeds with a real reason'
);

select is(
  (select paid_amount from payments where id = current_setting('pgtap.target_payment')::uuid),
  100::numeric,
  'paid_amount actually increased'
);

select throws_like(
  $$ select update_payment_status(current_setting('pgtap.target_payment')::uuid, 'committed', null, null, '') $$,
  '%reason is required%',
  'update_payment_status rejects a blank reason'
);

select throws_like(
  $$ select update_payment_status(current_setting('pgtap.target_payment')::uuid, 'committed', null, null, 'pgTAP: committing it') $$,
  '%needs its real amount%',
  'committing a placeholder needs the amount it was booked at -- never taken from its share'
);

select lives_ok(
  $$ select update_payment_status(current_setting('pgtap.target_payment')::uuid, 'committed', 480, null, 'pgTAP: committing it') $$,
  'update_payment_status succeeds with a real reason and the booked amount'
);

select results_eq(
  $$ select status::text, total_amount, share from payments where id = current_setting('pgtap.target_payment')::uuid $$,
  $$ values ('committed'::text, 480::numeric, null::numeric) $$,
  'committed at what it was booked at, with no share left behind'
);

select throws_like(
  $$ select record_payment(current_setting('pgtap.target_payment')::uuid, 1000, 'pgTAP: too much') $$,
  '%payments_paid_not_over_total%',
  'record_payment still enforces paid_amount <= total_amount on a fixed payment'
);

select throws_like(
  $$ select update_payment_details(
       current_setting('pgtap.target_payment')::uuid, 'renamed', 480, null, 'USD', '2029-02-01', null,
       'estimate', null, 'due_on_date', 'estimate', null, 'refundable', ''
     ) $$,
  '%reason is required%',
  'update_payment_details rejects a blank reason'
);

select lives_ok(
  $$ select update_payment_details(
       current_setting('pgtap.target_payment')::uuid, 'renamed', 490, 0.5, 'USD', '2029-02-01', null,
       'estimate', null, 'due_on_date', 'estimate', null, 'refundable', 'pgTAP: renaming it'
     ) $$,
  'update_payment_details succeeds with a real reason'
);

select results_eq(
  $$ select description, total_amount, share from payments where id = current_setting('pgtap.target_payment')::uuid $$,
  $$ values ('renamed'::text, 490::numeric, null::numeric) $$,
  'a committed payment keeps a real amount; the share passed alongside is ignored'
);

-- Back to planned: it follows its line again, so it needs a share.
select throws_like(
  $$ select update_payment_status(current_setting('pgtap.target_payment')::uuid, 'planned', null, null, 'pgTAP: unbooked') $$,
  '%what share of the line%',
  'moving a booked payment back to planned needs a share of its line'
);

select lives_ok(
  $$ select update_payment_status(current_setting('pgtap.target_payment')::uuid, 'planned', null, 1, 'pgTAP: unbooked') $$,
  'moving back to planned with a share succeeds'
);

select results_eq(
  $$ select status::text, total_amount, share from payments where id = current_setting('pgtap.target_payment')::uuid $$,
  $$ values ('planned'::text, null::numeric, 1::numeric) $$,
  'planned again: a share, and no amount'
);

-- Confirming a placeholder's amount through the edit RPC needs the
-- confirmed figure.
select throws_like(
  $$ select update_payment_details(
       current_setting('pgtap.target_payment')::uuid, 'renamed', null, 1, 'USD', '2029-02-01', null,
       'estimate', null, 'due_on_date', 'confirmed',
       (select id from sources limit 1), 'refundable', 'pgTAP: confirming'
     ) $$,
  '%needs its real amount%',
  'confirming a placeholder''s amount needs the amount itself'
);

-- A placeholder follows its line, so it's in the line's currency.
select throws_like(
  $$ select update_payment_details(
       current_setting('pgtap.target_payment')::uuid, 'renamed', null, 1, 'EUR', '2029-02-01', null,
       'estimate', null, 'due_on_date', 'estimate', null, 'refundable', 'pgTAP: wrong currency'
     ) $$,
  '%line''s currency%',
  'a placeholder can''t take a currency other than its line''s'
);

-- A second account can't touch it either.
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000002', true);

select throws_like(
  $$ select update_payment_status(current_setting('pgtap.target_payment')::uuid, 'cancelled', null, null, 'not my payment') $$,
  '%not found%',
  'a second account updating my payment''s status gets "not found"'
);

select throws_like(
  $$ select delete_payment(current_setting('pgtap.target_payment')::uuid, 'not my payment') $$,
  '%not found%',
  'a second account deleting my payment also gets "not found"'
);

select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000001', true);

-- delete_payment: the auto-created, now-unreferenced line goes with it;
-- the pre-existing (not auto_created) line never does, even once
-- nothing references it either.
select throws_like(
  $$ select delete_payment(current_setting('pgtap.target_payment')::uuid, '') $$,
  '%reason is required%',
  'delete_payment rejects a blank reason'
);

select lives_ok(
  $$ select delete_payment(current_setting('pgtap.target_payment')::uuid, 'pgTAP: deleting it') $$,
  'delete_payment succeeds with a real reason'
);

select is(
  (select count(*) from budget_lines where trip_id = 'f0000000-0000-0000-0000-000000000001')::int,
  1,
  'the auto_created budget line was deleted along with its only payment, leaving just the pre-existing one'
);

select lives_ok(
  $$ select delete_payment(
       (select id from payments where description = 'pgTAP existing-line deposit'), 'pgTAP: deleting it'
     ) $$,
  'the existing-line deposit can be deleted too'
);

select is(
  (select count(*) from budget_lines where id = 'f0000000-0000-0000-0000-000000000003')::int,
  1,
  'the pre-existing, not-auto_created line is still there, even with nothing left referencing it'
);

-- Grants: authenticated can call every write RPC, anon can't.
select ok(has_function_privilege('authenticated',
  'create_payment(uuid, uuid, uuid, budget_category, text, text, numeric, numeric, refundability, date, payment_timing, date)', 'EXECUTE'),
  'authenticated can execute create_payment');
select ok(not has_function_privilege('anon',
  'create_payment(uuid, uuid, uuid, budget_category, text, text, numeric, numeric, refundability, date, payment_timing, date)', 'EXECUTE'),
  'anon cannot execute create_payment');
select ok(has_function_privilege('authenticated', 'record_payment(uuid, numeric, text)', 'EXECUTE'),
  'authenticated can execute record_payment');
select ok(not has_function_privilege('anon', 'record_payment(uuid, numeric, text)', 'EXECUTE'),
  'anon cannot execute record_payment');
select ok(has_function_privilege('authenticated', 'update_payment_status(uuid, payment_status, numeric, numeric, text)', 'EXECUTE'),
  'authenticated can execute update_payment_status');
select ok(not has_function_privilege('anon', 'update_payment_status(uuid, payment_status, numeric, numeric, text)', 'EXECUTE'),
  'anon cannot execute update_payment_status');
select ok(has_function_privilege('authenticated',
  'update_payment_details(uuid, text, numeric, numeric, text, date, date, info_state, uuid, payment_timing, info_state, uuid, refundability, text)', 'EXECUTE'),
  'authenticated can execute update_payment_details');
select ok(not has_function_privilege('anon',
  'update_payment_details(uuid, text, numeric, numeric, text, date, date, info_state, uuid, payment_timing, info_state, uuid, refundability, text)', 'EXECUTE'),
  'anon cannot execute update_payment_details');
select ok(has_function_privilege('authenticated', 'delete_payment(uuid, text)', 'EXECUTE'),
  'authenticated can execute delete_payment');
select ok(not has_function_privilege('anon', 'delete_payment(uuid, text)', 'EXECUTE'),
  'anon cannot execute delete_payment');

select * from finish();
rollback;
