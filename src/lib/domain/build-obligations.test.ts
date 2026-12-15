import { describe, expect, it } from "vitest";

import { calculateRequiredSavings } from "./calculate-required-savings";
import { rollUpBudgetByScenario, type BudgetLineForRollup } from "./roll-up-budget-by-scenario";
import {
  buildObligations,
  lineIsClosed,
  obligationTiming,
  paymentAmountIsFixed,
  paymentAmountsByBasis,
  paymentRemaindersByBasis,
  type BudgetLineForObligations,
  type PaymentForObligations,
} from "./build-obligations";

import { TRAVELLER_INCOME_CADENCE } from "./income-cadence";

// These tests' paid money came out of money set aside, as every payment
// was assumed to before paid_from_savings existed. A payment paid from
// elsewhere is tested on its own, in build-obligations.test.ts.
function allFromSavings<T extends { paidAmount: number }>(payments: T[]): (T & { paidFromSavings: number })[] {
  return payments.map((payment) => ({ ...payment, paidFromSavings: payment.paidAmount }));
}
const DEPARTURE = "2027-07-05";
// The last month-end on or before DEPARTURE: the saving deadline for
// anything owed at departure (TRAVELLER_INCOME_CADENCE).
const DEPARTURE_SAVE_BY = "2027-06-30";

