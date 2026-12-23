import { describe, expect, it } from "vitest";

import * as fixtures from "@/lib/data/fixtures";
import type { CategoryClosedTotals, CategoryTotals } from "@/lib/domain/roll-up-budget-by-scenario";
import type { BudgetCategory } from "@/lib/domain/types";

import { buildDonut } from "./budget-donut";
import { CATEGORY_ORDER } from "./category-labels";
import { buildScenarioSavings } from "./scenario-savings";

type Category = { totals?: CategoryTotals; closed?: CategoryClosedTotals };

// Invented figures. A category given only a target is that same figure
// at every basis; one given no closed tally has one open line.
function rollup(categories: Partial<Record<BudgetCategory, Category>>) {
  const byCategory = {} as Record<BudgetCategory, CategoryTotals>;
  const closedByCategory = {} as Record<BudgetCategory, CategoryClosedTotals>;
  for (const category of CATEGORY_ORDER) {
    const given = categories[category];
    byCategory[category] = given?.totals ?? { min: 0, target: 0, conservative: 0 };
    closedByCategory[category] = given?.closed ?? { lines: given ? 1 : 0, closedLines: 0, closedUsd: 0 };
  }
  return { byCategory, closedByCategory };
}

function flat(amount: number): CategoryTotals {
  return { min: amount, target: amount, conservative: amount };
}

describe("buildDonut", () => {
  it("has one row per category above $0 at the basis, largest first", () => {
    const donut = buildDonut(
      rollup({
        A: { totals: flat(100) },
        C: { totals: flat(300) },
        E: { totals: { min: 0, target: 50, conservative: 80 } },
        G: { totals: flat(0) },
      }),
      "target",
    );
    expect(donut.rows.map((row) => row.category)).toEqual(["C", "A", "E"]);
    expect(donut.totalUsd).toBe(450);
  });

  it("reads the selected basis, and leaves out a category that's $0 there", () => {
    const input = rollup({ A: { totals: flat(100) }, E: { totals: { min: 0, target: 50, conservative: 80 } } });
    expect(buildDonut(input, "minimum").rows.map((row) => row.category)).toEqual(["A"]);
    expect(buildDonut(input, "conservative").rows.map((row) => [row.category, row.amountUsd])).toEqual([
      ["A", 100],
      ["E", 80],
    ]);
  });

  it("breaks a tie in letter order, so the order never varies", () => {
    const donut = buildDonut(rollup({ F: { totals: flat(100) }, B: { totals: flat(100) } }), "target");
    expect(donut.rows.map((row) => row.category)).toEqual(["B", "F"]);
  });

  it("draws the ring in legend order, arcs end to end, closing at exactly 1", () => {
    const donut = buildDonut(
      rollup({ A: { totals: flat(10) }, B: { totals: flat(20) }, C: { totals: flat(70) } }),
      "target",
    );
    expect(donut.rows.map((row) => [row.category, row.start, row.end])).toEqual([
      ["C", 0, 0.7],
      ["B", 0.7, 0.9],
      ["A", 0.9, 1],
    ]);
  });

  it("is empty with nothing above $0", () => {
    expect(buildDonut(rollup({}), "target")).toEqual({ totalUsd: 0, rows: [] });
  });

  describe("what's paid: closed lines only", () => {
    it("hatches nothing of a category with no closed line", () => {
      const [row] = buildDonut(rollup({ C: { totals: flat(200), closed: { lines: 2, closedLines: 0, closedUsd: 0 } } }), "target").rows;
      expect(row.paid).toBe("none");
      expect(row.paidUsd).toBe(0);
      expect(row.paidEnd).toBe(row.start);
    });

    it("hatches the whole arc of a category whose lines are all closed", () => {
      const donut = buildDonut(
        rollup({
          A: { totals: flat(300) },
          H: { totals: flat(100), closed: { lines: 2, closedLines: 2, closedUsd: 100 } },
        }),
        "target",
      );
      const row = donut.rows.find((r) => r.category === "H")!;
      expect(row.paid).toBe("all");
      expect(row.paidUsd).toBe(100);
      expect([row.start, row.paidEnd, row.end]).toEqual([0.75, 1, 1]);
    });

    it("hatches the paid fraction of a half-paid category, from the start of its arc", () => {
      const donut = buildDonut(
        rollup({
          A: { totals: flat(200) },
          C: { totals: flat(200), closed: { lines: 3, closedLines: 2, closedUsd: 100 } },
        }),
        "target",
      );
      // A and C tie at 200: A first, so C runs from 0.5 to 1.
      const row = donut.rows.find((r) => r.category === "C")!;
      expect(row.paid).toBe("part");
      expect(row.paidUsd).toBe(100);
      expect([row.start, row.paidEnd, row.end]).toEqual([0.5, 0.75, 1]);
    });

    it("never hatches past the end of the arc", () => {
      // Can't come out of the rollup, which counts closed lines inside the
      // totals; held anyway, so a slip upstream can't draw outside the arc.
      const [row] = buildDonut(rollup({ C: { totals: flat(50), closed: { lines: 2, closedLines: 1, closedUsd: 80 } } }), "target").rows;
      expect(row.paidUsd).toBe(50);
      expect(row.paidEnd).toBeLessThanOrEqual(row.end);
    });

    it("keeps a paid category in the ring, in its place by size", () => {
      const donut = buildDonut(
        rollup({
          A: { totals: flat(100) },
          B: { totals: flat(500), closed: { lines: 1, closedLines: 1, closedUsd: 500 } },
        }),
        "target",
      );
      expect(donut.rows.map((row) => [row.category, row.paid])).toEqual([
        ["B", "all"],
        ["A", "none"],
      ]);
    });

    it("never calls J paid: the contingency is computed and has no line to close", () => {
      const [row] = buildDonut(rollup({ J: { totals: flat(40), closed: { lines: 1, closedLines: 1, closedUsd: 40 } } }), "target").rows;
      expect(row.paid).toBe("none");
      expect(row.paidEnd).toBe(row.start);
    });
  });
});

describe("buildDonut on the demo fixtures", () => {
  const donuts = fixtures.scenarios.map((scenario) => {
    const trip = fixtures.trips.find((t) => t.id === scenario.tripId)!;
    const { rollup } = buildScenarioSavings({
      trip,
      scenario,
      events: fixtures.events,
      budgetLines: fixtures.budgetLines,
      payments: fixtures.payments,
      savingsEntries: fixtures.savingsEntries,
      rates: fixtures.fxRates,
      basis: "target",
      asOfDate: "2026-12-21",
    });
    return { name: scenario.name, paid: buildDonut(rollup, "target").rows.map((row) => row.paid) };
  });

  it("has a partly paid category in every scenario (the shared, closed pre-trip line)", () => {
    for (const donut of donuts) expect(donut.paid, donut.name).toContain("part");
  });

  it("has a fully paid category somewhere, so Preview shows a FINISHED", () => {
    expect(donuts.some((donut) => donut.paid.includes("all"))).toBe(true);
  });
});
