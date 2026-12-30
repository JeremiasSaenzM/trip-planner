import { describe, expect, it } from "vitest";

import { buildDeadlinePots, type DeadlinePot } from "@/lib/domain/build-deadline-pots";
import { buildObligations, type PaymentForObligations } from "@/lib/domain/build-obligations";
import type { FxRate } from "@/lib/domain/convert-to-usd";
import { TRAVELLER_INCOME_CADENCE } from "@/lib/domain/income-cadence";
import { rollUpBudgetByScenario, type BudgetLineForRollup } from "@/lib/domain/roll-up-budget-by-scenario";
import type { Basis } from "@/lib/domain/types";

import {
  buildNextDeadline,
  buildStillToPay,
  buildUntilDeparture,
  compareSetAsideToStillToPay,
  daysFrom,
} from "./overview-kpis";

const AS_OF = "2026-12-23";
const DEPARTURE = "2027-06-10";

const rates: FxRate[] = [
  { currency: "EUR", rateKind: "planning_base", rateToUsd: 1.1, rateDate: "2026-12-01" },
  { currency: "EUR", rateKind: "planning_conservative", rateToUsd: 1.2, rateDate: "2026-12-01" },
  { currency: "EUR", rateKind: "observed", rateToUsd: 1.2, rateDate: "2026-12-01" },
];

let nextId = 0;
function line(overrides: Partial<BudgetLineForRollup> = {}): BudgetLineForRollup {
  return {
    id: `line-${++nextId}`,
    tripId: "trip",
    scenarioId: "scenario",
    category: "C",
    description: "Invented hotel",
    amountMin: 100,
    amountTarget: 100,
    amountConservative: 100,
    currency: "USD",
    informationState: "estimate",
    closedOn: null,
    ...overrides,
  };
}

function payment(lineId: string, overrides: Partial<PaymentForObligations> = {}): PaymentForObligations {
  return {
    id: `payment-${++nextId}`,
    budgetLineId: lineId,
    description: "Invented payment",
    totalAmount: 100,
    share: null,
    paidAmount: 0,
    currency: "USD",
    dueDate: "2027-03-01",
    timingType: "due_on_date",
    status: "committed",
    informationState: "estimate",
    ...overrides,
  };
}

/** The tile from the same rollup and obligations the page builds. */
function stillToPay(lines: BudgetLineForRollup[], payments: PaymentForObligations[], basis: Basis = "target") {
  const rollup = rollUpBudgetByScenario({
    tripId: "trip",
    scenarioId: "scenario",
    asOfDate: AS_OF,
    budgetLines: lines,
    payments,
    rates,
  });
  const built = buildObligations({
    payments,
    budgetLines: lines,
    allTripPayments: [],
    savingsEntries: [],
    rates,
    departureDate: DEPARTURE,
    departureDateConfirmed: true,
    incomeCadence: TRAVELLER_INCOME_CADENCE,
    asOfDate: AS_OF,
  });
  if (built.status !== "ready") throw new Error("expected obligations");
  return buildStillToPay({
    rollup,
    obligations: built.obligations,
    payments,
    rates,
    asOfDate: AS_OF,
    basis,
    availableUsd: 450,
  });
}

/** The invariant the tile states: the differences account for the whole gap. */
function expectDifferencesAccountForGap(result: ReturnType<typeof buildStillToPay>) {
  const gap = result.paidUsd + (result.stillToPayUsd ?? 0) - result.tripCostUsd;
  const named = result.differences.reduce((sum, d) => sum + d.differenceUsd, 0);
  expect(named).toBeCloseTo(gap, 9);
}

