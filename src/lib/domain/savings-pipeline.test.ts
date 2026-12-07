import { describe, expect, it } from "vitest";

import { buildDeadlinePots } from "./build-deadline-pots";
import { buildObligations, type BudgetLineForObligations, type PaymentForObligations } from "./build-obligations";
import { buildParallelSavingsPlan } from "./build-parallel-savings-plan";
import { calculateRequiredSavings, cumulativeAt, requiredMonthlyAt } from "./calculate-required-savings";
import type { FxRate } from "./convert-to-usd";
import { TRAVELLER_INCOME_CADENCE } from "./income-cadence";
import { resolveDepartureDate } from "./resolve-departure-date";
import { BASES } from "./types";

// These tests' paid money came out of money set aside, as every payment
// was assumed to before paid_from_savings existed. A payment paid from
// elsewhere is tested on its own, in build-obligations.test.ts.
function allFromSavings<T extends { paidAmount: number }>(payments: T[]): (T & { paidFromSavings: number })[] {
  return payments.map((payment) => ({ ...payment, paidFromSavings: payment.paidAmount }));
}

// The whole savings pipeline, end to end, the way dashboard-data.ts runs
// it: one set of obligations feeds the headline (calculateRequiredSavings),
// the parallel plan, and the expanded pot list. These tests fail if any of
// them ever stops agreeing with the others about which payments are in
// the plan.
//
// Fictional amounts, shaped like a routing with money moving after the
// event starts: an arrival city a few days early, a stay after the
// event, and two payments with no due date at all.

const AS_OF = "2026-10-20";
const EVENT_START = "2028-07-05";
const TRIP_DEPARTURE = "2028-07-02";
// Month-end income: the last income date before TRIP_DEPARTURE, and so
// the saving deadline for everything owed at departure.
const DEPARTURE_SAVE_BY = "2028-06-30";

const RATES: FxRate[] = ["planning_base", "planning_conservative", "observed"].flatMap((rateKind) => [
  { currency: "GBP", rateKind: rateKind as FxRate["rateKind"], rateToUsd: rateKind === "planning_conservative" ? 1.35 : 1.25, rateDate: "2026-10-01" },
  { currency: "EUR", rateKind: rateKind as FxRate["rateKind"], rateToUsd: rateKind === "planning_conservative" ? 1.15 : 1.08, rateDate: "2026-10-01" },
]);

// The figure each payment's own line (L-<id>) is built from below: a
// placeholder stores a share of its line, not an amount, so the amount
// lives here instead.
const AMOUNTS = new Map<string, number>();

// A placeholder (planned estimate) covers all of its line, share 1. A
// committed, paid or cancelled one stores its real amount instead
// (payments_share_only_while_placeholder).
function payment(
  id: string,
  description: string,
  amount: number,
  currency: string,
  dueDate: string | null,
  overrides: Partial<PaymentForObligations> = {},
): PaymentForObligations {
  AMOUNTS.set(id, amount);
  const fixed = overrides.status !== undefined && overrides.status !== "planned";
  return {
    id,
    budgetLineId: `L-${id}`,
    description,
    totalAmount: fixed ? amount : null,
    share: fixed ? null : 1,
    paidAmount: 0,
    currency,
    dueDate,
    timingType: "unknown",
    status: "planned",
    informationState: "estimate",
    ...overrides,
  };
}

function lineFor(p: PaymentForObligations): BudgetLineForObligations {
  const amount = AMOUNTS.get(p.id)!;
  return {
    id: p.budgetLineId,
    description: p.description,
    amountMin: amount,
    amountTarget: amount,
    amountConservative: amount,
    currency: p.currency,
    closedOn: null,
  };
}

