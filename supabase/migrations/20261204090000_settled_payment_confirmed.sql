-- A settled payment's amount is confirmed, and its evidence is the
-- settlement itself.
--
-- A source answers where a figure came from in the world -- provider,
-- tier, URL, observation date: a research artifact. Money leaving the
-- traveller's account is not research, and forcing it into sources would
-- mean inventing a source row, which is what "confirmed needs a source"
-- exists to prevent. A settled payment's evidence is the recording: the
-- traveller's statement that they paid it, with its date, amount and
-- reason, kept in change_log. Two kinds of evidence, not one kind with a
-- loophole.
--
-- Until now a settled payment kept whatever state its planned figure had
-- (often 'estimate'): the row said the money had gone and that the
-- figure was a guess.

alter table payments drop constraint payments_confirmed_needs_source;
alter table payments add constraint payments_confirmed_needs_source
  check (
    information_state <> 'confirmed'
    or source_id is not null
    or (status = 'paid' and paid_on is not null)
  );

-- Guard, not a data change: a settled payment with a recorded date
-- becomes confirmed. Matches nothing in production today (its one paid
-- row has no date yet -- "Add date paid" confirms it, below) and nothing
-- in a fresh database (migrations run before the seed). The paid_on
-- condition is what keeps it from setting a row into a state the
-- constraint above forbids.
select set_config('app.change_reason', 'A settled payment''s amount is confirmed by its recording', true);
update payments
set information_state = 'confirmed'
where status = 'paid' and paid_on is not null and information_state <> 'confirmed';

-- record_payment: same as 20261203100000, plus settling confirms the
-- amount (paid_on is always set here, so the constraint holds).
create or replace function record_payment(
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
      status = case when p_settles then 'paid'::payment_status else status end,
      -- Settled: what was paid is a fact, evidenced by this recording.
      information_state = case when p_settles then 'confirmed'::info_state else information_state end
  where id = p_payment_id
  returning * into v_row;

  if p_closes_line then
    update budget_lines set closed_on = p_paid_on where id = v_existing.budget_line_id;
  end if;

  return v_row;
end;
$$;

-- set_payment_paid_on: same as 20261203090000, plus adding the date to a
-- settled payment confirms its amount -- the settlement's evidence is
-- now complete.
create or replace function set_payment_paid_on(p_payment_id uuid, p_paid_on date, p_reason text)
returns payments
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_existing payments;
  v_row payments;
begin
  if trim(coalesce(p_reason, '')) = '' then
    raise exception 'A reason is required for this change.';
  end if;
  -- Never cleared: a confirmed settled payment with no source rests on
  -- this date.
  if p_paid_on is null then
    raise exception 'Say when the money was paid.';
  end if;
  if p_paid_on > current_date then
    raise exception 'The date paid can''t be in the future.';
  end if;

  select * into v_existing from payments where id = p_payment_id;
  if v_existing.id is null then
    raise exception 'Payment % not found (or not yours)', p_payment_id;
  end if;
  if v_existing.paid_amount <= 0 then
    raise exception 'Nothing has been paid on this payment yet -- record a payment instead.';
  end if;

  perform set_config('app.change_reason', p_reason, true);

  update payments
  set paid_on = p_paid_on,
      information_state = case when status = 'paid' then 'confirmed'::info_state else information_state end
  where id = p_payment_id
  returning * into v_row;
  return v_row;
end;
$$;

-- update_payment_status: same as 20261202100000, plus a settled payment
-- whose confirmation rests on its recording alone can't leave 'paid':
-- its state would claim evidence that no longer applies. There is no
-- un-settle path; a mistyped settlement is corrected by deleting the
-- payment and recording a new one (CLAUDE.md).
create or replace function update_payment_status(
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

  if p_status = 'paid' and v_existing.status <> 'paid' then
    raise exception 'To mark a payment paid, record what was actually paid (Record payment).';
  end if;

  if v_existing.status = 'paid' and p_status <> 'paid'
     and v_existing.information_state = 'confirmed' and v_existing.source_id is null then
    raise exception 'This payment''s amount is confirmed by its settlement, so it can''t leave Paid. Attach a source to its amount first. A mistyped settlement is corrected by deleting the payment and recording a new one.';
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

-- update_payment_details: same as 20261202090000, plus a settled
-- payment's information state can't change (attaching a source can).
create or replace function update_payment_details(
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

  if v_existing.status = 'paid' then
    if p_information_state <> v_existing.information_state then
      raise exception 'A settled payment''s information state can''t change -- what was paid is a fact. You can attach a source to it.';
    end if;
    if p_information_state = 'confirmed' and p_source_id is null and v_existing.paid_on is null then
      raise exception 'This amount is confirmed by its source until the date paid is recorded -- add the date paid before removing the source.';
    end if;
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

-- create or replace keeps each function's existing grants; restated so
-- this file stands on its own.
revoke execute on function record_payment(uuid, numeric, date, boolean, boolean, text) from public, anon;
grant execute on function record_payment(uuid, numeric, date, boolean, boolean, text) to authenticated;
revoke execute on function set_payment_paid_on(uuid, date, text) from public, anon;
grant execute on function set_payment_paid_on(uuid, date, text) to authenticated;
revoke execute on function update_payment_status(uuid, payment_status, numeric, numeric, text) from public, anon;
grant execute on function update_payment_status(uuid, payment_status, numeric, numeric, text) to authenticated;
revoke execute on function update_payment_details(
  uuid, text, numeric, numeric, text, date, date, info_state, uuid, payment_timing, info_state, uuid, refundability, text
) from public, anon;
grant execute on function update_payment_details(
  uuid, text, numeric, numeric, text, date, date, info_state, uuid, payment_timing, info_state, uuid, refundability, text
) to authenticated;
