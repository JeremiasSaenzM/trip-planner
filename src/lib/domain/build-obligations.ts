import { convertPaidToUsd, type ApproximatePaidConversion } from "./convert-paid-to-usd";
import { convertToUsd, type FxRate } from "./convert-to-usd";
import type { SavingsEntry } from "./calculate-required-savings";
import { lastIncomeDateOnOrBefore, type IncomeCadence } from "./income-cadence";
import type { Basis, InfoState, PaymentTiming, RateKind } from "./types";

export type PaymentForObligations = {
  id: string;
  budgetLineId: string;
  description: string;
  /** The real amount, for a fixed payment (paymentAmountIsFixed()) --
   * null on a placeholder, which stores share instead. */
  totalAmount: number | null;
  /** The fraction of its budget line a placeholder covers (1 is all of
   * it, 0.3 a 30% deposit) -- null on a fixed payment. */
  share: number | null;
  /** What has actually left an account so far, in currency. */
  paidAmount: number;
  currency: string;
  /** YYYY-MM-DD, or null -- a payment with no due date yet. */
  dueDate: string | null;
  /** When the money goes. Never read for any figure: only to say, in
   * words, why an undated payment sits at departure (obligationTiming()). */
  timingType: PaymentTiming;
  status: "planned" | "committed" | "paid" | "cancelled";
  /** The payment's own information_state (its amount), not its dates'. */
  informationState: InfoState;
};

/**
 * Whether a payment's amount is a fixed figure -- the same at every
 * basis -- or a placeholder that moves with its budget line.
 *
 * Fixed when, and only when, one of these holds:
 *   - status is "committed" or "paid": the money is promised or gone, so
 *     there's no range left to it;
 *   - information_state is "confirmed": the amount itself is a sourced
 *     fact (a confirmed room rate, a quoted fare), even before booking.
 * Everything else -- in practice "planned" with an estimate, assumption,
 * pending, decision, historical or conflicting amount -- is a
 * placeholder: it stores a share of its line, not an amount, and is that
 * share of the line's own figure at each basis. Recording a real booking
 * (status committed/paid) or confirming the amount is what stops it
 * moving. The database stores exactly this split
 * (payments_share_only_while_placeholder): total_amount on a fixed
 * payment, share on a placeholder.
 * ("cancelled" never reaches here: cancelled payments build no obligation.)
 */
export function paymentAmountIsFixed(payment: Pick<PaymentForObligations, "status" | "informationState">): boolean {
  return payment.status === "committed" || payment.status === "paid" || payment.informationState === "confirmed";
}

export type BudgetLineForObligations = {
  id: string;
  description: string;
  amountMin: number;
  amountTarget: number;
  amountConservative: number;
  currency: string;
  /** YYYY-MM-DD, the day the traveller finished the line; null while
   * it's open (lineIsClosed()). */
  closedOn: string | null;
  /** True only for the computed contingency reserve
   * (calculateContingencyReserve()), which no payment ever covers: its
   * obligation says so instead of reading as a line missing its payment.
   * Absent on every stored line. */
  isContingencyReserve?: boolean;
};

/**
 * Whether the traveller has closed a budget line: given the day it was
 * finished (budget_lines.closed_on). Its own field, never its
 * information state -- being finished and being well-evidenced are
 * separate facts, and a line actually paid for is often 'confirmed',
 * with the source that goes with it. A closed line contributes no
 * future obligation at any
 * basis: not its payments' unpaid remainders, and not the part of it no
 * payment covers. Its three planned figures are left exactly as they
 * were, as the record of what was planned (lineActualCost() says what
 * it really cost), and so is its information state.
 *
 * Never inferred: "no unpaid payments remain" can't tell a payment not
 * created yet from one that never will be, and only the traveller knows
 * which. So closing is always the traveller's explicit act, never this
 * function's conclusion.
 */
export function lineIsClosed(line: Pick<BudgetLineForObligations, "closedOn">): boolean {
  return line.closedOn !== null;
}

