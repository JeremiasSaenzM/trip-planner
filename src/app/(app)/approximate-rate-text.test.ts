import { describe, expect, it } from "vitest";

import { approximateRateNote } from "./approximate-rate-text";

describe("approximateRateNote", () => {
  it("is null when nothing was converted approximately", () => {
    expect(approximateRateNote([])).toBeNull();
  });

  it("names each payment, its own amount, and the rate and date used", () => {
    const note = approximateRateNote([
      {
        description: "Invented museum pass",
        amount: 25000,
        currency: "EUR",
        amountUsd: 27500,
        rateKind: "planning_base",
        rateDate: "2031-03-01",
      },
    ]);
    expect(note).toBe(
      "* Includes money paid with no actual exchange rate on record, converted at a planning rate. " +
        "Invented museum pass: €25,000 paid, counted as $27,500 at the planning rate of Mar 1, 2031.",
    );
  });
});
