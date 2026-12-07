-- Money set aside counts down only by what was paid out of it.
--
-- Money set aside was computed as savings minus every payment made. A
-- payment made from elsewhere -- out of pocket, with no savings recorded
-- at all -- drove it negative, and that negative balance fed the required
-- monthly saving: it asked for the money to be saved again, though
-- settling and closing had already taken it out of what's owed.
--
-- Only the traveller knows where the money came from, so each recording
-- says so: payments.paid_from_savings adds up the parts recorded as
-- coming out of money set aside. It starts at nothing and never exceeds
-- what was paid. When the trip has no savings recorded there's no pot to
-- draw from, so the form doesn't ask and the database refuses "from
-- savings".

alter table payments add column paid_from_savings numeric(12, 2) not null default 0;
alter table payments add constraint payments_paid_from_savings_within_paid
  check (paid_from_savings >= 0 and paid_from_savings <= paid_amount);

-- No backfill: where existing payments' money came from was never
-- recorded, and the app doesn't guess. Every existing row starts at 0
-- (not from savings); a traveller who did pay from savings re-records it.

-- record_payment: same as 20261204090000, plus p_from_savings.
drop function record_payment(uuid, numeric, date, boolean, boolean, text);

create function record_payment(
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

  if p_closes_line then
    update budget_lines set closed_on = p_paid_on where id = v_existing.budget_line_id;
  end if;

  return v_row;
end;
$$;
revoke execute on function record_payment(uuid, numeric, date, boolean, boolean, boolean, text) from public, anon;
grant execute on function record_payment(uuid, numeric, date, boolean, boolean, boolean, text) to authenticated;
