import { DateTime } from "luxon";

import type { TimelineMovement, TimelineStay } from "./build-itinerary-timeline";
import type { PartOfDay } from "./types";

// What I'm doing each day (activities, 20261210090000_activities.sql),
// laid out over the resolved travel window -- the day-by-day companion
// of buildItineraryTimeline()'s night-by-night strip.
//
// Every date and every optional field of an activity is independent of
// the rest (CLAUDE.md, "Activities"), so nothing here ever drops one:
// an activity lands on its day, in "not placed yet" (no date), or in
// "outside the travel window" (a date the window doesn't include).
// The exact time is read only to sort within a part of the day -- it's
// never compared with the part of day.

export type DayPlanActivity = {
  id: string;
  name: string;
  activityDate: string | null;
  partOfDay: PartOfDay | null;
  startTime: string | null;
  locationId: string | null;
  budgetLineId: string | null;
};

export type DaySlot = PartOfDay | "any_time";

const SLOT_ORDER: DaySlot[] = ["morning", "afternoon", "evening", "any_time"];

export type DayPlanDay<A extends DayPlanActivity = DayPlanActivity> = {
  /** YYYY-MM-DD. */
  date: string;
  /** Only the slots with something in them, morning first, "any time"
   * (no part of day given) last. Within a slot, by exact time where
   * there is one, then by name. */
  slots: { slot: DaySlot; activities: A[] }[];
};

export type DayPlan<A extends DayPlanActivity = DayPlanActivity> = {
  /** Every day of the resolved window, departure through return,
   * including empty ones. With no window (either date unset), only the
   * days that have an activity -- there's no window to lay out. */
  days: DayPlanDay<A>[];
  /** Undated: a list, never a warning. By name. */
  notPlacedYet: A[];
  /** Dated, but on a day the window doesn't include. Empty when there's
   * no window. By date, then the same order as within a day. */
  outsideWindow: A[];
  /** Whether days came from a window or only from the activities' own
   * dates. */
  hasWindow: boolean;
};

export type DayPlanInput<A extends DayPlanActivity> = {
  activities: A[];
  /** The resolved travel window's own dates (resolveTravelWindow()),
   * never the event's or the savings plan's fallback. */
  departureDate: string | null;
  returnDate: string | null;
};

function slotOf(activity: DayPlanActivity): DaySlot {
  return activity.partOfDay ?? "any_time";
}

function compareWithinDay(a: DayPlanActivity, b: DayPlanActivity): number {
  return (
    SLOT_ORDER.indexOf(slotOf(a)) - SLOT_ORDER.indexOf(slotOf(b)) ||
    (a.startTime ?? "99").localeCompare(b.startTime ?? "99") ||
    a.name.localeCompare(b.name)
  );
}

function compareDated(a: DayPlanActivity, b: DayPlanActivity): number {
  return (a.activityDate ?? "").localeCompare(b.activityDate ?? "") || compareWithinDay(a, b);
}

function datesFromTo(first: string, last: string): string[] {
  const dates: string[] = [];
  let day = DateTime.fromISO(first, { zone: "utc" });
  const end = DateTime.fromISO(last, { zone: "utc" });
  while (day <= end) {
    dates.push(day.toISODate() as string);
    day = day.plus({ days: 1 });
  }
  return dates;
}

function layOutDay<A extends DayPlanActivity>(date: string, activities: A[]): DayPlanDay<A> {
  const sorted = [...activities].sort(compareWithinDay);
  return {
    date,
    slots: SLOT_ORDER.map((slot) => ({ slot, activities: sorted.filter((a) => slotOf(a) === slot) })).filter(
      (group) => group.activities.length > 0,
    ),
  };
}

