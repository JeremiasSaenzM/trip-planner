import { lineIsClosed } from "./build-obligations";
import type { PaymentTiming } from "./types";

/** The timings that mean the money moves before I leave. */
const BEFORE_DEPARTURE_TIMINGS: ReadonlySet<PaymentTiming> = new Set(["paid_now", "due_on_date", "pay_before_arrival"]);

export type PrepaymentLine = { closedOn: string | null };

export type PrepaymentPayment = {
  status: "planned" | "committed" | "paid" | "cancelled";
  timingType: PaymentTiming;
};

/**
 * Whether an activity is tagged "Pay before you go": it has a budget
 * line, the line isn't closed, and at least one payment on that line is
 * still owed (planned or committed -- not paid, not cancelled, since a
 * called-off payment isn't owed) with a timing that moves the money
 * before departure: paid now, due on a date, or pay before arrival.
 *
 * Never tagged for money paid at the property, during the trip, at an
 * unknown time or optionally; nor for a line with no payments yet.
 *
 * Descriptive only. It decides whether one card carries a tag, and
 * never orders, filters or scores anything. Several activities sharing
 * one line all carry it: money for all of them has to move first.
 *
 * `payments` are the line's own payments; the caller matches them by
 * budget_line_id.
 */
export function activityNeedsPrepayment(input: {
  line: PrepaymentLine | null;
  payments: PrepaymentPayment[];
}): boolean {
  if (input.line === null || lineIsClosed(input.line)) return false;
  return input.payments.some(
    (payment) =>
      (payment.status === "planned" || payment.status === "committed") && BEFORE_DEPARTURE_TIMINGS.has(payment.timingType),
  );
}