/**
 * A payment's amount at every basis: the one place the fixed-versus-
 * placeholder rule (paymentAmountIsFixed()) turns what's stored into a
 * figure at a basis. Every reader of a payment's amount -- the savings
 * plan below and the Payments page -- goes through this.
 *
 *   - Fixed: its own totalAmount, the same at every basis, in the
 *     payment's currency. Money promised or gone doesn't have a range.
 *   - Placeholder: its line's figure at each basis times its share. A
 *     share of a line is in the line's currency, which is also the
 *     payment's own: create_payment and update_payment_details keep the
 *     two equal for a placeholder. A payment covering the whole
 *     line (share 1) reports the line's own minimum/target/conservative,
 *     and two payments of 0.3 and 0.7 together are always exactly the
 *     line. Nothing is copied, so changing the line moves the payment.
 *
 * With no line to take a share of (not in the set the caller passed),
 * a placeholder has no figure: zero at every basis, rather than a guess.
 */
export function paymentAmountsByBasis(
  payment: Pick<PaymentForObligations, "status" | "informationState" | "totalAmount" | "share">,
  line: Pick<BudgetLineForObligations, "amountMin" | "amountTarget" | "amountConservative"> | undefined,
): Record<Basis, number> {
  if (paymentAmountIsFixed(payment) || payment.share === null) {
    const amount = payment.totalAmount ?? 0;
    return { minimum: amount, target: amount, conservative: amount };
  }
  if (!line) return { minimum: 0, target: 0, conservative: 0 };
  return {
    minimum: line.amountMin * payment.share,
    target: line.amountTarget * payment.share,
    conservative: line.amountConservative * payment.share,
  };
}

/**
 * What's still to pay on a payment at every basis: its amount there
 * (paymentAmountsByBasis()) less what has actually been paid, never
 * below zero. The paid part is subtracted after the basis is applied,
 * not scaled with it -- 10,000 paid is 10,000 at every basis. A payment
 * whose paid amount reaches its amount owes nothing at that basis.
 */
export function paymentRemaindersByBasis(
  payment: Pick<PaymentForObligations, "status" | "informationState" | "totalAmount" | "share" | "paidAmount">,
  line: Pick<BudgetLineForObligations, "amountMin" | "amountTarget" | "amountConservative"> | undefined,
): Record<Basis, number> {
  const amounts = paymentAmountsByBasis(payment, line);
  return {
    minimum: Math.max(0, amounts.minimum - payment.paidAmount),
    target: Math.max(0, amounts.target - payment.paidAmount),
    conservative: Math.max(0, amounts.conservative - payment.paidAmount),
  };
}

// Structurally a superset of calculate-required-savings's Obligation, so
// the caller can pass result.obligations straight into
// calculateRequiredSavings() without mapping -- same pattern as
// BudgetLineForRollup/FxRate elsewhere in this directory.
export type BuiltObligation = {
  /** What this obligation was built from -- one payment's unpaid
   * remainder, or the part of a budget line no payment covers yet. Lets
   * a caller check every payment ended up in exactly one deadline.
   * partlyCovered: the line has active payments, just not enough to
   * cover it -- as opposed to no payment recorded against it at all.
   * contingencyReserve: the line is the computed reserve, which is held,
   * not paid, so no payment is missing from it. */
  origin:
    | { kind: "payment"; paymentId: string; timingType: PaymentTiming }
    | { kind: "unallocated"; budgetLineId: string; partlyCovered: boolean; contingencyReserve: boolean };
  description: string;
  amountMinimumUsd: number;
  amountTargetUsd: number;
  amountConservativeUsd: number;
  /** The same amount, per basis, in the currency it was recorded in,
   * before any conversion -- what the traveller will recognise ("£330",
   * not "$419"). Equal across bases for a fixed payment
   * (paymentAmountIsFixed()); scaled with its line for a placeholder. */
  originalAmounts: Record<Basis, number>;
  originalCurrency: string;
  /** YYYY-MM-DD, the payment's own due date as recorded -- null for an
   * undated payment or an unallocated remainder. dueDate below is where
   * the plan actually puts it. */
  originalDueDate: string | null;
  /** YYYY-MM-DD, when the money is owed as far as the plan is concerned:
   * the payment's own date, or departure when it was undated or due after
   * leaving (see clampedToDeparture). Never after departureDate. */
  owedDate: string;
  /** YYYY-MM-DD, the saving deadline: the last income date on or before
   * owedDate (lastIncomeDateOnOrBefore()), because money owed on 1 July
   * can't be saved from income arriving 31 July. This is the date every
   * savings figure groups and counts by. Equal to owedDate when that's
   * already an income date. */
  dueDate: string;
  /** True when there was no due date to use and this was set to
   * departureDate (an undated payment, or an unallocated remainder). */
  isEstimatedDueDate: boolean;
  /** True when an explicit due date after departure was pulled back to it:
   * money needed during the trip must be saved before leaving. */
  clampedToDeparture: boolean;
};

