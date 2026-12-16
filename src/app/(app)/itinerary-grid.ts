import { DateTime } from "luxon";

import type { AccommodationOption, Activity, BudgetLine, Location, Payment, Stay } from "@/lib/data/types";
import { activityNeedsPrepayment } from "@/lib/domain/activity-needs-prepayment";
import type { DayPlan, DaySlot } from "@/lib/domain/build-day-plan";

// The itinerary grid on Scenario Overview: buildDayPlan()'s days, laid
// out for display -- days across in rows of up to seven, parts of day
// down, the stays as a nights band under each row. Everything the two
// views (week grid, phone day view) draw is prepared here, once, so the
// phone view's client component only holds which day is selected.
//
// The day sequence and the order within each slot are buildDayPlan()'s,
// never re-derived here.

/** Seven days to a row, counted from departure -- the trip is the unit,
 * not the calendar week. */
export const DAYS_PER_ROW = 7;

export type ItineraryCard = {
  id: string;
  name: string;
  /** HH:MM, only when the activity has a start time. */
  time: string | null;
  /** "<place> · <notes>", either alone, or null when it has neither --
   * never made up. */
  subLine: string | null;
  /** activityNeedsPrepayment(): the card carries the "Pay before you go"
   * tag (never colour alone). */
  payBeforeYouGo: boolean;
};

export type ItineraryDay = {
  /** YYYY-MM-DD. */
  date: string;
  /** "Mon". */
  weekday: string;
  /** "7". */
  dayNumber: string;
  /** "7 Jun". */
  shortDate: string;
  /** "Monday 7 June". */
  longDate: string;
  /** First day of the window "Arrive", last "Return" (both on a one-day
   * trip). Empty without a window: the days are then only the dated
   * activities, and neither end is known. */
  chips: ("Arrive" | "Return")[];
  /** Every slot, empty ones included. any_time is the activities with
   * no part of the day: the "Unscheduled" row. */
  cells: Record<DaySlot, ItineraryCard[]>;
  /** For the phone view's footer: the stay that covers this night, by
   * name; "Check out" when a stay's last night was the night before and
   * none starts; else "No stay recorded". */
  tonight: string;
};

export type ItineraryStayBar = {
  /** 0-based column within its row. */
  startColumn: number;
  span: number;
  name: string;
  /** Nights within this row -- a stay crossing a row break shows each
   * row's own share. */
  nights: number;
};

export type ItineraryRow = {
  days: ItineraryDay[];
  /** Empty without a window: the days aren't consecutive then, so a bar
   * across them would claim nights nobody laid out. */
  stayBars: ItineraryStayBar[];
  /** 0-based columns that read "Check out". */
  checkOutColumns: number[];
};

export type ItineraryGrid = {
  rows: ItineraryRow[];
  /** Columns per row: the window's length up to DAYS_PER_ROW, so every
   * row's columns line up. */
  columns: number;
  /** Whether any day has an activity with no part of the day -- the
   * "Unscheduled" row is drawn only then. */
  hasUnscheduled: boolean;
  hasWindow: boolean;
};

export type BuildItineraryGridInput = {
  dayPlan: DayPlan<Activity>;
  stays: Stay[];
  locations: Location[];
  accommodationOptions: AccommodationOption[];
  /** The scenario's budget lines and the trip's payments -- each
   * activity's line and that line's payments are looked up here. */
  budgetLines: BudgetLine[];
  payments: Payment[];
};

function utc(date: string): DateTime {
  return DateTime.fromISO(date, { zone: "utc" });
}

function addDays(date: string, days: number): string {
  return utc(date).plus({ days }).toISODate() as string;
}

/** The nights a stay covers: start date through start + nights - 1. */
function coversNight(stay: Stay, night: string): boolean {
  return night >= stay.startDate && night <= addDays(stay.startDate, stay.nights - 1);
}

function lastNightWas(stay: Stay, night: string): boolean {
  return addDays(stay.startDate, stay.nights - 1) === night;
}

