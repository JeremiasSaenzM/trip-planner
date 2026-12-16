import { describe, expect, it } from "vitest";

import type { AccommodationOption, Activity, BudgetLine, Location, Payment, Stay } from "@/lib/data/types";
import { buildDayPlan } from "@/lib/domain/build-day-plan";

import { buildItineraryGrid, type BuildItineraryGridInput } from "./itinerary-grid";

// Invented: a trip to a made-up coast, in a made-up year.
const SCENARIO = "s1";
const LOCATIONS: Location[] = [
  { id: "loc-port", name: "Port Ember" } as Location,
  { id: "loc-hills", name: "Vell Hills" } as Location,
];

function activity(overrides: Partial<Activity> & Pick<Activity, "id" | "name">): Activity {
  return {
    scenarioId: SCENARIO,
    activityDate: null,
    partOfDay: null,
    startTime: null,
    locationId: null,
    budgetLineId: null,
    bookingReference: null,
    informationState: "estimate",
    sourceId: null,
    notes: null,
    createdAt: "2040-01-01T00:00:00Z",
    updatedAt: "2040-01-01T00:00:00Z",
    ...overrides,
  };
}

function stay(overrides: Partial<Stay> & Pick<Stay, "id" | "startDate" | "nights" | "locationId">): Stay {
  return {
    scenarioId: SCENARIO,
    kind: "independent",
    budgetLineId: null,
    informationState: "estimate",
    sourceId: null,
    notes: null,
    flightOptionId: null,
    createdAt: "2040-01-01T00:00:00Z",
    updatedAt: "2040-01-01T00:00:00Z",
    ...overrides,
  };
}

function grid(input: {
  activities?: Activity[];
  stays?: Stay[];
  departureDate: string | null;
  returnDate: string | null;
  accommodationOptions?: AccommodationOption[];
  budgetLines?: BudgetLine[];
  payments?: Payment[];
}) {
  const args: BuildItineraryGridInput = {
    dayPlan: buildDayPlan({
      activities: input.activities ?? [],
      departureDate: input.departureDate,
      returnDate: input.returnDate,
    }),
    stays: input.stays ?? [],
    locations: LOCATIONS,
    accommodationOptions: input.accommodationOptions ?? [],
    budgetLines: input.budgetLines ?? [],
    payments: input.payments ?? [],
  };
  return buildItineraryGrid(args);
}

