import { describe, expect, it } from "vitest";

import { calculateLineActualCost } from "./calculate-line-actual-cost";

describe("calculateLineActualCost", () => {
  it("is zero -- nothing -- when nothing has been paid", () => {
    expect(
      calculateLineActualCost("L-insurance", [{ budgetLineId: "L-insurance", paidAmount: 0, currency: "CRC" }]),
    ).toEqual([]);
    expect(calculateLineActualCost("L-insurance", [])).toEqual([]);
  });

  it("equals the sum of its paid payments' real amounts, and nothing from other lines", () => {
    expect(
      calculateLineActualCost("L-insurance", [
        { budgetLineId: "L-insurance", paidAmount: 7500, currency: "CRC" },
        { budgetLineId: "L-insurance", paidAmount: 17500, currency: "CRC" },
        { budgetLineId: "L-hotel", paidAmount: 90000, currency: "CRC" },
      ]),
    ).toEqual([{ currency: "CRC", amount: 25000 }]);
  });

  it("keeps each currency it was paid in apart, rather than converting", () => {
    expect(
      calculateLineActualCost("L-flight", [
        { budgetLineId: "L-flight", paidAmount: 300, currency: "USD" },
        { budgetLineId: "L-flight", paidAmount: 40, currency: "EUR" },
      ]),
    ).toEqual([
      { currency: "EUR", amount: 40 },
      { currency: "USD", amount: 300 },
    ]);
  });
});