describe("buildObligations", () => {
  it("does not double-count a budget line that's fully covered by its own payment", () => {
    const payments: PaymentForObligations[] = [
      {
        id: "P1",
        budgetLineId: "L1",
        description: "Hotel payment",
        totalAmount: 500, share: null,
        paidAmount: 0,
        currency: "USD",
        dueDate: "2027-06-01",
        timingType: "unknown",
        status: "committed",
        informationState: "estimate",
      },
    ];

    const result = buildObligations({
      payments,
      allTripPayments: allFromSavings(payments),
      budgetLines: [{ id: "L1", description: "Hotel", amountMin: 500, amountTarget: 500, amountConservative: 500, currency: "USD", closedOn: null }],
      savingsEntries: [],
      rates: [],
      departureDate: DEPARTURE,
      departureDateConfirmed: true,
      incomeCadence: TRAVELLER_INCOME_CADENCE,
      asOfDate: "2027-01-01",
    });

    if (result.status !== "ready") throw new Error("expected ready");
    expect(result.obligations).toHaveLength(1);
    expect(result.obligations[0]).toMatchObject({ description: "Hotel payment", amountTargetUsd: 500 });
  });

  it("reduces availableUsd by what's already been paid", () => {
    const payments: PaymentForObligations[] = [
      {
        id: "P2",
        budgetLineId: "L1",
        description: "Registration",
        totalAmount: 300, share: null,
        paidAmount: 200,
        currency: "USD",
        dueDate: "2027-02-01",
        timingType: "unknown",
        status: "committed",
        informationState: "estimate",
      },
    ];

    const result = buildObligations({
      payments,
      allTripPayments: allFromSavings(payments),
      budgetLines: [
        { id: "L1", description: "Registration", amountMin: 300, amountTarget: 300, amountConservative: 300, currency: "USD", closedOn: null },
      ],
      savingsEntries: [{ amountUsd: 1000, recordedOn: "2027-01-01" }],
      rates: [],
      departureDate: DEPARTURE,
      departureDateConfirmed: true,
      incomeCadence: TRAVELLER_INCOME_CADENCE,
      asOfDate: "2027-01-01",
    });

    if (result.status !== "ready") throw new Error("expected ready");
    expect(result.availableUsd).toBe(800);
  });

  it("pins a payment with no due date to departure, flagged as estimated and not clamped", () => {
    const payments: PaymentForObligations[] = [
      {
        id: "P3",
        budgetLineId: "L1",
        description: "Final balance",
        totalAmount: 400, share: null,
        paidAmount: 0,
        currency: "USD",
        dueDate: null,
        timingType: "unknown",
        status: "committed",
        informationState: "estimate",
      },
    ];

    const result = buildObligations({
      payments,
      allTripPayments: allFromSavings(payments),
      budgetLines: [
        { id: "L1", description: "Final balance", amountMin: 400, amountTarget: 400, amountConservative: 400, currency: "USD", closedOn: null },
      ],
      savingsEntries: [],
      rates: [],
      departureDate: DEPARTURE,
      departureDateConfirmed: true,
      incomeCadence: TRAVELLER_INCOME_CADENCE,
      asOfDate: "2027-01-01",
    });

    if (result.status !== "ready") throw new Error("expected ready");
    const obligation = result.obligations.find((o) => o.description === "Final balance");
    expect(obligation).toMatchObject({
      owedDate: DEPARTURE,
      dueDate: DEPARTURE_SAVE_BY,
      isEstimatedDueDate: true,
      clampedToDeparture: false,
    });
  });

  it("converts a GBP payment and a EUR budget line correctly, each at the matching planning rate", () => {
    const rates = [
      { currency: "GBP", rateToUsd: 1.3, rateDate: "2027-01-01", rateKind: "planning_base" as const },
      { currency: "GBP", rateToUsd: 1.35, rateDate: "2027-01-01", rateKind: "planning_conservative" as const },
      { currency: "EUR", rateToUsd: 1.1, rateDate: "2027-01-01", rateKind: "planning_base" as const },
      { currency: "EUR", rateToUsd: 1.15, rateDate: "2027-01-01", rateKind: "planning_conservative" as const },
    ];
    const payments: PaymentForObligations[] = [
      {
        id: "P4",
        budgetLineId: "L1",
        description: "Flight",
        totalAmount: 600, share: null,
        paidAmount: 0,
        currency: "GBP",
        dueDate: "2027-03-01",
        timingType: "unknown",
        status: "committed",
        informationState: "estimate",
      },
    ];

    const result = buildObligations({
      payments,
      allTripPayments: allFromSavings(payments),
      budgetLines: [
        { id: "L1", description: "Flight", amountMin: 600, amountTarget: 600, amountConservative: 600, currency: "GBP", closedOn: null },
        { id: "L2", description: "Hotel", amountMin: 400, amountTarget: 400, amountConservative: 500, currency: "EUR", closedOn: null },
      ],
      savingsEntries: [],
      rates,
      departureDate: DEPARTURE,
      departureDateConfirmed: true,
      incomeCadence: TRAVELLER_INCOME_CADENCE,
      asOfDate: "2027-01-15",
    });

    if (result.status !== "ready") throw new Error("expected ready");
    expect(result.missingRates).toEqual([]);
    // Flight: fully covered by its own payment, no separate line obligation.
    expect(result.obligations.filter((o) => o.description.startsWith("Flight"))).toHaveLength(1);

    const flight = result.obligations.find((o) => o.description === "Flight")!;
    expect(flight.amountTargetUsd).toBeCloseTo(600 * 1.3, 5);
    expect(flight.amountConservativeUsd).toBeCloseTo(600 * 1.35, 5);

    const hotel = result.obligations.find((o) => o.description.startsWith("Hotel"))!;
    expect(hotel.amountTargetUsd).toBeCloseTo(400 * 1.1, 5);
    expect(hotel.amountConservativeUsd).toBeCloseTo(500 * 1.15, 5);
  });

  it("marks every figure provisional when the departure date isn't confirmed, and refuses to compute with no event at all", () => {
    const base = {
      payments: [] as PaymentForObligations[],
      allTripPayments: [],
      budgetLines: [] as BudgetLineForObligations[],
      savingsEntries: [],
      rates: [],
      incomeCadence: TRAVELLER_INCOME_CADENCE,
      asOfDate: "2027-01-01",
    };

    const provisional = buildObligations({ ...base, departureDate: DEPARTURE, departureDateConfirmed: false });
    if (provisional.status !== "ready") throw new Error("expected ready");
    expect(provisional.provisional).toBe(true);

    const noEvent = buildObligations({ ...base, departureDate: null, departureDateConfirmed: false });
    expect(noEvent.status).toBe("no_departure_date");
  });

  it("still reports availableUsd with no departure date -- money set aside isn't $0 just because dates are missing", () => {
    const result = buildObligations({
      payments: [],
      allTripPayments: allFromSavings([
        {
          id: "P5",
          budgetLineId: "L1",
          description: "Deposit",
          totalAmount: 300, share: null,
          paidAmount: 100,
          currency: "USD",
          dueDate: null,
          status: "paid",
          informationState: "estimate",
        },
      ]),
      budgetLines: [],
      savingsEntries: [{ amountUsd: 500, recordedOn: "2026-12-01" }],
      rates: [],
      departureDate: null,
      departureDateConfirmed: false,
      incomeCadence: TRAVELLER_INCOME_CADENCE,
      asOfDate: "2027-01-01",
    });

    expect(result).toEqual({
      status: "no_departure_date",
      availableUsd: 400,
      paidFromSavingsBeyondRecordedUsd: 0,
      approximatePaid: [],
      missingRates: [],
    });
  });

  describe("money already paid in a currency with no observed rate", () => {
    const settled: PaymentForObligations = {
      id: "P-settled",
      budgetLineId: "L-invented",
      description: "Invented museum pass",
      totalAmount: 25000,
      share: null,
      paidAmount: 25000,
      currency: "QQQ",
      dueDate: "2027-03-31",
      timingType: "unknown",
      status: "paid",
      informationState: "estimate",
    };
    const input = {
      payments: [settled],
      allTripPayments: allFromSavings([settled]),
      budgetLines: [],
      savingsEntries: [{ amountUsd: 500, recordedOn: "2027-01-01" }],
      departureDate: DEPARTURE,
      departureDateConfirmed: true,
      incomeCadence: TRAVELLER_INCOME_CADENCE,
      asOfDate: "2027-04-01",
    };

    it("is counted at the planning rate and listed as approximate, not dropped", () => {
      const result = buildObligations({
        ...input,
        rates: [
          { currency: "QQQ", rateKind: "planning_base", rateToUsd: 0.002, rateDate: "2027-01-01" },
          { currency: "QQQ", rateKind: "planning_conservative", rateToUsd: 0.0025, rateDate: "2027-01-01" },
        ],
      });
      expect(result.availableUsd).toBeCloseTo(450, 6);
      expect(result.missingRates).toEqual([]);
      expect(result.approximatePaid).toEqual([
        {
          description: "Invented museum pass",
          amount: 25000,
          currency: "QQQ",
          amountUsd: 50,
          rateKind: "planning_base",
          rateDate: "2027-01-01",
        },
      ]);
    });

    it("is missing only when the currency has no rate of any kind", () => {
      const result = buildObligations({ ...input, rates: [] });
      expect(result.availableUsd).toBe(500);
      expect(result.approximatePaid).toEqual([]);
      expect(result.missingRates).toEqual([
        { description: "Invented museum pass (paid from savings)", currency: "QQQ", rateKind: "observed" },
      ]);
    });
  });

  it("clamps a pay-at-property payment due after departure, raising the monthly requirement vs. its original date", () => {
    const payments: PaymentForObligations[] = [
      {
        id: "P6",
        budgetLineId: "L1",
        description: "Hotel balance (pay at property)",
        totalAmount: 800, share: null,
        paidAmount: 0,
        currency: "USD",
        dueDate: "2027-08-10", // after departure (2027-07-05): a balance paid at checkout
        timingType: "unknown",
        status: "committed",
        informationState: "estimate",
      },
    ];

    const result = buildObligations({
      payments,
      allTripPayments: allFromSavings(payments),
      budgetLines: [{ id: "L1", description: "Hotel", amountMin: 800, amountTarget: 800, amountConservative: 800, currency: "USD", closedOn: null }],
      savingsEntries: [],
      rates: [],
      departureDate: DEPARTURE,
      departureDateConfirmed: true,
      incomeCadence: TRAVELLER_INCOME_CADENCE,
      asOfDate: "2027-01-01",
    });

    if (result.status !== "ready") throw new Error("expected ready");
    const obligation = result.obligations.find((o) => o.description.startsWith("Hotel balance"))!;
    expect(obligation).toMatchObject({ owedDate: DEPARTURE, dueDate: DEPARTURE_SAVE_BY, clampedToDeparture: true });

    const clamped = calculateRequiredSavings({
      incomeCadence: TRAVELLER_INCOME_CADENCE,
      asOfDate: "2027-01-01",
      savingsEntries: [],
      obligations: [obligation],
    });
    const unclamped = calculateRequiredSavings({
      incomeCadence: TRAVELLER_INCOME_CADENCE,
      asOfDate: "2027-01-01",
      savingsEntries: [],
      // Where it would be saved for without the departure rule: the last
      // payday before its own date, a month later than before leaving.
      obligations: [{ ...obligation, dueDate: "2027-07-31" }],
    });

    expect(clamped.bindingRequirement.target).toBeGreaterThan(unclamped.bindingRequirement.target);
  });

  it("satisfies (sum of obligations) - availableUsd === (scenario total) - (total savings), per basis", () => {
    // Paid amounts are USD on purpose: availableUsd converts paid amounts
    // at the observed rate while obligations convert unpaid amounts at a
    // planning rate, so a non-USD paid amount would make the two sides
    // diverge by whatever those two rates differ by. USD sidesteps that
    // (convertToUsd treats USD as rate 1 regardless of rateKind) while
    // GBP below still exercises real conversion for the unpaid side.
    const rates = [
      { currency: "GBP", rateToUsd: 1.3, rateDate: "2027-01-01", rateKind: "planning_base" as const },
      { currency: "GBP", rateToUsd: 1.35, rateDate: "2027-01-01", rateKind: "planning_conservative" as const },
    ];
    const budgetLines: BudgetLineForObligations[] = [
      { id: "L1", description: "Flight", amountMin: 600, amountTarget: 600, amountConservative: 650, currency: "USD", closedOn: null },
      { id: "L2", description: "Hotel", amountMin: 400, amountTarget: 400, amountConservative: 450, currency: "GBP", closedOn: null },
    ];
    const payments: PaymentForObligations[] = [
      {
        id: "P7",
        budgetLineId: "L1",
        description: "Flight deposit",
        totalAmount: 600, share: null,
        paidAmount: 200,
        currency: "USD",
        dueDate: "2027-03-01",
        timingType: "unknown",
        status: "committed",
        informationState: "estimate",
      },
    ];
    const savingsEntries = [{ amountUsd: 1000, recordedOn: "2027-01-01" }];

    const obligationsResult = buildObligations({
      payments,
      allTripPayments: allFromSavings(payments),
      budgetLines,
      savingsEntries,
      rates,
      departureDate: DEPARTURE,
      departureDateConfirmed: true,
      incomeCadence: TRAVELLER_INCOME_CADENCE,
      asOfDate: "2027-01-15",
    });
    if (obligationsResult.status !== "ready") throw new Error("expected ready");

    const rollup = rollUpBudgetByScenario({
      tripId: "T1",
      payments: [],
      scenarioId: "S1",
      asOfDate: "2027-01-15",
      rates,
      budgetLines: budgetLines.map(
        (line): BudgetLineForRollup => ({
          id: line.id,
          tripId: "T1",
          scenarioId: "S1",
          category: "B",
          description: line.description,
          closedOn: line.closedOn,
          amountMin: line.amountTarget,
          amountTarget: line.amountTarget,
          amountConservative: line.amountConservative,
          currency: line.currency,
          informationState: "estimate",
        }),
      ),
    });

    const totalSavings = savingsEntries.reduce((sum, e) => sum + e.amountUsd, 0);
    const sumObligations = (basis: "amountTargetUsd" | "amountConservativeUsd") =>
      obligationsResult.obligations.reduce((sum, o) => sum + o[basis], 0);

    expect(sumObligations("amountTargetUsd") - obligationsResult.availableUsd).toBeCloseTo(
      rollup.totals.target - totalSavings,
      5,
    );
    expect(sumObligations("amountConservativeUsd") - obligationsResult.availableUsd).toBeCloseTo(
      rollup.totals.conservative - totalSavings,
      5,
    );
  });

  it("still reduces availableUsd for a cancelled payment's already-paid amount, but creates no obligation for it", () => {
    const payments: PaymentForObligations[] = [
      {
        id: "P8",
        budgetLineId: "L1",
        description: "Cancelled flight",
        totalAmount: 500, share: null,
        paidAmount: 150,
        currency: "USD",
        dueDate: "2027-03-01",
        timingType: "unknown",
        status: "cancelled",
        informationState: "estimate",
      },
    ];

    const result = buildObligations({
      payments,
      allTripPayments: allFromSavings(payments),
      budgetLines: [{ id: "L1", description: "Flight", amountMin: 500, amountTarget: 500, amountConservative: 500, currency: "USD", closedOn: null }],
      savingsEntries: [{ amountUsd: 1000, recordedOn: "2027-01-01" }],
      rates: [],
      departureDate: DEPARTURE,
      departureDateConfirmed: true,
      incomeCadence: TRAVELLER_INCOME_CADENCE,
      asOfDate: "2027-01-01",
    });

    if (result.status !== "ready") throw new Error("expected ready");
    expect(result.availableUsd).toBe(850);
    expect(result.obligations.some((o) => o.description === "Cancelled flight")).toBe(false);
  });
});

