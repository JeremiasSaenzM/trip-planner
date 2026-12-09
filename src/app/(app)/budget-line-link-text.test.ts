import { describe, expect, it } from "vitest";

import {
  activities as fixtureActivities,
  locations as fixtureLocations,
  movements as fixtureMovements,
  openItems as fixtureOpenItems,
  stays as fixtureStays,
} from "@/lib/data/fixtures";
import type { Activity, Location, Movement, OpenItem, Stay } from "@/lib/data/types";

import { budgetLineLinks, budgetLineLinksSentence } from "./budget-line-link-text";

const place = (id: string, name: string): Location => ({ ...fixtureLocations[0], id, name });
const stay = (overrides: Partial<Stay>): Stay => ({ ...fixtureStays[0], ...overrides });
const movement = (overrides: Partial<Movement>): Movement => ({ ...fixtureMovements[0], ...overrides });
const activity = (overrides: Partial<Activity>): Activity => ({ ...fixtureActivities[0], ...overrides });
const openItem = (overrides: Partial<OpenItem>): OpenItem => ({ ...fixtureOpenItems[0], ...overrides });

const locations = [place("loc-home", "Invented Home"), place("loc-port", "Portovale")];

describe("budgetLineLinks", () => {
  it("names each stay, movement, activity and open item under the line it points at", () => {
    const links = budgetLineLinks({
      locations,
      stays: [
        stay({ id: "s2", budgetLineId: "line-1", locationId: "loc-port", startDate: "2031-08-05", nights: 1 }),
        stay({ id: "s1", budgetLineId: "line-1", locationId: "loc-port", startDate: "2031-08-02", nights: 3 }),
        stay({ id: "s3", budgetLineId: null }),
      ],
      movements: [
        movement({ id: "m1", sequence: 2, budgetLineId: "line-1", fromLocationId: "loc-home", toLocationId: "loc-port", departDate: "2031-08-01" }),
        movement({ id: "m2", sequence: 3, budgetLineId: "line-2", fromLocationId: "loc-port", toLocationId: "loc-home", departDate: "2031-08-06" }),
      ],
      activities: [
        activity({ id: "a2", name: "Wish-list museum", activityDate: null, budgetLineId: "line-1" }),
        activity({ id: "a1", name: "Boat tour", activityDate: "2031-08-03", budgetLineId: "line-1" }),
        activity({ id: "a3", name: "Free walk", budgetLineId: null }),
      ],
      openItems: [
        openItem({ id: "o1", title: "Which hostel", relatedBudgetLineId: "line-1" }),
        openItem({ id: "o2", title: "Unrelated", relatedBudgetLineId: null }),
      ],
    });

    expect(links["line-1"]).toEqual({
      stays: ["the stay in Portovale from Aug 2, 2031 (3 nights)", "the stay in Portovale from Aug 5, 2031 (1 night)"],
      movements: ["movement 2: Invented Home → Portovale, Aug 1, 2031"],
      activities: ['the activity "Boat tour" on Aug 3, 2031', 'the activity "Wish-list museum" (not placed yet)'],
      openItems: ['open item "Which hostel"'],
    });
    expect(links["line-2"]).toEqual({
      stays: [],
      movements: ["movement 3: Portovale → Invented Home, Aug 6, 2031"],
      activities: [],
      openItems: [],
    });
    expect(Object.keys(links).sort()).toEqual(["line-1", "line-2"]);
  });
});

describe("budgetLineLinksSentence", () => {
  it("says nothing when nothing points at the line", () => {
    expect(budgetLineLinksSentence({ stays: [], movements: [], activities: [], openItems: [] })).toBeNull();
  });

  it("counts one thing in the singular", () => {
    expect(budgetLineLinksSentence({ stays: [], movements: [], activities: ["a"], openItems: [] })).toBe(
      "1 activity points at this line. It's kept and loses the link to it:",
    );
  });

  it("counts each kind and joins them", () => {
    expect(budgetLineLinksSentence({ stays: ["a", "b"], movements: ["c"], activities: ["e", "f", "g"], openItems: ["d"] })).toBe(
      "2 stays, 1 movement, 3 activities and 1 open item point at this line. They're kept and lose the link to it:",
    );
  });
});
