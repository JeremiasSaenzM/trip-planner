-- Closing a budget line gets its own field.
--
-- A line was "closed" by setting its information_state to 'historical'.
-- That put two meanings in one field: information_state says how well a
-- value is known, and a line that has actually been paid holds the most
-- certain amount in the app -- closing it that way would overwrite a
-- 'confirmed' state and the source that has to travel with it. Being
-- finished and being well-evidenced are separate facts.
--
-- budget_lines.closed_on: the day the line was finished, given by the
-- traveller (never in the future); null while it's open. Closing is
-- always explicit -- never inferred from its payments being paid:
--   - close_budget_line(): close it, on a given day.
--   - record_payment(p_closes_line => true): settle its last unsettled
--     payment and close the line in the same transaction, on the day the
--     money moved.
--   - reopen_budget_line(): its own action, to undo a close.
-- The regular update_budget_line never touches it, and the import format
-- has no operation for it: a research session can't close a line.
--
-- A closed line takes no new money: no new payment, no payment moved
-- onto or (with money paid) off it, no change to what was paid. New
-- money is a new expense with its own evidence -- a new line. Reopen to
-- correct a mistake.
--
-- Existing rows: none is closed. Production had no 'historical' line
-- when this was written, so nothing was ever closed the old way, and
-- nothing is backfilled.

alter table budget_lines add column closed_on date;

-- The one place that refuses new money on a closed line, whichever path
-- it comes by (create_payment, record_payment, update_payment_details,
-- an approved import, a raw write).
create function payments_refuse_on_closed_line()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_closed_on date;
begin
  if tg_op in ('INSERT', 'UPDATE') then
    select closed_on into v_closed_on from budget_lines where id = new.budget_line_id;
    if v_closed_on is not null and (
      tg_op = 'INSERT'
      or new.budget_line_id is distinct from old.budget_line_id
      or new.paid_amount is distinct from old.paid_amount
    ) then
      raise exception 'This budget line was closed on %: it takes no new payments. New money is a new expense -- create a new budget line for it.', v_closed_on;
    end if;
  end if;

  if tg_op = 'UPDATE' and old.paid_amount > 0 and new.budget_line_id is distinct from old.budget_line_id then
    select closed_on into v_closed_on from budget_lines where id = old.budget_line_id;
    if v_closed_on is not null then
      raise exception 'This budget line was closed on %: what was paid against it can''t change. Reopen the line to correct it.', v_closed_on;
    end if;
  end if;

  return new;
end;
$$;

-- Not on DELETE: deleting a payment is already its own explicit act with
-- a required reason (delete_payment), and delete_scenario_cascade()
-- deletes a scenario's payments before its lines -- refusing there would
-- make a scenario holding a closed line impossible to delete.
create trigger trg_payments_refuse_on_closed_line
  before insert or update on payments
  for each row execute function payments_refuse_on_closed_line();

create function close_budget_line(p_budget_line_id uuid, p_closed_on date, p_reason text)
returns budget_lines
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_existing budget_lines;
  v_row budget_lines;
begin
  if trim(coalesce(p_reason, '')) = '' then
    raise exception 'A reason is required for this change.';
  end if;
  if p_closed_on is null then
    raise exception 'Say which day the line was finished.';
  end if;
  if p_closed_on > current_date then
    raise exception 'The day a line was finished can''t be in the future.';
  end if;

  select * into v_existing from budget_lines where id = p_budget_line_id;
  if v_existing.id is null then
    raise exception 'Budget line % not found (or not yours)', p_budget_line_id;
  end if;
  if v_existing.closed_on is not null then
    raise exception 'This budget line is already closed (on %).', v_existing.closed_on;
  end if;

  perform set_config('app.change_reason', p_reason, true);

  update budget_lines set closed_on = p_closed_on where id = p_budget_line_id returning * into v_row;
  return v_row;
end;
$$;

create function reopen_budget_line(p_budget_line_id uuid, p_reason text)
returns budget_lines
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_existing budget_lines;
  v_row budget_lines;
begin
  if trim(coalesce(p_reason, '')) = '' then
    raise exception 'A reason is required for this change.';
  end if;

  select * into v_existing from budget_lines where id = p_budget_line_id;
  if v_existing.id is null then
    raise exception 'Budget line % not found (or not yours)', p_budget_line_id;
  end if;
  if v_existing.closed_on is null then
    raise exception 'This budget line isn''t closed.';
  end if;

  perform set_config('app.change_reason', p_reason, true);

  update budget_lines set closed_on = null where id = p_budget_line_id returning * into v_row;
  return v_row;
end;
$$;

revoke execute on function close_budget_line(uuid, date, text) from public, anon;
grant execute on function close_budget_line(uuid, date, text) to authenticated;
revoke execute on function reopen_budget_line(uuid, text) from public, anon;
grant execute on function reopen_budget_line(uuid, text) to authenticated;

-- record_payment: same as 20261203090000, plus p_closes_line. Only with
-- p_settles, and only for the line's last unsettled payment -- otherwise
-- the other payments would silently leave the plan; close_budget_line()
-- is the explicit way to do that. The line closes on the day the money
-- moved.
drop function record_payment(uuid, numeric, date, boolean, text);

create function record_payment(
  p_payment_id uuid,
  p_amount numeric,
  p_paid_on date,
  p_settles boolean,
  p_closes_line boolean,
  p_reason text
)
returns payments
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_existing payments;
  v_paid numeric;
  v_row payments;
begin
  if trim(coalesce(p_reason, '')) = '' then
    raise exception 'A reason is required for this change.';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'The amount paid must be more than zero.';
  end if;
  if p_paid_on is null then
    raise exception 'Say when the money was paid.';
  end if;
  if p_paid_on > current_date then
    raise exception 'The date paid can''t be in the future.';
  end if;
  if p_closes_line and not p_settles then
    raise exception 'Only a payment that settles can finish its budget line.';
  end if;

  select * into v_existing from payments where id = p_payment_id;
  if v_existing.id is null then
    raise exception 'Payment % not found (or not yours)', p_payment_id;
  end if;
  if v_existing.status = 'paid' then
    raise exception 'This payment is already settled.';
  end if;
  if v_existing.status = 'cancelled' and p_settles then
    raise exception 'A cancelled payment can''t be settled -- change its status first.';
  end if;
  if p_closes_line and exists (
    select 1 from payments
    where budget_line_id = v_existing.budget_line_id
      and id <> p_payment_id
      and status not in ('paid', 'cancelled')
  ) then
    raise exception 'Other payments on this budget line aren''t settled yet. Settle them first, or close the line from Budget lines.';
  end if;

  v_paid := v_existing.paid_amount + p_amount;

  perform set_config('app.change_reason', p_reason, true);

  update payments
  set paid_amount = v_paid,
      paid_on = greatest(coalesce(v_existing.paid_on, p_paid_on), p_paid_on),
      total_amount = case when p_settles then v_paid else total_amount end,
      share = case when p_settles then null else share end,
      status = case when p_settles then 'paid'::payment_status else status end
  where id = p_payment_id
  returning * into v_row;

  if p_closes_line then
    update budget_lines set closed_on = p_paid_on where id = v_existing.budget_line_id;
  end if;

  return v_row;
end;
$$;

revoke execute on function record_payment(uuid, numeric, date, boolean, boolean, text) from public, anon;
grant execute on function record_payment(uuid, numeric, date, boolean, boolean, text) to authenticated;
