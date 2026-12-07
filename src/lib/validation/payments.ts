import { z } from "zod";

import type { PaymentStatus, PaymentTiming, Refundability } from "@/lib/data/types";

import { budgetCategory } from "./budget-lines";
import { changeReason, checkConfirmedNeedsSource, currencyCode, dateNotInFuture, id, infoState } from "./shared";

// A share of a budget line: more than none of it, at most all of it --
// payments_share_range. The forms ask for a percentage and divide by 100.
export const paymentShare = z
  .number()
  .gt(0, "A share must be more than 0%")
  .max(1, "A share can't be more than 100% of its budget line");

const paymentStatus = z.enum(["planned", "committed", "paid", "cancelled"] satisfies [
  PaymentStatus,
  ...PaymentStatus[],
]);

export const paymentTiming = z.enum([
  "paid_now",
  "due_on_date",
  "pay_before_arrival",
  "pay_at_property",
  // Cash spent on the trip itself (food, fares, entry at the door): when
  // it goes is known, the calendar date isn't, so it carries no due date
  // and is saved for by departure like any undated payment.
  "paid_during_trip",
  "unknown",
  "optional",
] satisfies [PaymentTiming, ...PaymentTiming[]]);

export const refundability = z.enum([
  "refundable",
  "partially_refundable",
  "non_refundable",
  "unknown",
] satisfies [Refundability, ...Refundability[]]);

// Mirrors create_payment: either budgetLineId (attach to a line you
// already have, with the share of it this payment covers) or category
// plus an amount (let the RPC create a new, auto_created line of that
// figure, which the payment then covers all of) -- never neither, or
// the RPC itself would have to reject it, one request too late. A new
// payment is always a placeholder, so it never takes an amount against
// an existing line: that would be a figure copied from one basis. No
// reason: a fresh payment and (maybe) a fresh budget line are both plain
// inserts.
export const createPaymentInput = z
  .object({
    tripId: id,
    scenarioId: id.optional(),
    budgetLineId: id.optional(),
    category: budgetCategory.optional(),
    description: z.string().trim().min(1, "Describe this payment"),
    currency: currencyCode,
    totalAmount: z.number().positive().optional(),
    share: paymentShare.optional(),
    refundability,
    cancellationDeadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a YYYY-MM-DD date").optional(),
    timingType: paymentTiming,
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a YYYY-MM-DD date").optional(),
  })
  .superRefine((value, ctx) => {
    if (value.budgetLineId) {
      if (value.share === undefined) {
        ctx.addIssue({
          code: "custom",
          path: ["share"],
          message: "Say what share of the budget line this payment covers.",
        });
      }
      if (value.totalAmount !== undefined) {
        ctx.addIssue({
          code: "custom",
          path: ["totalAmount"],
          message: "A payment on an existing budget line takes a share of it, not an amount.",
        });
      }
      return;
    }
    if (!value.category) {
      ctx.addIssue({
        code: "custom",
        path: ["category"],
        message: "Pick a budget category, or choose an existing budget line instead.",
      });
    }
    if (value.totalAmount === undefined) {
      ctx.addIssue({ code: "custom", path: ["totalAmount"], message: "Enter the new budget line's amount." });
    }
  });

export const deletePaymentInput = z.object({
  paymentId: id,
  reason: changeReason,
});

// "Record a payment" adds to paid_amount. settles is the traveller
// saying the payment is done: record_payment() then freezes it at
// everything paid so far and marks it paid -- the only way a payment
// becomes "paid". Without it, it's a part-payment and nothing about
// the payment's status is inferred. payments_paid_not_over_total
// (paid <= total, on a fixed payment) is enforced by the DB; this
// schema only rules out the shapes that can never be valid.
export const recordPaymentInput = z.object({
  paymentId: id,
  amount: z.number().positive(),
  paidOn: dateNotInFuture,
  settles: z.boolean(),
  closesLine: z.boolean(),
  fromSavings: z.boolean({ error: "Say whether this came out of money set aside." }),
  reason: changeReason,
});

export const setPaymentPaidOnInput = z.object({
  paymentId: id,
  paidOn: dateNotInFuture,
  reason: changeReason,
});

// Status changes (including "cancelled") always go through the RPC that
// sets app.change_reason, so a reason is always required here -- there's
// no insert-exempt case for a status update. totalAmount / share are
// the figure the payment moves to when the new status changes which one
// it stores; update_payment_status() says which is missing, since only
// it knows the row's current state.
export const updatePaymentStatusInput = z.object({
  paymentId: id,
  status: paymentStatus,
  totalAmount: z.number().positive().optional(),
  share: paymentShare.optional(),
  reason: changeReason,
});

// Mirrors payments_confirmed_needs_source and
// payments_dates_confirmed_needs_source -- two independent state/source
// pairs on the same row (what the payment itself is, and when it's due).
export const updatePaymentDetailsInput = z
  .object({
    paymentId: id,
    description: z.string().trim().min(1),
    // Whichever the payment stores after this edit is used and the other
    // ignored (update_payment_details()).
    totalAmount: z.number().nonnegative().optional(),
    share: paymentShare.optional(),
    currency: currencyCode,
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    cancellationDeadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    datesState: infoState,
    datesSourceId: id.optional(),
    timingType: paymentTiming,
    informationState: infoState,
    sourceId: id.optional(),
    refundability,
    reason: changeReason,
  })
  .superRefine((value, ctx) => {
    checkConfirmedNeedsSource(ctx, value.informationState, value.sourceId, ["sourceId"]);
    checkConfirmedNeedsSource(ctx, value.datesState, value.datesSourceId, ["datesSourceId"]);
  });

export type CreatePaymentInput = z.infer<typeof createPaymentInput>;
export type DeletePaymentInput = z.infer<typeof deletePaymentInput>;
export type RecordPaymentInput = z.infer<typeof recordPaymentInput>;
export type SetPaymentPaidOnInput = z.infer<typeof setPaymentPaidOnInput>;
export type UpdatePaymentStatusInput = z.infer<typeof updatePaymentStatusInput>;
export type UpdatePaymentDetailsInput = z.infer<typeof updatePaymentDetailsInput>;