describe("buildStillToPay", () => {
  it("adds up to the trip cost when every line agrees: paid plus still to pay", () => {
    const hotel = line({ amountMin: 80, amountTarget: 100, amountConservative: 150 });
    const insurance = line({ category: "H", amountTarget: 105, closedOn: "2026-12-02" });
    const result = stillToPay(
      [hotel, insurance],
      [
        payment(hotel.id, { totalAmount: 100, paidAmount: 30 }),
        payment(insurance.id, { totalAmount: 105, paidAmount: 105, status: "paid" }),
      ],
    );
    expect(result.tripCostUsd).toBe(205);
    expect(result.paidUsd).toBe(135);
    expect(result.stillToPayUsd).toBe(70);
    expect(result.paidUsd + result.stillToPayUsd!).toBeCloseTo(result.tripCostUsd, 9);
    expect(result.differences).toEqual([]);
    expect(result.paidShare).toBeCloseTo(135 / 205, 9);
    expect(result.setAsideUsd).toBe(450);
  });

  it("names an open line paid at the observed rate while planned at the planning rate", () => {
    const hotel = line({ description: "Hotel", amountTarget: 100, currency: "EUR" });
    const result = stillToPay(
      [hotel],
      [payment(hotel.id, { totalAmount: 100, paidAmount: 50, currency: "EUR" })],
    );
    // Planned 100 EUR at 1.1 = 110. Paid 50 EUR at the observed 1.2 = 60;
    // 50 EUR still owed at the planning 1.1 = 55. 60 + 55 is 5 more.
    expect(result.tripCostUsd).toBeCloseTo(110, 9);
    expect(result.differences).toEqual([
      { budgetLineId: hotel.id, description: "Hotel", differenceUsd: expect.closeTo(5, 9), lineHasNoRate: false },
    ]);
    expectDifferencesAccountForGap(result);
  });

  it("names an open line whose payments come to more than the line", () => {
    const tours = line({ description: "Tours", category: "F", amountTarget: 100 });
    const result = stillToPay(
      [tours],
      [payment(tours.id, { totalAmount: 80 }), payment(tours.id, { totalAmount: 50 })],
    );
    expect(result.stillToPayUsd).toBe(130);
    expect(result.differences).toEqual([
      expect.objectContaining({ description: "Tours", differenceUsd: expect.closeTo(30, 9) }),
    ]);
    expectDifferencesAccountForGap(result);
  });

  it("names an open line with money paid on a cancelled payment", () => {
    const food = line({ description: "Food", category: "E", amountTarget: 100 });
    const result = stillToPay(
      [food],
      [payment(food.id, { totalAmount: 20, paidAmount: 20, status: "cancelled" })],
    );
    // The line is still fully owed (a cancelled payment covers nothing),
    // and the 20 left an account all the same.
    expect(result.stillToPayUsd).toBe(100);
    expect(result.paidUsd).toBe(20);
    expect(result.differences).toEqual([
      expect.objectContaining({ description: "Food", differenceUsd: expect.closeTo(20, 9) }),
    ]);
  });

  it("lists the largest difference first, and the named ones account for the whole gap", () => {
    const tours = line({ description: "Tours", amountTarget: 100 });
    const food = line({ description: "Food", amountTarget: 100 });
    const quiet = line({ description: "Quiet", amountTarget: 100 });
    const result = stillToPay(
      [tours, food, quiet],
      [
        payment(tours.id, { totalAmount: 110 }),
        payment(food.id, { totalAmount: 140 }),
        payment(quiet.id, { totalAmount: 100, paidAmount: 100, status: "paid" }),
      ],
    );
    expect(result.differences.map((d) => d.description)).toEqual(["Food", "Tours"]);
    expectDifferencesAccountForGap(result);
  });

  it("uses the selected basis for the trip cost and what's still owed", () => {
    const hotel = line({ amountMin: 80, amountTarget: 100, amountConservative: 150 });
    const result = stillToPay([hotel], [], "conservative");
    expect(result.tripCostUsd).toBe(150);
    expect(result.stillToPayUsd).toBe(150);
    expect(result.differences).toEqual([]);
  });

  it("has no still-to-pay figure without obligations (no departure date), and still says what's paid", () => {
    const hotel = line();
    const payments = [payment(hotel.id, { totalAmount: 100, paidAmount: 40 })];
    const rollup = rollUpBudgetByScenario({
      tripId: "trip",
      scenarioId: "scenario",
      asOfDate: AS_OF,
      budgetLines: [hotel],
      payments,
      rates,
    });
    const result = buildStillToPay({
      rollup,
      obligations: null,
      payments,
      rates,
      asOfDate: AS_OF,
      basis: "target",
      availableUsd: 0,
    });
    expect(result.stillToPayUsd).toBeNull();
    expect(result.paidUsd).toBe(40);
    expect(result.differences).toEqual([]);
  });

  it("flags paid money converted at a planning rate, and leaves out money with no rate at all", () => {
    const hotel = line({ currency: "GBP" });
    const result = buildStillToPay({
      rollup: { totals: { min: 0, target: 0, conservative: 0 }, lines: [] },
      obligations: [],
      payments: [
        { id: "p1", budgetLineId: hotel.id, description: "Deposit", paidAmount: 10, currency: "EUR" },
        { id: "p2", budgetLineId: hotel.id, description: "Balance", paidAmount: 10, currency: "GBP" },
      ],
      rates: rates.filter((rate) => rate.rateKind !== "observed"),
      asOfDate: AS_OF,
      basis: "target",
      availableUsd: 0,
    });
    expect(result.paidUsd).toBeCloseTo(11, 9);
    expect(result.approximatePaid).toEqual([expect.objectContaining({ description: "Deposit", amountUsd: 11 })]);
    expect(result.paidMissingRate).toEqual([{ description: "Balance", currency: "GBP" }]);
    expect(result.paidShare).toBeNull();
  });
});