const PAYMENTS: PaymentForObligations[] = [
  payment("flights", "Flights", 1500, "USD", "2028-01-31"),
  payment("insurance", "Insurance", 100, "USD", "2028-04-30"),
  payment("arrival-night", "Arrival night", 80, "USD", "2028-07-01"),
  payment("event-stay", "Event stay (choir arrangement)", 300, "GBP", null),
  payment("event-fee", "Event fee", 40, "USD", null),
  payment("city-nights", "City nights after the event", 900, "USD", "2028-07-10"),
  payment("city-transport", "City transport", 80, "EUR", "2028-07-12"),
  payment("deposit", "Deposit, part paid", 200, "USD", "2027-06-01", { paidAmount: 50, status: "committed" }),
  payment("cancelled", "Cancelled booking", 120, "USD", "2028-03-01", { status: "cancelled" }),
];

// One line per payment, each fully covered -- plus one with nothing
// booked against it yet, so the plan also carries an unallocated remainder.
const BUDGET_LINES: BudgetLineForObligations[] = [
  ...PAYMENTS.map(lineFor),
  { id: "L-food", description: "Food", amountMin: 300, amountTarget: 400, amountConservative: 550, currency: "USD", closedOn: null },
];

// Everything buildDeadlinePots() needs from a ready result, bar the basis.
function potInputs(result: Extract<ReturnType<typeof buildObligations>, { status: "ready" }>) {
  return {
    obligations: result.obligations,
    asOfDate: AS_OF,
    departureDate: result.departureDate,
    availableUsd: result.availableUsd,
  };
}

function runPipeline(departureDate: string, payments: PaymentForObligations[] = PAYMENTS) {
  const result = buildObligations({
    payments,
    allTripPayments: allFromSavings(payments),
    budgetLines: BUDGET_LINES,
    savingsEntries: [{ amountUsd: 600, recordedOn: "2026-09-01" }],
    rates: RATES,
    departureDate,
    departureDateConfirmed: false,
    incomeCadence: TRAVELLER_INCOME_CADENCE,
    asOfDate: AS_OF,
  });
  if (result.status !== "ready") throw new Error("expected ready");
  expect(result.missingRates).toEqual([]);

  const savings = calculateRequiredSavings({
    incomeCadence: TRAVELLER_INCOME_CADENCE,
    asOfDate: AS_OF,
    savingsEntries: [{ amountUsd: result.availableUsd, recordedOn: AS_OF }],
    obligations: result.obligations,
  });
  return { result, savings };
}

// Payments the plan must fund: not cancelled, with something still unpaid.
const FUNDABLE_PAYMENT_IDS = PAYMENTS.filter((p) => p.status !== "cancelled" && AMOUNTS.get(p.id)! > p.paidAmount)
  .map((p) => p.id)
  .sort();

