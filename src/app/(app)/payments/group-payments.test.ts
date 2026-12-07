import { describe, expect, it } from "vitest";

import type { Payment } from "@/lib/data/types";
import { payments as fixturePayments } from "@/lib/data/fixtures";

import { groupPaymentsForPage } from "./group-payments";

const template = fixturePayments[0];
function payment(overrides: Partial<Payment>): Payment {
  return { ...template, ...overrides };
}

// An invented trip leaving 2031-09-12. The settled one is shaped like a
// placeholder recorded in full: paid, a total and no share, and still
// carrying the due date it had before it was settled.
const settled = payment({ id: "settled", description: "Invented rail pass", status: "paid", totalAmount: 25000, paidAmount: 25000, share: null, dueDate: "2031-07-31" });
const settledUndated = payment({ id: "settled-undated", status: "paid", dueDate: null });
const deposit = payment({ id: "deposit", status: "planned", totalAmount: null, share: 1, paidAmount: 10000, dueDate: "2031-06-30" });
const atProperty = payment({ id: "at-property", status: "committed", dueDate: "2031-09-15" });
const undated = payment({ id: "undated", status: "planned", totalAmount: null, share: 1, paidAmount: 0, dueDate: null, timingType: "pay_before_arrival" });
const cash = payment({ id: "cash", status: "planned", totalAmount: null, share: 1, paidAmount: 0, dueDate: null, timingType: "paid_during_trip" });

describe("groupPaymentsForPage", () => {
  const all = [settled, settledUndated, deposit, atProperty, undated, cash];

  it("lists a settled payment under Paid, whatever its date", () => {
    const groups = groupPaymentsForPage(all, "2031-09-12");
    expect(groups.paid.map((p) => p.id)).toEqual(["settled", "settled-undated"]);
  });

  it("keeps a part-paid payment with what's still outstanding", () => {
    const groups = groupPaymentsForPage(all, "2031-09-12");
    if (!groups.split) throw new Error("expected a split");
    expect(groups.beforeYouLeave.map((p) => p.id)).toEqual(["deposit", "undated"]);
    expect(groups.duringTrip.map((p) => p.id)).toEqual(["at-property", "cash"]);
  });

  it("lists money spent during the trip under the trip, and any other undated payment before leaving", () => {
    const groups = groupPaymentsForPage(all, "2031-09-12");
    if (!groups.split) throw new Error("expected a split");
    expect(groups.duringTrip.map((p) => p.id)).toContain("cash");
    expect(groups.beforeYouLeave.map((p) => p.id)).toContain("undated");
  });

  it("puts every payment in exactly one section", () => {
    for (const departure of ["2031-09-12", null]) {
      const groups = groupPaymentsForPage(all, departure);
      const listed = groups.split
        ? [...groups.beforeYouLeave, ...groups.duringTrip, ...groups.paid]
        : [...groups.all, ...groups.paid];
      expect(listed.map((p) => p.id).sort()).toEqual(all.map((p) => p.id).sort());
    }
  });

  it("still lists Paid when there's no departure date to split on", () => {
    const groups = groupPaymentsForPage(all, null);
    expect(groups.split).toBe(false);
    expect(groups.paid.map((p) => p.id)).toEqual(["settled", "settled-undated"]);
  });
});