describe("buildObligations at the minimum basis", () => {
  const base = {
    savingsEntries: [],
    departureDate: DEPARTURE,
    departureDateConfirmed: true,
    incomeCadence: TRAVELLER_INCOME_CADENCE,
    asOfDate: "2027-01-15",
  };
  const rates = [
    { currency: "EUR", rateToUsd: 1.1, rateDate: "2027-01-01", rateKind: "planning_base" as const },
    { currency: "EUR", rateToUsd: 1.15, rateDate: "2027-01-01", rateKind: "planning_conservative" as const },
  ];

  it("takes a line's unallocated remainder from its amountMin, at the planning_base rate", () => {
    const result = buildObligations({
      ...base,
      payments: [],
      allTripPayments: [],
      budgetLines: [{ id: "L1", description: "Hotel", amountMin: 300, amountTarget: 400, amountConservative: 500, currency: "EUR", closedOn: null }],
      rates,
    });
    if (result.status !== "ready") throw new Error("expected ready");
    const hotel = result.obligations[0];
    expect(hotel.origin).toEqual({ kind: "unallocated", budgetLineId: "L1", partlyCovered: false, contingencyReserve: false });
    expect(hotel.amountMinimumUsd).toBeCloseTo(300 * 1.1, 5);
    expect(hotel.amountTargetUsd).toBeCloseTo(400 * 1.1, 5);
    expect(hotel.amountConservativeUsd).toBeCloseTo(500 * 1.15, 5);
  });

  it("holds the contingency reserve at departure, by rule, under its own name", () => {
    const result = buildObligations({
      ...base,
      payments: [],
      allTripPayments: [],
      budgetLines: [
        {
          id: "reserve",
          description: "Contingency reserve",
          amountMin: 40,
          amountTarget: 50,
          amountConservative: 70,
          currency: "USD",
          closedOn: null,
          isContingencyReserve: true,
        },
      ],
      rates,
    });
    if (result.status !== "ready") throw new Error("expected ready");
    const [reserve] = result.obligations;
    expect(reserve.origin).toEqual({ kind: "unallocated", budgetLineId: "reserve", partlyCovered: false, contingencyReserve: true });
    expect(reserve.description).toBe("Contingency reserve");
    expect(obligationTiming(reserve)).toBe("contingency_reserve");
    expect(reserve.owedDate).toBe(DEPARTURE);
    expect(reserve.dueDate).toBe(DEPARTURE_SAVE_BY);
    expect([reserve.amountMinimumUsd, reserve.amountTargetUsd, reserve.amountConservativeUsd]).toEqual([40, 50, 70]);
  });

  it("counts a payment at its real remaining amount: a quote, not a projection", () => {
    const payments: PaymentForObligations[] = [
      { id: "P9", budgetLineId: "L1", description: "Flight", totalAmount: 600, share: null, paidAmount: 100, currency: "EUR", dueDate: "2027-03-01", timingType: "unknown", status: "committed", informationState: "estimate" },
    ];
    const result = buildObligations({
      ...base,
      payments,
      allTripPayments: allFromSavings(payments),
      budgetLines: [{ id: "L1", description: "Flight", amountMin: 500, amountTarget: 600, amountConservative: 700, currency: "EUR", closedOn: null }],
      rates,
    });
    if (result.status !== "ready") throw new Error("expected ready");
    const flight = result.obligations.find((o) => o.description === "Flight")!;
    expect(flight.amountMinimumUsd).toBeCloseTo(500 * 1.1, 5);
    expect(flight.amountMinimumUsd).toBe(flight.amountTargetUsd);
  });

  it("never goes below zero when a line's payments already exceed its minimum, while target still has a remainder", () => {
    const payments: PaymentForObligations[] = [
      { id: "P10", budgetLineId: "L1", description: "Deposit", totalAmount: 350, share: null, paidAmount: 0, currency: "USD", dueDate: "2027-03-01", timingType: "unknown", status: "committed", informationState: "estimate" },
    ];
    const result = buildObligations({
      ...base,
      payments,
      allTripPayments: allFromSavings(payments),
      budgetLines: [{ id: "L1", description: "Hotel", amountMin: 300, amountTarget: 400, amountConservative: 500, currency: "USD", closedOn: null }],
      rates: [],
    });
    if (result.status !== "ready") throw new Error("expected ready");
    const remainder = result.obligations.find((o) => o.description === "Hotel (unallocated)")!;
    expect(remainder).toMatchObject({ amountMinimumUsd: 0, amountTargetUsd: 50, amountConservativeUsd: 150 });
    expect(remainder.origin).toEqual({ kind: "unallocated", budgetLineId: "L1", partlyCovered: true, contingencyReserve: false });
  });

  it("satisfies (sum of obligations) - availableUsd === (scenario total) - (total savings) at the minimum too", () => {
    const budgetLines: BudgetLineForObligations[] = [
      { id: "L1", description: "Flight", amountMin: 500, amountTarget: 600, amountConservative: 650, currency: "USD", closedOn: null },
      { id: "L2", description: "Hotel", amountMin: 300, amountTarget: 400, amountConservative: 450, currency: "EUR", closedOn: null },
    ];
    // Under the line's minimum, so its remainder isn't clamped at zero.
    const payments: PaymentForObligations[] = [
      { id: "P11", budgetLineId: "L1", description: "Flight deposit", totalAmount: 450, share: null, paidAmount: 200, currency: "USD", dueDate: "2027-03-01", timingType: "unknown", status: "committed", informationState: "estimate" },
    ];
    const savingsEntries = [{ amountUsd: 1000, recordedOn: "2027-01-01" }];

    const obligationsResult = buildObligations({ ...base, payments, allTripPayments: allFromSavings(payments), budgetLines, savingsEntries, rates });
    if (obligationsResult.status !== "ready") throw new Error("expected ready");

    const rollup = rollUpBudgetByScenario({
      tripId: "T1",
      payments: [],
      scenarioId: "S1",
      asOfDate: base.asOfDate,
      rates,
      budgetLines: budgetLines.map(
        (line): BudgetLineForRollup => ({
          id: line.id,
          tripId: "T1",
          scenarioId: "S1",
          category: "B",
          description: line.description,
          closedOn: line.closedOn,
          amountMin: line.amountMin,
          amountTarget: line.amountTarget,
          amountConservative: line.amountConservative,
          currency: line.currency,
          informationState: "estimate",
        }),
      ),
    });

    const sumMinimum = obligationsResult.obligations.reduce((sum, o) => sum + o.amountMinimumUsd, 0);
    expect(sumMinimum - obligationsResult.availableUsd).toBeCloseTo(rollup.totals.min - 1000, 5);
  });
});

