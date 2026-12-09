-- Deleting a budget line with its payments, offered rather than refused
-- (20261208090000_delete_budget_line_with_payments.sql).
--
-- Invented trip: a guesthouse line with a deposit and a balance. What
-- unlinks rather than refuses (stays, movements, open items) is
-- 0310_optional_pointers_unlink.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(17);

set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000001', true);

insert into trips (id, owner_id, name, status) values
  ('f3000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'pgTAP delete trip', 'planning');

insert into scenarios (id, owner_id, trip_id, name) values (
  'f3000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001',
  'f3000000-0000-0000-0000-000000000001', 'pgTAP delete scenario'
);

insert into locations (id, owner_id, name) values
  ('f3000000-0000-0000-0000-000000000010', '10000000-0000-0000-0000-000000000001', 'Homeburg'),
  ('f3000000-0000-0000-0000-000000000011', '10000000-0000-0000-0000-000000000001', 'Lisbonish');

insert into budget_lines (
  id, owner_id, trip_id, scenario_id, category, description,
  amount_min, amount_target, amount_conservative, currency, information_state
) values (
  'f3000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001',
  'f3000000-0000-0000-0000-000000000001', 'f3000000-0000-0000-0000-000000000002',
  'C', 'pgTAP guesthouse', 200, 250, 300, 'EUR', 'estimate'
);

insert into payments (id, owner_id, budget_line_id, description, total_amount, share, currency, refundability, status) values
  ('f3000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001',
   'f3000000-0000-0000-0000-000000000003', 'pgTAP deposit', 50, null, 'EUR', 'refundable', 'committed'),
  ('f3000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000001',
   'f3000000-0000-0000-0000-000000000003', 'pgTAP balance', null, 0.8, 'EUR', 'unknown', 'planned');

-- ---------------------------------------------------------------------
-- Payments are offered, never assumed.
-- ---------------------------------------------------------------------

select throws_like(
  $$ select delete_budget_line('f3000000-0000-0000-0000-000000000003', null, 'pgTAP: not staying there') $$,
  '%This line has 2 payments: "pgTAP balance", "pgTAP deposit". Say whether to delete them with it.%',
  'with payments and no answer: refused, naming them'
);

select throws_like(
  $$ select delete_budget_line('f3000000-0000-0000-0000-000000000003', false, 'pgTAP: not staying there') $$,
  '%Nothing was deleted. This line still has 2 payments%',
  'answered "keep them": refused, and says nothing was deleted'
);

select results_eq(
  $$ select (select count(*) from budget_lines where id = 'f3000000-0000-0000-0000-000000000003')::int,
            (select count(*) from payments where budget_line_id = 'f3000000-0000-0000-0000-000000000003')::int $$,
  $$ values (1, 2) $$,
  'after either refusal, the line and both payments are still there'
);

-- ---------------------------------------------------------------------
-- Yes: the payments and the line, in one transaction, each logged.
-- ---------------------------------------------------------------------

select lives_ok(
  $$ select delete_budget_line('f3000000-0000-0000-0000-000000000003', true, 'pgTAP: not staying there') $$,
  'answered "delete them with the line"'
);

select results_eq(
  $$ select (select count(*) from budget_lines where id = 'f3000000-0000-0000-0000-000000000003')::int,
            (select count(*) from payments where id in ('f3000000-0000-0000-0000-000000000004', 'f3000000-0000-0000-0000-000000000005'))::int $$,
  $$ values (0, 0) $$,
  'the line and both payments are gone'
);

select results_eq(
  $$ select row_id::text, reason from change_log
     where table_name = 'payments' and action = 'delete'
       and row_id in ('f3000000-0000-0000-0000-000000000004', 'f3000000-0000-0000-0000-000000000005')
     order by row_id $$,
  $$ values
       ('f3000000-0000-0000-0000-000000000004', 'pgTAP: not staying there (deleted together with its budget line "pgTAP guesthouse")'),
       ('f3000000-0000-0000-0000-000000000005', 'pgTAP: not staying there (deleted together with its budget line "pgTAP guesthouse")') $$,
  'one change_log entry per payment: the reason, plus that it went with its line'
);

select results_eq(
  $$ select reason from change_log
     where table_name = 'budget_lines' and action = 'delete' and row_id = 'f3000000-0000-0000-0000-000000000003' $$,
  $$ values ('pgTAP: not staying there'::text) $$,
  'the line''s own entry carries the reason as typed'
);

select is(
  (select old_data ->> 'description' from change_log
     where table_name = 'payments' and action = 'delete' and row_id = 'f3000000-0000-0000-0000-000000000004'),
  'pgTAP deposit',
  'the deleted payment''s row is kept in change_log'
);

-- A line with no payments: nothing to ask.
insert into budget_lines (
  id, owner_id, trip_id, scenario_id, category, description,
  amount_min, amount_target, amount_conservative, currency, information_state
) values (
  'f3000000-0000-0000-0000-000000000012', '10000000-0000-0000-0000-000000000001',
  'f3000000-0000-0000-0000-000000000001', 'f3000000-0000-0000-0000-000000000002',
  'G', 'pgTAP SIM card', 10, 15, 20, 'EUR', 'estimate'
);
select lives_ok(
  $$ select delete_budget_line('f3000000-0000-0000-0000-000000000012', null, 'pgTAP: not needed') $$,
  'a line with no payments deletes without being asked about them'
);

-- ---------------------------------------------------------------------
-- The declaration agrees with the rule.
-- ---------------------------------------------------------------------

select is(
  (select confdeltype::text from pg_constraint where conname = 'payments_budget_line_id_fkey'),
  'a',
  'payments.budget_line_id is NO ACTION: a required pointer, so a line''s payments are never deleted by cascade'
);

insert into budget_lines (
  id, owner_id, trip_id, scenario_id, category, description,
  amount_min, amount_target, amount_conservative, currency, information_state
) values (
  'f3000000-0000-0000-0000-000000000013', '10000000-0000-0000-0000-000000000001',
  'f3000000-0000-0000-0000-000000000001', 'f3000000-0000-0000-0000-000000000002',
  'E', 'pgTAP food', 100, 120, 140, 'EUR', 'estimate'
);
insert into payments (id, owner_id, budget_line_id, description, share, currency, refundability) values (
  'f3000000-0000-0000-0000-000000000014', '10000000-0000-0000-0000-000000000001',
  'f3000000-0000-0000-0000-000000000013', 'pgTAP market cash', 1, 'EUR', 'unknown'
);

select set_config('app.change_reason', 'pgTAP: a direct delete, with a reason for the line', true);
select throws_like(
  $$ delete from budget_lines where id = 'f3000000-0000-0000-0000-000000000013' $$,
  '%violates foreign key constraint "payments_budget_line_id_fkey"%',
  'a direct delete of a line with payments no longer takes them silently'
);
select is(
  (select count(*) from payments where id = 'f3000000-0000-0000-0000-000000000014')::int,
  1,
  'the payment survived the attempt'
);

-- ---------------------------------------------------------------------
-- Signatures and grants.
-- ---------------------------------------------------------------------

select ok(to_regprocedure('delete_budget_line(uuid, text)') is null, 'the old two-argument delete_budget_line is gone');
select ok(has_function_privilege('authenticated', 'delete_budget_line(uuid, boolean, text)', 'EXECUTE'),
  'authenticated can execute delete_budget_line');
select ok(not has_function_privilege('anon', 'delete_budget_line(uuid, boolean, text)', 'EXECUTE'),
  'anon cannot execute delete_budget_line');
select ok(to_regprocedure('payment_delete_refusal(uuid)') is null,
  'payment_delete_refusal is gone (20261209090000): nothing it checked refuses any more');
select ok(to_regprocedure('budget_line_delete_refusal(uuid)') is null,
  'budget_line_delete_refusal is gone (20261209090000): nothing it checked refuses any more');

select * from finish();
rollback;
