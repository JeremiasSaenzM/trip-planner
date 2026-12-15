import { describe, expect, it } from "vitest";

import { calculateContingencyReserve, CONTINGENCY_RATE } from "./contingency-reserve";
import type { BudgetCategory } from "./types";

const ZERO = { min: 0, target: 0, conservative: 0 };

function byCategory(values: Partial<Record<BudgetCategory, { min: number; target: number; conservative: number }>>) {
  const all = Object.fromEntries(
    (["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"] as const).map((category) => [category, ZERO]),
  ) as Record<BudgetCategory, typeof ZERO>;
  return { ...all, ...values };
}

describe("calculateContingencyReserve", () => {
  it("is 10% of categories A to I, at each basis separately", () => {
    expect(CONTINGENCY_RATE).toBe(0.1);
    const reserve = calculateContingencyReserve(
      byCategory({
        A: { min: 200, target: 250, conservative: 300 },
        B: { min: 1000, target: 1200, conservative: 1500 },
        I: { min: 0, target: 50, conservative: 100 },
      }),
    );
    expect(reserve).toEqual({ min: 120, target: 150, conservative: 190 });
  });

  it("never counts J: the reserve isn't a share of itself", () => {
    const reserve = calculateContingencyReserve(
      byCategory({
        C: { min: 100, target: 100, conservative: 100 },
        J: { min: 9999, target: 9999, conservative: 9999 },
      }),
    );
    expect(reserve).toEqual({ min: 10, target: 10, conservative: 10 });
  });

  it("rounds to the cent", () => {
    const reserve = calculateContingencyReserve(byCategory({ E: { min: 33.333, target: 0.04, conservative: 0.06 } }));
    expect(reserve).toEqual({ min: 3.33, target: 0, conservative: 0.01 });
  });

  it("is zero when nothing is planned", () => {
    expect(calculateContingencyReserve(byCategory({}))).toEqual(ZERO);
  });
});
