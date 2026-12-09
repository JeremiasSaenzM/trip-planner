-- A required pointer may refuse; an optional one must unlink.
--
-- Deleting a parent that a REQUIRED pointer depends on would leave a row
-- that cannot exist, so refusing (or, for payments, naming them and
-- offering to delete them together) is right. Deleting one that only an
-- OPTIONAL pointer references leaves a perfectly valid row, so the
-- pointer is cleared and the change_log says why.
--
-- Optional pointers into budget_lines and payments, all NO ACTION until
-- now, so each one refused its parent's deletion:
--   stays.budget_line_id
--   movements.budget_line_id
--   open_items.related_budget_line_id
--   open_items.related_payment_id
-- They become ON DELETE SET NULL -- the declaration agreeing with the
-- rule -- and every function that deletes a line or a payment clears
-- them itself first, so each cleared row gets its own logged reason
-- rather than the parent's.
--
-- Required pointers are unchanged: payments.budget_line_id (NOT NULL)
-- stays NO ACTION and is offered by name (20261208090000);
-- stays.location_id and movements' two locations (NOT NULL) keep
-- refusing a location's deletion -- now naming what's in the way.
--
-- One hook per parent, called by every path that deletes it:
--   before_payment_delete(id, reason)      -- delete_payment(),
--                                             delete_budget_line(),
--                                             delete_scenario_cascade()
--   before_budget_line_delete(id, reason)  -- delete_budget_line(),
--                                             delete_payment() (its
--                                             auto-created line),
--                                             delete_scenario_cascade()
-- Today each only clears optional pointers. If a reason to refuse one of
-- these deletes ever appears, it goes in the hook, so every path asks it
-- (0310's test fails any function that deletes payments or budget lines
-- without calling the matching hook).
--
-- Removed: payment_delete_refusal() and budget_line_delete_refusal()
-- (20261208090000) -- nothing they checked refuses any more.

-- ---------------------------------------------------------------------
-- 1. The declarations
-- ---------------------------------------------------------------------

alter table stays drop constraint stays_budget_line_id_fkey;
alter table stays
  add constraint stays_budget_line_id_fkey
  foreign key (budget_line_id) references budget_lines (id) on delete set null;

alter table movements drop constraint movements_budget_line_id_fkey;
alter table movements
  add constraint movements_budget_line_id_fkey
  foreign key (budget_line_id) references budget_lines (id) on delete set null;

alter table open_items drop constraint open_items_related_budget_line_id_fkey;
alter table open_items
  add constraint open_items_related_budget_line_id_fkey
  foreign key (related_budget_line_id) references budget_lines (id) on delete set null;

alter table open_items drop constraint open_items_related_payment_id_fkey;
alter table open_items
  add constraint open_items_related_payment_id_fkey
  foreign key (related_payment_id) references payments (id) on delete set null;

-- ---------------------------------------------------------------------
-- 2. The hooks
-- ---------------------------------------------------------------------

drop function payment_delete_refusal(uuid);
drop function budget_line_delete_refusal(uuid);

create function before_payment_delete(p_payment_id uuid, p_reason text)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_description text;
  v_previous_reason text := current_setting('app.change_reason', true);
begin
  select description into v_description from payments where id = p_payment_id;
  if v_description is null then
    return;
  end if;

  perform set_config(
    'app.change_reason',
    format('%s (link removed: payment "%s" was deleted)', p_reason, v_description),
    true
  );

  update open_items set related_payment_id = null where related_payment_id = p_payment_id;

  perform set_config('app.change_reason', coalesce(v_previous_reason, ''), true);
end;
$$;

revoke execute on function before_payment_delete(uuid, text) from public, anon;
grant execute on function before_payment_delete(uuid, text) to authenticated;

create function before_budget_line_delete(p_line_id uuid, p_reason text)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_description text;
  v_previous_reason text := current_setting('app.change_reason', true);