export type ObligationTiming =
  | "on_date"
  | "moved_to_departure"
  | "during_trip"
  | "contingency_reserve"
  | "undated"
  | "unallocated";

/**
 * How an obligation's place in the plan relates to its own due date, so
 * the UI can say it in words instead of silently showing the moved date:
 *   on_date            -- due on its own date, before departure
 *   moved_to_departure -- due after departure; saved for by departure
 *   during_trip        -- a payment with no due date, spent during the trip
 *                         (timing "paid_during_trip"): saved for by
 *                         departure by rule, not by assumption
 *   contingency_reserve -- the computed reserve: held for the unexpected,
 *                         so it's saved for by departure by rule
 *   undated            -- any other payment with no due date; assumed due
 *                         at departure
 *   unallocated        -- part of a budget line no payment covers yet;
 *                         also assumed due at departure
 */
export function obligationTiming(
  obligation: Pick<BuiltObligation, "origin" | "clampedToDeparture" | "isEstimatedDueDate">,
): ObligationTiming {
  if (obligation.origin.kind === "unallocated") {
    return obligation.origin.contingencyReserve ? "contingency_reserve" : "unallocated";
  }
  if (obligation.clampedToDeparture) return "moved_to_departure";
  if (obligation.isEstimatedDueDate) {
    return obligation.origin.kind === "payment" && obligation.origin.timingType === "paid_during_trip"
      ? "during_trip"
      : "undated";
  }
  return "on_date";
}

export type MissingObligationRate = {
  description: string;
  currency: string;
  rateKind: RateKind;
};

/** A trip payment, for money set aside: only the part the traveller
 * said came out of savings (payments.paid_from_savings) draws on it. */
export type PaymentPaidFromSavings = {
  description: string;
  currency: string;
  /** In the payment's currency; never more than what was paid. */
  paidFromSavings: number;
};

export type BuildObligationsInput = {
  /** Scenario-scoped: the trip's shared (scenario_id null) payments plus
   * this scenario's own. Obligations (and the budget-line netting in
   * rule 4) are built only from these. */
  payments: PaymentForObligations[];
  /** Scenario-scoped the same way as payments. */
  budgetLines: BudgetLineForObligations[];
  /** Trip-level, every payment the trip has ever made across every
   * scenario -- "already paid from savings" is a historical fact
   * independent of which scenario you're currently viewing, so it isn't
   * re-scoped. */
  allTripPayments: PaymentPaidFromSavings[];
  /** Already USD. Trip-level, same reasoning as allTripPayments. */
  savingsEntries: SavingsEntry[];
  rates: FxRate[];
  /** YYYY-MM-DD, the day the traveller leaves -- resolved by the caller
   * with resolveDepartureDate() (the trip's own departure date, else the
   * event's first official day). null if neither exists. */
  departureDate: string | null;
  /** event.dates_state === 'confirmed', resolved by the caller. */
  departureDateConfirmed: boolean;
  /** When the traveller's income arrives (TRAVELLER_INCOME_CADENCE) --
   * every saving deadline snaps back to the last income date on or
   * before the day its money is owed. */
  incomeCadence: IncomeCadence;
  /** YYYY-MM-DD, "today" -- used only to convert already-paid amounts
   * (observed rate) and to filter which savings entries count so far.
   * Never used as a due date. */
  asOfDate: string;
};

