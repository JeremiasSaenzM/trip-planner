import { describe, expect, it } from "vitest";

import type { FxRate } from "./convert-to-usd";
import { convertPaidToUsd } from "./convert-paid-to-usd";

const base: FxRate = { currency: "QQQ", rateKind: "planning_base", rateToUsd: 0.002, rateDate: "2031-03-01" };
const conservative: FxRate = { currency: "QQQ", rateKind: "planning_conservative", rateToUsd: 0.0025, rateDate: "2031-03-01" };
const observed: FxRate = { currency: "QQQ", rateKind: "observed", rateToUsd: 0.0021, rateDate: "2031-04-10" };

const paid = { amount: 25000, currency: "QQQ", asOfDate: "2031-05-01" };

describe("convertPaidToUsd", () => {
  it("uses the observed rate when there is one, and isn't approximate", () => {
    const result = convertPaidToUsd({ ...paid, rates: [base, conservative, observed] });
    expect(result).toMatchObject({ rateKind: "observed", approximate: false, rateDate: "2031-04-10" });
    expect(result!.amountUsd).toBeCloseTo(52.5);
  });

  it("falls back to the planning rate when nothing was observed, and says it's approximate", () => {
    const result = convertPaidToUsd({ ...paid, rates: [base, conservative] });
    expect(result).toMatchObject({ rateKind: "planning_base", approximate: true });
    expect(result!.amountUsd).toBeCloseTo(50);
  });

  it("falls back to the cautious planning rate when it's the only one on record", () => {
    const result = convertPaidToUsd({ ...paid, rates: [conservative] });
    expect(result).toMatchObject({ rateKind: "planning_conservative", approximate: true });
    expect(result!.amountUsd).toBeCloseTo(62.5);
  });

  it("is null only when the currency has no rate of any kind", () => {
    expect(convertPaidToUsd({ ...paid, rates: [] })).toBeNull();
    expect(convertPaidToUsd({ ...paid, rates: [{ ...base, currency: "ZZZ" }] })).toBeNull();
  });

  it("ignores a rate dated after today", () => {
    expect(convertPaidToUsd({ ...paid, rates: [{ ...observed, rateDate: "2031-06-01" }, base] })).toMatchObject({
      rateKind: "planning_base",
    });
  });

  it("never calls a USD amount approximate", () => {
    expect(convertPaidToUsd({ amount: 40, currency: "USD", rates: [], asOfDate: "2031-05-01" })).toMatchObject({
      amountUsd: 40,
      approximate: false,
    });
  });
});