begin
  select description into v_description from budget_lines where id = p_line_id;
  if v_description is null then
    return;
  end if;

  perform set_config(
    'app.change_reason',
    format('%s (link removed: budget line "%s" was deleted)', p_reason, v_description),
    true
  );

  update stays set budget_line_id = null where budget_line_id = p_line_id;
  update movements set budget_line_id = null where budget_line_id = p_line_id;
  update open_items set related_budget_line_id = null where related_budget_line_id = p_line_id;

  perform set_config('app.change_reason', coalesce(v_previous_reason, ''), true);
end;
$$;

revoke execute on function before_budget_line_delete(uuid, text) from public, anon;
grant execute on function before_budget_line_delete(uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- 3. delete_budget_line(): payments still offered; everything else
--    unlinks. Same signature.
-- ---------------------------------------------------------------------

create or replace function delete_budget_line(p_id uuid, p_with_payments boolean, p_reason text)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_description text;
  v_payment_count int;
  v_payment_names text;
  v_payment_id uuid;
  v_deleted_id uuid;
begin
  if trim(coalesce(p_reason, '')) = '' then
    raise exception 'A reason is required for this change.';
  end if;

  select description into v_description from budget_lines where id = p_id;
  if v_description is null then
    raise exception 'Budget line % not found (or not yours)', p_id;
  end if;

  select count(*), string_agg(format('"%s"', description), ', ' order by description)
  into v_payment_count, v_payment_names
  from payments
  where budget_line_id = p_id;

  if v_payment_count > 0 then
    if p_with_payments is null then
      raise exception 'This line has % %: %. Say whether to delete % with it.',
        v_payment_count,
        case when v_payment_count = 1 then 'payment' else 'payments' end,
        v_payment_names,
        case when v_payment_count = 1 then 'it' else 'them' end;
    end if;
    if not p_with_payments then
      raise exception 'Nothing was deleted. This line still has % %: %. Delete % with it, or delete % on the Payments page first.',
        v_payment_count,
        case when v_payment_count = 1 then 'payment' else 'payments' end,
        v_payment_names,
        case when v_payment_count = 1 then 'it' else 'them' end,
        case when v_payment_count = 1 then 'it' else 'them' end;
    end if;

    -- Deleted here rather than through delete_payment(): that also
    -- deletes an auto-created line once its last payment goes, which
    -- would remove this line before this function reached it. Each
    -- payment still goes through the same hook delete_payment() calls.
    for v_payment_id in select id from payments where budget_line_id = p_id loop
      perform before_payment_delete(v_payment_id, p_reason);
    end loop;

    perform set_config(
      'app.change_reason',
      format('%s (deleted together with its budget line "%s")', p_reason, v_description),
      true
    );
    delete from payments where budget_line_id = p_id;
  end if;

  perform before_budget_line_delete(p_id, p_reason);

  perform set_config('app.change_reason', p_reason, true);

  delete from budget_lines where id = p_id
  returning id into v_deleted_id;

  if v_deleted_id is null then
    raise exception 'Budget line % not found (or not yours)', p_id;
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 4. delete_payment(): the hook, and the hook for its auto-created line.
--    Same signature.
-- ---------------------------------------------------------------------

create or replace function delete_payment(p_payment_id uuid, p_reason text)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_budget_line_id uuid;
  v_deleted_id uuid;
  v_auto_created boolean;
begin
  if trim(coalesce(p_reason, '')) = '' then
    raise exception 'A reason is required for this change.';
  end if;

  perform before_payment_delete(p_payment_id, p_reason);

  perform set_config('app.change_reason', p_reason, true);

  delete from payments where id = p_payment_id
  returning id, budget_line_id into v_deleted_id, v_budget_line_id;

  if v_deleted_id is null then
    raise exception 'Payment % not found (or not yours)', p_payment_id;
  end if;

  select auto_created into v_auto_created from budget_lines where id = v_budget_line_id;

  if v_auto_created and not exists (select 1 from payments where budget_line_id = v_budget_line_id) then
    perform before_budget_line_delete(v_budget_line_id, p_reason);
    perform set_config('app.change_reason', p_reason, true);
    delete from budget_lines where id = v_budget_line_id;
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 5. delete_scenario_cascade(): the hooks for every payment and line it
--    deletes. Same signature.
-- ---------------------------------------------------------------------

create or replace function delete_scenario_cascade(p_id uuid, p_reason text)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_scenario scenarios;
  v_row_id uuid;
begin
  if trim(coalesce(p_reason, '')) = '' then
    raise exception 'A reason is required for this change.';
  end if;

  select * into v_scenario from scenarios where id = p_id;
  if v_scenario.id is null then
    raise exception 'Scenario % not found (or not yours)', p_id;
  end if;

  perform set_config('app.change_reason', p_reason, true);

  -- The scenario's own stays and movements go with it (they belong to
  -- it), before its budget lines so they're deleted, not just unlinked.
  delete from stays where scenario_id = p_id;
  delete from movements where scenario_id = p_id;

  -- Every payment this deletes: the scenario's own (including one on a
  -- *shared* line -- scenario_id null on the line, this scenario_id on
  -- the payment), and every payment on one of this scenario's own lines,
  -- whatever its own scenario_id.
  for v_row_id in
    select id from payments
    where scenario_id = p_id
       or budget_line_id in (select id from budget_lines where scenario_id = p_id)
  loop
    perform before_payment_delete(v_row_id, p_reason);
  end loop;
  delete from payments where scenario_id = p_id;
  delete from payments
  where budget_line_id in (select id from budget_lines where scenario_id = p_id);

  -- Cascades flight_segments.
  delete from flight_options where scenario_id = p_id;

  -- Open items are trip-level and survive the scenario: their pointers
  -- at its lines are cleared, each logged.
  for v_row_id in select id from budget_lines where scenario_id = p_id loop
    perform before_budget_line_delete(v_row_id, p_reason);
  end loop;
  delete from budget_lines where scenario_id = p_id;

  delete from scenarios where id = p_id;
