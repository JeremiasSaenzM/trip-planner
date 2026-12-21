import type { RollUpBudgetByScenarioResult } from "@/lib/domain/roll-up-budget-by-scenario";
import type { Basis, BudgetCategory } from "@/lib/domain/types";

import { CATEGORY_LABELS, CATEGORY_ORDER } from "./category-labels";

/**
 * How much of a category is paid. A line is paid when it's closed
 * (lineIsClosed()): the traveller said it's finished -- never inferred
 * from its payments being paid. "all" when every line in the category is
 * closed, "part" when some are, "none" when none are. J, the computed
 * contingency, has no line that can ever close, so it's always "none".
 */
export type CategoryPaid = "all" | "part" | "none";

export type DonutRow = {
  category: BudgetCategory;
  label: string;
  /** The category at the selected basis, in USD. Always above zero. */
  amountUsd: number;
  /** What its closed lines cost: at most amountUsd. */
  paidUsd: number;
  paid: CategoryPaid;
  /** Where the arc starts and ends, as fractions of the ring (0 to 1). */
  start: number;
  end: number;
  /** Where the hatched, paid span ends: from start, never past end. */
  paidEnd: number;
};

export type Donut = { totalUsd: number; rows: DonutRow[] };

const BASIS_KEY = { minimum: "min", target: "target", conservative: "conservative" } as const;

/**
 * The ring and its legend, built from the same rollup as the cost range:
 * one row per category worth more than $0 at the selected basis,
 * largest first (ties in letter order, so the order never varies), and
 * the ring drawn in that same order. A paid share of a category is
 * hatched from the start of its arc; the category keeps its colour and
 * its place either way -- money already spent is still part of the whole.
 */
export function buildDonut(
  rollup: Pick<RollUpBudgetByScenarioResult, "byCategory" | "closedByCategory">,
  basis: Basis,
): Donut {
  const key = BASIS_KEY[basis];
  const present = CATEGORY_ORDER.map((category) => ({ category, amountUsd: rollup.byCategory[category][key] }))
    .filter((row) => row.amountUsd > 0)
    .sort((a, b) => b.amountUsd - a.amountUsd || CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category));

  const totalUsd = present.reduce((sum, row) => sum + row.amountUsd, 0);

  let cumulative = 0;
  const rows = present.map((row, index): DonutRow => {
    const closed = rollup.closedByCategory[row.category];
    const paid: CategoryPaid =
      row.category === "J" || closed.closedLines === 0
        ? "none"
        : closed.closedLines === closed.lines
          ? "all"
          : "part";
    const paidUsd = paid === "none" ? 0 : Math.min(Math.max(closed.closedUsd, 0), row.amountUsd);

    const start = cumulative / totalUsd;
    cumulative += row.amountUsd;
    // The last arc closes the ring exactly, whatever the floating point.
    const end = index === present.length - 1 ? 1 : cumulative / totalUsd;
    const paidEnd = start + (end - start) * (paidUsd / row.amountUsd);

    return {
      category: row.category,
      label: CATEGORY_LABELS[row.category],
      amountUsd: row.amountUsd,
      paidUsd,
      paid,
      start,
      end,
      paidEnd: Math.min(paidEnd, end),
    };
  });

  return { totalUsd, rows };
}
