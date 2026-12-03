import type { ApproximatePaidConversion } from "@/lib/domain/convert-paid-to-usd";

import { formatAmountCompact, formatDate, formatUsd } from "./format";

const RATE_WORDS = {
  observed: "the observed rate",
  planning_base: "the planning rate",
  planning_conservative: "the cautious planning rate",
} as const;

// The note under a total that counts money already paid at a planning
// rate, because no observed rate is on record (convertPaidToUsd()). One
// note per affected total, naming every payment it covers, so the
// approximation is visible and can be judged -- never a silent gap.
export function approximateRateNote(conversions: ApproximatePaidConversion[]): string | null {
  if (conversions.length === 0) return null;
  const parts = conversions.map(
    (c) =>
      `${c.description}: ${formatAmountCompact(c.amount, c.currency)} paid, counted as ${formatUsd(c.amountUsd)} at ${RATE_WORDS[c.rateKind]} of ${formatDate(c.rateDate)}`,
  );
  return `* Includes money paid with no actual exchange rate on record, converted at a planning rate. ${parts.join("; ")}.`;
}