describe("the savings pipeline: headline, schedule and pots agree on one payment set", () => {
  for (const basis of BASES) {
    it(`every fundable payment is in exactly one pot, and nothing else is (${basis})`, () => {
      const { result } = runPipeline(TRIP_DEPARTURE);
      const pots = buildDeadlinePots({ ...potInputs(result), basis });

      const paymentIdsInPots = pots
        .flatMap((pot) => pot.items)
        .filter((item) => item.timing !== "unallocated")
        .map((item) => PAYMENTS.find((p) => p.description === item.description)!.id)
        .sort();
      expect(paymentIdsInPots).toEqual(FUNDABLE_PAYMENT_IDS);

      const obligationPaymentIds = result.obligations
        .flatMap((o) => (o.origin.kind === "payment" ? [o.origin.paymentId] : []))
        .sort();
      expect(obligationPaymentIds).toEqual(FUNDABLE_PAYMENT_IDS);
    });

    it(`the pots add up to the schedule's final cumulative total, and each pot to its own items (${basis})`, () => {
      const { result, savings } = runPipeline(TRIP_DEPARTURE);
      const pots = buildDeadlinePots({ ...potInputs(result), basis });

      const potTotal = pots.reduce((sum, pot) => sum + pot.amountUsd, 0);
      expect(potTotal).toBeCloseTo(cumulativeAt(savings.schedule.at(-1)!, basis), 6);
      for (const pot of pots) {
        expect(pot.items.reduce((sum, item) => sum + item.amountUsd, 0)).toBeCloseTo(pot.amountUsd, 6);
      }
      expect(pots.map((pot) => pot.dueDate)).toEqual(savings.schedule.map((entry) => entry.dueDate));
    });

    it(`the headline is the tightest deadline's rate, and funds every pot by its date (${basis})`, () => {
      const { result, savings } = runPipeline(TRIP_DEPARTURE);
      const headline = savings.bindingRequirement[basis];

      const rates = savings.schedule.map((entry) => requiredMonthlyAt(entry, basis) ?? 0);
      expect(headline).toBeCloseTo(Math.max(...rates), 6);

      // Saving the headline every month reaches each deadline's cumulative
      // total in time -- including the last one, which holds everything.
      for (const entry of savings.schedule) {
        expect(result.availableUsd + headline * entry.monthsUntil!).toBeGreaterThanOrEqual(
          cumulativeAt(entry, basis) - 1e-6,
        );
      }
    });

    it(`the parallel plan plans for the same total as the pots (${basis})`, () => {
      const { result } = runPipeline(TRIP_DEPARTURE);
      const pots = buildDeadlinePots({ ...potInputs(result), basis });
      const potTotal = pots.reduce((sum, pot) => sum + pot.amountUsd, 0);

      const common = {
        obligations: result.obligations,
        availableUsd: result.availableUsd,
        asOfDate: AS_OF,
        basis,
        incomeCadence: TRAVELLER_INCOME_CADENCE,
      };
      const parallel = buildParallelSavingsPlan(common);

      expect(parallel.pots.reduce((sum, pot) => sum + pot.amountUsd, 0)).toBeCloseTo(potTotal, 6);
      expect(parallel.pots.map((pot) => pot.dueDate)).toEqual(pots.map((pot) => pot.dueDate));
    });
  }
});