describe("paymentAmountIsFixed: a quote versus a placeholder", () => {
  it("is fixed once committed or paid, whatever the amount's information state", () => {
    expect(paymentAmountIsFixed({ status: "committed", informationState: "estimate" })).toBe(true);
    expect(paymentAmountIsFixed({ status: "paid", informationState: "estimate" })).toBe(true);
  });

  it("is fixed when the amount itself is confirmed, even while still planned", () => {
    expect(paymentAmountIsFixed({ status: "planned", informationState: "confirmed" })).toBe(true);
  });

  it("is a placeholder while planned with any unconfirmed amount", () => {
    for (const state of ["estimate", "assumption", "pending", "decision", "historical", "conflicting"] as const) {
      expect(paymentAmountIsFixed({ status: "planned", informationState: state }), state).toBe(false);
    }
  });
});

describe("buildObligations: a planned estimate payment moves with its budget line", () => {
  const rates = [
    { currency: "EUR", rateToUsd: 1.1, rateDate: "2027-01-01", rateKind: "planning_base" as const },
    { currency: "EUR", rateToUsd: 1.2, rateDate: "2027-01-01", rateKind: "planning_conservative" as const },
  ];
  const line: BudgetLineForObligations = {
    id: "L1",
    description: "Hotel",
    amountMin: 300,
    amountTarget: 400,
    amountConservative: 500,
    currency: "EUR",
    closedOn: null,
  };
  const planned: PaymentForObligations = {
    id: "P1",
    budgetLineId: "L1",
    description: "Hotel booking",
    totalAmount: null,
    share: 1,
    paidAmount: 0,
    currency: "EUR",
    dueDate: "2027-05-01",
    timingType: "unknown",
    status: "planned",
    informationState: "estimate",
  };

  function run(payment: PaymentForObligations) {
    const result = buildObligations({
      payments: [payment],
      allTripPayments: allFromSavings([payment]),
      budgetLines: [line],
      savingsEntries: [],
      rates,
      departureDate: DEPARTURE,
      departureDateConfirmed: true,
      incomeCadence: TRAVELLER_INCOME_CADENCE,
      asOfDate: "2027-01-15",
    });
    if (result.status !== "ready") throw new Error("expected ready");
    return result.obligations;
  }

  it("takes its line's minimum and conservative, owed on the payment's own due date", () => {
    const obligations = run(planned);

    // Fully covered at every basis: no unallocated remainder at all, so
    // the conservative extra isn't parked at departure.
    expect(obligations).toHaveLength(1);
    expect(obligations[0]).toMatchObject({
      owedDate: "2027-05-01",
      originalAmounts: { minimum: 300, target: 400, conservative: 500 },
    });
    expect(obligations[0].amountMinimumUsd).toBeCloseTo(300 * 1.1, 6);
    expect(obligations[0].amountTargetUsd).toBeCloseTo(400 * 1.1, 6);
    expect(obligations[0].amountConservativeUsd).toBeCloseTo(500 * 1.2, 6);
  });

  it("subtracts what's been paid from its amount at each basis, without scaling the paid part", () => {
    // 100 that left an account is 100 at every basis -- not 75 at
    // Minimum and 125 at Conservative.
    const [obligation] = run({ ...planned, paidAmount: 100 });
    expect(obligation.originalAmounts).toEqual({ minimum: 200, target: 300, conservative: 400 });
  });

  for (const [label, change] of [
    ["recording it as committed at the booked amount", { status: "committed" as const, totalAmount: 380, share: null }],
    ["confirming its amount", { informationState: "confirmed" as const, totalAmount: 380, share: null }],
  ] as const) {
    it(`stops following its line after ${label}`, () => {
      const obligations = run({ ...planned, ...change });
      const payment = obligations.find((o) => o.origin.kind === "payment")!;
      expect(payment.originalAmounts).toEqual({ minimum: 380, target: 380, conservative: 380 });
      expect(payment.amountMinimumUsd).toBeCloseTo(payment.amountTargetUsd, 6);
    });
  }
});

