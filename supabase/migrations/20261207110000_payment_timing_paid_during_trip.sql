-- A timing value for cash spent on the trip itself: food, metro fares,
-- museum entry at the door, a boat hire paid on the spot. When it goes is
-- known -- during the trip -- the calendar date isn't, so "unknown" was a
-- false label for it.
--
-- A label only. It carries no due date, exactly like any undated payment,
-- so the departure rule saves for it by the departure deadline unchanged;
-- nothing in the savings maths reads a payment's timing value.
--
-- No backfill: no existing payment is changed. Adding an enum value is
-- allowed inside the migration's transaction because nothing here uses it.

alter type payment_timing add value 'paid_during_trip' after 'pay_at_property';