describe("payments due after departure, and payments with no due date", () => {
  it("moves a payment due after departure into the departure pot, keeping its own date and amount", () => {
    const { result } = runPipeline(TRIP_DEPARTURE);
    const pots = buildDeadlinePots({ ...potInputs(result), basis: "target" });
    const departurePot = pots.find((pot) => pot.includesDeparture)!;

    expect(pots.at(-1)).toBe(departurePot);
    expect(departurePot.dueDate).toBe(DEPARTURE_SAVE_BY);
    expect(departurePot.items).toContainEqual(
      expect.objectContaining({
        description: "City transport",
        originalAmount: 80,
        originalCurrency: "EUR",
        originalDueDate: "2028-07-12",
        timing: "moved_to_departure",
      }),
    );
    expect(departurePot.items).toContainEqual(
      expect.objectContaining({ description: "City nights after the event", timing: "moved_to_departure" }),
    );
  });

  it("assumes an undated payment is due at departure, and says so", () => {
    const { result } = runPipeline(TRIP_DEPARTURE);
    const pots = buildDeadlinePots({ ...potInputs(result), basis: "target" });
    const departurePot = pots.find((pot) => pot.includesDeparture)!;

    expect(departurePot.items).toContainEqual(
      expect.objectContaining({
        description: "Event stay (choir arrangement)",
        originalAmount: 300,
        originalCurrency: "GBP",
        originalDueDate: null,
        timing: "undated",
      }),
    );
  });

  it("says a payment spent during the trip is saved for by departure by rule, not by assumption", () => {
    const marked = PAYMENTS.map((p) => (p.id === "event-fee" ? { ...p, timingType: "paid_during_trip" as const } : p));
    const { result } = runPipeline(TRIP_DEPARTURE, marked);
    const departurePot = buildDeadlinePots({ ...potInputs(result), basis: "target" }).find((pot) => pot.includesDeparture)!;

    expect(departurePot.items).toContainEqual(
      expect.objectContaining({ description: "Event fee", originalDueDate: null, timing: "during_trip" }),
    );
    // The other undated payment is still an assumption, and says so.
    expect(departurePot.items).toContainEqual(
      expect.objectContaining({ description: "Event stay (choir arrangement)", timing: "undated" }),
    );
    // Rule before assumption, inside the pot.
    const order = departurePot.items.map((item) => item.timing);
    expect(order.indexOf("during_trip")).toBeLessThan(order.indexOf("undated"));
  });

  it("keeps a payment due before departure on its own date, saved for by the last income before it", () => {
    const { result } = runPipeline(TRIP_DEPARTURE);
    const pots = buildDeadlinePots({ ...potInputs(result), basis: "target" });

    // Owed 1 July, the day before departure: not moved by the departure
    // rule, but July's income comes too late for it -- so it shares the
    // 30 June pot, still showing its own date.
    const juneEnd = pots.find((pot) => pot.dueDate === DEPARTURE_SAVE_BY)!;
    expect(juneEnd.items).toContainEqual(
      expect.objectContaining({ description: "Arrival night", originalDueDate: "2028-07-01", timing: "on_date" }),
    );
    expect(juneEnd.owedLaterOn).toEqual(["2028-07-01", TRIP_DEPARTURE]);
  });

  it("lists the unpaid remainder of a part-paid payment, not its total", () => {
    const { result } = runPipeline(TRIP_DEPARTURE);
    const pots = buildDeadlinePots({ ...potInputs(result), basis: "target" });

    expect(pots.flatMap((pot) => pot.items)).toContainEqual(
      expect.objectContaining({ description: "Deposit, part paid", originalAmount: 150, amountUsd: 150 }),
    );
  });

  it("anchors on the trip's departure date when it's earlier than the event start", () => {
    const departure = resolveDepartureDate({
      windowDepartureDate: TRIP_DEPARTURE,
      windowTravelDatesState: "estimate",
      windowOrigin: "trip",
      eventStartDate: EVENT_START,
      eventDatesState: "pending",
    })!;
    const fromTrip = runPipeline(departure.date);
    const fromEvent = runPipeline(EVENT_START);

    // Owed on the trip's own date; both dates fall after the 30 June
    // income, so both save toward it.
    const undated = (run: typeof fromTrip) => run.result.obligations.find((o) => o.isEstimatedDueDate)!;
    expect(undated(fromTrip).owedDate).toBe(TRIP_DEPARTURE);
    expect(undated(fromEvent).owedDate).toBe(EVENT_START);
    expect(fromTrip.savings.schedule.at(-1)!.dueDate).toBe(DEPARTURE_SAVE_BY);
    // Same money, never more time to save it in: never a lower requirement.
    expect(fromTrip.savings.bindingRequirement.target).toBeGreaterThanOrEqual(
      fromEvent.savings.bindingRequirement.target,
    );
    expect(cumulativeAt(fromTrip.savings.schedule.at(-1)!, "target")).toBeCloseTo(
      cumulativeAt(fromEvent.savings.schedule.at(-1)!, "target"),
      6,
    );
  });
});

