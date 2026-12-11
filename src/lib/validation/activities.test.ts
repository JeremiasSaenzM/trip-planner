import { describe, expect, it } from "vitest";

import { createActivityInput, deleteActivityInput, updateActivityInput } from "./activities";

const BASE = {
  scenarioId: "11111111-1111-4111-8111-111111111111",
  name: "Invented harbour walk",
  informationState: "estimate" as const,
};

describe("createActivityInput", () => {
  it("accepts an activity with only a name: no date, time, place or line", () => {
    expect(createActivityInput.safeParse(BASE).success).toBe(true);
  });

  it("requires a name", () => {
    expect(createActivityInput.safeParse({ ...BASE, name: "   " }).success).toBe(false);
  });

  it("asks for no reason: creating destroys nothing", () => {
    const result = createActivityInput.safeParse(BASE);
    expect(result.success).toBe(true);
    expect(result.data).not.toHaveProperty("reason");
  });

  it("accepts any combination of the optional fields, without checking them against each other", () => {
    // A time with no date, and an "evening" at 9am: both are notes to
    // myself, not something the app has an opinion about.
    expect(createActivityInput.safeParse({ ...BASE, startTime: "09:00", partOfDay: "evening" }).success).toBe(true);
    expect(
      createActivityInput.safeParse({
        ...BASE,
        activityDate: "2031-05-02",
        partOfDay: "afternoon",
        locationId: "22222222-2222-4222-8222-222222222222",
        budgetLineId: "33333333-3333-4333-8333-333333333333",
        bookingReference: "INV-42",
        notes: "Bring cash",
      }).success,
    ).toBe(true);
  });

  it("rejects an unknown part of day", () => {
    expect(createActivityInput.safeParse({ ...BASE, partOfDay: "night" }).success).toBe(false);
  });

  it("asks for a source when the state is confirmed, on the source field", () => {
    const result = createActivityInput.safeParse({ ...BASE, informationState: "confirmed" });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["sourceId"]);
  });
});

describe("updateActivityInput and deleteActivityInput", () => {
  it("update needs the id and a reason; delete needs the same", () => {
    const { name, informationState } = BASE;
    const id = "44444444-4444-4444-8444-444444444444";
    expect(updateActivityInput.safeParse({ id, name, informationState, reason: "Moved it" }).success).toBe(true);
    expect(updateActivityInput.safeParse({ id, name, informationState }).success).toBe(false);
    expect(deleteActivityInput.safeParse({ id: "44444444-4444-4444-8444-444444444444", reason: "" }).success).toBe(false);
  });
});
