import type { CategoryTotals } from "@/lib/domain/roll-up-budget-by-scenario";
import type { Basis } from "@/lib/domain/types";

// "What the trip could cost" draws the three totals as one band, from
// minimum to conservative. This only works out where each figure sits on
// it -- the totals themselves come from the rollup, unchanged.

// Below half a cent a difference is floating-point residue, not money
// (the same threshold buildObligations() settles remainders at).
const HALF_CENT_USD = 0.005;

// Within this far of an end, Target's label is anchored on the tick's
// side away from that end instead of centred on it, so it never runs
// past the band's edge.
const LABEL_EDGE = 0.2;

export type CostBand =
  | {
      kind: "band";
      basis: Basis;
      min: number;
      target: number;
      conservative: number;
      /** Where Target sits from minimum (0) to conservative (1). */
      targetAt: number;
      /** Where the selected basis sits: 0, targetAt, or 1. */
      selectedAt: number;
      targetLabelAlign: "start" | "center" | "end";
    }
  /** Minimum and conservative are the same figure (every line finished,
   * or every line's three figures equal): there's no band to draw. */
  | { kind: "no_spread"; basis: Basis; value: number }
  /** The database keeps min <= target <= conservative for each line in
   * its own currency, but the USD totals can still come out of order:
   * conservative converts at its own rate, and a line with no rate at one
   * basis is left out of that basis's total only. Then a band would
   * misdraw them, so the tile says so in words and draws nothing. */
  | { kind: "out_of_order"; basis: Basis; min: number; target: number; conservative: number };

export function buildCostBand(totals: CategoryTotals, basis: Basis): CostBand {
  const { min, target, conservative } = totals;
  if (target < min - HALF_CENT_USD || conservative < target - HALF_CENT_USD) {
    return { kind: "out_of_order", basis, min, target, conservative };
  }
  const spread = conservative - min;
  if (spread < HALF_CENT_USD) {
    return { kind: "no_spread", basis, value: target };
  }
  const targetAt = Math.min(1, Math.max(0, (target - min) / spread));
  const selectedAt = basis === "minimum" ? 0 : basis === "conservative" ? 1 : targetAt;
  const targetLabelAlign = targetAt < LABEL_EDGE ? "start" : targetAt > 1 - LABEL_EDGE ? "end" : "center";
  return { kind: "band", basis, min, target, conservative, targetAt, selectedAt, targetLabelAlign };
}