describe("buildObligations: a line fully covered by its payment has no unallocated remainder", () => {
  // Fictional amounts, chosen because scaling a payment by its line's
  // ratio used not to land exactly on the line's own figure in floating
  // point (39 * (31 / 39) is 30.999999999999996), which left a remainder
  // of a few billionths of a cent behind -- shown as "$0.00". A share of 1
  // can't do that, but the guard stays.
  const cases: { line: BudgetLineForObligations; currency: string }[] = [
    { line: { id: "L1", description: "Coach to the event", amountMin: 31, amountTarget: 39, amountConservative: 52, currency: "USD", closedOn: null }, currency: "USD" },
    { line: { id: "L1", description: "Rail to the event", amountMin: 15, amountTarget: 22, amountConservative: 29, currency: "GBP", closedOn: null }, currency: "GBP" },
    { line: { id: "L1", description: "Museum passes", amountMin: 29, amountTarget: 67, amountConservative: 80, currency: "EUR", closedOn: null }, currency: "EUR" },
  ];
  const rates = ["GBP", "EUR"].flatMap((currency) => [
    { currency, rateToUsd: 1.27, rateDate: "2027-01-01", rateKind: "planning_base" as const },
    { currency, rateToUsd: 1.33, rateDate: "2027-01-01", rateKind: "planning_conservative" as const },
  ]);

  for (const { line, currency } of cases) {
    it(`produces no unallocated entry at any basis (${line.description}, ${currency})`, () => {
      const payment: PaymentForObligations = {
        id: "P1",
        budgetLineId: "L1",
        description: line.description,
        totalAmount: null,
        share: 1,
        paidAmount: 0,
        currency,
        dueDate: "2027-05-01",
        timingType: "unknown",
        status: "planned",
        informationState: "estimate",
      };
      const result = buildObligations({
        payments: [payment],
        allTripPayments: allFromSavings([payment]),
        budgetLines: [line],
        savingsEntries: [],
        rates,
        departureDate: DEPARTURE,
        departureDateConfirmed: true,
        incomeCadence: TRAVELLER_INCOME_CADENCE,
        asOfDate: "2027-01-15",
      });
      if (result.status !== "ready") throw new Error("expected ready");
      expect(result.obligations.filter((o) => o.origin.kind === "unallocated")).toEqual([]);
    });
  }
});

