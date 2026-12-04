import { describe, expect, it } from "vitest";

import { firstIssueMessage } from "@/app/(app)/server-action-helpers";

import { createFlightOptionInput } from "./flight-options";

// Invented fare: a fictional route, a fictional fare page.
describe("createFlightOptionInput", () => {
  const BASE = {
    scenarioId: "00000000-0000-4000-8000-000000000001",
    label: "F-test",
    fare: 410,
    bagFee: 0,
    mandatoryFees: 0,
    currency: "EUR",
    informationState: "estimate",
    sourceId: "00000000-0000-4000-8000-000000000002",
    observedOn: "2026-10-20",
    baggage: "included",
    separateTickets: false,
    refundability: "unknown",
  };

  it("accepts a fare whose bag fee and fees were stated, 0 included", () => {
    expect(createFlightOptionInput.safeParse(BASE).success).toBe(true);
  });

  // A blank field arrives as undefined (optionalNumber), never as 0: a
  // silent zero would understate Effective Flight Cost.
  it("refuses a bag fee left blank, saying 0 must be typed if there is none", () => {
    const result = createFlightOptionInput.safeParse({ ...BASE, bagFee: undefined });
    expect(result.success).toBe(false);
    if (!result.success) expect(firstIssueMessage(result.error)).toMatch(/bag fee -- 0 if the fare includes/);
  });

  it("refuses mandatory fees left blank", () => {
    const result = createFlightOptionInput.safeParse({ ...BASE, mandatoryFees: undefined });
    expect(result.success).toBe(false);
    if (!result.success) expect(firstIssueMessage(result.error)).toMatch(/mandatory fees -- 0 if there are none/);
  });
});
