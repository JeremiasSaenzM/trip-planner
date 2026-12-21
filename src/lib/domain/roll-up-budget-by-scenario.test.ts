import { describe, expect, it } from "vitest";
import { rollUpBudgetByScenario, type BudgetLineForRollup } from "./roll-up-budget-by-scenario";
import type { FxRate } from "./convert-to-usd";

const rates: FxRate[] = [
  { currency: "GBP", rateKind: "planning_base", rateToUsd: 1.3, rateDate: "2026-10-01" },
  { currency: "GBP", rateKind: "planning_conservative", rateToUsd: 1.35, rateDate: "2026-10-01" },
  { currency: "EUR", rateKind: "planning_base", rateToUsd: 1.1, rateDate: "2026-10-01" },
  { currency: "EUR", rateKind: "planning_conservative", rateToUsd: 1.15, rateDate: "2026-10-01" },
  // no GBP planning_conservative is intentionally present above; this
  // second set omits it to test the missing-rate case separately.
];

const ratesMissingGbpConservative: FxRate[] = rates.filter(
  (rate) => !(rate.currency === "GBP" && rate.rateKind === "planning_conservative"),
);

let nextLineId = 0;
function line(overrides: Partial<BudgetLineForRollup>): BudgetLineForRollup {
  return {
    id: `line-${++nextLineId}`,
    tripId: "trip-1",
    scenarioId: "scenario-1",
    category: "A",
    description: "Invented line",
    amountMin: 100,
    amountTarget: 100,
    amountConservative: 100,
    currency: "USD",
    informationState: "confirmed",
    closedOn: null,
    ...overrides,
  };
}

describe("rollUpBudgetByScenario", () => {
  it("converts and sums mixed GBP/EUR/USD lines correctly", () => {
    const result = rollUpBudgetByScenario({
      tripId: "trip-1",
      scenarioId: "scenario-1",
      asOfDate: "2026-10-05",
      payments: [],
      rates,
      budgetLines: [
        line({ category: "A", amountMin: 100, amountTarget: 100, amountConservative: 100, currency: "USD" }),
        line({ category: "B", amountMin: 100, amountTarget: 100, amountConservative: 100, currency: "GBP" }),
        line({ category: "C", amountMin: 100, amountTarget: 100, amountConservative: 100, currency: "EUR" }),
      ],
    });
    // USD: 100/100/100, GBP: 130/130/135, EUR: 110/110/115
    expect(result.totals).toEqual({ min: 340, target: 340, conservative: 350 });
    expect(result.complete).toBe(true);
  });

  it("excludes a line's contribution (per field) when its rate is missing, and records it in missingRates", () => {
    const result = rollUpBudgetByScenario({
      tripId: "trip-1",
      scenarioId: "scenario-1",
      asOfDate: "2026-10-05",
      payments: [],
      rates: ratesMissingGbpConservative,
      budgetLines: [line({ category: "B", amountMin: 100, amountTarget: 100, amountConservative: 100, currency: "GBP" })],
    });
    // min/target still convert fine via planning_base
    expect(result.totals.min).toBe(130);
    expect(result.totals.target).toBe(130);
    // conservative has no rate -- excluded, not silently summed as 0
    expect(result.totals.conservative).toBe(0);
    expect(result.missingRates).toEqual([{ category: "B", currency: "GBP", rateKind: "planning_conservative" }]);
    expect(result.complete).toBe(false);
  });

  it("includes a shared line (scenario_id null) from the same trip", () => {
    const result = rollUpBudgetByScenario({
      tripId: "trip-1",
      scenarioId: "scenario-1",
      asOfDate: "2026-10-05",
      payments: [],
      rates,
      budgetLines: [line({ scenarioId: null, amountMin: 50, amountTarget: 50, amountConservative: 50 })],
    });
    expect(result.totals).toEqual({ min: 50, target: 50, conservative: 50 });
  });

  it("excludes a shared line (scenario_id null) from a different trip", () => {
    const result = rollUpBudgetByScenario({
      tripId: "trip-1",
      scenarioId: "scenario-1",
      asOfDate: "2026-10-05",
      payments: [],
      rates,
      budgetLines: [line({ tripId: "trip-2", scenarioId: null, amountMin: 50, amountTarget: 50, amountConservative: 50 })],
    });
    expect(result.totals).toEqual({ min: 0, target: 0, conservative: 0 });
  });

  it("excludes a line belonging to a different scenario in the same trip", () => {
    const result = rollUpBudgetByScenario({
      tripId: "trip-1",
      scenarioId: "scenario-1",
      asOfDate: "2026-10-05",
      payments: [],
      rates,
      budgetLines: [line({ scenarioId: "scenario-2" })],
    });
    expect(result.totals).toEqual({ min: 0, target: 0, conservative: 0 });
  });

  it("reflects the weakest information state present via statesPresent, and allConfirmed only when every included line is confirmed", () => {
    const result = rollUpBudgetByScenario({
      tripId: "trip-1",
      scenarioId: "scenario-1",
      asOfDate: "2026-10-05",
      payments: [],
      rates,
      budgetLines: [line({ informationState: "confirmed" }), line({ informationState: "estimate" })],
    });
    expect(result.statesPresent.confirmed).toBe(1);
    expect(result.statesPresent.estimate).toBe(1);
    expect(result.allConfirmed).toBe(false);
  });

  it("returns all-zero totals and allConfirmed:false for an empty set of budget lines", () => {
    const result = rollUpBudgetByScenario({
      tripId: "trip-1",
      scenarioId: "scenario-1",
      asOfDate: "2026-10-05",
      payments: [],
      rates,
      budgetLines: [],
    });
    expect(result.totals).toEqual({ min: 0, target: 0, conservative: 0 });
    expect(result.allConfirmed).toBe(false);
    expect(result.complete).toBe(true);
  });
});

