import { describe, expect, it } from "vitest";

import * as fixtures from "@/lib/data/fixtures";
import { CONTINGENCY_BASE_CATEGORIES, CONTINGENCY_RATE } from "@/lib/domain/contingency-reserve";

import { buildScenarioSavings, contingencyReserveLineId } from "./scenario-savings";

// The demo fixtures, every scenario of every trip: the reserve is
// computed for all of them, with no stored J line anywhere.
const AS_OF = "2026-11-18";

const plans = fixtures.scenarios.map((scenario) => {
  const trip = fixtures.trips.find((t) => t.id === scenario.tripId)!;
  return {
    scenario,
    plan: buildScenarioSavings({
      trip,
      scenario,
      events: fixtures.events,
      budgetLines: fixtures.budgetLines,
      payments: fixtures.payments,
      savingsEntries: fixtures.savingsEntries,
      rates: fixtures.fxRates,
      basis: "target",
      asOfDate: AS_OF,
    }),
  };
});

describe("buildScenarioSavings: the contingency reserve", () => {
  // G-027, through the real pipeline: buildScenarioSavings() adds the
  // reserve as a line, and the rollup it feeds must still count only the
  // stored lines' states. Fails if the reserve's flag stops reaching it.
  it.each(plans.map(({ scenario, plan }) => [scenario.name, scenario, plan] as const))(
    "%s: the reserve isn't counted among the lines still to confirm",
    (_name, scenario, plan) => {
      const stored = fixtures.budgetLines.filter(
        (line) => line.tripId === scenario.tripId && (line.scenarioId === scenario.id || line.scenarioId === null),
      );
      const counted = Object.values(plan.rollup.statesPresent).reduce((sum, count) => sum + count, 0);
      expect(counted).toBe(stored.length);
      expect(plan.rollup.statesPresent.decision).toBe(stored.filter((line) => line.informationState === "decision").length);
    },
  );

  it("has no stored J line to start from: the fixtures carry none", () => {
    expect(fixtures.budgetLines.filter((line) => line.category === "J")).toEqual([]);
  });

  it.each(plans.map(({ scenario, plan }) => [scenario.name, plan] as const))(
    "%s: the cost range carries it as all of J, and as 10%% on top of A to I",
    (_name, plan) => {
      const { rollup, contingency } = plan;
      expect(rollup.complete).toBe(true);
      expect(contingency.baseComplete).toBe(true);

      expect(rollup.byCategory.J.min).toBeCloseTo(contingency.reserve.min, 6);
      expect(rollup.byCategory.J.target).toBeCloseTo(contingency.reserve.target, 6);
      expect(rollup.byCategory.J.conservative).toBeCloseTo(contingency.reserve.conservative, 6);

      for (const basis of ["min", "target", "conservative"] as const) {
        const base = CONTINGENCY_BASE_CATEGORIES.reduce((sum, category) => sum + rollup.byCategory[category][basis], 0);
        expect(contingency.reserve[basis]).toBeCloseTo(base * CONTINGENCY_RATE, 2);
        expect(rollup.totals[basis]).toBeCloseTo(base + contingency.reserve[basis], 6);
      }
    },
  );

  it.each(plans.map(({ scenario, plan }) => [scenario.name, plan] as const))(
    "%s: the savings plan holds exactly the same reserve, once, by departure",
    (_name, plan) => {
      if (plan.obligationsResult.status !== "ready") return;
      const reserves = plan.obligationsResult.obligations.filter(
        (obligation) => obligation.origin.kind === "unallocated" && obligation.origin.contingencyReserve,
      );
      expect(reserves).toHaveLength(1);
      const [reserve] = reserves;
      expect(reserve.origin).toMatchObject({ budgetLineId: contingencyReserveLineId(plan.contingency.line.scenarioId!) });
      expect(reserve.amountMinimumUsd).toBeCloseTo(plan.contingency.reserve.min, 6);
      expect(reserve.amountTargetUsd).toBeCloseTo(plan.contingency.reserve.target, 6);
      expect(reserve.amountConservativeUsd).toBeCloseTo(plan.contingency.reserve.conservative, 6);
      expect(reserve.owedDate).toBe(plan.obligationsResult.departureDate);
    },
  );

  it("is never among the lines that can be picked, edited or checked", () => {
    for (const { plan } of plans) {
      expect(plan.scenarioBudgetLines.some((line) => line.id === plan.contingency.line.id)).toBe(false);
      expect(plan.plannedBudgetLines.filter((line) => line.isContingencyReserve)).toEqual([plan.contingency.line]);
    }
  });

  it("is computed per scenario: a scenario's own lines move only its own reserve", () => {
    const reserves = new Set(plans.map(({ plan }) => plan.contingency.reserve.target));
    expect(plans.length).toBeGreaterThan(1);
    expect(reserves.size).toBeGreaterThan(1);
  });
});
