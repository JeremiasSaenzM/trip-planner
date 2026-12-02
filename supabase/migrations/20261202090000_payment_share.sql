-- A planned payment stores a SHARE of its budget line, not an amount.
--
-- Until now every payment stored total_amount. On a placeholder (planned,
-- amount not confirmed) that figure was a copy of its line's target taken
-- when the payment was created, and nothing kept the two in step: raise
-- the line's target and the payment kept the old figure, stale at Target
-- and scaled by the wrong ratio at Minimum and Conservative.
--
-- Now a payment's amount is stored in exactly one of two columns, and
-- which one is decided by the same rule paymentAmountIsFixed()
-- (src/lib/domain/build-obligations.ts) already used for display:
--
--   share         -- planned, amount not confirmed: a placeholder. 1.0
--                    covers the whole line, 0.3 is a 30% deposit. Its
--                    amount at any basis is the line's figure there times
--                    the share, so there is nothing to go stale.
--   total_amount  -- committed or paid, or an amount that is confirmed: a
--                    real figure (money promised, or money that left an
--                    account), the same at every basis.
--
-- A cancelled payment keeps whichever it had.

alter table payments add column share numeric(7, 6);
alter table payments alter column total_amount drop not null;

alter table payments add constraint payments_share_range
  check (share is null or (share > 0 and share <= 1));

-- The audit trigger (change_log_capture()) requires a reason for every
-- UPDATE. Set once, it holds for the rest of this migration's
-- transaction. Not actor = 'seed': these are real rows, and change_log
-- should say what actually happened to them (each row's old_data keeps
-- the total_amount it had).
select set_config('app.change_reason',
  'Payment share migration (20261202090000): a planned payment now stores its share of its budget line '
  || '(total_amount / the line''s amount_target) instead of a copy of the target figure', true);

-- Only placeholders change. A payment in another currency than its line
-- can't be expressed as a share of it, and a line with no target has no
-- figure to take a share of; both are left out here so the constraint
-- below refuses the whole migration instead of guessing.
update payments p
set share = round(p.total_amount / bl.amount_target, 6),
    total_amount = null
from budget_lines bl
where bl.id = p.budget_line_id
  and p.status = 'planned'
  and p.information_state <> 'confirmed'
  and p.currency = bl.currency
  and bl.amount_target > 0;

-- Self-verifying: added after the backfill, so any row the update above
-- didn't (or couldn't) convert fails the migration loudly, and a share
-- over 1 fails payments_share_range above.
alter table payments add constraint payments_share_or_total
  check ((share is null) <> (total_amount is null));
alter table payments add constraint payments_share_only_while_placeholder
  check (
    status = 'cancelled'
    or (share is not null) = (status = 'planned' and information_state <> 'confirmed')
  );

-- create_payment: a new payment is always planned, its amount an
-- estimate, so it is always a placeholder and stores a share.
--   - No budget line given: the line is created from p_total_amount (all
--     three figures, as before), and the payment covers all of it.
--   - Attaching to an existing line: p_share says how much of it this
--     payment covers, and the payment takes the line's currency -- a
--     share of a line is in the line's currency. An amount is refused
--     here rather than quietly turned into a share, because that
--     conversion is exactly the copied-from-a-column figure this
--     migration removes.
drop function create_payment(
  uuid, uuid, uuid, budget_category, text, text, numeric, refundability, date, payment_timing, date
);

create function create_payment(
  p_trip_id uuid,
  p_scenario_id uuid,
  p_budget_line_id uuid,
  p_category budget_category,
  p_description text,
  p_currency text,
  p_total_amount numeric,
  p_share numeric,
  p_refundability refundability,
  p_cancellation_deadline date,
  p_timing_type payment_timing,
  p_due_date date
)
returns payments
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_budget_line_id uuid := p_budget_line_id;
  v_share numeric := p_share;
  v_currency text := p_currency;
  v_row payments;
begin
  if v_budget_line_id is null then
    if p_category is null then
      raise exception 'A budget category is required when creating a new budget line for this payment.';
    end if;
    if p_total_amount is null or p_total_amount <= 0 then
      raise exception 'An amount is required when creating a new budget line for this payment.';
    end if;

    insert into budget_lines (
      trip_id, scenario_id, category, description,
      amount_min, amount_target, amount_conservative, currency,
      information_state, auto_created
    ) values (
      p_trip_id, p_scenario_id, p_category, p_description,
      p_total_amount, p_total_amount, p_total_amount, p_currency,
      'estimate', true
    )
    returning id into v_budget_line_id;

    v_share := 1;
  else
    if p_total_amount is not null then
      raise exception 'A payment attached to an existing budget line takes a share of that line, not an amount.';
    end if;
    if p_share is null then
      raise exception 'Say what share of the budget line this payment covers (1 is all of it).';
    end if;

    select currency into v_currency from budget_lines where id = v_budget_line_id;
    if v_currency is null then
      raise exception 'Budget line % not found (or not yours)', v_budget_line_id;
    end if;
  end if;

  insert into payments (
    budget_line_id, scenario_id, description, share, currency,
    refundability, cancellation_deadline, timing_type, due_date
  ) values (
    v_budget_line_id, p_scenario_id, p_description, v_share, v_currency,
    p_refundability, p_cancellation_deadline, p_timing_type, p_due_date
  )
  returning * into v_row;

  return v_row;
end;
$$;

revoke execute on function create_payment(
  uuid, uuid, uuid, budget_category, text, text, numeric, numeric, refundability, date, payment_timing, date
) from public, anon;
grant execute on function create_payment(
  uuid, uuid, uuid, budget_category, text, text, numeric, numeric, refundability, date, payment_timing, date
) to authenticated;