// What #33 missed: every line covered by a planned estimate payment for
// its target amount, with the line's minimum below target and its
// conservative above. #33's tests only exercised minimum through
// unallocated remainders, so they passed while every chart came out the
// same at all three bases.
describe("the chart data differs between bases when the amounts do", () => {
  const COVERED_PAYMENTS: PaymentForObligations[] = [
    payment("flights", "Flights", 1500, "USD", "2028-01-31", { informationState: "estimate" }),
    payment("stay", "Stay", 600, "GBP", "2028-06-30", { informationState: "estimate" }),
    payment("transport", "Transport", 100, "EUR", "2028-07-12", { informationState: "estimate" }),
  ];
  const COVERED_LINES: BudgetLineForObligations[] = [
    { id: "L-flights", description: "Flights", amountMin: 1200, amountTarget: 1500, amountConservative: 1900, currency: "USD", closedOn: null },
    { id: "L-stay", description: "Stay", amountMin: 350, amountTarget: 600, amountConservative: 700, currency: "GBP", closedOn: null },
    { id: "L-transport", description: "Transport", amountMin: 80, amountTarget: 100, amountConservative: 130, currency: "EUR", closedOn: null },
  ];

  function chartData() {
    const result = buildObligations({
      payments: COVERED_PAYMENTS,
      allTripPayments: allFromSavings(COVERED_PAYMENTS),
      budgetLines: COVERED_LINES,
      savingsEntries: [],
      rates: RATES,
      departureDate: TRIP_DEPARTURE,
      departureDateConfirmed: false,
      incomeCadence: TRAVELLER_INCOME_CADENCE,
      asOfDate: AS_OF,
    });
    if (result.status !== "ready") throw new Error("expected ready");
    const savings = calculateRequiredSavings({
      incomeCadence: TRAVELLER_INCOME_CADENCE,
      asOfDate: AS_OF,
      savingsEntries: [],
      obligations: result.obligations,
    });
    return Object.fromEntries(
      BASES.map((basis) => {
        const pots = buildDeadlinePots({ ...potInputs(result), basis });
        const common = {
          obligations: result.obligations,
          availableUsd: 0,
          asOfDate: AS_OF,
          basis,
          incomeCadence: TRAVELLER_INCOME_CADENCE,
        };
        return [
          basis,
          {
            headline: savings.bindingRequirement[basis],
            cumulative: savings.schedule.map((entry) => cumulativeAt(entry, basis)),
            pots: pots.map((pot) => pot.amountUsd),
            parallel: buildParallelSavingsPlan(common).pots.map((pot) => pot.amountUsd),
          },
        ];
      }),
    ) as unknown as Record<(typeof BASES)[number], Record<string, unknown>>;
  }

  it("headline, schedule, pots and the parallel plan differ between minimum, target and conservative", () => {
    const data = chartData();
    for (const key of ["headline", "cumulative", "pots", "parallel"]) {
      expect(data.minimum[key], `${key}: minimum vs target`).not.toEqual(data.target[key]);
      expect(data.conservative[key], `${key}: conservative vs target`).not.toEqual(data.target[key]);
    }
  });

  it("totals each basis at its lines' own figures: minimum, target, conservative", () => {
    const data = chartData();
    const usd = (usdAmount: number, gbp: number, eur: number, kind: "planning_base" | "planning_conservative") =>
      usdAmount + gbp * (kind === "planning_base" ? 1.25 : 1.35) + eur * (kind === "planning_base" ? 1.08 : 1.15);
    expect((data.minimum.cumulative as number[]).at(-1)).toBeCloseTo(usd(1200, 350, 80, "planning_base"), 6);
    expect((data.target.cumulative as number[]).at(-1)).toBeCloseTo(usd(1500, 600, 100, "planning_base"), 6);
    expect((data.conservative.cumulative as number[]).at(-1)).toBeCloseTo(usd(1900, 700, 130, "planning_conservative"), 6);
  });
});

describe("a remainder that's zero at the selected basis is never listed", () => {
  // A booked payment covers the line's minimum but not its target or
  // conservative: the line still has an unallocated remainder, just not
  // at the minimum basis.
  const booked: PaymentForObligations = payment("hotel", "Hotel booking", 350, "USD", "2027-03-31", { status: "committed" });
  const line: BudgetLineForObligations = {
    id: booked.budgetLineId,
    description: "Hotel",
    amountMin: 300,
    amountTarget: 400,
    amountConservative: 500,
    currency: "USD",
    closedOn: null,
  };

  function run(basis: (typeof BASES)[number]) {
    const result = buildObligations({
      payments: [booked],
      allTripPayments: allFromSavings([booked]),
      budgetLines: [line],
      savingsEntries: [],
      rates: RATES,
      departureDate: TRIP_DEPARTURE,
      departureDateConfirmed: true,
      incomeCadence: TRAVELLER_INCOME_CADENCE,
      asOfDate: AS_OF,
    });
    if (result.status !== "ready") throw new Error("expected ready");
    const common = {
      obligations: result.obligations,
      availableUsd: result.availableUsd,
      asOfDate: AS_OF,
      basis,
      incomeCadence: TRAVELLER_INCOME_CADENCE,
    };
    return {
      pots: buildDeadlinePots({ ...potInputs(result), basis }),
      parallel: buildParallelSavingsPlan(common),
    };
  }

  it("leaves it out of the pots and the parallel plan at the minimum basis", () => {
    const { pots, parallel } = run("minimum");
    expect(pots.flatMap((pot) => pot.items).map((item) => item.timing)).toEqual(["on_date"]);
    expect(pots.map((pot) => pot.dueDate)).toEqual(["2027-03-31"]);
    expect(parallel.pots.map((pot) => pot.dueDate)).toEqual(["2027-03-31"]);
  });

  it("still lists it at the bases where something is left to cover", () => {
    for (const [basis, amount] of [["target", 50], ["conservative", 150]] as const) {
      const { pots } = run(basis);
      const remainder = pots.flatMap((pot) => pot.items).find((item) => item.timing === "unallocated");
      expect(remainder).toMatchObject({ amountUsd: amount, partlyCovered: true });
    }
  });
});