end;
$$;

-- ---------------------------------------------------------------------
-- 6. delete_location(): still refuses (stays and movements need a
--    place), now naming what's in the way. Same signature.
-- ---------------------------------------------------------------------

create or replace function delete_location(p_id uuid, p_reason text)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_name text;
  v_in_the_way text;
  v_deleted_id uuid;
begin
  if trim(coalesce(p_reason, '')) = '' then
    raise exception 'A reason is required for this change.';
  end if;

  select name into v_name from locations where id = p_id;
  if v_name is null then
    raise exception 'Location % not found (or not yours)', p_id;
  end if;

  select string_agg(item, '; ' order by kind_order, sort_key)
  into v_in_the_way
  from (
    select 1 as kind_order,
           s.start_date::text as sort_key,
           format(
             'the stay from %s (%s %s) in %s — %s',
             to_char(s.start_date, 'FMDD Mon YYYY'),
             s.nights,
             case when s.nights = 1 then 'night' else 'nights' end,
             t.name,
             sc.name
           ) as item
    from stays s
    join scenarios sc on sc.id = s.scenario_id
    join trips t on t.id = sc.trip_id
    where s.location_id = p_id
    union all
    select 2,
           m.depart_date::text || lpad(m.sequence::text, 5, '0'),
           format(
             'movement %s: %s → %s, %s in %s — %s',
             m.sequence,
             coalesce(lf.name, m.from_location),
             coalesce(lt.name, m.to_location),
             to_char(m.depart_date, 'FMDD Mon YYYY'),
             t.name,
             sc.name
           )
    from movements m
    join scenarios sc on sc.id = m.scenario_id
    join trips t on t.id = sc.trip_id
    left join locations lf on lf.id = m.from_location_id
    left join locations lt on lt.id = m.to_location_id
    where m.from_location_id = p_id or m.to_location_id = p_id
  ) in_the_way;

  if v_in_the_way is not null then
    raise exception '"%" is still used by %. Point those at another place, or remove them, first -- a stay or movement can''t exist without one.',
      v_name, v_in_the_way;
  end if;

  perform set_config('app.change_reason', p_reason, true);

  delete from locations where id = p_id
  returning id into v_deleted_id;

  if v_deleted_id is null then
    raise exception 'Location % not found (or not yours)', p_id;
  end if;
end;
$$;