-- Whether a payment row with this status and information state stores a
-- real amount (true) or a share (false) -- payments_share_only_while_
-- placeholder's rule, in one place for the RPCs below.
create function payment_amount_is_fixed(p_status payment_status, p_information_state info_state)
returns boolean
language sql
immutable
set search_path = public, pg_temp
as $$
  select p_status in ('committed', 'paid') or p_information_state = 'confirmed';
$$;

-- Moving between "follows its line" and "a real figure" needs the figure
-- the row is moving to. Whichever of p_total_amount / p_share the new
-- state doesn't use is ignored, so a caller passing the row's current
-- values (the proposal path does) doesn't have to know which applies.
-- Neither is ever filled in from the other: a booked amount is what the
-- traveller says it was, never the share times a basis.
create function payment_amount_columns(
  p_existing payments,
  p_status payment_status,
  p_information_state info_state,
  p_total_amount numeric,
  p_share numeric,
  out total_amount numeric,
  out share numeric
)
language plpgsql
stable
set search_path = public, pg_temp
as $$
begin
  if p_status = 'cancelled' then
    -- Cancelled keeps whatever it had.
    total_amount := p_existing.total_amount;
    share := p_existing.share;
  elsif payment_amount_is_fixed(p_status, p_information_state) then
    total_amount := coalesce(p_total_amount, p_existing.total_amount);
    share := null;
    if total_amount is null then
      raise exception 'A committed, paid or confirmed payment needs its real amount -- enter what it was booked or quoted at.';
    end if;
  else
    share := coalesce(p_share, p_existing.share);
    total_amount := null;
    if share is null then
      raise exception 'A planned payment follows its budget line -- say what share of the line it covers (1 is all of it).';
    end if;
  end if;
end;
$$;

revoke execute on function payment_amount_columns(payments, payment_status, info_state, numeric, numeric)
  from public, anon;
grant execute on function payment_amount_columns(payments, payment_status, info_state, numeric, numeric)
  to authenticated;

drop function update_payment_status(uuid, payment_status, text);

create function update_payment_status(
  p_payment_id uuid,
  p_status payment_status,
  p_total_amount numeric,
  p_share numeric,
  p_reason text
)
returns payments
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_existing payments;
  v_amounts record;
  v_row payments;
begin
  if trim(coalesce(p_reason, '')) = '' then
    raise exception 'A reason is required for this change.';
  end if;

  select * into v_existing from payments where id = p_payment_id;
  if v_existing.id is null then
    raise exception 'Payment % not found (or not yours)', p_payment_id;
  end if;

  select * into v_amounts
  from payment_amount_columns(v_existing, p_status, v_existing.information_state, p_total_amount, p_share);

  perform set_config('app.change_reason', p_reason, true);

  update payments
  set status = p_status,
      total_amount = v_amounts.total_amount,
      share = v_amounts.share
  where id = p_payment_id
  returning * into v_row;

  return v_row;
end;
$$;

revoke execute on function update_payment_status(uuid, payment_status, numeric, numeric, text) from public, anon;
grant execute on function update_payment_status(uuid, payment_status, numeric, numeric, text) to authenticated;

drop function update_payment_details(
  uuid, text, numeric, text, date, date, info_state, uuid, payment_timing, info_state, uuid, refundability, text
);

create function update_payment_details(
  p_payment_id uuid,
  p_description text,
  p_total_amount numeric,
  p_share numeric,
  p_currency text,
  p_due_date date,
  p_cancellation_deadline date,
  p_dates_state info_state,
  p_dates_source_id uuid,
  p_timing_type payment_timing,
  p_information_state info_state,
  p_source_id uuid,
  p_refundability refundability,
  p_reason text
)
returns payments
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_existing payments;
  v_amounts record;
  v_line_currency text;
  v_row payments;
begin
  if trim(coalesce(p_reason, '')) = '' then
    raise exception 'A reason is required for this change.';
  end if;

  select * into v_existing from payments where id = p_payment_id;
  if v_existing.id is null then
    raise exception 'Payment % not found (or not yours)', p_payment_id;
  end if;

  select * into v_amounts
  from payment_amount_columns(v_existing, v_existing.status, p_information_state, p_total_amount, p_share);

  -- A share of a line is in the line's currency.
  if v_amounts.share is not null then
    select currency into v_line_currency from budget_lines where id = v_existing.budget_line_id;
    if p_currency <> v_line_currency then
      raise exception 'A payment that follows its budget line is in the line''s currency (%). Confirm the amount to record it in another currency.', v_line_currency;
    end if;
  end if;

  perform set_config('app.change_reason', p_reason, true);

  update payments
  set description = p_description,
      total_amount = v_amounts.total_amount,
      share = v_amounts.share,
      currency = p_currency,
      due_date = p_due_date,
      cancellation_deadline = p_cancellation_deadline,
      dates_state = p_dates_state,
      dates_source_id = p_dates_source_id,
      timing_type = p_timing_type,
      information_state = p_information_state,
      source_id = p_source_id,
      refundability = p_refundability
  where id = p_payment_id
  returning * into v_row;

  return v_row;
end;
$$;

revoke execute on function update_payment_details(
  uuid, text, numeric, numeric, text, date, date, info_state, uuid, payment_timing, info_state, uuid, refundability, text
) from public, anon;
grant execute on function update_payment_details(
  uuid, text, numeric, numeric, text, date, date, info_state, uuid, payment_timing, info_state, uuid, refundability, text
) to authenticated;