function pots(availableUsd: number, asOfDate = AS_OF): DeadlinePot[] {
  const hotel = line({ amountTarget: 0, amountMin: 0, amountConservative: 0 });
  const built = buildObligations({
    payments: [
      payment(hotel.id, { totalAmount: 200, dueDate: "2026-11-15" }),
      payment(hotel.id, { totalAmount: 320, dueDate: "2027-01-31" }),
      payment(hotel.id, { totalAmount: 500, dueDate: "2027-04-30" }),
    ],
    budgetLines: [hotel],
    allTripPayments: [],
    savingsEntries: [],
    rates,
    departureDate: DEPARTURE,
    departureDateConfirmed: true,
    incomeCadence: TRAVELLER_INCOME_CADENCE,
    asOfDate,
  });
  if (built.status !== "ready") throw new Error("expected obligations");
  return buildDeadlinePots({
    obligations: built.obligations,
    basis: "target",
    asOfDate,
    departureDate: DEPARTURE,
    availableUsd,
  });
}

describe("compareSetAsideToStillToPay", () => {
  it("is covered, with what's spare, when set aside is more than what's still to pay", () => {
    expect(compareSetAsideToStillToPay({ stillToPayUsd: 1036, setAsideUsd: 1058 })).toEqual({
      kind: "covered",
      spareUsd: 22,
    });
  });

  it("is covered with nothing spare when the two are exactly equal", () => {
    expect(compareSetAsideToStillToPay({ stillToPayUsd: 500, setAsideUsd: 500 })).toEqual({ kind: "covered", spareUsd: 0 });
  });

  it("treats a difference below half a cent as equal, not short", () => {
    expect(compareSetAsideToStillToPay({ stillToPayUsd: 500.004, setAsideUsd: 500 })).toEqual({
      kind: "covered",
      spareUsd: 0,
    });
  });

  it("is short by the difference when set aside is less", () => {
    expect(compareSetAsideToStillToPay({ stillToPayUsd: 1193, setAsideUsd: 1058 })).toEqual({
      kind: "short",
      shortUsd: 135,
    });
  });

  it("is short by all of it when nothing is set aside", () => {
    expect(compareSetAsideToStillToPay({ stillToPayUsd: 330, setAsideUsd: 0 })).toEqual({ kind: "short", shortUsd: 330 });
  });

  it("says there's nothing left to pay, whatever is set aside", () => {
    expect(compareSetAsideToStillToPay({ stillToPayUsd: 0, setAsideUsd: 0 })).toEqual({ kind: "nothing_to_pay" });
    expect(compareSetAsideToStillToPay({ stillToPayUsd: 0, setAsideUsd: 250 })).toEqual({ kind: "nothing_to_pay" });
  });

  it("has nothing to compare without a still-to-pay figure (no departure date)", () => {
    expect(compareSetAsideToStillToPay({ stillToPayUsd: null, setAsideUsd: 250 })).toBeNull();
  });

  // The set-aside figure is the one buildObligations() computes, passed
  // through buildStillToPay() untouched -- not a second calculation.
  it("compares against the money-set-aside figure buildStillToPay() was given", () => {
    const result = buildStillToPay({
      rollup: { totals: { min: 100, target: 100, conservative: 100 }, lines: [] },
      obligations: [],
      payments: [],
      rates: [],
      asOfDate: "2026-12-29",
      basis: "target",
      availableUsd: 42,
    });
    expect(result.setAsideUsd).toBe(42);
  });
});

