import type { BudgetCategory } from "./types";

/**
 * The contingency reserve is a share of everything else, not an expense
 * of its own: 10% of categories A to I. One constant for every scenario
 * of every trip -- a trip that ever needs a different rate is a code
 * change, on purpose, until there's a reason to make it a setting.
 */
export const CONTINGENCY_RATE = 0.1;

/** What the reserve is a share of: every category except J itself. */
export const CONTINGENCY_BASE_CATEGORIES: readonly BudgetCategory[] = ["A", "B", "C", "D", "E", "F", "G", "H", "I"];

export type ContingencyReserve = { min: number; target: number; conservative: number };

/**
 * The contingency reserve in USD, at each basis: CONTINGENCY_RATE of
 * categories A to I at that same basis, rounded to the cent.
 *
 * Computed, never stored. A typed reserve is a copy of a derived figure
 * and is wrong as soon as any line beneath it moves -- which is why the
 * database refuses a category J budget line outright
 * (budget_lines_contingency_is_computed).
 *
 * Takes the per-category USD totals rollUpBudgetByScenario() produces,
 * so it counts exactly what the trip cost range counts: a closed line at
 * what it actually cost, an open one at its planned figure, and a line
 * with no FX rate not at all (the caller says so -- see baseComplete in
 * buildScenarioSavings()). Whatever J holds is ignored: the reserve is
 * never a share of itself.
 */
export function calculateContingencyReserve(
  byCategory: Record<BudgetCategory, { min: number; target: number; conservative: number }>,
): ContingencyReserve {
  const share = (basis: keyof ContingencyReserve) =>
    roundToCent(CONTINGENCY_BASE_CATEGORIES.reduce((sum, category) => sum + byCategory[category][basis], 0) * CONTINGENCY_RATE);
  return { min: share("min"), target: share("target"), conservative: share("conservative") };
}

function roundToCent(usd: number): number {
  return Math.round(usd * 100) / 100;
}