export function buildItineraryGrid(input: BuildItineraryGridInput): ItineraryGrid {
  const { dayPlan } = input;
  const locationName = (id: string | null) => (id ? (input.locations.find((l) => l.id === id)?.name ?? null) : null);

  // Booked property name, else the stay's location -- a stay itself has
  // no name.
  const stayName = (stay: Stay): string =>
    input.accommodationOptions.find((option) => option.stayId === stay.id && option.status === "booked")?.propertyName ??
    locationName(stay.locationId) ??
    "Unnamed place";

  const card = (activity: Activity): ItineraryCard => {
    const line = activity.budgetLineId ? (input.budgetLines.find((l) => l.id === activity.budgetLineId) ?? null) : null;
    const subLine = [locationName(activity.locationId), activity.notes?.trim() || null]
      .filter((part): part is string => part !== null)
      .join(" · ");
    return {
      id: activity.id,
      name: activity.name,
      time: activity.startTime ? activity.startTime.slice(0, 5) : null,
      subLine: subLine === "" ? null : subLine,
      payBeforeYouGo: activityNeedsPrepayment({
        line,
        payments: line ? input.payments.filter((payment) => payment.budgetLineId === line.id) : [],
      }),
    };
  };

  const stays = [...input.stays].sort((a, b) => a.startDate.localeCompare(b.startDate) || a.id.localeCompare(b.id));
  const lastIndex = dayPlan.days.length - 1;

  const days: ItineraryDay[] = dayPlan.days.map((day, index) => {
    const cells: Record<DaySlot, ItineraryCard[]> = { morning: [], afternoon: [], evening: [], any_time: [] };
    for (const { slot, activities } of day.slots) cells[slot] = activities.map(card);

    const chips: ItineraryDay["chips"] = [];
    if (dayPlan.hasWindow && index === 0) chips.push("Arrive");
    if (dayPlan.hasWindow && index === lastIndex) chips.push("Return");

    const tonightStays = stays.filter((stay) => coversNight(stay, day.date));
    const nightBefore = addDays(day.date, -1);
    const tonight =
      tonightStays.length > 0
        ? tonightStays.map(stayName).join(" / ")
        : stays.some((stay) => lastNightWas(stay, nightBefore))
          ? "Check out"
          : "No stay recorded";

    const date = utc(day.date);
    return {
      date: day.date,
      weekday: date.toFormat("ccc"),
      dayNumber: date.toFormat("d"),
      shortDate: date.toFormat("d MMM"),
      longDate: date.toFormat("cccc d MMMM"),
      chips,
      cells,
      tonight,
    };
  });

  const rows: ItineraryRow[] = [];
  for (let start = 0; start < days.length; start += DAYS_PER_ROW) {
    const rowDays = days.slice(start, start + DAYS_PER_ROW);
    rows.push({
      days: rowDays,
      stayBars: dayPlan.hasWindow ? stayBarsFor(rowDays, stays, stayName) : [],
      checkOutColumns: dayPlan.hasWindow
        ? rowDays.flatMap((day, column) => {
            const nightBefore = addDays(day.date, -1);
            const ended = stays.some((stay) => lastNightWas(stay, nightBefore));
            const starts = stays.some((stay) => coversNight(stay, day.date));
            return ended && !starts ? [column] : [];
          })
        : [],
    });
  }

  return {
    rows,
    columns: Math.min(DAYS_PER_ROW, Math.max(days.length, 1)),
    hasUnscheduled: days.some((day) => day.cells.any_time.length > 0),
    hasWindow: dayPlan.hasWindow,
  };
}

// One bar per stay per row, over the columns whose night it covers. The
// row's days are consecutive (a window), so those columns are too.
function stayBarsFor(rowDays: ItineraryDay[], stays: Stay[], stayName: (stay: Stay) => string): ItineraryStayBar[] {
  const bars: ItineraryStayBar[] = [];
  for (const stay of stays) {
    const columns = rowDays.flatMap((day, column) => (coversNight(stay, day.date) ? [column] : []));
    if (columns.length === 0) continue;
    bars.push({ startColumn: columns[0], span: columns.length, name: stayName(stay), nights: columns.length });
  }
  return bars;
}