describe("saving deadlines snap back to the last income date (month-end income)", () => {
  function potsFor(payments: PaymentForObligations[], savedUsd = 0, asOfDate = AS_OF) {
    const result = buildObligations({
      payments,
      allTripPayments: allFromSavings(payments),
      budgetLines: payments.map(lineFor),
      savingsEntries: savedUsd > 0 ? [{ amountUsd: savedUsd, recordedOn: asOfDate }] : [],
      rates: RATES,
      departureDate: TRIP_DEPARTURE,
      departureDateConfirmed: true,
      incomeCadence: TRAVELLER_INCOME_CADENCE,
      asOfDate,
    });
    if (result.status !== "ready") throw new Error("expected ready");
    return {
      result,
      pots: buildDeadlinePots({ ...potInputs(result), asOfDate, basis: "target" }),
    };
  }

  it("groups a payment due on the 1st of a month under the previous month-end", () => {
    const { result, pots } = potsFor([payment("rail", "Rail pass", 120, "USD", "2028-03-01")]);

    expect(pots.map((pot) => pot.dueDate)).toEqual(["2028-02-29"]);
    expect(pots[0].owedLaterOn).toEqual(["2028-03-01"]);
    // The payment's own due date is untouched -- only the saving deadline moved.
    expect(pots[0].items[0]).toMatchObject({ originalDueDate: "2028-03-01", timing: "on_date" });
    expect(result.obligations[0]).toMatchObject({ owedDate: "2028-03-01", dueDate: "2028-02-29" });
  });

  it("keeps a payment due exactly on a month-end where it is", () => {
    const { pots } = potsFor([payment("visa", "Visa fee", 60, "USD", "2028-01-31")]);

    expect(pots.map((pot) => pot.dueDate)).toEqual(["2028-01-31"]);
    expect(pots[0].owedLaterOn).toEqual([]);
  });

  it("puts two payments on either side of a month-end into different pots", () => {
    // 29 April is before April's income arrives, so it's saved for by 31
    // March; 1 May is after it, so 30 April's income still counts.
    const { pots } = potsFor([
      payment("before", "Hostel deposit", 40, "USD", "2028-04-29"),
      payment("after", "Coach ticket", 25, "USD", "2028-05-01"),
    ]);

    expect(pots.map((pot) => [pot.dueDate, pot.items.map((item) => item.description)])).toEqual([
      ["2028-03-31", ["Hostel deposit"]],
      ["2028-04-30", ["Coach ticket"]],
    ]);
  });

  it("merges payments owed on different days into one pot when they share an income date", () => {
    const { pots } = potsFor([
      payment("jun30", "Last night before leaving", 70, "USD", "2028-06-30"),
      payment("jul1", "Airport transfer", 30, "USD", "2028-07-01"),
      payment("undated", "Travel insurance", 50, "USD", null),
    ]);

    expect(pots).toHaveLength(1);
    expect(pots[0]).toMatchObject({ dueDate: DEPARTURE_SAVE_BY, amountUsd: 150, includesDeparture: true });
    expect(pots[0].owedLaterOn).toEqual(["2028-07-01", TRIP_DEPARTURE]);
  });

  it("treats a deadline already past as paid from savings when they cover it, and as a shortfall only when they don't", () => {
    // Owed 25 Oct, today 20 Oct: October's income arrives on the 31st,
    // too late, so the deadline is 30 Sep -- already behind us.
    const owed = [payment("soon", "Registration fee", 100, "USD", "2026-10-25")];

    const covered = potsFor(owed, 150).pots[0];
    expect(covered).toMatchObject({ dueDate: "2026-09-30", isPastDue: true, shortfallNow: null });

    const short = potsFor(owed, 60).pots[0];
    expect(short).toMatchObject({ dueDate: "2026-09-30", isPastDue: true });
    expect(short.shortfallNow).toBeCloseTo(40, 6);
  });
});

