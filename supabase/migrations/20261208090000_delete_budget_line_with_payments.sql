-- Deleting a budget line that has payments: offered, not refused -- and
-- the database's own declaration made to agree with the rule.
--
-- 1. payments.budget_line_id was ON DELETE CASCADE while stays, movements
--    and open_items on the same parent were NO ACTION: three children, two
--    behaviours, nobody decided. With the cascade, any path that deleted a
--    line with a reason took its payments under that reason, never naming
--    them; delete_budget_line() was the only thing stopping it, by checking
--    first. Now the database refuses too: a line's payments go only when
--    something deletes them on purpose.
--
-- 2. Two helpers, so every path that deletes the same kind of row asks the
--    same question:
--      payment_delete_refusal()     -- may this payment be deleted? Asked
--                                      by delete_payment() and by
--                                      delete_budget_line() for each of
--                                      the line's payments.
--      budget_line_delete_refusal() -- what that isn't money still points
--                                      at this line, by name.
--    Each returns a sentence saying what's in the way, or null.
--
-- 3. delete_budget_line(id, with_payments, reason): with_payments true
--    deletes the line's payments and the line in one transaction; each
--    payment's change_log entry carries the reason plus a note that it
--    went with its line. Stays, movements and open items still refuse --
--    they point at the line, they aren't part of it -- now by name.
--
-- 4. delete_scenario_cascade() relied on the cascade for a payment on one
--    of the scenario's lines whose own scenario_id is null. It now deletes
--    those explicitly, before the lines: the same behaviour, stated.

-- ---------------------------------------------------------------------
-- 1. The declaration
-- ---------------------------------------------------------------------

alter table payments drop constraint payments_budget_line_id_fkey;
alter table payments
  add constraint payments_budget_line_id_fkey
  foreign key (budget_line_id) references budget_lines (id);

-- ---------------------------------------------------------------------
-- 2. The helpers
-- ---------------------------------------------------------------------

create or replace function payment_delete_refusal(p_payment_id uuid)
returns text
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
declare
  v_description text;
  v_items text;
  v_count int;
begin
  select description into v_description from payments where id = p_payment_id;
  if v_description is null then
    return null;
  end if;

  select string_agg(format('"%s"', title), ', ' order by title), count(*)
  into v_items, v_count
  from open_items
  where related_payment_id = p_payment_id;

  if v_count > 0 then
    return format(
      '"%s" can''t be deleted while %s %s still %s at it. Change or remove %s first.',
      v_description,
      case when v_count = 1 then 'open item' else 'open items' end,
      v_items,
      case when v_count = 1 then 'points' else 'point' end,
      case when v_count = 1 then 'that open item' else 'those open items' end
    );
  end if;

  return null;
end;
$$;

revoke execute on function payment_delete_refusal(uuid) from public, anon;
grant execute on function payment_delete_refusal(uuid) to authenticated;

create or replace function budget_line_delete_refusal(p_line_id uuid)
returns text
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
declare
  v_in_the_way text;
begin
  select string_agg(item, '; ' order by kind_order, sort_key)
  into v_in_the_way
  from (
    select 1 as kind_order,
           s.start_date::text as sort_key,
           format(
             'the stay in %s from %s (%s %s)',
             coalesce(l.name, s.location),
             to_char(s.start_date, 'FMDD Mon YYYY'),
             s.nights,
             case when s.nights = 1 then 'night' else 'nights' end
           ) as item
    from stays s
    left join locations l on l.id = s.location_id
    where s.budget_line_id = p_line_id
    union all
    select 2,
           lpad(m.sequence::text, 5, '0'),
           format(
             'movement %s: %s → %s%s',
             m.sequence,
             coalesce(lf.name, m.from_location),
             coalesce(lt.name, m.to_location),
             case when m.depart_date is null then '' else ', ' || to_char(m.depart_date, 'FMDD Mon YYYY') end
           )
    from movements m
    left join locations lf on lf.id = m.from_location_id
    left join locations lt on lt.id = m.to_location_id
    where m.budget_line_id = p_line_id
    union all
    select 3, o.title, format('open item "%s"', o.title)
    from open_items o
    where o.related_budget_line_id = p_line_id
  ) in_the_way;

  if v_in_the_way is null then
    return null;
  end if;

  return format(
    'This budget line is still used by %s. Point those at another line, or remove them, first -- they''re not part of the line, so they''re never deleted with it.',
    v_in_the_way
  );
end;
$$;

