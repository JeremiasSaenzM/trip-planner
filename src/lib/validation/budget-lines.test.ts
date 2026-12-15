import { describe, expect, it } from "vitest";

import { createBudgetLineInput, deleteBudgetLineInput, updateBudgetLineInput } from "./budget-lines";

const VALID_CREATE = {
  tripId: "11111111-1111-4111-8111-111111111111",
  category: "C" as const,
  description: "Hotel deposit",
  amountMin: 100,
  amountTarget: 150,
  amountConservative: 200,
  currency: "USD",
  informationState: "estimate" as const,
};

describe("createBudgetLineInput", () => {
  it("accepts a valid budget line", () => {
    expect(createBudgetLineInput.safeParse(VALID_CREATE).success).toBe(true);
  });

  it("rejects amounts out of min/target/conservative order", () => {
    const result = createBudgetLineInput.safeParse({ ...VALID_CREATE, amountTarget: 50 });
    expect(result.success).toBe(false);
  });

  it("refuses category J, naming why: the contingency reserve is computed", () => {
    const result = createBudgetLineInput.safeParse({ ...VALID_CREATE, category: "J" });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].message).toBe("J (contingency) is computed as 10% of categories A to I, never entered.");
  });

  it("rejects a 4-letter currency", () => {
    expect(createBudgetLineInput.safeParse({ ...VALID_CREATE, currency: "USDD" }).success).toBe(false);
  });

  it("rejects confirmed with no source", () => {
    const result = createBudgetLineInput.safeParse({ ...VALID_CREATE, informationState: "confirmed" });
    expect(result.success).toBe(false);
  });

  it("accepts confirmed with a source", () => {
    const result = createBudgetLineInput.safeParse({
      ...VALID_CREATE,
      informationState: "confirmed",
      sourceId: "22222222-2222-4222-8222-222222222222",
    });
    expect(result.success).toBe(true);
  });

  it("leaves confidence unset (not assessed) when it's omitted", () => {
    const result = createBudgetLineInput.safeParse(VALID_CREATE);
    expect(result.success && result.data.confidence).toBeUndefined();
  });

  it.each(["low", "medium", "high"] as const)("accepts confidence %s", (confidence) => {
    expect(createBudgetLineInput.safeParse({ ...VALID_CREATE, confidence }).success).toBe(true);
  });

  it("rejects a confidence outside low / medium / high", () => {
    expect(createBudgetLineInput.safeParse({ ...VALID_CREATE, confidence: "very high" }).success).toBe(false);
  });

  // Independent fields: an estimate can still be well-founded, and a
  // confirmed value doesn't imply any particular confidence.
  it("accepts any confidence alongside any information state", () => {
    expect(createBudgetLineInput.safeParse({ ...VALID_CREATE, confidence: "high" }).success).toBe(true);
    const confirmedLow = createBudgetLineInput.safeParse({
      ...VALID_CREATE,
      informationState: "confirmed",
      sourceId: "22222222-2222-4222-8222-222222222222",
      confidence: "low",
    });
    expect(confirmedLow.success).toBe(true);
  });

  it("leaves quantity/quantityUnit unset (a flat amount) when both are omitted", () => {
    const result = createBudgetLineInput.safeParse(VALID_CREATE);
    expect(result.success && result.data.quantity).toBeUndefined();
    expect(result.success && result.data.quantityUnit).toBeUndefined();
  });

  it("accepts a quantity with its unit", () => {
    const result = createBudgetLineInput.safeParse({ ...VALID_CREATE, quantity: 8, quantityUnit: "night" });
    expect(result.success).toBe(true);
  });

  it("rejects a quantity with no unit", () => {
    expect(createBudgetLineInput.safeParse({ ...VALID_CREATE, quantity: 8 }).success).toBe(false);
  });

  it("rejects a unit with no quantity", () => {
    expect(createBudgetLineInput.safeParse({ ...VALID_CREATE, quantityUnit: "night" }).success).toBe(false);
  });

  it("rejects a quantity of zero", () => {
    expect(createBudgetLineInput.safeParse({ ...VALID_CREATE, quantity: 0, quantityUnit: "night" }).success).toBe(
      false,
    );
  });

  it("rejects a quantity unit outside night / day / person / item", () => {
    expect(createBudgetLineInput.safeParse({ ...VALID_CREATE, quantity: 1, quantityUnit: "week" }).success).toBe(
      false,
    );
  });
});

describe("updateBudgetLineInput", () => {
  it("requires a reason", () => {
    const withId = { ...VALID_CREATE, id: "33333333-3333-4333-8333-333333333333" };
    expect(updateBudgetLineInput.safeParse(withId).success).toBe(false);
    expect(updateBudgetLineInput.safeParse({ ...withId, reason: "   " }).success).toBe(false);
  });

  it("accepts a valid edit with a reason", () => {
    const result = updateBudgetLineInput.safeParse({
      ...VALID_CREATE,
      id: "33333333-3333-4333-8333-333333333333",
      reason: "Hotel confirmed the deposit amount",
    });
    expect(result.success).toBe(true);
  });

  it("still requires a reason when only confidence changes", () => {
    const result = updateBudgetLineInput.safeParse({
      ...VALID_CREATE,
      id: "33333333-3333-4333-8333-333333333333",
      confidence: "medium",
    });
    expect(result.success).toBe(false);
  });

  it("accepts a confidence change with a reason", () => {
    const result = updateBudgetLineInput.safeParse({
      ...VALID_CREATE,
      id: "33333333-3333-4333-8333-333333333333",
      confidence: "medium",
      reason: "Several current hotel quotes now",
    });
    expect(result.success && result.data.confidence).toBe("medium");
  });
});

describe("deleteBudgetLineInput", () => {
  const BASE = { id: "11111111-1111-4111-8111-111111111111", reason: "Invented: not going after all" };

  it("needs to be told whether a line's payments go with it -- it's never assumed", () => {
    expect(deleteBudgetLineInput.safeParse({ ...BASE, hasPayments: true, withPayments: null }).success).toBe(false);
  });

  it("accepts either answer when the line has payments", () => {
    expect(deleteBudgetLineInput.safeParse({ ...BASE, hasPayments: true, withPayments: true }).success).toBe(true);
    expect(deleteBudgetLineInput.safeParse({ ...BASE, hasPayments: true, withPayments: false }).success).toBe(true);
  });

  it("asks nothing when the line has no payments", () => {
    expect(deleteBudgetLineInput.safeParse({ ...BASE, hasPayments: false, withPayments: null }).success).toBe(true);
  });
});
