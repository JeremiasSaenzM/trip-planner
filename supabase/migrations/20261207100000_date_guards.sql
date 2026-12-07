-- Dates that can't contradict the dates they depend on.
--
-- A budget line was closed on 2026-03-11 though the payment that
-- finished it was paid on 2026-11-30: close_budget_line() only checked
-- "not in the future". And observation dates -- when a source, a fare,
-- an accommodation rate or an observed FX rate was seen -- had no
-- future check outside the source form.
--
-- "Today" is UTC, as for savings_entries_recorded_on_not_future
-- (20261014200000): current_date follows the session's time zone.
--
-- Stays and movements outside the travel window are deliberately NOT
-- refused: Phase 6.4's checks surface them as warnings, never blocks.

-- ---------------------------------------------------------------------
-- A line's closing date: not in the future, and not before any day
-- money moved for one of its payments.
--
-- A trigger rather than checks inside close_budget_line(), so every path
-- that sets closed_on -- close_budget_line(), record_payment() finishing
-- the line, a direct write -- is held to the same rule, the same way
-- payments_refuse_on_closed_line holds every path that adds money.
-- Checked only when closed_on is set or changed, so rows already stored
-- aren't re-judged by an unrelated edit.
-- ---------------------------------------------------------------------
create function budget_lines_closed_on_consistent()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_undated text;
  v_latest_description text;
  v_latest_paid_on date;
begin
  if new.closed_on is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.closed_on is not distinct from new.closed_on then
    return new;
  end if;

  if new.closed_on > (now() at time zone 'utc')::date then
    raise exception 'The day a line was finished can''t be in the future.';
  end if;

  -- A payment with money paid but no date can't be checked against: say
  -- so rather than let a closing date slip past it.
  select description into v_undated
  from payments
  where budget_line_id = new.id and paid_amount > 0 and paid_on is null
  order by created_at
  limit 1;
  if v_undated is not null then
    raise exception 'Add the date paid to "%" first, so the closing date can be checked against it.', v_undated;
  end if;

  select description, paid_on into v_latest_description, v_latest_paid_on
  from payments
  where budget_line_id = new.id and paid_on is not null
  order by paid_on desc, created_at
  limit 1;
  if v_latest_paid_on is not null and new.closed_on < v_latest_paid_on then
    raise exception 'This line can''t be closed on %: "%" was paid on %, after it. A line is finished no earlier than the last money paid for it.',
      to_char(new.closed_on, 'FMDD Mon YYYY'), v_latest_description, to_char(v_latest_paid_on, 'FMDD Mon YYYY');
  end if;

  return new;
end;
$$;

create trigger trg_budget_lines_closed_on_consistent
  before insert or update of closed_on on budget_lines
  for each row execute function budget_lines_closed_on_consistent();

-- ---------------------------------------------------------------------
-- The reverse: a payment's date paid can't move past the day its line
-- was closed. Checked only when paid_on changes.
-- ---------------------------------------------------------------------
create function payments_paid_on_within_closed_line()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_closed_on date;
begin
  if new.paid_on is null or old.paid_on is not distinct from new.paid_on then
    return new;
  end if;
  -- New money on a closed line is payments_refuse_on_closed_line's
  -- refusal ("takes no new payments -- create a new line"), which fires
  -- after this one: leave it to say so.
  if new.paid_amount is distinct from old.paid_amount then
    return new;
  end if;

  select closed_on into v_closed_on from budget_lines where id = new.budget_line_id;
  if v_closed_on is not null and new.paid_on > v_closed_on then
    raise exception 'Its budget line was closed on %, before %. Reopen the line first, then close it again on the right day.',
      to_char(v_closed_on, 'FMDD Mon YYYY'), to_char(new.paid_on, 'FMDD Mon YYYY');
  end if;

  return new;
end;
$$;

create trigger trg_payments_paid_on_within_closed_line
  before update of paid_on on payments
  for each row execute function payments_paid_on_within_closed_line();

-- record_payment: same as 20261207090000, except a line it finishes
-- closes on the payment's resulting date paid.
create or replace function record_payment(
  p_payment_id uuid,
  p_amount numeric,
  p_paid_on date,
  p_settles boolean,
  p_closes_line boolean,
  p_from_savings boolean,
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
  if p_from_savings is null then
    raise exception 'Say whether this came out of money set aside.';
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

  -- There's no pot to draw from when the trip has no savings recorded:
  -- the answer can only be "not from savings".
  if p_from_savings and not exists (
    select 1 from savings_entries s
    join budget_lines b on b.trip_id = s.trip_id
    where b.id = v_existing.budget_line_id
  ) then
    raise exception 'No money set aside is recorded for this trip, so this can''t have come out of it. Record the savings first, or say it was paid from elsewhere.';
  end if;

  v_paid := v_existing.paid_amount + p_amount;

  perform set_config('app.change_reason', p_reason, true);

  update payments
  set paid_amount = v_paid,
      paid_from_savings = paid_from_savings + case when p_from_savings then p_amount else 0 end,
      paid_on = greatest(coalesce(v_existing.paid_on, p_paid_on), p_paid_on),
      total_amount = case when p_settles then v_paid else total_amount end,
      share = case when p_settles then null else share end,
      status = case when p_settles then 'paid'::payment_status else status end,
      -- Settled: what was paid is a fact, evidenced by this recording.
      information_state = case when p_settles then 'confirmed'::info_state else information_state end
  where id = p_payment_id
  returning * into v_row;

  -- On the payment's own date paid -- the latest day its money moved --
  -- not this recording's: an older receipt recorded last must not close
  -- the line before money that moved later.
  if p_closes_line then
    update budget_lines set closed_on = v_row.paid_on where id = v_existing.budget_line_id;
  end if;

  return v_row;
end;
$$;
revoke execute on function record_payment(uuid, numeric, date, boolean, boolean, boolean, text) from public, anon;
grant execute on function record_payment(uuid, numeric, date, boolean, boolean, boolean, text) to authenticated;

-- ---------------------------------------------------------------------
-- When something was observed can't be after today. Checked read-only in
-- production before this migration: no existing row breaks any of these.
-- A planning FX rate is an assumption, not an observation, so only
-- observed rates are held to it.
-- ---------------------------------------------------------------------
alter table sources
  add constraint sources_observed_on_not_future
    check (observed_on <= (now() at time zone 'utc')::date);
alter table flight_options
  add constraint flight_options_observed_on_not_future
    check (observed_on <= (now() at time zone 'utc')::date);
alter table accommodation_options
  add constraint accommodation_options_observed_on_not_future
    check (observed_on <= (now() at time zone 'utc')::date);
alter table fx_rates
  add constraint fx_rates_observed_rate_date_not_future
    check (rate_kind <> 'observed' or rate_date <= (now() at time zone 'utc')::date);