describe("buildItineraryGrid", () => {
  it("takes buildDayPlan()'s days in order, Arrive on the first and Return on the last", () => {
    const result = grid({ departureDate: "2040-05-07", returnDate: "2040-05-12" });
    expect(result.rows).toHaveLength(1);
    expect(result.columns).toBe(6);
    const days = result.rows[0].days;
    expect(days.map((d) => d.date)).toEqual([
      "2040-05-07",
      "2040-05-08",
      "2040-05-09",
      "2040-05-10",
      "2040-05-11",
      "2040-05-12",
    ]);
    expect(days[0]).toMatchObject({ weekday: "Mon", dayNumber: "7", shortDate: "7 May", longDate: "Monday 7 May" });
    expect(days.map((d) => d.chips)).toEqual([["Arrive"], [], [], [], [], ["Return"]]);
  });

  it("wraps into rows of seven counted from departure, every row with seven columns", () => {
    const result = grid({ departureDate: "2040-07-02", returnDate: "2040-07-21" });
    expect(result.rows.map((row) => row.days.length)).toEqual([7, 7, 6]);
    expect(result.columns).toBe(7);
    expect(result.rows[1].days[0].date).toBe("2040-07-09");
    expect(result.rows[2].days.at(-1)?.chips).toEqual(["Return"]);
  });

  it("puts each activity in its part of the day, with its time only when it has one", () => {
    const result = grid({
      departureDate: "2040-05-07",
      returnDate: "2040-05-08",
      activities: [
        activity({ id: "a1", name: "Lantern parade", activityDate: "2040-05-07", partOfDay: "evening", startTime: "20:30:00" }),
        activity({ id: "a2", name: "Tide pools", activityDate: "2040-05-08", partOfDay: "morning" }),
      ],
    });
    const [first, second] = result.rows[0].days;
    expect(first.cells.evening).toMatchObject([{ name: "Lantern parade", time: "20:30" }]);
    expect(first.cells.morning).toEqual([]);
    expect(second.cells.morning).toMatchObject([{ name: "Tide pools", time: null }]);
    expect(result.hasUnscheduled).toBe(false);
  });

  it("collects activities with no part of the day into the unscheduled cell", () => {
    const result = grid({
      departureDate: "2040-05-07",
      returnDate: "2040-05-07",
      activities: [activity({ id: "a1", name: "Lighthouse", activityDate: "2040-05-07" })],
    });
    expect(result.rows[0].days[0].cells.any_time).toMatchObject([{ name: "Lighthouse" }]);
    expect(result.hasUnscheduled).toBe(true);
  });

  it("builds the sub-line from the place and the notes, either alone, or none -- never made up", () => {
    const day = "2040-05-07";
    const result = grid({
      departureDate: day,
      returnDate: day,
      activities: [
        activity({ id: "a1", name: "Both", activityDate: day, partOfDay: "morning", locationId: "loc-port", notes: "Bring a coat" }),
        activity({ id: "a2", name: "Place only", activityDate: day, partOfDay: "morning", locationId: "loc-hills" }),
        activity({ id: "a3", name: "Notes only", activityDate: day, partOfDay: "morning", notes: "Free entry" }),
        activity({ id: "a4", name: "Neither", activityDate: day, partOfDay: "morning", bookingReference: "XYZ-1" }),
      ],
    });
    const subLines = Object.fromEntries(result.rows[0].days[0].cells.morning.map((c) => [c.name, c.subLine]));
    expect(subLines).toEqual({
      Both: "Port Ember · Bring a coat",
      "Place only": "Vell Hills",
      "Notes only": "Free entry",
      Neither: null,
    });
  });

  it("tags an activity whose line still has a payment owed before departure", () => {
    const line = { id: "line-1", closedOn: null } as BudgetLine;
    const payment = { id: "p1", budgetLineId: "line-1", status: "planned", timingType: "pay_before_arrival" } as Payment;
    const result = grid({
      departureDate: "2040-05-07",
      returnDate: "2040-05-07",
      budgetLines: [line],
      payments: [payment],
      activities: [
        activity({ id: "a1", name: "Ferry", activityDate: "2040-05-07", partOfDay: "morning", budgetLineId: "line-1" }),
        activity({ id: "a2", name: "Beach", activityDate: "2040-05-07", partOfDay: "morning" }),
      ],
    });
    const tags = Object.fromEntries(result.rows[0].days[0].cells.morning.map((c) => [c.name, c.payBeforeYouGo]));
    expect(tags).toEqual({ Beach: false, Ferry: true });
  });

  it("draws each stay as one bar over its nights, split per row with each row's own count", () => {
    const result = grid({
      departureDate: "2040-07-02",
      returnDate: "2040-07-12",
      stays: [stay({ id: "st1", startDate: "2040-07-02", nights: 10, locationId: "loc-port" })],
    });
    expect(result.rows[0].stayBars).toEqual([{ startColumn: 0, span: 7, name: "Port Ember", nights: 7 }]);
    expect(result.rows[1].stayBars).toEqual([{ startColumn: 0, span: 3, name: "Port Ember", nights: 3 }]);
    // The last night is 11 July, so 12 July reads "Check out".
    expect(result.rows[1].checkOutColumns).toEqual([3]);
  });

  it("names a stay by its booked property when there is one", () => {
    const result = grid({
      departureDate: "2040-05-07",
      returnDate: "2040-05-09",
      stays: [stay({ id: "st1", startDate: "2040-05-07", nights: 2, locationId: "loc-port" })],
      accommodationOptions: [
        { id: "o1", stayId: "st1", status: "candidate", propertyName: "Gull Rooms" } as AccommodationOption,
        { id: "o2", stayId: "st1", status: "booked", propertyName: "Saltworks Inn" } as AccommodationOption,
      ],
    });
    expect(result.rows[0].stayBars[0].name).toBe("Saltworks Inn");
    expect(result.rows[0].days.map((d) => d.tonight)).toEqual(["Saltworks Inn", "Saltworks Inn", "Check out"]);
  });

  it("on a changeover day shows the next stay, not Check out; a night nobody covers says so", () => {
    const result = grid({
      departureDate: "2040-05-07",
      returnDate: "2040-05-11",
      stays: [
        stay({ id: "st1", startDate: "2040-05-07", nights: 2, locationId: "loc-port" }),
        stay({ id: "st2", startDate: "2040-05-09", nights: 1, locationId: "loc-hills" }),
      ],
    });
    const row = result.rows[0];
    expect(row.stayBars).toEqual([
      { startColumn: 0, span: 2, name: "Port Ember", nights: 2 },
      { startColumn: 2, span: 1, name: "Vell Hills", nights: 1 },
    ]);
    expect(row.checkOutColumns).toEqual([3]);
    expect(row.days.map((d) => d.tonight)).toEqual([
      "Port Ember",
      "Port Ember",
      "Vell Hills",
      "Check out",
      "No stay recorded",
    ]);
  });

  it("without a window: only the activities' own days, no chips and no nights band", () => {
    const result = grid({
      departureDate: null,
      returnDate: null,
      stays: [stay({ id: "st1", startDate: "2040-05-07", nights: 3, locationId: "loc-port" })],
      activities: [
        activity({ id: "a1", name: "Market", activityDate: "2040-05-07", partOfDay: "morning" }),
        activity({ id: "a2", name: "Museum", activityDate: "2040-05-10", partOfDay: "afternoon" }),
      ],
    });
    expect(result.hasWindow).toBe(false);
    expect(result.rows[0].days.map((d) => d.date)).toEqual(["2040-05-07", "2040-05-10"]);
    expect(result.rows[0].days.every((d) => d.chips.length === 0)).toBe(true);
    expect(result.rows[0].stayBars).toEqual([]);
    expect(result.rows[0].checkOutColumns).toEqual([]);
  });
});