revoke execute on function budget_line_delete_refusal(uuid) from public, anon;
grant execute on function budget_line_delete_refusal(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 3. delete_budget_line(): payments offered, not refused
-- ---------------------------------------------------------------------

drop function delete_budget_line(uuid, text);

create function delete_budget_line(p_id uuid, p_with_payments boolean, p_reason text)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_description text;
  v_payment_count int;
  v_payment_names text;
  v_refusal text;
  v_payment_refusals text;
  v_deleted_id uuid;
begin
  if trim(coalesce(p_reason, '')) = '' then
    raise exception 'A reason is required for this change.';
  end if;

  select description into v_description from budget_lines where id = p_id;
  if v_description is null then
    raise exception 'Budget line % not found (or not yours)', p_id;
  end if;

  v_refusal := budget_line_delete_refusal(p_id);
  if v_refusal is not null then
    raise exception '%', v_refusal;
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

    -- The same question delete_payment() asks, for each one.
    select string_agg(payment_delete_refusal(id), ' ' order by description)
    into v_payment_refusals
    from payments
    where budget_line_id = p_id;
    if v_payment_refusals is not null then
      raise exception '%', v_payment_refusals;
    end if;

    -- Deleted here rather than through delete_payment(): that also
    -- deletes an auto-created line once its last payment goes, which
    -- would remove this line before this function reached it. The
    -- question of whether each may go is the shared one above; the log
    -- is the change_log trigger, which every delete passes through.
    perform set_config(
      'app.change_reason',
      format('%s (deleted together with its budget line "%s")', p_reason, v_description),
      true
    );
    delete from payments where budget_line_id = p_id;
  end if;

  perform set_config('app.change_reason', p_reason, true);

  delete from budget_lines where id = p_id
  returning id into v_deleted_id;

  if v_deleted_id is null then
    raise exception 'Budget line % not found (or not yours)', p_id;
  end if;
end;
$$;

revoke execute on function delete_budget_line(uuid, boolean, text) from public, anon;
grant execute on function delete_budget_line(uuid, boolean, text) to authenticated;

-- ---------------------------------------------------------------------
-- delete_payment(): asks the shared question first. Same signature.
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
  v_refusal text;
begin
  if trim(coalesce(p_reason, '')) = '' then
    raise exception 'A reason is required for this change.';
  end if;

  v_refusal := payment_delete_refusal(p_payment_id);
  if v_refusal is not null then
    raise exception '%', v_refusal;
  end if;

  perform set_config('app.change_reason', p_reason, true);

  delete from payments where id = p_payment_id
  returning id, budget_line_id into v_deleted_id, v_budget_line_id;

  if v_deleted_id is null then
    raise exception 'Payment % not found (or not yours)', p_payment_id;
  end if;

  select auto_created into v_auto_created from budget_lines where id = v_budget_line_id;

  if v_auto_created and not exists (select 1 from payments where budget_line_id = v_budget_line_id) then
    delete from budget_lines where id = v_budget_line_id;
  end if;
end;
$$;

revoke execute on function delete_payment(uuid, text) from public, anon;
grant execute on function delete_payment(uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- 4. delete_scenario_cascade(): the dependency stated. Same signature.
-- ---------------------------------------------------------------------

create or replace function delete_scenario_cascade(p_id uuid, p_reason text)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_scenario scenarios;
begin
  if trim(coalesce(p_reason, '')) = '' then
    raise exception 'A reason is required for this change.';
  end if;

  select * into v_scenario from scenarios where id = p_id;
  if v_scenario.id is null then
    raise exception 'Scenario % not found (or not yours)', p_id;
  end if;

  perform set_config('app.change_reason', p_reason, true);

  -- Before budget_lines: stays/movements.budget_line_id has no cascade
  -- of its own, so deleting a budget line a surviving stay or movement
  -- still points at would fail on that foreign key.
  delete from stays where scenario_id = p_id;
  delete from movements where scenario_id = p_id;

  -- Before budget_lines too, so a payment on a *shared* budget line
  -- (scenario_id null on the line, but this scenario_id on the
  -- payment) is caught here rather than surviving the line it's priced
  -- against staying put.
  delete from payments where scenario_id = p_id;

  -- And every payment on one of this scenario's own lines, whatever its
  -- own scenario_id (null on the payment, the line's scenario_id set to
  -- this scenario). This used to happen implicitly, through
  -- payments.budget_line_id's ON DELETE CASCADE; that cascade is gone
  -- (20261208090000), so it's stated here.
  delete from payments
  where budget_line_id in (select id from budget_lines where scenario_id = p_id);

  -- Cascades flight_segments.
  delete from flight_options where scenario_id = p_id;

  delete from budget_lines where scenario_id = p_id;

  delete from scenarios where id = p_id;
end;
$$;

revoke execute on function delete_scenario_cascade(uuid, text) from public, anon;
grant execute on function delete_scenario_cascade(uuid, text) to authenticated;
