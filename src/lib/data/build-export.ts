import {
  mapAccommodationOptionRow,
  mapActivityRow,
  mapBudgetLineRow,
  mapChangeLogRow,
  mapDecisionRow,
  mapEventRow,
  mapFlightOptionRow,
  mapFlightSegmentRow,
  mapFxRateRow,
  mapLocationRow,
  mapMovementRow,
  mapOpenItemRow,
  mapPaymentRow,
  mapProposalBatchRow,
  mapProposalItemRow,
  mapSavingsEntryRow,
  mapScenarioRow,
  mapSourceRow,
  mapStayRow,
  mapTripRow,
} from "./row-mappers";
import type {
  AccommodationOption,
  Activity,
  BudgetLine,
  ChangeLogEntry,
  DataSource,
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
//  11 -- accommodationOptions (missing since Phase 6.6 added the table),
//        and flightSegments gained createdAt
export const EXPORT_SCHEMA_VERSION = 11;

export type ExportData = {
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
  accommodationOptions: AccommodationOption[];
  movements: Movement[];
  activities: Activity[];
  locations: Location[];
  proposalBatches: ProposalBatch[];
  proposalItems: ProposalItem[];
  changeLog: ChangeLogEntry[];
};

export type ExportPayload = {
  exportedAt: string;
  schemaVersion: number;
  data: ExportData;
};

type RowMapper = (row: Record<string, unknown>) => unknown;

/**
 * Every table in the database: the key its rows go under in the export,
 * and the mapper that turns one of its rows into what gets exported.
 * export-coverage.test.ts checks this against the full list of tables
 * and columns that supabase/tests/database/0330_export_coverage pins to
 * the real schema -- so a new table, or a new column a mapper doesn't
 * carry, fails CI instead of quietly staying out of the only backup.
 */
export const EXPORTED_TABLES = {
  trips: { key: "trips", map: mapTripRow },
  events: { key: "events", map: mapEventRow },
  scenarios: { key: "scenarios", map: mapScenarioRow },
  sources: { key: "sources", map: mapSourceRow },
  budget_lines: { key: "budgetLines", map: mapBudgetLineRow },
  payments: { key: "payments", map: mapPaymentRow },
  savings_entries: { key: "savingsEntries", map: mapSavingsEntryRow },
  fx_rates: { key: "fxRates", map: mapFxRateRow },
  decisions: { key: "decisions", map: mapDecisionRow },
  open_items: { key: "openItems", map: mapOpenItemRow },
  flight_options: { key: "flightOptions", map: mapFlightOptionRow },
  flight_segments: { key: "flightSegments", map: mapFlightSegmentRow },
  stays: { key: "stays", map: mapStayRow },
  accommodation_options: { key: "accommodationOptions", map: mapAccommodationOptionRow },
  movements: { key: "movements", map: mapMovementRow },
  activities: { key: "activities", map: mapActivityRow },
  locations: { key: "locations", map: mapLocationRow },
  proposal_batches: { key: "proposalBatches", map: mapProposalBatchRow },
  proposal_items: { key: "proposalItems", map: mapProposalItemRow },
  change_log: { key: "changeLog", map: mapChangeLogRow },
} as const satisfies Record<string, { key: keyof ExportData; map: RowMapper }>;

/**
 * Columns deliberately left out of the export, each with why. Anything
 * not exported and not listed here fails export-coverage.test.ts.
 */
export const COLUMNS_NOT_EXPORTED_ON_ANY_TABLE: Record<string, string> = {
  owner_id:
    "Every row is mine (one user, RLS owner_all). A restore writes the restoring user's id, not the one in the file.",
};

export const COLUMNS_NOT_EXPORTED: Record<string, Record<string, string>> = {
  stays: {
    location:
      "Free-text place from before Phase 6.5b, inert since then: location_id replaced it, and every row that still has it holds the same name as its location (checked against production, 2026-12-11). Kept in the database as a safety net until a separate migration drops it.",
  },
  movements: {
    from_location: "Free-text place from before Phase 6.5b, replaced by from_location_id -- see stays.location.",
    to_location: "Free-text place from before Phase 6.5b, replaced by to_location_id -- see stays.location.",
  },
};

/**
 * Reads every exported table through the one data-access layer. Shared
 * by the download route and by the tests, so what the tests check is
 * what the route sends.
 */
export async function gatherExportData(source: DataSource): Promise<ExportData> {
  const [
    trips,
    events,
    scenarios,
    sources,
    budgetLines,
    payments,
    savingsEntries,
    fxRates,
    decisions,
    openItems,
    flightOptions,
    flightSegments,
    stays,
    accommodationOptions,
    movements,
    activities,
    locations,
    proposalBatches,
    proposalItems,
    changeLog,
  ] = await Promise.all([
    source.getTrips(),
    source.getEvents(),
    source.getScenarios(),
    source.getSources(),
    source.getBudgetLines(),
    source.getPayments(),
    source.getSavingsEntries(),
    source.getFxRates(),
    source.getDecisions(),
    source.getOpenItems(),
    source.getFlightOptions(),
    source.getFlightSegments(),
    source.getStays(),
    source.getAccommodationOptions(),
    source.getMovements(),
    source.getActivities(),
    source.getLocations(),
    source.getProposalBatches(),
    source.getProposalItems(),
    source.getChangeLog(),
  ]);
  return {
    trips,
    events,
    scenarios,
    sources,
    budgetLines,
    payments,
    savingsEntries,
    fxRates,
    decisions,
    openItems,
    flightOptions,
    flightSegments,
    stays,
    accommodationOptions,
    movements,
    activities,
    locations,
    proposalBatches,
    proposalItems,
    changeLog,
  };
}

export type BuildExportPayloadInput = {
  /** ISO instant -- passed in rather than read with `new Date()` here,
   * so this stays a pure function the same way everything in
   * src/lib/domain/ is. */
  exportedAt: string;
} & ExportData;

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
