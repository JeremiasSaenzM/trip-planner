-- Recording a payment says whether it settles the payment.
--
-- Until now record_payment only added to paid_amount; whether the
-- payment was done was a separate status change, which could mark a
-- payment "paid" with nothing recorded as paid, or with less paid than
-- its total -- and a "paid" payment with paid_amount below its total
-- still had an unpaid remainder in the savings plan.
--
-- Now:
--   - p_settles = false: a part-payment (a deposit, an instalment).
--     paid_amount grows; the payment keeps what it stores (a share of its
--     line, or its real amount) and its status. Only the traveller knows
--     whether more is coming, so the app never infers "done" from the
--     sum reaching some figure.
--   - p_settles = true: this payment is done. It freezes at WHAT WAS
--     ACTUALLY PAID -- paid_amount after this recording -- not at the
--     figure it happened to be storing (a target copy, or a booked amount
--     that ended up different), and becomes "paid".
--
-- "paid" is reachable only this way: payments_paid_is_settled holds
-- every paid row to total_amount = paid_amount, so a fully paid payment
-- has no remainder at any basis and builds no obligation.

-- No existing row is paid in production; the seed's one paid row already
-- has paid_amount = total_amount. Added as a plain constraint, so any
-- row that didn't hold would fail this migration rather than be fixed
-- silently.
alter table payments add constraint payments_paid_is_settled
  check (status <> 'paid' or (total_amount is not null and paid_amount = total_amount));

drop function record_payment(uuid, numeric, text);

create function record_payment(p_payment_id uuid, p_amount numeric, p_settles boolean, p_reason text)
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

  if p_settles then
    update payments
    set paid_amount = v_paid,
        total_amount = v_paid,
        share = null,
        status = 'paid'
    where id = p_payment_id
    returning * into v_row;
  else
    update payments
    set paid_amount = v_paid
    where id = p_payment_id
    returning * into v_row;
  end if;

  return v_row;
end;
$$;

revoke execute on function record_payment(uuid, numeric, boolean, text) from public, anon;
grant execute on function record_payment(uuid, numeric, boolean, text) to authenticated;

-- update_payment_status: same as 20261202090000, except it no longer
-- moves a payment to "paid" -- that's record_payment(p_settles => true),
-- which knows what was actually paid. Moving a paid payment elsewhere
-- (correcting a mistake) still works; its amount stays what was paid.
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
