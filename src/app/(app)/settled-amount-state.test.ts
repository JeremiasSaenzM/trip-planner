import { describe, expect, it } from "vitest";

import {
  confirmedNeedsSourceChosen,
  settledAmountStateText,
} from "./settled-amount-state";

describe("settledAmountStateText", () => {
  it("says nothing for a payment that isn't settled", () => {
    expect(
      settledAmountStateText({
        status: "committed",
        informationState: "estimate",
        paidOn: null,
      }),
    ).toBeNull();
  });

  it("says Confirmed for a settled payment", () => {
    expect(
      settledAmountStateText({
        status: "paid",
        informationState: "confirmed",
        paidOn: "2026-11-30",
      }),
    ).toBe("Confirmed");
  });

  it("says what's missing for a settled payment from before the rule, with no date yet", () => {
    expect(
      settledAmountStateText({
        status: "paid",
        informationState: "estimate",
        paidOn: null,
      }),
    ).toBe("Confirmed once you add the date paid");
  });
});

describe("confirmedNeedsSourceChosen", () => {
  it("doesn't ask for a source for a settled payment with its date: the recording is the evidence", () => {
    expect(
      confirmedNeedsSourceChosen(
        { status: "paid", paidOn: "2026-11-30" },
        "confirmed",
      ),
    ).toBe(false);
  });

  it("asks for a source for a settled payment with no date yet", () => {
    expect(
      confirmedNeedsSourceChosen({ status: "paid", paidOn: null }, "confirmed"),
    ).toBe(true);
  });

  it("asks for a source for any unsettled confirmed amount", () => {
    expect(
      confirmedNeedsSourceChosen(
        { status: "committed", paidOn: null },
        "confirmed",
      ),
    ).toBe(true);
  });

  it("doesn't ask for anything when the amount isn't confirmed", () => {
    expect(
      confirmedNeedsSourceChosen(
        { status: "planned", paidOn: null },
        "estimate",
      ),
    ).toBe(false);
  });
});
