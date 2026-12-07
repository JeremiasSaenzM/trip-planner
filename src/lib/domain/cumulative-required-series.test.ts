import { describe, expect, it } from "vitest";

import { buildObligations, type PaymentForObligations } from "./build-obligations";
import { calculateRequiredSavings } from "./calculate-required-savings";
import { cumulativeRequiredSeries } from "./cumulative-required-series";
import { TRAVELLER_INCOME_CADENCE } from "./income-cadence";

// These tests' paid money came out of money set aside, as every payment
// was assumed to before paid_from_savings existed. A payment paid from
// elsewhere is tested on its own, in build-obligations.test.ts.
function allFromSavings<T extends { paidAmount: number }>(payments: T[]): (T & { paidFromSavings: number })[] {
  return payments.map((payment) => ({ ...payment, paidFromSavings: payment.paidAmount }));
}

// An invented trip: a line planned at 25,000 / 28,750 / 35,000, settled
// in full at 25,000 (its real price), plus an unrelated booking due
// earlier. Leaves 2031-09-12.
const settled: PaymentForObligations = {
  id: "P-settled",
  budgetLineId: "L-pass",
  description: "Invented rail pass",
  totalAmount: 25000,
  share: null,
  paidAmount: 25000,
  currency: "USD",
  dueDate: "2031-07-31",
  timingType: "unknown",
  status: "paid",
  informationState: "estimate",
};
const booking: PaymentForObligations = {
  id: "P-booking",
  budgetLineId: "L-room",
  description: "Invented guesthouse",
  totalAmount: 600,
  share: null,
  paidAmount: 0,
  currency: "USD",
  dueDate: "2031-06-30",
  timingType: "unknown",
  status: "committed",
  informationState: "estimate",
};

function seriesAt(basis: "minimum" | "target" | "conservative") {
  const result = buildObligations({
    payments: [settled, booking],
    allTripPayments: allFromSavings([settled, booking]),
    budgetLines: [
      { id: "L-pass", description: "Invented rail pass", amountMin: 25000, amountTarget: 28750, amountConservative: 35000, currency: "USD", closedOn: null },
      { id: "L-room", description: "Invented guesthouse", amountMin: 600, amountTarget: 600, amountConservative: 600, currency: "USD", closedOn: null },
    ],
    savingsEntries: [{ amountUsd: 30000, recordedOn: "2031-01-01" }],
    rates: [],
    departureDate: "2031-09-12",
    departureDateConfirmed: true,
    incomeCadence: TRAVELLER_INCOME_CADENCE,
    asOfDate: "2031-02-01",
  });
  if (result.status !== "ready") throw new Error("expected ready");
  const savings = calculateRequiredSavings({
    obligations: result.obligations,
    savingsEntries: [],
    asOfDate: "2031-02-01",
    incomeCadence: TRAVELLER_INCOME_CADENCE,
  });
  return cumulativeRequiredSeries(savings.schedule, basis, "2031-02-01");
}

describe("cumulativeRequiredSeries", () => {
  it("plots no deadline for a remainder that is zero at this basis", () => {
    // At Minimum the settled 25,000 covers the line: nothing is owed at
    // departure, so the only deadline is the guesthouse.
    expect(seriesAt("minimum").map((point) => point.date)).toEqual(["2031-02-01", "2031-06-30"]);
  });

  it("still plots it at a basis where something is owed", () => {
    // The line's planned Target and Conservative are above what was paid
    // until the traveller closes it: 3,750 and 10,000 at departure.
    const target = seriesAt("target");
    expect(target.map((point) => point.date)).toEqual(["2031-02-01", "2031-06-30", "2031-08-31"]);
    expect(target.at(-1)!.cumulativeUsd).toBeCloseTo(600 + 3750, 6);
    expect(seriesAt("conservative").at(-1)!.cumulativeUsd).toBeCloseTo(600 + 10000, 6);
  });

  it("is empty when nothing is owed in future at this basis", () => {
    const result = cumulativeRequiredSeries(
      [
        {
          dueDate: "2031-03-31",
          cumulativeMinimum: 0,
          cumulativeTarget: 50,
          cumulativeConservative: 80,
          remainingMinimum: 0,
          remainingTarget: 50,
          remainingConservative: 80,
          monthsUntil: 2,
          requiredMonthlyMinimum: 0,
          requiredMonthlyTarget: 25,
          requiredMonthlyConservative: 40,
          isPastDue: false,
        },
      ],
      "minimum",
      "2031-02-01",
    );
    expect(result).toEqual([]);
  });
});
