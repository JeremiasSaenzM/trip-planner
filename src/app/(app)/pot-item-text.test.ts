import { describe, expect, it } from "vitest";

import type { DeadlinePotItem } from "@/lib/domain/build-deadline-pots";

import { departureAnchorText, potIncomeNote, potItemText } from "./pot-item-text";

function item(overrides: Partial<DeadlinePotItem>): DeadlinePotItem {
  return {
    description: "Item",
    amountUsd: 0,
    originalAmount: 0,
    originalCurrency: "USD",
    originalDueDate: null,
    timing: "on_date",
    partlyCovered: false,
    ...overrides,
  };
}

describe("potItemText", () => {
  it("names the real due date of a payment due on its own date", () => {
    expect(
      potItemText(item({ description: "London nights", originalAmount: 96, originalCurrency: "GBP", originalDueDate: "2028-07-04" })),
    ).toBe("London nights — £96, due Jul 4, 2028");
  });

  it("says a payment due after departure is needed before you leave, keeping its own date", () => {
    expect(
      potItemText(
        item({ description: "Paris nights", originalAmount: 1005, originalDueDate: "2028-07-10", timing: "moved_to_departure" }),
      ),
    ).toBe("Paris nights — $1,005, due Jul 10, 2028, needed before you leave");
  });

  it("says an undated payment has no date yet and is assumed due at departure", () => {
    expect(potItemText(item({ description: "Event fee", originalAmount: 50, timing: "undated" }))).toBe(
      "Event fee — $50, no date yet, assumed due at departure",
    );
  });

  it("states the rule for money spent during the trip, not an assumption", () => {
    expect(
      potItemText(item({ description: "Metro fares", originalAmount: 30, originalCurrency: "EUR", timing: "during_trip" })),
    ).toBe("Metro fares — €30, spent during the trip, saved for by departure");
  });

  it("says an unallocated remainder has no payment yet", () => {
    expect(potItemText(item({ description: "Food (unallocated)", originalAmount: 400, timing: "unallocated" }))).toBe(
      "Food (unallocated) — $400, no payment recorded yet, assumed due at departure",
    );
  });

  it("says a remainder its line's payments don't fully cover is not covered by them -- not that there's no payment", () => {
    expect(
      potItemText(item({ description: "Hotel (unallocated)", originalAmount: 50, timing: "unallocated", partlyCovered: true })),
    ).toBe("Hotel (unallocated) — $50, not covered by its recorded payments, assumed due at departure");
  });
});

describe("departureAnchorText", () => {
  it("names the trip's own departure date when that's the anchor", () => {
    expect(departureAnchorText({ date: "2028-07-02", source: "trip", confirmed: false }, null)).toBe(
      "Saving toward your departure on Jul 2, 2028.",
    );
  });

  it("names this scenario's own departure date when it overrides the trip's", () => {
    expect(departureAnchorText({ date: "2028-06-28", source: "scenario", confirmed: true }, null)).toBe(
      "Saving toward this scenario's own departure on Jun 28, 2028.",
    );
  });

  it("says the event's first day is a stand-in when the trip has no departure date", () => {
    expect(departureAnchorText({ date: "2028-07-05", source: "event", confirmed: true }, "2028-07-05")).toBe(
      "No departure date set for the trip yet, so saving toward the event's first day, Jul 5, 2028.",
    );
  });

  it("names the last income before departure when that's earlier", () => {
    expect(departureAnchorText({ date: "2028-07-02", source: "trip", confirmed: false }, "2028-06-30")).toBe(
      "Saving toward your departure on Jul 2, 2028. Your last income before then arrives Jun 30, 2028.",
    );
  });
});

describe("potIncomeNote", () => {
  it("says nothing when everything in the pot is owed on its own date", () => {
    expect(potIncomeNote({ owedLaterOn: [] }, "2028-07-02")).toBeNull();
  });

  it("names each later date, marking the departure date", () => {
    expect(potIncomeNote({ owedLaterOn: ["2028-07-01", "2028-07-02"] }, "2028-07-02")).toBe(
      "Your last income before Jul 1, 2028 and Jul 2, 2028 (you leave) -- what's owed then has to be saved by here.",
    );
  });

  it("names a single moved date", () => {
    expect(potIncomeNote({ owedLaterOn: ["2028-03-01"] }, "2028-07-02")).toBe(
      "Your last income before Mar 1, 2028 -- what's owed then has to be saved by here.",
    );
  });
});
