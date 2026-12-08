import { describe, expect, it } from "vitest";

import { payments as fixturePayments } from "@/lib/data/fixtures";
import type { Payment } from "@/lib/data/types";

import { paymentSummaryText } from "./payment-summary-text";

function payment(overrides: Partial<Payment>): Payment {
  return { ...fixturePayments[0], ...overrides };
}

describe("paymentSummaryText", () => {
  it("names a paid payment with what was paid and when", () => {
    expect(
      paymentSummaryText(payment({ description: "Invented ferry pass", status: "paid", paidAmount: 40, currency: "EUR", paidOn: "2031-03-04" })),
    ).toBe("Invented ferry pass — €40.00, paid Mar 4, 2031");
  });

  it("names a booked payment with its amount and state", () => {
    expect(
      paymentSummaryText(payment({ description: "Invented hostel", status: "committed", totalAmount: 200, share: null, paidAmount: 0, currency: "EUR" })),
    ).toBe("Invented hostel — €200.00, committed");
  });

  it("names a placeholder by its share of the line, and anything paid so far", () => {
    expect(
      paymentSummaryText(payment({ description: "Invented tour", status: "planned", totalAmount: null, share: 0.3, paidAmount: 10, currency: "EUR" })),
    ).toBe("Invented tour — 30% of the line, planned, €10.00 paid so far");
  });
});
