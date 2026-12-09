import type {
  Activity,
  BudgetLine,
  ChangeLogEntry,
  TripEvent,
  Decision,
  FlightOption,
  FlightSegment,
  FxRate,
  Location,
  Movement,
  OpenItem,
  Payment,
  ProposalBatch,
  ProposalItem,
  SavingsEntry,
  Scenario,
  Source,
  Stay,
  Trip,
} from "./types";

// Bumped whenever the shape of ExportPayload["data"] changes, so a
// future import (not built yet -- see CLAUDE.md's Phase 5 note) knows
// whether it's reading something it understands.
//   2 -- budget lines gained confidence
//   3 -- an event's city, country, dates and time zone can be null
//   4 -- proposalBatches and proposalItems (imported research)
//   5 -- trips gained a travel window (departureDate, returnDate, travelDatesState, travelDatesSourceId)
//   6 -- stays and movements (Phase 6.4)
//   7 -- locations: stays/movements now point at locationId/fromLocationId/
//        toLocationId instead of free text, so locations ships alongside them
//   8 -- scenarios gained their own travel window override (departureDate,
//        returnDate, travelDatesState, travelDatesSourceId), same shape as
//        trips' own (Phase 6.7)
//   9 -- competitions renamed to events, with acceptanceStatus/
//        acceptanceDecidedOn/acceptanceSourceId dropped (Phase 6.9)
//  10 -- activities
export const EXPORT_SCHEMA_VERSION = 10;

export type ExportPayload = {
  exportedAt: string;
  schemaVersion: number;
  data: {
    trips: Trip[];
    events: TripEvent[];
    scenarios: Scenario[];
    sources: Source[];
    budgetLines: BudgetLine[];
    payments: Payment[];
    savingsEntries: SavingsEntry[];
    fxRates: FxRate[];
    decisions: Decision[];
    openItems: OpenItem[];
    flightOptions: FlightOption[];
    flightSegments: FlightSegment[];
    stays: Stay[];
    movements: Movement[];
    activities: Activity[];
    locations: Location[];
    proposalBatches: ProposalBatch[];
    proposalItems: ProposalItem[];
    changeLog: ChangeLogEntry[];
  };
};

export type BuildExportPayloadInput = {
  /** ISO instant -- passed in rather than read with `new Date()` here,
   * so this stays a pure function the same way everything in
   * src/lib/domain/ is. */
  exportedAt: string;
} & ExportPayload["data"];

/**
 * Wraps every table the person owns into one JSON-serializable payload:
 * every write path in the app (real.ts) and demo mode (demo.ts) both
 * already return these exact row shapes from their own getters, so
 * there's nothing demo-specific to branch on here -- this works
 * unchanged against either one.
 */
export function buildExportPayload(input: BuildExportPayloadInput): ExportPayload {
  const { exportedAt, ...data } = input;
  return {
    exportedAt,
    schemaVersion: EXPORT_SCHEMA_VERSION,
    data,
  };
}