export type BuildObligationsResult =
  | {
      status: "no_departure_date";
      /** Still computed with no departure date: money set aside minus
       * what's been paid out of it is a fact about the past, independent
       * of when the trip starts. Only the obligations need a date. */
      availableUsd: number;
      /** What was paid from savings beyond the savings recorded -- 0
       * unless savings are missing from the record. Said, never shown
       * as a negative balance. */
      paidFromSavingsBeyondRecordedUsd: number;
      /** Amounts paid from savings converted at a planning rate,
       * because no observed rate is on record. Counted, and said. */
      approximatePaid: ApproximatePaidConversion[];
      /** Only amounts paid from savings that couldn't be converted -- no
       * obligation is built, so none of those can be missing a rate. */
      missingRates: MissingObligationRate[];
    }
  | {
      status: "ready";
      obligations: BuiltObligation[];
      /** Total savings minus what was paid out of them (convertPaidToUsd()),
       * across every payment -- including cancelled ones, since that money
       * left the pot regardless of a later cancellation. Never negative:
       * money set aside isn't a quantity that goes below zero. */
      availableUsd: number;
      paidFromSavingsBeyondRecordedUsd: number;
      approximatePaid: ApproximatePaidConversion[];
      /** True when departureDateConfirmed is false. */
      provisional: boolean;
      missingRates: MissingObligationRate[];
      /** YYYY-MM-DD, the departure date every obligation was clamped to. */
      departureDate: string;
      /** YYYY-MM-DD, the last income date on or before departure -- the
       * saving deadline for everything owed at departure. */
      departureSaveBy: string;
    };

/**
 * Turns payments and budget lines into the Obligation[] shape
 * calculateRequiredSavings() needs, without double-counting: each
 * payment becomes an obligation for its own unpaid remainder; each
 * budget line adds a "due at departure" obligation only for whatever its
 * linked payments don't already cover. Cancelled payments are excluded
 * from obligation-building (but their paid amount still reduces
 * availableUsd).
 *
 * The departure rule: every obligation is due on or before departureDate.
 * One due after it (a hotel paid at the property mid-trip, a rail pass
 * bought on arrival) is moved back to departureDate, because money spent
 * during the trip can't be saved from income earned during the trip --
 * it has to be set aside before leaving. An undated payment, and a budget
 * line's unallocated remainder, are assumed due at departure for the same
 * reason: it's the latest date the money could still be saved by. Each
 * keeps its original amount, currency and due date, so the plan can show
 * what was moved and why (see obligationTiming()).
 *
 * The income rule, applied after the departure rule: an obligation's
 * saving deadline (dueDate) is the last income date on or before the day
 * it's owed (owedDate), at the traveller's incomeCadence -- money owed on
 * 1 or 2 July has to be saved by 30 June when income arrives at month
 * end. Like the departure rule it moves only the saving deadline, never
 * the payment's own due date (originalDueDate).
 *
 * Bases: minimum converts at planning_base, like target (same as
 * rollUpBudgetByScenario); conservative at planning_conservative. A
 * fixed payment (paymentAmountIsFixed()) is the same amount at every
 * basis. A placeholder payment takes its line's minimum/target/
 * conservative shape, so a line fully covered by a planned estimate
 * payment still shows its own range -- and that range is due on the
 * payment's date, not at departure, because that's when the money is
 * needed. Each line's unallocated remainder is netted per basis against
 * its payments' amounts at that same basis.
 */
// A line's uncovered remainder, in USD, with floating-point residue
// treated as nothing. Scaling a placeholder by its line's ratio doesn't
// always land exactly on the line's figure (39 * (31 / 39) is
// 30.999999999999996), and a remainder of a few billionths of a cent
// isn't money anyone has to save -- under half a cent rounds to $0.00,
// so it's zero here too. Never negative: payments covering more than
// the line leave nothing over, not a credit.
const HALF_CENT_USD = 0.005;
function settledRemainder(usd: number): number {
  return usd < HALF_CENT_USD ? 0 : usd;
}