describe("rollUpBudgetByScenario at the minimum basis", () => {
  it("sums each line's own minimum, per category, at the planning_base rate", () => {
    const result = rollUpBudgetByScenario({
      tripId: "trip-1",
      scenarioId: "scenario-1",
      asOfDate: "2026-10-05",
      payments: [],
      rates,
      budgetLines: [
        line({ category: "B", amountMin: 80, amountTarget: 100, amountConservative: 120, currency: "GBP" }),
        line({ category: "C", amountMin: 50, amountTarget: 70, amountConservative: 90, currency: "USD" }),
      ],
    });
    // GBP minimum at planning_base 1.3 (never the conservative 1.35): 104
    expect(result.totals.min).toBeCloseTo(104 + 50, 5);
    expect(result.byCategory.B.min).toBeCloseTo(104, 5);
    expect(result.byCategory.C.min).toBe(50);
    expect(result.totals.min).toBeLessThan(result.totals.target);
  });
});

describe("rollUpBudgetByScenario: a closed line counts at what it actually cost", () => {
  const observed: FxRate[] = [{ currency: "EUR", rateKind: "observed", rateToUsd: 1.2, rateDate: "2026-10-01" }];

  it("uses the real total paid at all three bases, converted at the observed rate", () => {
    const result = rollUpBudgetByScenario({
      tripId: "trip-1",
      scenarioId: "scenario-1",
      asOfDate: "2026-10-05",
      rates: observed,
      budgetLines: [
        line({ id: "closed", amountMin: 80, amountTarget: 100, amountConservative: 150, currency: "EUR", closedOn: "2026-10-04" }),
      ],
      payments: [
        { budgetLineId: "closed", paidAmount: 60, currency: "EUR" },
        { budgetLineId: "closed", paidAmount: 30, currency: "EUR" },
      ],
    });
    expect(result.totals.min).toBeCloseTo(108, 6);
    expect(result.totals.target).toBeCloseTo(108, 6);
    expect(result.totals.conservative).toBeCloseTo(108, 6);
    expect(result.byCategory.A.conservative).toBeCloseTo(108, 6);
    expect(result.missingRates).toEqual([]);
  });

  it("counts zero for a closed line nothing was ever paid against", () => {
    const result = rollUpBudgetByScenario({
      tripId: "trip-1",
      scenarioId: "scenario-1",
      asOfDate: "2026-10-05",
      rates,
      budgetLines: [line({ closedOn: "2026-10-04" })],
      payments: [],
    });
    expect(result.totals).toEqual({ min: 0, target: 0, conservative: 0 });
  });

  it("counts what was paid at the planning rate when nothing was observed, and says so", () => {
    const result = rollUpBudgetByScenario({
      tripId: "trip-1",
      scenarioId: "scenario-1",
      asOfDate: "2026-10-05",
      rates,
      budgetLines: [
        line({ id: "closed", category: "C", description: "Invented ferry", currency: "GBP", closedOn: "2026-10-04" }),
      ],
      payments: [{ budgetLineId: "closed", paidAmount: 50, currency: "GBP" }],
    });
    // GBP planning_base 1.3: 65, the same at all three bases.
    expect(result.totals.min).toBeCloseTo(65, 6);
    expect(result.totals.target).toBeCloseTo(65, 6);
    expect(result.totals.conservative).toBeCloseTo(65, 6);
    expect(result.missingRates).toEqual([]);
    expect(result.complete).toBe(true);
    expect(result.approximatePaid).toEqual([
      expect.objectContaining({ description: "Invented ferry", amount: 50, currency: "GBP", rateKind: "planning_base" }),
    ]);
  });

  it("is missing only when the currency has no rate of any kind", () => {
    const result = rollUpBudgetByScenario({
      tripId: "trip-1",
      scenarioId: "scenario-1",
      asOfDate: "2026-10-05",
      rates,
      budgetLines: [line({ id: "closed", category: "C", currency: "QQQ", closedOn: "2026-10-04" })],
      payments: [{ budgetLineId: "closed", paidAmount: 50, currency: "QQQ" }],
    });
    expect(result.missingRates).toEqual([{ category: "C", currency: "QQQ", rateKind: "observed" }]);
    expect(result.approximatePaid).toEqual([]);
    expect(result.complete).toBe(false);
  });

  it("doesn't call an observed conversion approximate", () => {
    const result = rollUpBudgetByScenario({
      tripId: "trip-1",
      scenarioId: "scenario-1",
      asOfDate: "2026-10-05",
      rates: [...rates, ...observed],
      budgetLines: [line({ id: "closed", currency: "EUR", closedOn: "2026-10-04" })],
      payments: [{ budgetLineId: "closed", paidAmount: 10, currency: "EUR" }],
    });
    expect(result.approximatePaid).toEqual([]);
  });
});

