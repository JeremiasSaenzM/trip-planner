-- A required pointer may refuse; an optional one must unlink
-- (20261209090000_optional_pointers_unlink.sql).
--
-- Invented trip: a hostel line with a deposit, and a stay, a movement and
-- open items that point at the line or the payment without being part
-- of either.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(22);

set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000001', true);

insert into trips (id, owner_id, name, status) values
  ('f4000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'pgTAP unlink trip', 'planning');

insert into scenarios (id, owner_id, trip_id, name) values
  ('f4000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001',
   'f4000000-0000-0000-0000-000000000001', 'pgTAP unlink scenario'),
  ('f4000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001',
   'f4000000-0000-0000-0000-000000000001', 'pgTAP scenario to drop');

insert into locations (id, owner_id, name) values
  ('f4000000-0000-0000-0000-000000000010', '10000000-0000-0000-0000-000000000001', 'Homeport'),
  ('f4000000-0000-0000-0000-000000000011', '10000000-0000-0000-0000-000000000001', 'Portovale');

insert into budget_lines (
  id, owner_id, trip_id, scenario_id, category, description,
  amount_min, amount_target, amount_conservative, currency, information_state, auto_created
) values
  ('f4000000-0000-0000-0000-000000000020', '10000000-0000-0000-0000-000000000001',
   'f4000000-0000-0000-0000-000000000001', 'f4000000-0000-0000-0000-000000000002',
   'C', 'pgTAP hostel', 100, 120, 140, 'EUR', 'estimate', false),
  ('f4000000-0000-0000-0000-000000000021', '10000000-0000-0000-0000-000000000001',
   'f4000000-0000-0000-0000-000000000001', 'f4000000-0000-0000-0000-000000000002',
   'F', 'pgTAP museum', 10, 12, 15, 'EUR', 'estimate', false),
  ('f4000000-0000-0000-0000-000000000022', '10000000-0000-0000-0000-000000000001',
   'f4000000-0000-0000-0000-000000000001', 'f4000000-0000-0000-0000-000000000002',
   'D', 'pgTAP ferry', 30, 30, 30, 'EUR', 'estimate', true),
  ('f4000000-0000-0000-0000-000000000023', '10000000-0000-0000-0000-000000000001',
   'f4000000-0000-0000-0000-000000000001', 'f4000000-0000-0000-0000-000000000003',
   'E', 'pgTAP picnic', 20, 25, 30, 'EUR', 'estimate', false),
  ('f4000000-0000-0000-0000-000000000024', '10000000-0000-0000-0000-000000000001',
   'f4000000-0000-0000-0000-000000000001', 'f4000000-0000-0000-0000-000000000002',
   'G', 'pgTAP SIM', 10, 10, 10, 'EUR', 'estimate', false);

insert into payments (id, owner_id, budget_line_id, description, total_amount, share, currency, refundability, status) values
  ('f4000000-0000-0000-0000-000000000030', '10000000-0000-0000-0000-000000000001',
   'f4000000-0000-0000-0000-000000000020', 'pgTAP hostel deposit', 40, null, 'EUR', 'refundable', 'committed'),
  ('f4000000-0000-0000-0000-000000000031', '10000000-0000-0000-0000-000000000001',
   'f4000000-0000-0000-0000-000000000021', 'pgTAP museum ticket', null, 1, 'EUR', 'unknown', 'planned'),
  ('f4000000-0000-0000-0000-000000000032', '10000000-0000-0000-0000-000000000001',
   'f4000000-0000-0000-0000-000000000022', 'pgTAP ferry ticket', 30, null, 'EUR', 'unknown', 'committed'),
  ('f4000000-0000-0000-0000-000000000033', '10000000-0000-0000-0000-000000000001',
   'f4000000-0000-0000-0000-000000000023', 'pgTAP picnic basket', null, 1, 'EUR', 'unknown', 'planned');

insert into stays (id, owner_id, scenario_id, location_id, start_date, nights, budget_line_id) values
  ('f4000000-0000-0000-0000-000000000040', '10000000-0000-0000-0000-000000000001',
   'f4000000-0000-0000-0000-000000000002', 'f4000000-0000-0000-0000-000000000011', '2027-08-02', 3,
   'f4000000-0000-0000-0000-000000000020'),
  ('f4000000-0000-0000-0000-000000000041', '10000000-0000-0000-0000-000000000001',
   'f4000000-0000-0000-0000-000000000002', 'f4000000-0000-0000-0000-000000000011', '2027-08-05', 1,
   'f4000000-0000-0000-0000-000000000022');

insert into movements (id, owner_id, scenario_id, sequence, from_location_id, to_location_id, depart_date, arrive_date, budget_line_id) values
  ('f4000000-0000-0000-0000-000000000042', '10000000-0000-0000-0000-000000000001',
   'f4000000-0000-0000-0000-000000000002', 1, 'f4000000-0000-0000-0000-000000000010', 'f4000000-0000-0000-0000-000000000011',
   '2027-08-01', '2027-08-02', 'f4000000-0000-0000-0000-000000000020');

insert into open_items (id, owner_id, trip_id, title, category, related_budget_line_id, related_payment_id) values
  ('f4000000-0000-0000-0000-000000000050', '10000000-0000-0000-0000-000000000001',
   'f4000000-0000-0000-0000-000000000001', 'pgTAP which hostel', 'task', 'f4000000-0000-0000-0000-000000000020', null),
  ('f4000000-0000-0000-0000-000000000051', '10000000-0000-0000-0000-000000000001',
   'f4000000-0000-0000-0000-000000000001', 'pgTAP is the deposit refundable', 'question', null, 'f4000000-0000-0000-0000-000000000030'),
  ('f4000000-0000-0000-0000-000000000052', '10000000-0000-0000-0000-000000000001',
   'f4000000-0000-0000-0000-000000000001', 'pgTAP which museum day', 'question', null, 'f4000000-0000-0000-0000-000000000031'),
  ('f4000000-0000-0000-0000-000000000053', '10000000-0000-0000-0000-000000000001',
   'f4000000-0000-0000-0000-000000000001', 'pgTAP picnic spot', 'task', 'f4000000-0000-0000-0000-000000000023', 'f4000000-0000-0000-0000-000000000033');

-- ---------------------------------------------------------------------
-- delete_budget_line(): the payment is offered (required pointer);
-- everything else unlinks (optional pointers).
-- ---------------------------------------------------------------------

select lives_ok(
  $$ select delete_budget_line('f4000000-0000-0000-0000-000000000020', true, 'pgTAP: other hostel') $$,
  'a line with a stay, a movement, an open item, and an open item on its payment deletes without refusal'
);

select results_eq(
  $$ select (select budget_line_id from stays where id = 'f4000000-0000-0000-0000-000000000040'),
            (select budget_line_id from movements where id = 'f4000000-0000-0000-0000-000000000042'),
            (select related_budget_line_id from open_items where id = 'f4000000-0000-0000-0000-000000000050'),
            (select related_payment_id from open_items where id = 'f4000000-0000-0000-0000-000000000051') $$,
  $$ values (null::uuid, null::uuid, null::uuid, null::uuid) $$,
  'the stay, the movement and both open items lose their link'
);

select results_eq(
  $$ select s.start_date, s.nights, m.depart_date, m.arrive_date
     from stays s, movements m
     where s.id = 'f4000000-0000-0000-0000-000000000040' and m.id = 'f4000000-0000-0000-0000-000000000042' $$,
  $$ values ('2027-08-02'::date, 3::smallint, '2027-08-01'::date, '2027-08-02'::date) $$,
  'they keep their dates'
);

select results_eq(
  $$ select table_name, reason from change_log
     where action = 'update'
       and row_id in ('f4000000-0000-0000-0000-000000000040', 'f4000000-0000-0000-0000-000000000042',
                      'f4000000-0000-0000-0000-000000000050', 'f4000000-0000-0000-0000-000000000051')
     order by table_name, reason $$,
  $$ values
       ('movements'::text,  'pgTAP: other hostel (link removed: budget line "pgTAP hostel" was deleted)'::text),
       ('open_items',       'pgTAP: other hostel (link removed: budget line "pgTAP hostel" was deleted)'),
       ('open_items',       'pgTAP: other hostel (link removed: payment "pgTAP hostel deposit" was deleted)'),
       ('stays',            'pgTAP: other hostel (link removed: budget line "pgTAP hostel" was deleted)') $$,
  'each unlink is logged on its own row, saying what was deleted'
);

select results_eq(
  $$ select table_name, reason from change_log
     where action = 'delete'
       and row_id in ('f4000000-0000-0000-0000-000000000020', 'f4000000-0000-0000-0000-000000000030')
     order by table_name $$,
  $$ values
       ('budget_lines'::text, 'pgTAP: other hostel'::text),
       ('payments',           'pgTAP: other hostel (deleted together with its budget line "pgTAP hostel")') $$,
  'the line and its payment are logged as before'
);

-- ---------------------------------------------------------------------
-- delete_payment(): the same hook.
-- ---------------------------------------------------------------------

select lives_ok(
  $$ select delete_payment('f4000000-0000-0000-0000-000000000031', 'pgTAP: free entry day') $$,
  'a payment an open item points at deletes without refusal'
);

select results_eq(
  $$ select related_payment_id, title from open_items where id = 'f4000000-0000-0000-0000-000000000052' $$,
  $$ values (null::uuid, 'pgTAP which museum day'::text) $$,
  'the open item keeps its question and loses the link'
);

select is(
  (select count(*)::int from change_log where action = 'update' and row_id = 'f4000000-0000-0000-0000-000000000052'
     and reason = 'pgTAP: free entry day (link removed: payment "pgTAP museum ticket" was deleted)'),
  1,
  'and that is logged with its own reason'
);

-- Its auto-created line goes too, and that line's stay unlinks.
select lives_ok(
  $$ select delete_payment('f4000000-0000-0000-0000-000000000032', 'pgTAP: walking instead') $$,
  'deleting the only payment on an auto-created line that a stay points at succeeds'
);

select results_eq(
  $$ select (select count(*) from budget_lines where id = 'f4000000-0000-0000-0000-000000000022')::int,
            (select budget_line_id from stays where id = 'f4000000-0000-0000-0000-000000000041') $$,
  $$ values (0, null::uuid) $$,
  'the auto-created line is gone and the stay that pointed at it is kept, unlinked'
);

select is(
  (select count(*)::int from change_log where action = 'update' and row_id = 'f4000000-0000-0000-0000-000000000041'
     and reason = 'pgTAP: walking instead (link removed: budget line "pgTAP ferry" was deleted)'),
  1,
  'the stay''s unlink is logged with its own reason'
);

-- ---------------------------------------------------------------------
-- delete_scenario_cascade(): trip-level open items survive, unlinked.
-- ---------------------------------------------------------------------

select lives_ok(
  $$ select delete_scenario_cascade('f4000000-0000-0000-0000-000000000003', 'pgTAP: dropping the scenario') $$,
  'a scenario whose line and payment an open item points at deletes'
);

select results_eq(
  $$ select related_budget_line_id, related_payment_id from open_items where id = 'f4000000-0000-0000-0000-000000000053' $$,
  $$ values (null::uuid, null::uuid) $$,
  'the trip''s open item survives the scenario, with both links cleared'
);

-- ---------------------------------------------------------------------
-- The declarations agree with the rule.
-- ---------------------------------------------------------------------

select results_eq(
  $$ select conname::text collate "default", confdeltype::text from pg_constraint
     where conname in ('stays_budget_line_id_fkey', 'movements_budget_line_id_fkey',
                       'open_items_related_budget_line_id_fkey', 'open_items_related_payment_id_fkey')
     order by conname $$,
  $$ values
       ('movements_budget_line_id_fkey'::text, 'n'::text),
       ('open_items_related_budget_line_id_fkey', 'n'),
       ('open_items_related_payment_id_fkey', 'n'),
       ('stays_budget_line_id_fkey', 'n') $$,
  'the four optional pointers are ON DELETE SET NULL'
);

select results_eq(
  $$ select conname::text collate "default", confdeltype::text from pg_constraint
     where conname in ('payments_budget_line_id_fkey', 'stays_location_id_fkey',
                       'movements_from_location_id_fkey', 'movements_to_location_id_fkey')
     order by conname $$,
  $$ values
       ('movements_from_location_id_fkey'::text, 'a'::text),
       ('movements_to_location_id_fkey', 'a'),
       ('payments_budget_line_id_fkey', 'a'),
       ('stays_location_id_fkey', 'a') $$,
  'the required pointers still refuse'
);

-- A direct delete (not through delete_budget_line) unlinks too, under
-- the reason it was given: the declaration is the backstop.
insert into stays (id, owner_id, scenario_id, location_id, start_date, nights, budget_line_id) values
  ('f4000000-0000-0000-0000-000000000043', '10000000-0000-0000-0000-000000000001',
   'f4000000-0000-0000-0000-000000000002', 'f4000000-0000-0000-0000-000000000011', '2027-08-06', 1,
   'f4000000-0000-0000-0000-000000000024');
select set_config('app.change_reason', 'pgTAP: a direct delete', true);
select lives_ok(
  $$ delete from budget_lines where id = 'f4000000-0000-0000-0000-000000000024' $$,
  'a direct delete of a line a stay points at succeeds'
);
select is(
  (select budget_line_id from stays where id = 'f4000000-0000-0000-0000-000000000043'),
  null::uuid,
  'and the stay is kept, unlinked'
);

-- ---------------------------------------------------------------------
-- Every path that deletes a payment or a line calls its hook -- where a
-- reason to refuse would go, if one ever appears.
-- ---------------------------------------------------------------------

select is_empty(
  $$ select p.oid::regprocedure::text from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.prosrc ~* 'delete\s+from\s+payments'
       and p.prosrc !~ 'before_payment_delete\(' $$,
  'every function that deletes payments calls before_payment_delete()'
);

select is_empty(
  $$ select p.oid::regprocedure::text from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.prosrc ~* 'delete\s+from\s+budget_lines'
       and p.prosrc !~ 'before_budget_line_delete\(' $$,
  'every function that deletes budget lines calls before_budget_line_delete()'
);

-- ---------------------------------------------------------------------
-- Grants.
-- ---------------------------------------------------------------------

select ok(has_function_privilege('authenticated', 'before_payment_delete(uuid, text)', 'EXECUTE')
      and has_function_privilege('authenticated', 'before_budget_line_delete(uuid, text)', 'EXECUTE'),
  'authenticated can execute both hooks (they run under the caller)');
select ok(not has_function_privilege('anon', 'before_payment_delete(uuid, text)', 'EXECUTE'),
  'anon cannot execute before_payment_delete');
select ok(not has_function_privilege('anon', 'before_budget_line_delete(uuid, text)', 'EXECUTE'),
  'anon cannot execute before_budget_line_delete');

select * from finish();
rollback;