// The live case: "Travel insurance, 10-15 February", 25,000 / 28,750 /
// 35,000, one placeholder payment covering all of it. The traveller sits
// at Minimum, sees 25,000, pays 25,000 and records it as settling the
// payment. record_payment(p_settles => true) leaves the row exactly as
// below: paid, its real amount what was paid, no share.
describe("recording a full payment against a placeholder", () => {
  const LINE: BudgetLineForObligations = {
    id: "L-insurance",
    description: "Travel insurance",
    amountMin: 25000,
    amountTarget: 28750,
    amountConservative: 35000,
    currency: "USD",
    closedOn: null,
  };
  const PLANNED: PaymentForObligations = {
    id: "insurance",
    budgetLineId: LINE.id,
    description: "Travel insurance",
    totalAmount: null,
    share: 1,
    paidAmount: 0,
    currency: "USD",
    dueDate: "2027-02-10",
    timingType: "unknown",
    status: "planned",
    informationState: "estimate",
  };
  const SETTLED: PaymentForObligations = { ...PLANNED, status: "paid", totalAmount: 25000, share: null, paidAmount: 25000 };
  // The last month-end income before the payment's own due date.
  const PAYMENT_POT = "2027-01-31";

  function pots(payment: PaymentForObligations, basis: (typeof BASES)[number]) {
    const result = buildObligations({
      payments: [payment],
      allTripPayments: allFromSavings([payment]),
      budgetLines: [LINE],
      savingsEntries: [{ amountUsd: 30000, recordedOn: "2026-09-01" }],
      rates: RATES,
      departureDate: TRIP_DEPARTURE,
      departureDateConfirmed: true,
      incomeCadence: TRAVELLER_INCOME_CADENCE,
      asOfDate: AS_OF,
    });
    if (result.status !== "ready") throw new Error("expected ready");
    return { result, pots: buildDeadlinePots({ ...potInputs(result), basis }) };
  }

  it("had the line's own figure in that deadline's pot at each basis before", () => {
    const expected = { minimum: 25000, target: 28750, conservative: 35000 };
    for (const basis of BASES) {
      const pot = pots(PLANNED, basis).pots.find((p) => p.dueDate === PAYMENT_POT);
      expect(pot?.amountUsd).toBeCloseTo(expected[basis], 6);
    }
  });

  it("clears that deadline's pot to zero at all three bases", () => {
    for (const basis of BASES) {
      const { pots: after } = pots(SETTLED, basis);
      const amountThere = after.filter((p) => p.dueDate === PAYMENT_POT).reduce((sum, p) => sum + p.amountUsd, 0);
      expect(amountThere, basis).toBe(0);
      expect(after.flatMap((p) => p.items).some((item) => item.timing !== "unallocated"), basis).toBe(false);
    }
  });

  // Recorded WITHOUT "this settles the payment": record_payment(p_settles
  // => false) only adds to paid_amount -- still planned, still share 1,
  // still following its line.
  it("leaves 15,000 / 18,750 / 25,000 in its pot after a 10,000 deposit that doesn't settle it", () => {
    const deposit: PaymentForObligations = { ...PLANNED, paidAmount: 10000 };
    const expected = { minimum: 15000, target: 18750, conservative: 25000 };
    for (const basis of BASES) {
      const { result, pots: after } = pots(deposit, basis);
      expect(after.find((p) => p.dueDate === PAYMENT_POT)?.amountUsd, basis).toBeCloseTo(expected[basis], 6);
      // Fully covered by its share-1 payment: nothing parked at departure.
      expect(after.flatMap((p) => p.items).some((item) => item.timing === "unallocated"), basis).toBe(false);
      expect(result.availableUsd).toBe(20000);
    }
  });

  it("takes the money that left the account out of what's available", () => {
    expect(pots(PLANNED, "target").result.availableUsd).toBe(30000);
    expect(pots(SETTLED, "target").result.availableUsd).toBe(5000);
  });

  // Not inferred as done: the line still says 28,750 at Target and
  // 35,000 at Conservative, and only the traveller knows whether
  // anything more will be spent on it. Until the line is closed
  // (information_state 'historical'), the part no payment covers stays
  // in the plan at departure -- and is $0 at Minimum, where the line is
  // exactly what was paid.
  it("leaves the line's uncovered part at departure until the line itself is closed", () => {
    const remainderAt = (basis: (typeof BASES)[number]) =>
      pots(SETTLED, basis)
        .pots.flatMap((p) => p.items)
        .find((item) => item.timing === "unallocated")?.amountUsd ?? 0;
    expect(remainderAt("minimum")).toBe(0);
    expect(remainderAt("target")).toBeCloseTo(3750, 6);
    expect(remainderAt("conservative")).toBeCloseTo(10000, 6);
  });
});

