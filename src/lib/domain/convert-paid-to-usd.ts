import { convertToUsd, type FxRate } from "./convert-to-usd";
import type { RateKind } from "./types";

// Best evidence first: the rate actually observed, then the planning
// rate, then the cautious planning rate.
const PAID_RATE_ORDER: RateKind[] = ["observed", "planning_base", "planning_conservative"];

export type PaidConversion = {
  amountUsd: number;
  rateKind: RateKind;
  rateUsed: number;
  rateDate: string;
  /** True when no observed rate was on record and a planning rate stood
   * in: the dollar figure is an approximation, and must say so. */
  approximate: boolean;
};

export type ApproximatePaidConversion = {
  description: string;
  amount: number;
  currency: string;
  amountUsd: number;
  rateKind: RateKind;
  rateDate: string;
};

/**
 * Converts money already paid to USD at the best rate on record.
 *
 * Money paid is a fact, so it is always counted: a payment made in its
 * own currency may never have an observed rate (nothing was converted),
 * and leaving a real expense out of a total is worse than stating it
 * approximately. An approximate figure is visible and can be judged; a
 * missing one can't. Returns null only when the currency has no rate of
 * any kind -- the one case that is genuinely missing.
 *
 * Only for money already paid. Planned figures keep their own rate kind
 * (planning_base, or planning_conservative for the safety test) with no
 * fallback: substituting the base rate for a missing conservative one
 * would make the cautious total look better than the evidence supports.
 */
export function convertPaidToUsd(input: {
  amount: number;
  currency: string;
  rates: FxRate[];
  asOfDate: string;
}): PaidConversion | null {
  for (const rateKind of PAID_RATE_ORDER) {
    const converted = convertToUsd({ ...input, rateKind });
    if (converted !== null) {
      return {
        amountUsd: converted.amountUsd,
        rateKind,
        rateUsed: converted.rateUsed,
        rateDate: converted.rateDate,
        approximate: rateKind !== "observed" && input.currency !== "USD",
      };
    }
  }
  return null;
}