// The Payments page and the savings plan both read a payment's amount
// through paymentAmountsByBasis(). A placeholder stores a share of its
// line, not an amount, so there is no stored figure to go stale.
describe("paymentAmountsByBasis: one rule for a payment's amount at a basis", () => {
  // The live case: "Travel insurance", 25,000 / 28,750 / 35,000 CRC.
  const insurance = { amountMin: 25000, amountTarget: 28750, amountConservative: 35000 };
  const placeholder = (share: number) =>
    ({ status: "planned", informationState: "estimate", totalAmount: null, share }) as const;

  it("reports a share-1.0 placeholder as its line's own figure at each of the three bases", () => {
    expect(paymentAmountsByBasis(placeholder(1), insurance)).toEqual({
      minimum: 25000,
      target: 28750,
      conservative: 35000,
    });
  });

  it("still does after the line's target changes -- nothing copied, nothing stale", () => {
    const raised = { ...insurance, amountTarget: 40000 };
    expect(paymentAmountsByBasis(placeholder(1), raised)).toEqual({
      minimum: 25000,
      target: 40000,
      conservative: 35000,
    });
  });

  it("keeps two payments of 0.3 and 0.7 at their shares at every basis, together equal to the line", () => {
    const deposit = paymentAmountsByBasis(placeholder(0.3), insurance);
    const balance = paymentAmountsByBasis(placeholder(0.7), insurance);
    expect(deposit.minimum).toBeCloseTo(7500);
    expect(deposit.target).toBeCloseTo(8625);
    expect(deposit.conservative).toBeCloseTo(10500);
    expect(balance.minimum).toBeCloseTo(17500);
    expect(deposit.minimum + balance.minimum).toBeCloseTo(insurance.amountMin);
    expect(deposit.target + balance.target).toBeCloseTo(insurance.amountTarget);
    expect(deposit.conservative + balance.conservative).toBeCloseTo(insurance.amountConservative);
  });

  it("reports a paid payment's own amount at every basis", () => {
    const amounts = paymentAmountsByBasis(
      { status: "paid", informationState: "estimate", totalAmount: 25000, share: null },
      insurance,
    );
    expect(amounts).toEqual({ minimum: 25000, target: 25000, conservative: 25000 });
  });

  it("reports a committed or confirmed payment's own amount at every basis", () => {
    const fixed = { minimum: 27000, target: 27000, conservative: 27000 };
    expect(
      paymentAmountsByBasis({ status: "committed", informationState: "estimate", totalAmount: 27000, share: null }, insurance),
    ).toEqual(fixed);
    expect(
      paymentAmountsByBasis({ status: "planned", informationState: "confirmed", totalAmount: 27000, share: null }, insurance),
    ).toEqual(fixed);
  });

  it("has no figure for a placeholder whose line isn't available, rather than guessing one", () => {
    expect(paymentAmountsByBasis(placeholder(1), undefined)).toEqual({ minimum: 0, target: 0, conservative: 0 });
  });
});

describe("paymentRemaindersByBasis: what's still to pay", () => {
  const insurance = { amountMin: 25000, amountTarget: 28750, amountConservative: 35000 };

  it("leaves a placeholder with a 10,000 deposit at 15,000 / 18,750 / 25,000 still to pay", () => {
    const deposit = { status: "planned", informationState: "estimate", totalAmount: null, share: 1, paidAmount: 10000 } as const;
    // Still a placeholder following its line: its amount is the line's.
    expect(paymentAmountsByBasis(deposit, insurance)).toEqual({ minimum: 25000, target: 28750, conservative: 35000 });
    expect(paymentRemaindersByBasis(deposit, insurance)).toEqual({ minimum: 15000, target: 18750, conservative: 25000 });
    // And it keeps following the line: raise the target, and only Target moves.
    expect(paymentRemaindersByBasis(deposit, { ...insurance, amountTarget: 30000 })).toEqual({
      minimum: 15000,
      target: 20000,
      conservative: 25000,
    });
  });

  it("subtracts the paid part after the basis is applied, never below zero", () => {
    expect(
      paymentRemaindersByBasis(
        { status: "planned", informationState: "estimate", totalAmount: null, share: 1, paidAmount: 26000 },
        insurance,
      ),
    ).toEqual({ minimum: 0, target: 2750, conservative: 9000 });
  });

  it("is zero at every basis for a payment paid in full", () => {
    expect(
      paymentRemaindersByBasis(
        { status: "paid", informationState: "estimate", totalAmount: 25000, share: null, paidAmount: 25000 },
        insurance,
      ),
    ).toEqual({ minimum: 0, target: 0, conservative: 0 });
  });
});

