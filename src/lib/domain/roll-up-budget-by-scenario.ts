import { lineIsClosed, type PaymentForObligations } from "./build-obligations";
import { calculateLineActualCost } from "./calculate-line-actual-cost";
import { convertPaidToUsd, type ApproximatePaidConversion } from "./convert-paid-to-usd";
import { convertToUsd, type FxRate } from "./convert-to-usd";
import type { BudgetCategory, InfoState, RateKind } from "./types";

const ALL_CATEGORIES: BudgetCategory[] = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"];
const ALL_INFO_STATES: InfoState[] = [
  "confirmed",
  "estimate",
  "assumption",
  "decision",
  "pending",
  "historical",
  "conflicting",
];

export type BudgetLineForRollup = {
  id: string;
  tripId: string;
  scenarioId: string | null;
  category: BudgetCategory;
  description: string;
  amountMin: number;
  amountTarget: number;
  amountConservative: number;
  currency: string;
  informationState: InfoState;
  /** Null while open; a date once the traveller has closed it (lineIsClosed()). */
  closedOn: string | null;
  /** True only for the computed contingency reserve. It's in every
   * total, but never in statesPresent or allConfirmed: its state is the
   * app's own 10% rule ("decision"), not a figure anyone can go and
   * confirm, and a system applying a rule must not report its own rule
   * as missing information (G-027). */
  isContingencyReserve?: boolean;
};

export type RollUpBudgetByScenarioInput = {
  tripId: string;
  scenarioId: string;
  asOfDate: string;
  budgetLines: BudgetLineForRollup[];
  /** Trip-wide, like buildObligations()' allTripPayments: what a closed
   * line actually cost is what was paid against it, whichever scenario
   * the payment was recorded under. */
  payments: Pick<PaymentForObligations, "budgetLineId" | "paidAmount" | "currency">[];
  rates: FxRate[];
};

export type CategoryTotals = { min: number; target: number; conservative: number };

/** How much of a category is finished: its lines, how many of them are
 * closed (lineIsClosed() -- the traveller said so; never inferred from
 * its payments being paid), and what those closed lines cost in USD.
 * closedUsd is already inside byCategory, at all three bases, so it never
 * exceeds the category's total at any basis. */
export type CategoryClosedTotals = { lines: number; closedLines: number; closedUsd: number };

export type MissingRate = { category: BudgetCategory; currency: string; rateKind: RateKind };

/** One line's own share of totals, so a reader that needs a line's
 * figure takes it from here instead of converting it a second time. A
 * basis is null where the line has no rate there, and so isn't in
 * totals at that basis either. totals is exactly the sum of these. */
export type RolledUpLine = {
  id: string;
  description: string;
  category: BudgetCategory;
  closed: boolean;
  usd: { min: number | null; target: number | null; conservative: number | null };
};

export type RollUpBudgetByScenarioResult = {
  totals: CategoryTotals;
  lines: RolledUpLine[];
  byCategory: Record<BudgetCategory, CategoryTotals>;
  closedByCategory: Record<BudgetCategory, CategoryClosedTotals>;
  statesPresent: Record<InfoState, number>;
  allConfirmed: boolean;
  /** Every line a rate couldn't be found for -- that line's contribution
   * is excluded from totals, never silently dropped without a trace. */
  missingRates: MissingRate[];
  /** A closed line's actual cost converted at a planning rate, because
   * no observed rate is on record: counted in the totals, and said. */
  approximatePaid: ApproximatePaidConversion[];
  complete: boolean;
};

/**
 * Rolls up a scenario's budget lines (its own plus the trip's shared,
 * scenario_id = null, lines -- never another trip's shared lines) into
 * USD totals. min/target convert at the planning_base rate,
 * conservative at planning_conservative, matching the planning-vs-
 * financial-safety-test split in CLAUDE.md.
 *
 * A closed line (lineIsClosed()) counts at what it actually cost
 * (calculateLineActualCost()) at all three bases -- converted the way
 * money already paid is everywhere else (convertPaidToUsd()) -- not at its
 * planned spread. Its planned figures stay stored for comparing plan
 * with reality; they just stop feeding the range, so the gap between
 * minimum and conservative closes as real prices replace guesses
 * instead of staying as wide on departure day as a year out.
 */
