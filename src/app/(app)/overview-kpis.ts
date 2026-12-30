import type { BuiltObligation } from "@/lib/domain/build-obligations";
import type { DeadlinePot } from "@/lib/domain/build-deadline-pots";
import { convertPaidToUsd, type ApproximatePaidConversion } from "@/lib/domain/convert-paid-to-usd";
import type { FxRate } from "@/lib/domain/convert-to-usd";
import { obligationAmount } from "@/lib/domain/group-obligations-by-due-date";
import { incomeDatesBetween, type IncomeCadence } from "@/lib/domain/income-cadence";
import type { ResolvedDeparture } from "@/lib/domain/resolve-departure-date";
import type { RollUpBudgetByScenarioResult } from "@/lib/domain/roll-up-budget-by-scenario";
import type { Basis } from "@/lib/domain/types";

// The Overview's four tiles read figures the page already has -- the
// rollup, the obligations, the deadline pots, the departure. Nothing here
// is a new rule: each function only gathers, adds up, and says where two
// figures that ought to agree don't.

const BASIS_KEY = { minimum: "min", target: "target", conservative: "conservative" } as const;

// Below half a cent a difference is floating-point residue, not money
// (the same threshold buildObligations() settles remainders at).
const HALF_CENT_USD = 0.005;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days from one YYYY-MM-DD to another; negative when `to` is earlier. */
export function daysFrom(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

export type PaymentForStillToPay = {
  id: string;
  budgetLineId: string;
  description: string;
  paidAmount: number;
  currency: string;
};

/** One budget line where paid plus still to pay isn't what the line
 * counts for in the trip cost. differenceUsd is paid + still to pay
 * minus the line's own figure: positive when the two come to more. */
export type StillToPayDifference = {
  budgetLineId: string;
  description: string;
  differenceUsd: number;
  /** The line has no rate at this basis, so it's not in the trip cost at
   * all, while what's paid or owed on it is. */
  lineHasNoRate: boolean;
};

export type StillToPay = {
  /** The rollup's total at the basis: the trip cost range's own figure. */
  tripCostUsd: number;
  /** Money that has actually left an account for this scenario's lines,
   * cancelled payments included (it left all the same): what a closed
   * line's actual cost is made of too. */
  paidUsd: number;
  /** The part of the trip cost not yet handed over: every obligation at
   * the basis -- the same list the required saving and the pots are
   * built from. Not the same as unfunded: money set aside may already
   * cover some or all of it. null with no departure date: there are no
   * obligations then. */
  stillToPayUsd: number | null;
  /** paidUsd as a share of tripCostUsd; null when the trip costs $0. */
  paidShare: number | null;
  /** Money set aside, net of what was paid out of it. */
  setAsideUsd: number;
  /** Lines where paid + still to pay isn't the line's figure, largest
   * first. Together they account for the whole gap, to the cent:
   * paidUsd + stillToPayUsd - tripCostUsd. Empty when they agree. */
  differences: StillToPayDifference[];
  /** Paid at a planning rate, for want of an observed one. */
  approximatePaid: ApproximatePaidConversion[];
  /** Paid in a currency with no rate at all, so not in paidUsd. */
  paidMissingRate: { description: string; currency: string }[];
};

/**
 * How far the plan is from being paid for: the trip cost at the basis,
 * what's been paid, and what's still to pay -- not yet handed over,
 * whether or not money set aside already covers it.
 *
 * Paid plus still to pay is usually the trip cost, but not by
 * construction, so it's checked line by line and never forced. Closed
 * lines always agree (the rollup counts them at what was paid). An open
 * line can disagree when money paid on it is converted at the observed
 * rate while its planned figure uses the planning rate, when its payments
 * add up to more than its own figure, or when a cancelled payment had
 * money paid on it. Each such line is named, with its difference.
 */
export function buildStillToPay(input: {
  rollup: Pick<RollUpBudgetByScenarioResult, "totals" | "lines">;
  /** null with no departure date. */
  obligations: BuiltObligation[] | null;
  /** Scenario-scoped: the payments on this scenario's lines. */
  payments: PaymentForStillToPay[];
  rates: FxRate[];
  asOfDate: string;
  basis: Basis;
  availableUsd: number;
}): StillToPay {
  const key = BASIS_KEY[input.basis];
  const tripCostUsd = input.rollup.totals[key];

  const paidByLine = new Map<string, number>();
  const approximatePaid: ApproximatePaidConversion[] = [];
  const paidMissingRate: { description: string; currency: string }[] = [];
  for (const payment of input.payments) {
    if (payment.paidAmount <= 0) continue;
    const converted = convertPaidToUsd({
      amount: payment.paidAmount,
      currency: payment.currency,
      rates: input.rates,
      asOfDate: input.asOfDate,
    });
    if (converted === null) {
      paidMissingRate.push({ description: payment.description, currency: payment.currency });
      continue;
    }
    if (converted.approximate) {
      approximatePaid.push({
        description: payment.description,
        amount: payment.paidAmount,
        currency: payment.currency,
        amountUsd: converted.amountUsd,
        rateKind: converted.rateKind,
        rateDate: converted.rateDate,
      });
    }
    paidByLine.set(payment.budgetLineId, (paidByLine.get(payment.budgetLineId) ?? 0) + converted.amountUsd);
  }
  const paidUsd = [...paidByLine.values()].reduce((sum, usd) => sum + usd, 0);
  const setAsideUsd = input.availableUsd;
  const paidShare = tripCostUsd > 0 ? paidUsd / tripCostUsd : null;

  if (input.obligations === null) {
    return {
      tripCostUsd,
      paidUsd,
      stillToPayUsd: null,
      paidShare,
      setAsideUsd,
      differences: [],
      approximatePaid,
      paidMissingRate,
    };
  }

  const lineOfPayment = new Map(input.payments.map((payment) => [payment.id, payment.budgetLineId]));
  const owedByLine = new Map<string, number>();
  for (const obligation of input.obligations) {
    const lineId =
      obligation.origin.kind === "payment"
        ? (lineOfPayment.get(obligation.origin.paymentId) ?? obligation.origin.paymentId)
        : obligation.origin.budgetLineId;
    owedByLine.set(lineId, (owedByLine.get(lineId) ?? 0) + obligationAmount(obligation, input.basis));
  }
  const stillToPayUsd = [...owedByLine.values()].reduce((sum, usd) => sum + usd, 0);

  const lines = new Map(input.rollup.lines.map((line) => [line.id, line]));
  const lineIds = new Set([...lines.keys(), ...paidByLine.keys(), ...owedByLine.keys()]);
  const differences: StillToPayDifference[] = [];
  for (const lineId of lineIds) {
    const line = lines.get(lineId);
    const lineUsd = line?.usd[key] ?? null;
    const differenceUsd = (paidByLine.get(lineId) ?? 0) + (owedByLine.get(lineId) ?? 0) - (lineUsd ?? 0);
    if (Math.abs(differenceUsd) < HALF_CENT_USD) continue;
    differences.push({
      budgetLineId: lineId,
      description: line?.description ?? lineId,
      differenceUsd,
      lineHasNoRate: lineUsd === null,
    });
  }
  differences.sort(
    (a, b) => Math.abs(b.differenceUsd) - Math.abs(a.differenceUsd) || a.description.localeCompare(b.description),
  );

  return {
    tripCostUsd,
    paidUsd,
    stillToPayUsd,
    paidShare,
    setAsideUsd,
    differences,
    approximatePaid,
    paidMissingRate,
  };
}

/** Money set aside against what's still to pay, at one basis. */
export type SetAsideAgainstStillToPay =
  | { kind: "nothing_to_pay" }
  | { kind: "covered"; spareUsd: number }
  | { kind: "short"; shortUsd: number };

/**
 * One subtraction: money set aside minus what's still to pay, at the
 * selected basis. It's a position, not a promise -- covered overall
 * doesn't mean each deadline is covered in time (the savings plan
 * answers that, pot by pot), so this checks nothing about timing and its
 * wording must claim nothing about it either.
 *
 * setAsideUsd is the money-set-aside figure the app already computes
 * (savings recorded minus what was paid from them, buildObligations()),
 * passed through buildStillToPay() -- never recalculated here. null with
 * no departure date, when there's no still-to-pay figure to compare.
 */
export function compareSetAsideToStillToPay(
  figure: Pick<StillToPay, "stillToPayUsd" | "setAsideUsd">,
): SetAsideAgainstStillToPay | null {
  if (figure.stillToPayUsd === null) return null;
  if (figure.stillToPayUsd < HALF_CENT_USD) return { kind: "nothing_to_pay" };
  const differenceUsd = figure.setAsideUsd - figure.stillToPayUsd;
  if (differenceUsd > -HALF_CENT_USD) return { kind: "covered", spareUsd: Math.max(0, differenceUsd) };
  return { kind: "short", shortUsd: -differenceUsd };
}

export type NextDeadline = {
  /** YYYY-MM-DD, the pot's saving deadline. */
  dueDate: string;
  amountUsd: number;
  /** Negative for a deadline already past. */
  daysAway: number;
  /** Paydays still to come before it (incomeDatesBetween()): income that
   * can still be saved toward it. 0 for a deadline already past. */
  paydaysLeft: number;
  /** Money set aside that's left for this deadline, once any earlier
   * deadline has been paid from it -- the same order buildDeadlinePots()
   * covers them in. */
  setAsideTowardUsd: number;
  /** Whether that money covers the whole pot. */
  covered: boolean;
  /** What it doesn't cover; 0 when covered. With paydays left, this is
   * simply what's still to save before then. */
  shortUsd: number;
  /** Not covered, and no payday left to cover it from: only money
   * already set aside can meet it, and there isn't enough. The one case
   * the tile shows in red. */
  unmet: boolean;
};

/**
 * The deadline that matters now. A deadline already past that money set
 * aside didn't cover comes first (buildDeadlinePots()' shortfallNow): it's
 * the one thing that can't wait. Otherwise the first deadline not yet
 * reached. One already past and covered was simply paid from savings, so
 * it's skipped. null when nothing is still ahead and nothing past is unmet.
 *
 * Red is for a deadline that can only be met from money already set aside
 * -- past, or with no payday left before it -- and isn't. One with a
 * payday still to come can be met from income not yet arrived, so it's
 * never red: the tile says what's left to save before then.
 */
export function buildNextDeadline(input: {
  pots: DeadlinePot[];
  availableUsd: number;
  asOfDate: string;
  incomeCadence: IncomeCadence;
}): NextDeadline | null {
  const unmetPast = input.pots.find((pot) => pot.isPastDue && pot.shortfallNow !== null);
  const pot = unmetPast ?? input.pots.find((candidate) => !candidate.isPastDue);
  if (!pot) return null;

  // What's left of money set aside for this pot: whatever the pots before
  // it (always past ones; an upcoming pot is only ever the first upcoming)
  // didn't take.
  const before = input.pots.slice(0, input.pots.indexOf(pot));
  const spentEarlier = before.reduce((sum, earlier) => sum + earlier.amountUsd - (earlier.shortfallNow ?? 0), 0);
  const setAsideTowardUsd = Math.max(0, input.availableUsd - spentEarlier);
  const shortUsd = pot.amountUsd - setAsideTowardUsd;
  const covered = shortUsd < HALF_CENT_USD;
  const paydaysLeft = incomeDatesBetween(input.asOfDate, pot.dueDate, input.incomeCadence);

  return {
    dueDate: pot.dueDate,
    amountUsd: pot.amountUsd,
    daysAway: daysFrom(input.asOfDate, pot.dueDate),
    paydaysLeft,
    setAsideTowardUsd,
    covered,
    shortUsd: covered ? 0 : shortUsd,
    unmet: !covered && paydaysLeft === 0,
  };
}

export type UntilDeparture = {
  date: string;
  /** Negative once the day has passed. */
  days: number;
  /** The date used isn't confirmed. */
  provisional: boolean;
  /** Where the date came from (resolveDepartureDate()). */
  source: ResolvedDeparture["source"];
};

export function buildUntilDeparture(departure: ResolvedDeparture | null, asOfDate: string): UntilDeparture | null {
  if (!departure) return null;
  return {
    date: departure.date,
    days: daysFrom(asOfDate, departure.date),
    provisional: !departure.confirmed,
    source: departure.source,
  };
}