describe("rollUpBudgetByScenario: what each category's closed lines cost", () => {
  const observed: FxRate[] = [{ currency: "EUR", rateKind: "observed", rateToUsd: 1.2, rateDate: "2026-10-01" }];

  it("counts a category's lines, its closed lines, and what the closed ones cost", () => {
    const result = rollUpBudgetByScenario({
      tripId: "trip-1",
      scenarioId: "scenario-1",
      asOfDate: "2026-10-05",
      rates: [...rates, ...observed],
      budgetLines: [
        line({ id: "closed", category: "C", currency: "EUR", closedOn: "2026-10-04" }),
        line({ category: "C", amountMin: 50, amountTarget: 70, amountConservative: 90 }),
        line({ category: "E" }),
      ],
      payments: [{ budgetLineId: "closed", paidAmount: 50, currency: "EUR" }],
    });
    expect(result.closedByCategory.C).toEqual({ lines: 2, closedLines: 1, closedUsd: 60 });
    expect(result.closedByCategory.E).toEqual({ lines: 1, closedLines: 0, closedUsd: 0 });
    expect(result.closedByCategory.A).toEqual({ lines: 0, closedLines: 0, closedUsd: 0 });
    // Already inside the category's totals, at every basis.
    expect(result.byCategory.C).toEqual({ min: 110, target: 130, conservative: 150 });
  });

  it("never treats a line as closed because its payments are paid", () => {
    const result = rollUpBudgetByScenario({
      tripId: "trip-1",
      scenarioId: "scenario-1",
      asOfDate: "2026-10-05",
      rates,
      budgetLines: [line({ id: "open" })],
      payments: [{ budgetLineId: "open", paidAmount: 100, currency: "USD" }],
    });
    expect(result.closedByCategory.A).toEqual({ lines: 1, closedLines: 0, closedUsd: 0 });
  });

  it("counts a closed line whose cost has no rate as closed, but adds no cost for it, like the totals", () => {
    const result = rollUpBudgetByScenario({
      tripId: "trip-1",
      scenarioId: "scenario-1",
      asOfDate: "2026-10-05",
      rates,
      budgetLines: [line({ id: "closed", currency: "QQQ", closedOn: "2026-10-04" })],
      payments: [{ budgetLineId: "closed", paidAmount: 50, currency: "QQQ" }],
    });
    expect(result.closedByCategory.A).toEqual({ lines: 1, closedLines: 1, closedUsd: 0 });
    expect(result.byCategory.A.target).toBe(0);
  });
});