// "Paid during the trip" changes what the plan says about a payment, never
// what it computes. The same plan, every undated payment marked one way
// and then the other: the figures themselves must be identical -- not
// merely agree with each other -- and only the timing label may differ.
describe("a payment's timing value never moves a figure", () => {
  const withTiming = (timingType: PaymentForObligations["timingType"]) =>
    PAYMENTS.map((p) => (p.dueDate === null ? { ...p, timingType } : p));
  const unknown = runPipeline(TRIP_DEPARTURE, withTiming("unknown"));
  const duringTrip = runPipeline(TRIP_DEPARTURE, withTiming("paid_during_trip"));

  // Everything an obligation carries except the timing value it was
  // built from.
  const figures = (run: typeof unknown) =>
    run.result.obligations.map(({ origin, ...rest }) => ({
      origin: origin.kind === "payment" ? { kind: origin.kind, paymentId: origin.paymentId } : origin,
      ...rest,
    }));

  it("leaves every obligation's amounts and dates as they were", () => {
    expect(duringTrip.result.obligations.some((o) => o.isEstimatedDueDate && o.origin.kind === "payment")).toBe(true);
    expect(figures(duringTrip)).toEqual(figures(unknown));
    expect(duringTrip.result.availableUsd).toBe(unknown.result.availableUsd);
  });

  it("leaves the required saving per deadline as it was", () => {
    expect(duringTrip.savings).toEqual(unknown.savings);
  });

  for (const basis of BASES) {
    it(`leaves every pot's total, date and items' amounts as they were, only the label changing (${basis})`, () => {
      const strip = (run: typeof unknown) =>
        buildDeadlinePots({ ...potInputs(run.result), basis }).map(({ items, ...pot }) => ({
          ...pot,
          items: items
            .map(({ timing: _timing, ...item }) => item)
            .sort((a, b) => a.description.localeCompare(b.description)),
        }));
      expect(strip(duringTrip)).toEqual(strip(unknown));

      const items = buildDeadlinePots({ ...potInputs(duringTrip.result), basis }).flatMap((pot) => pot.items);
      expect(items.some((item) => item.timing === "during_trip")).toBe(true);
      expect(items.some((item) => item.timing === "undated")).toBe(false);
    });

    it(`leaves the parallel plan as it was (${basis})`, () => {
      const plan = (run: typeof unknown) =>
        buildParallelSavingsPlan({
          obligations: run.result.obligations,
          availableUsd: run.result.availableUsd,
          asOfDate: AS_OF,
          basis,
          incomeCadence: TRAVELLER_INCOME_CADENCE,
          departureDate: run.result.departureSaveBy,
        });
      expect(plan(duringTrip)).toEqual(plan(unknown));
    });
  }
});