export function rollUpBudgetByScenario(input: RollUpBudgetByScenarioInput): RollUpBudgetByScenarioResult {
  const totals: CategoryTotals = { min: 0, target: 0, conservative: 0 };
  const byCategory = Object.fromEntries(
    ALL_CATEGORIES.map((category) => [category, { min: 0, target: 0, conservative: 0 }]),
  ) as Record<BudgetCategory, CategoryTotals>;
  const closedByCategory = Object.fromEntries(
    ALL_CATEGORIES.map((category) => [category, { lines: 0, closedLines: 0, closedUsd: 0 }]),
  ) as Record<BudgetCategory, CategoryClosedTotals>;
  const statesPresent = Object.fromEntries(ALL_INFO_STATES.map((state) => [state, 0])) as Record<
    InfoState,
    number
  >;
  const missingRates: MissingRate[] = [];
  const approximatePaid: ApproximatePaidConversion[] = [];
  const lines: RolledUpLine[] = [];

  const includedLines = input.budgetLines.filter(
    (line) => line.tripId === input.tripId && (line.scenarioId === input.scenarioId || line.scenarioId === null),
  );

  // The reserve is a rule applied to the other lines, not a figure to
  // confirm (see isContingencyReserve): counting it would keep
  // allConfirmed false forever.
  const statedLines = includedLines.filter((line) => line.isContingencyReserve !== true);

  for (const line of includedLines) {
    if (line.isContingencyReserve !== true) statesPresent[line.informationState] += 1;
    closedByCategory[line.category].lines += 1;

    if (lineIsClosed(line)) {
      closedByCategory[line.category].closedLines += 1;
      let actualUsd = 0;
      let missing = false;
      for (const cost of calculateLineActualCost(line.id, input.payments)) {
        const converted = convertPaidToUsd({
          amount: cost.amount,
          currency: cost.currency,
          rates: input.rates,
          asOfDate: input.asOfDate,
        });
        if (converted === null) {
          missingRates.push({ category: line.category, currency: cost.currency, rateKind: "observed" });
          missing = true;
          continue;
        }
        actualUsd += converted.amountUsd;
        if (converted.approximate) {
          approximatePaid.push({
            description: line.description,
            amount: cost.amount,
            currency: cost.currency,
            amountUsd: converted.amountUsd,
            rateKind: converted.rateKind,
            rateDate: converted.rateDate,
          });
        }
      }
      if (!missing) {
        for (const basis of ["min", "target", "conservative"] as const) {
          totals[basis] += actualUsd;
          byCategory[line.category][basis] += actualUsd;
        }
        closedByCategory[line.category].closedUsd += actualUsd;
      }
      const closedUsd = missing ? null : actualUsd;
      lines.push({
        id: line.id,
        description: line.description,
        category: line.category,
        closed: true,
        usd: { min: closedUsd, target: closedUsd, conservative: closedUsd },
      });
      continue;
    }

    const minUsd = convertToUsd({
      amount: line.amountMin,
      currency: line.currency,
      rateKind: "planning_base",
      rates: input.rates,
      asOfDate: input.asOfDate,
    });
    const targetUsd = convertToUsd({
      amount: line.amountTarget,
      currency: line.currency,
      rateKind: "planning_base",
      rates: input.rates,
      asOfDate: input.asOfDate,
    });
    const conservativeUsd = convertToUsd({
      amount: line.amountConservative,
      currency: line.currency,
      rateKind: "planning_conservative",
      rates: input.rates,
      asOfDate: input.asOfDate,
    });

    if (minUsd === null || targetUsd === null) {
      missingRates.push({ category: line.category, currency: line.currency, rateKind: "planning_base" });
    } else {
      totals.min += minUsd.amountUsd;
      totals.target += targetUsd.amountUsd;
      byCategory[line.category].min += minUsd.amountUsd;
      byCategory[line.category].target += targetUsd.amountUsd;
    }

    if (conservativeUsd === null) {
      missingRates.push({ category: line.category, currency: line.currency, rateKind: "planning_conservative" });
    } else {
      totals.conservative += conservativeUsd.amountUsd;
      byCategory[line.category].conservative += conservativeUsd.amountUsd;
    }

    const planningMissing = minUsd === null || targetUsd === null;
    lines.push({
      id: line.id,
      description: line.description,
      category: line.category,
      closed: false,
      usd: {
        min: planningMissing ? null : minUsd.amountUsd,
        target: planningMissing ? null : targetUsd.amountUsd,
        conservative: conservativeUsd?.amountUsd ?? null,
      },
    });
  }

  return {
    totals,
    lines,
    byCategory,
    closedByCategory,
    statesPresent,
    allConfirmed: statedLines.length > 0 && statedLines.every((line) => line.informationState === "confirmed"),
    missingRates,
    approximatePaid,
    complete: missingRates.length === 0,
  };
}