// The identity every savings figure rests on: with nothing paid and no
// payment fixed, a scenario's obligations add up to its budget lines at
// whichever basis is selected -- not to the lines' targets at every basis.
describe("buildObligations: the savings total is the budget at the selected basis", () => {
  const line = (id: string, min: number, target: number, conservative: number): BudgetLineForObligations => ({
    id,
    description: id,
    amountMin: min,
    amountTarget: target,
    amountConservative: conservative,
    currency: "USD",
    closedOn: null,
  });
  const placeholder = (id: string, budgetLineId: string, share: number): PaymentForObligations => ({
    id,
    budgetLineId,
    description: id,
    totalAmount: null,
    share,
    paidAmount: 0,
    currency: "USD",
    dueDate: "2027-03-01",
    timingType: "unknown",
    status: "planned",
    informationState: "estimate",
  });

  it("adds up to the sum of the lines at Minimum, Target and Conservative", () => {
    const budgetLines = [
      line("insurance", 60, 120, 200), // fully covered by a share-1 placeholder
      line("insurance-2", 25000, 83000, 83000), // likewise, target equal to conservative
      line("hotel", 100, 150, 300), // a placeholder covering a third of it
      line("food", 10, 20, 40), // no payment at all
    ];
    const payments = [
      placeholder("P-insurance", "insurance", 1),
      placeholder("P-insurance-2", "insurance-2", 1),
      placeholder("P-hotel-deposit", "hotel", 1 / 3),
    ];

    const result = buildObligations({
      payments,
      allTripPayments: allFromSavings(payments),
      budgetLines,
      savingsEntries: [],
      rates: [],
      departureDate: DEPARTURE,
      departureDateConfirmed: true,
      incomeCadence: TRAVELLER_INCOME_CADENCE,
      asOfDate: "2027-01-01",
    });
    if (result.status !== "ready") throw new Error("expected ready");

    const obligations = result.obligations;
    const sum = (pick: (o: (typeof obligations)[number]) => number) =>
      obligations.reduce((total, o) => total + pick(o), 0);
    const linesAt = (pick: (l: BudgetLineForObligations) => number) =>
      budgetLines.reduce((total, l) => total + pick(l), 0);

    expect(sum((o) => o.amountMinimumUsd)).toBeCloseTo(linesAt((l) => l.amountMin));
    expect(sum((o) => o.amountTargetUsd)).toBeCloseTo(linesAt((l) => l.amountTarget));
    expect(sum((o) => o.amountConservativeUsd)).toBeCloseTo(linesAt((l) => l.amountConservative));
    // And Minimum really is smaller: not the target total under another name.
    expect(sum((o) => o.amountMinimumUsd)).toBeLessThan(sum((o) => o.amountTargetUsd));
  });
});

// The traveller closes a line by setting its information state to
// 'historical'. Never inferred from its payments.
describe("buildObligations: a closed budget line leaves the savings plan", () => {
  const insurance: BudgetLineForObligations = {
    id: "L-insurance",
    description: "Travel insurance",
    amountMin: 25000,
    amountTarget: 28750,
    amountConservative: 35000,
    currency: "USD",
    closedOn: "2027-01-10",
  };
  const food: BudgetLineForObligations = {
    id: "L-food",
    description: "Food",
    amountMin: 300,
    amountTarget: 400,
    amountConservative: 550,
    currency: "USD",
    closedOn: null,
  };
  // Paid 25,000 and settled; a second, still-planned payment against the
  // same line that the traveller never made, and won't.
  const paid: PaymentForObligations = {
    id: "P-paid",
    budgetLineId: insurance.id,
    description: "Insurance premium",
    totalAmount: 25000,
    share: null,
    paidAmount: 25000,
    currency: "USD",
    dueDate: "2027-02-10",
    timingType: "unknown",
    status: "paid",
    informationState: "estimate",
  };
  const neverMade: PaymentForObligations = {
    id: "P-never",
    budgetLineId: insurance.id,
    description: "Insurance add-on",
    totalAmount: null,
    share: 0.2,
    paidAmount: 0,
    currency: "USD",
    dueDate: "2027-03-10",
    timingType: "unknown",
    status: "planned",
    informationState: "estimate",
  };

  function run(lines: BudgetLineForObligations[]) {
    const payments = [paid, neverMade];
    const result = buildObligations({
      payments,
      allTripPayments: allFromSavings(payments),
      budgetLines: lines,
      savingsEntries: [{ amountUsd: 30000, recordedOn: "2026-12-01" }],
      rates: [],
      departureDate: DEPARTURE,
      departureDateConfirmed: true,
      incomeCadence: TRAVELLER_INCOME_CADENCE,
      asOfDate: "2027-01-01",
    });
    if (result.status !== "ready") throw new Error("expected ready");
    return result;
  }

  it("contributes nothing at any basis: not its payments, and not its uncovered remainder", () => {
    const { obligations } = run([insurance]);
    expect(obligations).toEqual([]);
  });

  it("while open, the same line still has its unpaid payment and its uncovered part in the plan", () => {
    const { obligations } = run([{ ...insurance, closedOn: null }]);
    expect(obligations.map((o) => o.origin.kind).sort()).toEqual(["payment", "unallocated"]);
  });

  it("leaves every other line's obligations as they were", () => {
    const { obligations } = run([insurance, food]);
    expect(obligations).toHaveLength(1);
    expect(obligations[0]).toMatchObject({
      origin: { kind: "unallocated", budgetLineId: "L-food" },
      amountMinimumUsd: 300,
      amountTargetUsd: 400,
      amountConservativeUsd: 550,
    });
  });

  it("still counts the money paid against it as gone from what's available", () => {
    expect(run([insurance]).availableUsd).toBe(5000);
  });

  it("does not change its planned figures: they stay as the record of what was planned", () => {
    const before = { ...insurance };
    run([insurance]);
    expect(insurance).toEqual(before);
  });

  // The cost range: a closed line counts at what it actually cost at all
  // three bases, so the gap between minimum and conservative closes as
  // real prices replace guesses.
  function rollupOf(lines: BudgetLineForObligations[]) {
    return rollUpBudgetByScenario({
      tripId: "T1",
      payments: [paid, neverMade],
      scenarioId: "S1",
      asOfDate: "2027-01-01",
      rates: [],
      budgetLines: lines.map((line) => ({
        ...line,
        tripId: "T1",
        scenarioId: "S1",
        category: "H" as const,
        informationState: "confirmed" as const,
      })),
    });
  }

  it("counts in the cost range at what was actually paid, at all three bases", () => {
    expect(rollupOf([insurance]).totals).toEqual({ min: 25000, target: 25000, conservative: 25000 });
  });

  it("counted at its planned spread while it was open", () => {
    expect(rollupOf([{ ...insurance, closedOn: null }]).totals).toEqual({
      min: 25000,
      target: 28750,
      conservative: 35000,
    });
  });

  // The identity every savings figure rests on still holds with a closed
  // line: what's left to save plus what's already gone equals the cost
  // range, at every basis.
  it("keeps (sum of obligations) - availableUsd === (cost range) - (savings) at every basis", () => {
    const result = run([insurance, food]);
    const rollup = rollupOf([insurance, food]);
    const savings = 30000;
    const sum = (pick: (o: (typeof result.obligations)[number]) => number) =>
      result.obligations.reduce((total, o) => total + pick(o), 0);
    expect(sum((o) => o.amountMinimumUsd) - result.availableUsd).toBeCloseTo(rollup.totals.min - savings, 6);
    expect(sum((o) => o.amountTargetUsd) - result.availableUsd).toBeCloseTo(rollup.totals.target - savings, 6);
    expect(sum((o) => o.amountConservativeUsd) - result.availableUsd).toBeCloseTo(
      rollup.totals.conservative - savings,
      6,
    );
  });

  it("is closed only by the day it was closed -- never inferred from its payments being paid", () => {
    expect(lineIsClosed(insurance)).toBe(true);
    expect(lineIsClosed({ closedOn: null })).toBe(false);
  });

  it("is closed whatever its information state: a confirmed line closes and stays confirmed", () => {
    // rollupOf() gives every line the information state "confirmed".
    const rollup = rollupOf([insurance]);
    expect(rollup.statesPresent.confirmed).toBe(1);
    expect(rollup.statesPresent.historical).toBe(0);
    expect(rollup.totals).toEqual({ min: 25000, target: 25000, conservative: 25000 });
  });
});

