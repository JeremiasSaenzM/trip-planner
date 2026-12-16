import { describe, expect, it } from "vitest";

import { activityNeedsPrepayment, type PrepaymentPayment } from "./activity-needs-prepayment";

const OPEN = { closedOn: null };
const owed = (timingType: PrepaymentPayment["timingType"]): PrepaymentPayment => ({ status: "planned", timingType });

describe("activityNeedsPrepayment", () => {
  it("is false with no budget line", () => {
    expect(activityNeedsPrepayment({ line: null, payments: [] })).toBe(false);
  });

  it("is false on a closed line, even with a payment still owed before departure", () => {
    expect(activityNeedsPrepayment({ line: { closedOn: "2026-11-30" }, payments: [owed("pay_before_arrival")] })).toBe(false);
  });

  it("is false when every payment on the line is paid", () => {
    const payments: PrepaymentPayment[] = [
      { status: "paid", timingType: "paid_now" },
      { status: "paid", timingType: "due_on_date" },
    ];
    expect(activityNeedsPrepayment({ line: OPEN, payments })).toBe(false);
  });

  it("is true with one unpaid pay-before-arrival payment", () => {
    expect(activityNeedsPrepayment({ line: OPEN, payments: [owed("pay_before_arrival")] })).toBe(true);
  });

  it("is true for paid now and due on a date, planned or committed", () => {
    expect(activityNeedsPrepayment({ line: OPEN, payments: [owed("paid_now")] })).toBe(true);
    expect(activityNeedsPrepayment({ line: OPEN, payments: [{ status: "committed", timingType: "due_on_date" }] })).toBe(true);
  });

  it("is false when the only unpaid payment is paid at the property", () => {
    expect(activityNeedsPrepayment({ line: OPEN, payments: [owed("pay_at_property")] })).toBe(false);
  });

  it("is false when the only unpaid payment is paid during the trip", () => {
    expect(activityNeedsPrepayment({ line: OPEN, payments: [owed("paid_during_trip")] })).toBe(false);
  });

  it("is false when the only unpaid payments are optional or of unknown timing", () => {
    expect(activityNeedsPrepayment({ line: OPEN, payments: [owed("optional")] })).toBe(false);
    expect(activityNeedsPrepayment({ line: OPEN, payments: [owed("unknown")] })).toBe(false);
  });

  it("is false on a line with no payments at all", () => {
    expect(activityNeedsPrepayment({ line: OPEN, payments: [] })).toBe(false);
  });

  it("is false when the only before-departure payment was cancelled: it isn't owed", () => {
    expect(
      activityNeedsPrepayment({ line: OPEN, payments: [{ status: "cancelled", timingType: "pay_before_arrival" }] }),
    ).toBe(false);
  });

  it("is true when one of several payments is still owed before departure", () => {
    const payments: PrepaymentPayment[] = [
      { status: "paid", timingType: "paid_now" },
      owed("pay_at_property"),
      owed("due_on_date"),
    ];
    expect(activityNeedsPrepayment({ line: OPEN, payments })).toBe(true);
  });
});
