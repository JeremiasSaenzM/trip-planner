-- When the money actually moved.
--
-- A payment could say how much was paid and towards what, but not when:
-- record_payment took no date, so the only trace of the day money left
-- the account was prose inside the reason, and change_log's own
-- timestamp is the day it was typed in -- not the same thing.
--
-- payments.paid_on: the day of the most recent payment recorded against
-- it (for a settled payment, the day it was settled). record_payment
-- takes the date from the traveller, never in the future. A payment
-- recorded out of order (an earlier instalment entered later) doesn't
-- move paid_on backwards: it's the latest day money moved.
--
-- Each instalment's own date: change_log already writes one row per
-- recording with the whole row before and after, so every recording's
-- paid_on and the paid_amount it added are in that history. No new
-- table.
--
-- Existing rows: paid_on stays null -- a date nobody recorded isn't
-- invented here. The payments page says "date not recorded" for those,
-- and set_payment_paid_on() lets the traveller add it.

alter table payments add column paid_on date;

-- A date of payment with nothing paid would describe money that never
-- moved.
alter table payments add constraint payments_paid_on_needs_paid
  check (paid_on is null or paid_amount > 0);

drop function record_payment(uuid, numeric, boolean, text);

create function record_payment(
  p_payment_id uuid,
  p_amount numeric,
  p_paid_on date,
  p_settles boolean,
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

  return v_row;
end;
$$;

revoke execute on function record_payment(uuid, numeric, date, boolean, text) from public, anon;
grant execute on function record_payment(uuid, numeric, date, boolean, text) to authenticated;

-- Correcting the date: for a payment recorded before paid_on existed, or
-- recorded with the wrong day. Only on a payment with money paid against
-- it; the amount isn't touched.
create function set_payment_paid_on(p_payment_id uuid, p_paid_on date, p_reason text)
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

  update payments set paid_on = p_paid_on where id = p_payment_id returning * into v_row;
  return v_row;
end;
$$;

revoke execute on function set_payment_paid_on(uuid, date, text) from public, anon;
grant execute on function set_payment_paid_on(uuid, date, text) to authenticated;