export function buildDayPlan<A extends DayPlanActivity>(input: DayPlanInput<A>): DayPlan<A> {
  const { activities, departureDate, returnDate } = input;
  const notPlacedYet = activities
    .filter((activity) => activity.activityDate === null)
    .sort((a, b) => a.name.localeCompare(b.name));
  const dated = activities.filter((activity) => activity.activityDate !== null).sort(compareDated);

  const byDate = new Map<string, A[]>();
  for (const activity of dated) {
    const date = activity.activityDate as string;
    byDate.set(date, [...(byDate.get(date) ?? []), activity]);
  }

  if (departureDate === null || returnDate === null || returnDate < departureDate) {
    return {
      days: [...byDate.keys()].sort().map((date) => layOutDay(date, byDate.get(date) ?? [])),
      notPlacedYet,
      outsideWindow: [],
      hasWindow: false,
    };
  }

  return {
    days: datesFromTo(departureDate, returnDate).map((date) => layOutDay(date, byDate.get(date) ?? [])),
    notPlacedYet,
    outsideWindow: dated.filter(
      (activity) => (activity.activityDate as string) < departureDate || (activity.activityDate as string) > returnDate,
    ),
    hasWindow: true,
  };
}

// ---------------------------------------------------------------------
// Warnings. Each tells and never stops: an activity that contradicts
// where I'm sleeping may mean the stay is the thing that's wrong.
// ---------------------------------------------------------------------

export type ActivityNotWhereYouAre<A extends DayPlanActivity = DayPlanActivity> = {
  activity: A;
  /** Every place the stays and movements put me on that day, sorted by
   * id -- the caller resolves names. Never empty: with nowhere recorded
   * the check stays silent. */
  placesThatDay: string[];
};

/**
 * Warning 1: an activity with both a date and a place, on a day the
 * stays and movements put me somewhere else. "That day" counts the stay
 * covering that night, the stay covering the night before (I'm still
 * there in the morning), and both ends of every movement departing or
 * arriving that day. If nothing puts me anywhere that day it says
 * nothing: the unaccounted-night check already reports that gap.
 */
export function findActivitiesNotWhereYouAre<A extends DayPlanActivity>(input: {
  activities: A[];
  stays: TimelineStay[];
  movements: TimelineMovement[];
}): ActivityNotWhereYouAre<A>[] {
  const stayCovers = (stay: TimelineStay, night: string) => {
    const start = DateTime.fromISO(stay.startDate, { zone: "utc" });
    const date = DateTime.fromISO(night, { zone: "utc" });
    return date >= start && date < start.plus({ days: stay.nights });
  };

  const placesOn = (date: string): Set<string> => {
    const nightBefore = DateTime.fromISO(date, { zone: "utc" }).minus({ days: 1 }).toISODate() as string;
    const places = new Set<string>();
    for (const stay of input.stays) {
      if (stayCovers(stay, date) || stayCovers(stay, nightBefore)) places.add(stay.locationId);
    }
    for (const movement of input.movements) {
      if (movement.departDate === date || movement.arriveDate === date) {
        places.add(movement.fromLocationId);
        places.add(movement.toLocationId);
      }
    }
    return places;
  };

  const found: ActivityNotWhereYouAre<A>[] = [];
  for (const activity of [...input.activities].sort(compareDated)) {
    if (activity.activityDate === null || activity.locationId === null) continue;
    const places = placesOn(activity.activityDate);
    if (places.size === 0 || places.has(activity.locationId)) continue;
    found.push({ activity, placesThatDay: [...places].sort() });
  }
  return found;
}

/**
 * Warning 3: activities with no budget line, as one list. Free things
 * are real -- a walk, a park -- so this is listed together, once, never
 * one warning per activity. Dated first (by day), then the ones not
 * placed yet, by name.
 */
export function findActivitiesWithoutBudgetLine<A extends DayPlanActivity>(activities: A[]): A[] {
  const without = activities.filter((activity) => activity.budgetLineId === null);
  return [
    ...without.filter((a) => a.activityDate !== null).sort(compareDated),
    ...without.filter((a) => a.activityDate === null).sort((a, b) => a.name.localeCompare(b.name)),
  ];
}
