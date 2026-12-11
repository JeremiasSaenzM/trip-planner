import { describe, expect, it } from "vitest";

import {
  buildDayPlan,
  type DayPlanActivity,
  findActivitiesNotWhereYouAre,
  findActivitiesWithoutBudgetLine,
} from "./build-day-plan";

// An invented trip: Home → Port Ellis on 2031-04-02, two nights there,
// then Port Ellis → Kestrel Bay on 2031-04-04, two nights, home on
// 2031-04-06.
const HOME = "loc-home";
const PORT = "loc-port-ellis";
const BAY = "loc-kestrel-bay";

const stays = [
  { locationId: PORT, startDate: "2031-04-02", nights: 2 },
  { locationId: BAY, startDate: "2031-04-04", nights: 2 },
];
const movements = [
  { sequence: 1, fromLocationId: HOME, toLocationId: PORT, departDate: "2031-04-02", arriveDate: "2031-04-02" },
  { sequence: 2, fromLocationId: PORT, toLocationId: BAY, departDate: "2031-04-04", arriveDate: "2031-04-04" },
  { sequence: 3, fromLocationId: BAY, toLocationId: HOME, departDate: "2031-04-06", arriveDate: "2031-04-06" },
];

let nextId = 0;
function activity(fields: Partial<DayPlanActivity> & { name: string }): DayPlanActivity {
  nextId += 1;
  return {
    id: `act-${nextId}`,
    activityDate: null,
    partOfDay: null,
    startTime: null,
    locationId: null,
    budgetLineId: null,
    ...fields,
  };
}

describe("buildDayPlan", () => {
  it("lays out every day of the window, empty ones included", () => {
    const plan = buildDayPlan({ activities: [], departureDate: "2031-04-02", returnDate: "2031-04-06" });
    expect(plan.hasWindow).toBe(true);
    expect(plan.days.map((day) => day.date)).toEqual([
      "2031-04-02",
      "2031-04-03",
      "2031-04-04",
      "2031-04-05",
      "2031-04-06",
    ]);
    expect(plan.days.every((day) => day.slots.length === 0)).toBe(true);
  });

  it("orders a day morning, afternoon, evening, then any time -- by exact time within each, then by name", () => {
    const plan = buildDayPlan({
      activities: [
        activity({ name: "Lantern parade", activityDate: "2031-04-03", partOfDay: "evening" }),
        activity({ name: "Postcards", activityDate: "2031-04-03" }),
        activity({ name: "Harbour swim", activityDate: "2031-04-03", partOfDay: "morning", startTime: "10:00" }),
        activity({ name: "Bakery", activityDate: "2031-04-03", partOfDay: "morning", startTime: "08:30" }),
        activity({ name: "Aquarium", activityDate: "2031-04-03", partOfDay: "morning" }),
        activity({ name: "Ferry museum", activityDate: "2031-04-03", partOfDay: "afternoon" }),
      ],
      departureDate: "2031-04-02",
      returnDate: "2031-04-06",
    });
    const day = plan.days.find((d) => d.date === "2031-04-03")!;
    expect(day.slots.map((s) => [s.slot, s.activities.map((a) => a.name)])).toEqual([
      ["morning", ["Bakery", "Harbour swim", "Aquarium"]],
      ["afternoon", ["Ferry museum"]],
      ["evening", ["Lantern parade"]],
      ["any_time", ["Postcards"]],
    ]);
  });

  it("never compares the exact time with the part of day: a 9pm 'morning' sits in the morning", () => {
    const plan = buildDayPlan({
      activities: [activity({ name: "Late show", activityDate: "2031-04-03", partOfDay: "morning", startTime: "21:00" })],
      departureDate: "2031-04-02",
      returnDate: "2031-04-06",
    });
    const day = plan.days.find((d) => d.date === "2031-04-03")!;
    expect(day.slots).toEqual([{ slot: "morning", activities: [expect.objectContaining({ name: "Late show" })] }]);
  });

  it("puts undated activities in their own group, and dated ones outside the window in theirs", () => {
    const plan = buildDayPlan({
      activities: [
        activity({ name: "Zip line", activityDate: null }),
        activity({ name: "Bookshop", activityDate: null, startTime: "15:00" }),
        activity({ name: "Too early", activityDate: "2031-04-01" }),
        activity({ name: "Too late", activityDate: "2031-04-07" }),
        activity({ name: "On the day", activityDate: "2031-04-06" }),
      ],
      departureDate: "2031-04-02",
      returnDate: "2031-04-06",
    });
    expect(plan.notPlacedYet.map((a) => a.name)).toEqual(["Bookshop", "Zip line"]);
    expect(plan.outsideWindow.map((a) => a.name)).toEqual(["Too early", "Too late"]);
    // The departure and return days are inside the window.
    expect(plan.days.at(-1)!.slots[0].activities.map((a) => a.name)).toEqual(["On the day"]);
    // Nothing is dropped: every activity is in exactly one place.
    const placed = plan.days.flatMap((d) => d.slots.flatMap((s) => s.activities));
    expect(placed.length + plan.notPlacedYet.length + plan.outsideWindow.length).toBe(5);
  });

  it("with no window, shows only the days that have something, and nothing is 'outside'", () => {
    const plan = buildDayPlan({
      activities: [
        activity({ name: "Second", activityDate: "2031-04-05" }),
        activity({ name: "First", activityDate: "2031-04-03" }),
      ],
      departureDate: null,
      returnDate: "2031-04-06",
    });
    expect(plan.hasWindow).toBe(false);
    expect(plan.days.map((d) => d.date)).toEqual(["2031-04-03", "2031-04-05"]);
    expect(plan.outsideWindow).toEqual([]);
  });
});

