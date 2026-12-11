import { describe, expect, it } from "vitest";

import { buildExportPayload, EXPORT_SCHEMA_VERSION } from "./build-export";
import * as fixtures from "./fixtures";

describe("buildExportPayload", () => {
  it("wraps every table under data, with an exportedAt and schemaVersion", () => {
    const result = buildExportPayload({
      exportedAt: "2026-10-15T12:00:00.000Z",
      trips: fixtures.trips,
      events: fixtures.events,
      scenarios: fixtures.scenarios,
      sources: fixtures.sources,
      budgetLines: fixtures.budgetLines,
      payments: fixtures.payments,
      savingsEntries: fixtures.savingsEntries,
      fxRates: fixtures.fxRates,
      decisions: fixtures.decisions,
      openItems: fixtures.openItems,
      flightOptions: fixtures.flightOptions,
      flightSegments: fixtures.flightSegments,
      stays: fixtures.stays,
      accommodationOptions: fixtures.accommodationOptions,
      movements: fixtures.movements,
      activities: fixtures.activities,
      locations: fixtures.locations,
      proposalBatches: fixtures.proposalBatches,
      proposalItems: fixtures.proposalItems,
      changeLog: fixtures.changeLog,
    });

    expect(result.exportedAt).toBe("2026-10-15T12:00:00.000Z");
    expect(result.schemaVersion).toBe(EXPORT_SCHEMA_VERSION);
    // Pinned: adding accommodation options changed the exported shape, so
    // this has to have moved past 10.
    expect(EXPORT_SCHEMA_VERSION).toBe(11);
    expect(result.data.trips).toBe(fixtures.trips);
    expect(result.data.changeLog).toBe(fixtures.changeLog);
    expect(Object.keys(result.data)).toEqual([
      "trips",
      "events",
      "scenarios",
      "sources",
      "budgetLines",
      "payments",
      "savingsEntries",
      "fxRates",
      "decisions",
      "openItems",
      "flightOptions",
      "flightSegments",
      "stays",
      "accommodationOptions",
      "movements",
      "activities",
      "locations",
      "proposalBatches",
      "proposalItems",
      "changeLog",
    ]);
  });

  it("round-trips through JSON cleanly", () => {
    const result = buildExportPayload({
      exportedAt: "2026-10-15T12:00:00.000Z",
      trips: fixtures.trips,
      events: [],
      scenarios: [],
      sources: [],
      budgetLines: [],
      payments: [],
      savingsEntries: [],
      fxRates: [],
      decisions: [],
      openItems: [],
      flightOptions: [],
      flightSegments: [],
      stays: [],
      accommodationOptions: [],
      movements: [],
      activities: [],
      locations: [],
      proposalBatches: [],
      proposalItems: [],
      changeLog: [],
    });

    const parsed = JSON.parse(JSON.stringify(result));
    expect(parsed.data.trips).toEqual(fixtures.trips);
    expect(parsed.schemaVersion).toBe(EXPORT_SCHEMA_VERSION);
  });

  it("still produces a valid payload when every table is empty", () => {
    const result = buildExportPayload({
      exportedAt: "2026-10-15T12:00:00.000Z",
      trips: [],
      events: [],
      scenarios: [],
      sources: [],
      budgetLines: [],
      payments: [],
      savingsEntries: [],
      fxRates: [],
      decisions: [],
      openItems: [],
      flightOptions: [],
      flightSegments: [],
      stays: [],
      accommodationOptions: [],
      movements: [],
      activities: [],
      locations: [],
      proposalBatches: [],
      proposalItems: [],
      changeLog: [],
    });

    expect(result.exportedAt).toBe("2026-10-15T12:00:00.000Z");
    expect(result.schemaVersion).toBe(EXPORT_SCHEMA_VERSION);
    for (const table of Object.values(result.data)) {
      expect(table).toEqual([]);
    }
  });
});