describe("buildNextDeadline", () => {
  const next = (availableUsd: number, asOfDate = AS_OF) =>
    buildNextDeadline({ pots: pots(availableUsd, asOfDate), availableUsd, asOfDate, incomeCadence: TRAVELLER_INCOME_CADENCE });

  it("is the first deadline not yet reached, covered once a past one is paid from money set aside", () => {
    // 650 set aside: 200 goes to the past October deadline, 450 is left for January's 320.
    expect(next(650)).toEqual({
      dueDate: "2027-01-31",
      amountUsd: 320,
      daysAway: 39,
      paydaysLeft: 2,
      setAsideTowardUsd: 450,
      covered: true,
      shortUsd: 0,
      unmet: false,
    });
  });

  it("is never unmet while a payday is still to come: what's short is what's left to save", () => {
    // 23 December: the 31 December and 31 January paydays are both still ahead.
    expect(next(300)).toMatchObject({
      dueDate: "2027-01-31",
      setAsideTowardUsd: 100,
      covered: false,
      shortUsd: 220,
      paydaysLeft: 2,
      unmet: false,
    });
  });

  it("puts a past deadline money set aside didn't cover first, and calls it unmet", () => {
    // 150 set aside against October's 200: 50 short, and no payday can help any more.
    expect(next(150)).toMatchObject({
      dueDate: "2026-10-31",
      amountUsd: 200,
      setAsideTowardUsd: 150,
      covered: false,
      shortUsd: 50,
      paydaysLeft: 0,
      unmet: true,
    });
  });

  it("is unmet on the deadline's own payday, once that income has arrived and it's still short", () => {
    // On 31 January itself the pot is past due (buildDeadlinePots()), so
    // only money set aside can meet it.
    expect(next(200, "2027-01-31")).toMatchObject({ dueDate: "2027-01-31", paydaysLeft: 0, unmet: true });
  });

  it("is null when every deadline has been reached and met", () => {
    expect(next(5000, "2027-05-15")).toBeNull();
  });
});

describe("buildUntilDeparture", () => {
  it("counts whole days to departure and says when the date isn't confirmed", () => {
    expect(buildUntilDeparture({ date: "2027-02-22", source: "trip", confirmed: false }, AS_OF)).toEqual({
      date: "2027-02-22",
      days: 61,
      provisional: true,
      source: "trip",
    });
  });

  it("is null with no departure", () => {
    expect(buildUntilDeparture(null, AS_OF)).toBeNull();
  });
});

describe("daysFrom", () => {
  it("counts across a month and a year, and is negative backwards", () => {
    expect(daysFrom("2026-12-23", "2027-01-31")).toBe(39);
    expect(daysFrom("2027-01-31", "2026-12-23")).toBe(-39);
    expect(daysFrom("2026-12-23", "2026-12-23")).toBe(0);
  });
});
