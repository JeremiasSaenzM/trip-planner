import { describe, expect, it } from "vitest";

import {
  createPaymentInput,
  deletePaymentInput,
  recordPaymentInput,
  updatePaymentDetailsInput,
  updatePaymentStatusInput,
} from "./payments";

describe("createPaymentInput", () => {
  const BASE = {
    tripId: "11111111-1111-4111-8111-111111111111",
    description: "Hotel deposit",
    currency: "USD",
    totalAmount: 200,
    refundability: "refundable" as const,
    timingType: "due_on_date" as const,
  };

  it("accepts money paid during the trip, with no due date", () => {
    const result = createPaymentInput.safeParse({ ...BASE, category: "E", timingType: "paid_during_trip" });
    expect(result.success).toBe(true);
  });

  it("accepts a category, with no budget line chosen", () => {
    const result = createPaymentInput.safeParse({ ...BASE, category: "C" });
    expect(result.success).toBe(true);
  });

  const LINE_ID = "22222222-2222-4222-8222-222222222222";
  const { totalAmount: _amount, ...ON_A_LINE } = BASE;

  it("accepts an existing budget line with a share of it, and no category", () => {
    const result = createPaymentInput.safeParse({ ...ON_A_LINE, budgetLineId: LINE_ID, share: 0.3 });
    expect(result.success).toBe(true);
  });

  it("refuses an amount against an existing budget line -- it would be a figure from one basis", () => {
    expect(createPaymentInput.safeParse({ ...BASE, budgetLineId: LINE_ID, share: 1 }).success).toBe(false);
  });

  it("needs a share when attaching to an existing budget line", () => {
    expect(createPaymentInput.safeParse({ ...ON_A_LINE, budgetLineId: LINE_ID }).success).toBe(false);
  });

  it("keeps a share within (0, 1]", () => {
    expect(createPaymentInput.safeParse({ ...ON_A_LINE, budgetLineId: LINE_ID, share: 0 }).success).toBe(false);
    expect(createPaymentInput.safeParse({ ...ON_A_LINE, budgetLineId: LINE_ID, share: 1.2 }).success).toBe(false);
    expect(createPaymentInput.safeParse({ ...ON_A_LINE, budgetLineId: LINE_ID, share: 1 }).success).toBe(true);
  });

  it("needs an amount when creating a new budget line", () => {
    expect(createPaymentInput.safeParse({ ...ON_A_LINE, category: "C" }).success).toBe(false);
  });

  it("rejects neither a category nor a budget line", () => {
    const result = createPaymentInput.safeParse(BASE);
    expect(result.success).toBe(false);
  });

  it("rejects a zero or negative total amount", () => {
    expect(createPaymentInput.safeParse({ ...BASE, category: "C", totalAmount: 0 }).success).toBe(false);
  });
});

describe("deletePaymentInput", () => {
  it("requires a reason", () => {
    const paymentId = "11111111-1111-4111-8111-111111111111";
    expect(deletePaymentInput.safeParse({ paymentId }).success).toBe(false);
    expect(deletePaymentInput.safeParse({ paymentId, reason: "No longer needed" }).success).toBe(true);
  });
});

describe("recordPaymentInput", () => {
  it("accepts a positive partial-payment amount with a reason", () => {
    const result = recordPaymentInput.safeParse({
      paymentId: "11111111-1111-4111-8111-111111111111",
      amount: 100,
      paidOn: "2026-10-05",
      settles: false,
      closesLine: false,
      fromSavings: false,
      reason: "First deposit paid",
    });
    expect(result.success).toBe(true);
  });

  it("needs to be told whether the money came out of savings", () => {
    const result = recordPaymentInput.safeParse({
      paymentId: "11111111-1111-4111-8111-111111111111",
      amount: 100,
      paidOn: "2026-10-05",
      settles: false,
      closesLine: false,
      reason: "First deposit paid",
    });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues[0]?.message).toBe("Say whether this came out of money set aside.");
  });

  it("needs the date the money moved, and never one in the future", () => {
    const base = { paymentId: "11111111-1111-4111-8111-111111111111", amount: 100, settles: false, closesLine: false, fromSavings: false, reason: "Paid" };
    expect(recordPaymentInput.safeParse(base).success).toBe(false);
    expect(recordPaymentInput.safeParse({ ...base, paidOn: "2999-01-01" }).success).toBe(false);
  });

  it("needs to be told whether the payment is settled -- it's never assumed", () => {
    expect(
      recordPaymentInput.safeParse({
        paymentId: "11111111-1111-4111-8111-111111111111",
        amount: 100,
        paidOn: "2026-10-05",
        closesLine: false,
      fromSavings: false,
        reason: "Paid",
      }).success,
    ).toBe(false);
  });

  it("rejects a zero amount and a missing reason", () => {
    expect(
      recordPaymentInput.safeParse({
        paymentId: "11111111-1111-4111-8111-111111111111",
        amount: 0,
        paidOn: "2026-10-05",
        settles: false,
        closesLine: false,
      fromSavings: false,
        reason: "Something",
      }).success,
    ).toBe(false);
    expect(
      recordPaymentInput.safeParse({
        paymentId: "11111111-1111-4111-8111-111111111111",
        amount: 100,
        paidOn: "2026-10-05",
        settles: false,
        closesLine: false,
      fromSavings: false,
      }).success,
    ).toBe(false);
  });
});

describe("updatePaymentStatusInput", () => {
  it("accepts every status, including cancelled", () => {
    for (const status of ["planned", "committed", "paid", "cancelled"] as const) {
      const result = updatePaymentStatusInput.safeParse({
        paymentId: "11111111-1111-4111-8111-111111111111",
        status,
        reason: "Status updated",
      });
      expect(result.success).toBe(true);
    }
  });

  it("requires a reason even for a status change", () => {
    const result = updatePaymentStatusInput.safeParse({
      paymentId: "11111111-1111-4111-8111-111111111111",
      status: "paid",
    });
    expect(result.success).toBe(false);
  });
});

describe("updatePaymentDetailsInput", () => {
  const VALID = {
    paymentId: "11111111-1111-4111-8111-111111111111",
    description: "Hotel balance",
    totalAmount: 500,
    currency: "USD",
    datesState: "estimate" as const,
    timingType: "due_on_date" as const,
    informationState: "estimate" as const,
    refundability: "unknown" as const,
    reason: "Hotel confirmed the final balance",
  };

  it("accepts a valid edit", () => {
    expect(updatePaymentDetailsInput.safeParse(VALID).success).toBe(true);
  });

  it("rejects confirmed information state with no source", () => {
    const result = updatePaymentDetailsInput.safeParse({ ...VALID, informationState: "confirmed" });
    expect(result.success).toBe(false);
  });

  it("rejects confirmed dates state with no dates source, independently of informationState", () => {
    const result = updatePaymentDetailsInput.safeParse({ ...VALID, datesState: "confirmed" });
    expect(result.success).toBe(false);
  });
});