export function buildObligations(input: BuildObligationsInput): BuildObligationsResult {
  const missingRates: MissingObligationRate[] = [];

  function toUsd(amount: number, currency: string, rateKind: RateKind, description: string): number | null {
    const converted = convertToUsd({ amount, currency, rateKind, rates: input.rates, asOfDate: input.asOfDate });
    if (converted === null) {
      missingRates.push({ description, currency, rateKind });
      return null;
    }
    return converted.amountUsd;
  }

  const savedUsd = input.savingsEntries
    .filter((entry) => entry.recordedOn <= input.asOfDate)
    .reduce((sum, entry) => sum + entry.amountUsd, 0);

  // Only money the traveller said came out of savings draws on them.
  // Money paid from elsewhere never was in the pot, and closing or
  // settling already took it out of what's owed -- deducting it here too
  // would count it twice, and ask for it to be saved again. What was
  // paid from savings is a fact, so it always counts: at the observed
  // rate, else the best rate on record, flagged as approximate
  // (convertPaidToUsd()). Missing only when the currency has no rate at all.
  const approximatePaid: ApproximatePaidConversion[] = [];
  const paidFromSavingsUsd = input.allTripPayments.reduce((sum, payment) => {
    if (payment.paidFromSavings <= 0) return sum;
    const description = `${payment.description} (paid from savings)`;
    const converted = convertPaidToUsd({
      amount: payment.paidFromSavings,
      currency: payment.currency,
      rates: input.rates,
      asOfDate: input.asOfDate,
    });
    if (converted === null) {
      missingRates.push({ description, currency: payment.currency, rateKind: "observed" });
      return sum;
    }
    if (converted.approximate) {
      approximatePaid.push({
        description: payment.description,
        amount: payment.paidFromSavings,
        currency: payment.currency,
        amountUsd: converted.amountUsd,
        rateKind: converted.rateKind,
        rateDate: converted.rateDate,
      });
    }
    return sum + converted.amountUsd;
  }, 0);

  const availableUsd = Math.max(0, savedUsd - paidFromSavingsUsd);
  const paidFromSavingsBeyondRecordedUsd = Math.max(0, paidFromSavingsUsd - savedUsd);

  if (input.departureDate === null) {
    return { status: "no_departure_date", availableUsd, paidFromSavingsBeyondRecordedUsd, approximatePaid, missingRates };
  }
  const departureDate = input.departureDate;
  const departureSaveBy = lastIncomeDateOnOrBefore(departureDate, input.incomeCadence);

  // A closed line (lineIsClosed()) is left out of the plan entirely: its
  // payments build no obligation and its uncovered part isn't charged
  // anywhere. Money paid from savings against it still left the pot, so
  // it still counts in availableUsd above.
  const closedLineIds = new Set(input.budgetLines.filter(lineIsClosed).map((line) => line.id));
  const openLines = input.budgetLines.filter((line) => !closedLineIds.has(line.id));
  const activePayments = input.payments.filter(
    (payment) => payment.status !== "cancelled" && !closedLineIds.has(payment.budgetLineId),
  );
  const obligations: BuiltObligation[] = [];
  const linesById = new Map(input.budgetLines.map((line) => [line.id, line]));


  function toUsdByBasis(amounts: Record<Basis, number>, currency: string, description: string) {
    const minimum = toUsd(amounts.minimum, currency, "planning_base", description);
    const target = toUsd(amounts.target, currency, "planning_base", description);
    const conservative = toUsd(amounts.conservative, currency, "planning_conservative", description);
    if (minimum === null || target === null || conservative === null) return null;
    return { minimum, target, conservative };
  }

  for (const payment of activePayments) {
    // Against its line in this scenario's set. A payment paid in full
    // (at every basis) owes nothing and builds no obligation at all.
    const originalAmounts = paymentRemaindersByBasis(payment, linesById.get(payment.budgetLineId));
    if (originalAmounts.minimum <= 0 && originalAmounts.target <= 0 && originalAmounts.conservative <= 0) continue;

    const usd = toUsdByBasis(originalAmounts, payment.currency, payment.description);
    if (usd === null) continue;

    const isEstimatedDueDate = payment.dueDate === null;
    let owedDate = payment.dueDate ?? departureDate;
    let clampedToDeparture = false;
    if (!isEstimatedDueDate && owedDate > departureDate) {
      owedDate = departureDate;
      clampedToDeparture = true;
    }

    obligations.push({
      origin: { kind: "payment", paymentId: payment.id, timingType: payment.timingType },
      description: payment.description,
      originalAmounts,
      originalCurrency: payment.currency,
      originalDueDate: payment.dueDate,
      amountMinimumUsd: usd.minimum,
      amountTargetUsd: usd.target,
      amountConservativeUsd: usd.conservative,
      owedDate,
      dueDate: lastIncomeDateOnOrBefore(owedDate, input.incomeCadence),
      isEstimatedDueDate,
      clampedToDeparture,
    });
  }

  for (const line of openLines) {
    const linkedPayments = activePayments.filter((payment) => payment.budgetLineId === line.id);

    // What the line's payments already cover, at each basis -- their
    // full totals (paid part included), scaled the same way as their
    // obligations above, so the line isn't counted twice at any basis.
    const linked = { minimum: 0, target: 0, conservative: 0 };
    for (const payment of linkedPayments) {
      const usd = toUsdByBasis(
        paymentAmountsByBasis(payment, linesById.get(payment.budgetLineId)),
        payment.currency,
        payment.description,
      );
      if (usd === null) continue;
      linked.minimum += usd.minimum;
      linked.target += usd.target;
      linked.conservative += usd.conservative;
    }

    const lineTargetUsd = toUsd(line.amountTarget, line.currency, "planning_base", line.description);
    const lineConservativeUsd = toUsd(line.amountConservative, line.currency, "planning_conservative", line.description);
    if (lineTargetUsd === null || lineConservativeUsd === null) continue;
    // Same currency and rate kind as lineTargetUsd, which just converted,
    // so this can't be the one that's missing a rate.
    const lineMinimumUsd = toUsd(line.amountMin, line.currency, "planning_base", line.description) ?? 0;

    const remainderMinimumUsd = settledRemainder(lineMinimumUsd - linked.minimum);
    const remainderTargetUsd = settledRemainder(lineTargetUsd - linked.target);
    const remainderConservativeUsd = settledRemainder(lineConservativeUsd - linked.conservative);
    if (remainderMinimumUsd === 0 && remainderTargetUsd === 0 && remainderConservativeUsd === 0) continue;

    obligations.push({
      origin: {
        kind: "unallocated",
        budgetLineId: line.id,
        partlyCovered: linkedPayments.length > 0,
        contingencyReserve: line.isContingencyReserve === true,
      },
      description: line.isContingencyReserve ? line.description : `${line.description} (unallocated)`,
      // The remainder is netted in USD (its payments may be in another
      // currency than the line), so there's no original-currency figure
      // for it -- its USD remainders stand in, per basis.
      originalAmounts: {
        minimum: remainderMinimumUsd,
        target: remainderTargetUsd,
        conservative: remainderConservativeUsd,
      },
      originalCurrency: "USD",
      originalDueDate: null,
      amountMinimumUsd: remainderMinimumUsd,
      amountTargetUsd: remainderTargetUsd,
      amountConservativeUsd: remainderConservativeUsd,
      owedDate: departureDate,
      dueDate: departureSaveBy,
      isEstimatedDueDate: true,
      clampedToDeparture: false,
    });
  }

  return {
    status: "ready",
    obligations,
    availableUsd,
    paidFromSavingsBeyondRecordedUsd,
    approximatePaid,
    provisional: !input.departureDateConfirmed,
    missingRates,
    departureDate,
    departureSaveBy,
  };
}