describe("findActivitiesNotWhereYouAre (warning 1)", () => {
  it("flags an activity in a place the stays and movements don't put me that day", () => {
    const found = findActivitiesNotWhereYouAre({
      activities: [activity({ name: "Bay kayaking", activityDate: "2031-04-03", locationId: BAY })],
      stays,
      movements,
    });
    expect(found).toEqual([
      { activity: expect.objectContaining({ name: "Bay kayaking" }), placesThatDay: [PORT] },
    ]);
  });

  it("counts the stay of the night before: still there in the morning of moving day", () => {
    const found = findActivitiesNotWhereYouAre({
      activities: [
        activity({ name: "Port breakfast", activityDate: "2031-04-04", locationId: PORT }),
        activity({ name: "Bay sunset", activityDate: "2031-04-04", locationId: BAY }),
      ],
      stays,
      movements,
    });
    expect(found).toEqual([]);
  });

  it("counts both ends of a movement that day, even with no stay", () => {
    const found = findActivitiesNotWhereYouAre({
      activities: [activity({ name: "Airport lounge", activityDate: "2031-04-02", locationId: HOME })],
      stays: [],
      movements,
    });
    expect(found).toEqual([]);
  });

  it("stays silent when nothing puts me anywhere that day, or the activity has no date or no place", () => {
    const found = findActivitiesNotWhereYouAre({
      activities: [
        activity({ name: "Unrecorded day", activityDate: "2031-05-20", locationId: BAY }),
        activity({ name: "No date", locationId: BAY }),
        activity({ name: "No place", activityDate: "2031-04-03" }),
      ],
      stays,
      movements,
    });
    expect(found).toEqual([]);
  });
});

describe("findActivitiesWithoutBudgetLine (warning 3)", () => {
  it("lists every activity with no line once, dated by day first, then the ones not placed yet", () => {
    const found = findActivitiesWithoutBudgetLine([
      activity({ name: "Park walk", activityDate: null }),
      activity({ name: "Concert", activityDate: "2031-04-05", budgetLineId: "line-1" }),
      activity({ name: "Beach", activityDate: "2031-04-04" }),
      activity({ name: "Market", activityDate: "2031-04-03" }),
    ]);
    expect(found.map((a) => a.name)).toEqual(["Market", "Beach", "Park walk"]);
  });
});