// Money set aside counts down only by what was paid out of it
// (payments.paid_from_savings). Invented trip: a 55-dollar museum pass
// paid out of pocket and closed, and a 300-dollar guesthouse still owed.
describe("buildObligations -- money set aside", () => {
  const AS_OF = "2026-12-07";
  const passLine: BudgetLineForObligations = {
    id: "L-pass", description: "Museum pass",
    amountMin: 50, amountTarget: 55, amountConservative: 60, currency: "USD",
    closedOn: "2026-11-30",
  };
  const houseLine: BudgetLineForObligations = {
    id: "L-house", description: "Guesthouse",
    amountMin: 300, amountTarget: 300, amountConservative: 300, currency: "USD",
    closedOn: null,
  };
  const passPayment: PaymentForObligations = {
    id: "P-pass", budgetLineId: "L-pass", description: "Museum pass",
    totalAmount: 55, share: null, paidAmount: 55, currency: "USD",
    dueDate: "2026-11-30", timingType: "unknown", status: "paid", informationState: "confirmed",
  };
  const base = {
    rates: [],
    departureDate: DEPARTURE,
    departureDateConfirmed: true,
    incomeCadence: TRAVELLER_INCOME_CADENCE,
    asOfDate: AS_OF,
  };
  const paidElsewhere = { ...passPayment, paidFromSavings: 0 };

  function required(result: ReturnType<typeof buildObligations>) {
    if (result.status !== "ready") throw new Error("expected ready");
    return calculateRequiredSavings({
      asOfDate: AS_OF,
      savingsEntries: [{ amountUsd: result.availableUsd, recordedOn: AS_OF }],
      obligations: result.obligations,
      incomeCadence: TRAVELLER_INCOME_CADENCE,
    }).bindingRequirement.target;
  }

  it("isn't drawn down by a payment made from elsewhere, and never goes negative", () => {
    const result = buildObligations({
      ...base,
      payments: [passPayment],
      budgetLines: [passLine, houseLine],
      allTripPayments: [paidElsewhere],
      savingsEntries: [],
    });
    expect(result.availableUsd).toBe(0);
    expect(result.paidFromSavingsBeyondRecordedUsd).toBe(0);
  });

  it("asks for the same monthly saving as if the out-of-pocket payment had never been in the plan", () => {
    const withPaidLine = buildObligations({
      ...base,
      payments: [passPayment],
      budgetLines: [passLine, houseLine],
      allTripPayments: [paidElsewhere],
      savingsEntries: [],
    });
    const withoutIt = buildObligations({
      ...base,
      payments: [],
      budgetLines: [houseLine],
      allTripPayments: [],
      savingsEntries: [],
    });
    expect(required(withPaidLine)).toBeCloseTo(required(withoutIt), 6);
  });

  it("keeps savings recorded after an out-of-pocket payment whole", () => {
    const result = buildObligations({
      ...base,
      payments: [passPayment],
      budgetLines: [passLine, houseLine],
      allTripPayments: [paidElsewhere],
      savingsEntries: [{ amountUsd: 100, recordedOn: "2026-12-01" }],
    });
    expect(result.availableUsd).toBe(100);
  });

  it("is drawn down only by the part of a payment that came out of savings", () => {
    const result = buildObligations({
      ...base,
      payments: [passPayment],
      budgetLines: [passLine, houseLine],
      allTripPayments: [{ ...passPayment, paidFromSavings: 40 }],
      savingsEntries: [{ amountUsd: 100, recordedOn: "2026-11-01" }],
    });
    expect(result.availableUsd).toBe(60);
  });

  it("says how much more was paid from savings than recorded, instead of going negative", () => {
    const result = buildObligations({
      ...base,
      payments: [passPayment],
      budgetLines: [passLine, houseLine],
      allTripPayments: [{ ...passPayment, paidFromSavings: 55 }],
      savingsEntries: [{ amountUsd: 30, recordedOn: "2026-11-01" }],
    });
    expect(result.availableUsd).toBe(0);
    expect(result.paidFromSavingsBeyondRecordedUsd).toBe(25);
  });
});
