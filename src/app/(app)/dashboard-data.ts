import "server-only";
import { budgetLineLinks, type BudgetLineLinks } from "./budget-line-link-text";

import { dataSource } from "@/lib/data";
import type {
  Activity,
  AccommodationOption,
  BudgetLine,
  TripEvent,
  FlightOption,
  FlightSegment,
  FxRate,
  Location,
  Movement,
  OpenItem,
  Payment,
  SavingsEntry,
  Scenario,
  Source,
  Stay,
  Trip,
} from "@/lib/data/types";
import type { DeadlinePot } from "@/lib/domain/build-deadline-pots";
import {
  buildItineraryTimeline,
  checkNightsAccountedFor,
  checkPathContinuity,
  type ItineraryDay,
  type PathContinuityIssue,
  type UnaccountedNight,
} from "@/lib/domain/build-itinerary-timeline";
import {
  type ActivityNotWhereYouAre,
  buildDayPlan,
  type DayPlan,
  findActivitiesNotWhereYouAre,
  findActivitiesWithoutBudgetLine,
} from "@/lib/domain/build-day-plan";
import type { BuiltObligation, MissingObligationRate } from "@/lib/domain/build-obligations";
import type { BuildParallelSavingsPlanResult } from "@/lib/domain/build-parallel-savings-plan";
import type { CalculateRequiredSavingsResult } from "@/lib/domain/calculate-required-savings";
import type { ApproximatePaidConversion } from "@/lib/domain/convert-paid-to-usd";
import { checkBudgetLineDaysAddUp, type BudgetLineDaysCheckResult } from "@/lib/domain/check-budget-line-days-add-up";
import { checkBudgetLineMatchesStay, type BudgetLineStayMismatch } from "@/lib/domain/check-budget-line-matches-stay";
import {
  checkBudgetLineNightsAddUp,
  type BudgetLineNightsCheckResult,
} from "@/lib/domain/check-budget-line-nights-add-up";
import { checkEventStayCoverage, type EventStayCoverageResult } from "@/lib/domain/check-event-stay-coverage";
import { checkStayNightsMatchWindow, type StayNightsCheckResult } from "@/lib/domain/check-stay-nights-match-window";
import { checkTravelWindow, type TravelWindowIssue } from "@/lib/domain/check-travel-window";
import { findMissingFxRates, type MissingFxRate } from "@/lib/domain/find-missing-fx-rates";
import {
  findMovementsMissingBudgetLine,
  type MovementMissingBudgetLine,
} from "@/lib/domain/find-movements-missing-budget-line";
import { findOverlappingStays, type OverlappingStaysResult } from "@/lib/domain/find-overlapping-stays";
import type { ResolvedDeparture } from "@/lib/domain/resolve-departure-date";
import type { ResolvedTravelWindow } from "@/lib/domain/resolve-travel-window";
import type { RollUpBudgetByScenarioResult } from "@/lib/domain/roll-up-budget-by-scenario";
import type { Basis } from "@/lib/domain/types";

import { evaluateAccommodationOption, type AccommodationOptionEvaluation } from "./accommodation-evaluation";
import { parseBasis } from "./dashboard-query";
import { parseSavingsView, type SavingsView } from "./savings-view";
import {
  buildScenarioComparison,
  buildScenarioSavings,
  type ScenarioComparisonLine,
  type ScenarioContingency,
} from "./scenario-savings";
import { evaluateFlightOption, type FlightOptionEvaluation } from "./flight-evaluation";
import { buildItineraryGrid, type ItineraryGrid } from "./itinerary-grid";
import { sortScenarios } from "./scenario-order";
import { sortTrips } from "./trip-order";

export type { Basis };

export type DashboardData =
  | { status: "no_trip" }
  | { status: "no_scenario"; trip: Trip; trips: Trip[]; events: TripEvent[] }
  | {
      status: "ready";
      trip: Trip;
      /** Every one of the traveller's trips, sorted (sortTrips()) --
       * the trip selector's own list, so switching trips doesn't
       * depend on row order either. */
      trips: Trip[];
      scenario: Scenario;
      scenarios: Scenario[];
      event: TripEvent | null;
      basis: Basis;
      /** Which pair of savings charts to show (?savings=, savings-view.ts). */
      savingsView: SavingsView;
      asOfDate: string;
      rollup: RollUpBudgetByScenarioResult;
      /** The travel window in effect for this scenario -- its own
       * override, or the trip's default (resolveTravelWindow()). Every
       * check below that cares about "the travel window" reads this,
       * never trip.departureDate/returnDate directly. */
      travelWindow: ResolvedTravelWindow;
      /** The date every savings deadline is measured against: travelWindow's
       * own departure date, else the event's first official day
       * (resolveDepartureDate()). null when neither exists. */
      departure: ResolvedDeparture | null;
      /** The traveller's last income date on or before departure -- the
       * saving deadline for everything owed then (TRAVELLER_INCOME_CADENCE).
       * null when departure is. */
      departureSaveBy: string | null;
      /** The trip's travel window checked against this scenario's
       * event period -- empty when it fits, or when there's nothing to
       * compare yet. */
      travelWindowIssues: TravelWindowIssue[];
      /** null when noDepartureDate. */
      savings: CalculateRequiredSavingsResult | null;
      /** No departure date and no event dates -- there's no deadline
       * to save toward, so no savings requirement can be computed. Pages
       * must say so in words, never show it as $0. */
      noDepartureDate: boolean;
      provisional: boolean;
      obligations: BuiltObligation[];
      /** Savings minus what was paid out of them, never negative --
       * computed even when noDepartureDate, since it doesn't depend on a
       * date. */
      availableUsd: number;
      /** Paid from savings beyond the savings recorded: said on the card
       * rather than shown as a negative balance. */
      paidFromSavingsBeyondRecordedUsd: number;
      /** Every deadline with the payments it's made of, and how each one
       * got there (moved, undated, ...) -- built from the same obligations
       * as savings and the parallel plan. null when noDepartureDate. */
      pots: DeadlinePot[] | null;
      /** null when noDepartureDate -- there are no obligations to plan against. */
      parallelPlan: BuildParallelSavingsPlanResult | null;
      /** Phase 7a: one line per scenario of this trip (the viewed one
       * included), each built by buildScenarioSavings() exactly as the
       * savings figures above are for the viewed one, at the same basis. */
      scenarioComparison: ScenarioComparisonLine[];
      /** Scenario-scoped: this scenario's own payments plus the trip's shared ones. */
      payments: Payment[];
      /** Trip-wide, every scenario -- for the "does any other payment
       * still reference this budget line" check before deleting one
       * (see payment-actions.ts). */
      tripPayments: Payment[];
      /** Scenario-scoped, same rule as payments -- the "add a payment"
       * form's existing-budget-line picker. */
      budgetLines: BudgetLine[];
      /** The computed contingency reserve -- not in budgetLines (nothing
       * may pick, edit or delete it), but in rollup and every savings
       * figure (buildScenarioSavings()). */
      contingency: ScenarioContingency;
      /** Trip-scoped (open items aren't scenario-specific). */
      openItems: OpenItem[];
      /** Trip-scoped (money set aside isn't scenario-specific either). */
      savingsEntries: SavingsEntry[];
      /** Payments buildObligations() couldn't convert to USD (no
       * matching fx_rate) -- excluded from every savings figure above,
       * same as rollup.missingRates is for budget lines. When
       * noDepartureDate, only already-paid amounts can be missing one. */
      missingPaymentRates: MissingObligationRate[];
      /** Money paid from savings, counted in availableUsd at a planning rate
       * because no observed rate is on record (convertPaidToUsd()). */
      approximatePaid: ApproximatePaidConversion[];
      /** Global -- sources have no trip_id of their own (see
       * supabase/migrations/20261012130400_sources.sql). */
      sources: Source[];
      /** Global, same reasoning as sources. */
      fxRates: FxRate[];
      /** Trip-wide (every scenario's budget lines, plus every scenario's
       * payments) -- the Budget Lines page's FX section renders this
       * directly, see findMissingFxRates(). */
      missingFxRates: MissingFxRate[];
      /** Scenario-scoped -- unlike budget lines, a stay or movement
       * belongs to exactly one scenario (stays_movements.sql's
       * scenario_id is not null, with no shared/null option). */
      stays: Stay[];
      movements: Movement[];
      /** Scenario-scoped, same rule as stays and movements. */
      activities: Activity[];
      /** Owner-scoped, not trip-scoped (see 20261029090000_locations.sql)
       * -- the same place is reusable across every trip. */
      locations: Location[];
      /** What points at each of this trip's budget lines without being
       * part of it (stays, movements, open items), by line id -- the
       * delete form names them before they're unlinked. Trip-wide, every
       * scenario: a shared line can be pointed at from any of them. */
      budgetLineLinks: Record<string, BudgetLineLinks>;
      /** The night-by-night strip the Scenario Overview page renders --
       * generated from this scenario's movements, never typed in.
       * Parameterized by Movement (not the default TimelineMovement) so
       * each day's own movements keep their mode, times and reference
       * ids for display. */
      itineraryTimeline: ItineraryDay<Movement>[];
      /** The day-by-day strip beside it: this scenario's activities over
       * the resolved travel window, plus the "not placed yet" and
       * "outside the travel window" groups (buildDayPlan()). */
      dayPlan: DayPlan<Activity>;
      /** dayPlan laid out for the itinerary grid and the phone day view
       * (buildItineraryGrid()): rows of seven days, the stays' nights
       * band, and the "Pay before you go" tags. */
      itineraryGrid: ItineraryGrid;
      /** The activity warnings -- they tell, never stop. Warning 2
       * (outside the window) is dayPlan.outsideWindow itself. */
      activitiesNotWhereYouAre: ActivityNotWhereYouAre<Activity>[];
      activitiesWithoutBudgetLine: Activity[];
      /** Phase 6.4's five itinerary checks -- warnings, not blocks. */
      stayNightsCheck: StayNightsCheckResult;
      eventStayCoverage: EventStayCoverageResult;
      pathContinuityIssues: PathContinuityIssue[];
      unaccountedNights: UnaccountedNight[];
      movementsMissingBudgetLine: MovementMissingBudgetLine[];
      /** Phase 6.4b's three quantity checks -- warnings too, same as
       * the five above. All three, and stayNightsCheck, go through
       * countNightsInBeds()/countDaysOnGround() rather than each
       * counting nights or days its own way. */
      budgetLineMatchesStay: BudgetLineStayMismatch[];
      budgetLineNightsAddUp: BudgetLineNightsCheckResult;
      budgetLineDaysAddUp: BudgetLineDaysCheckResult;
      /** Phase 6.11: two stays covering the same night at different
       * locations -- impossible, not uncertain, so it's reported at
       * error tier on Scenario Overview, not folded into the five
       * warnings above. */
      overlappingStays: OverlappingStaysResult[];
      /** Scenario-scoped, same rule as stays/movements. */
      flightOptions: FlightOption[];
      /** Every segment belonging to one of flightOptions above. */
      flightSegments: FlightSegment[];
      /** Phase 6.5: the three hard-constraint checks and two costs for
       * every flight option in this scenario, run once here so the
       * Flight options section and its comparison table read off the
       * same results. */
      flightOptionEvaluations: FlightOptionEvaluation[];
      /** Scenario-scoped via its stay (accommodation_options.stay_id),
       * same rule as stays/movements. */
      accommodationOptions: AccommodationOption[];
      /** Phase 6.6: the four checks and the Effective Cost for every
       * accommodation option in this scenario, run once here so each
       * stay's own card reads off the same results. */
      accommodationOptionEvaluations: AccommodationOptionEvaluation[];
    };

// The one place every dashboard page (Overview, Payments, Deadlines)
// gets its data from. Resolves the selected trip/scenario/basis, then
// runs the domain functions once so the three screens stay consistent
// with each other.
export async function loadDashboardData(params: {
  tripId?: string;
  scenarioId?: string;
  basis?: string;
  savingsView?: string;
}): Promise<DashboardData> {
  const [
    trips,
    scenarios,
    events,
    budgetLines,
    payments,
    savingsEntries,
    rates,
    openItems,
    sources,
    stays,
    movements,
    activities,
    locations,
    flightOptions,
    flightSegments,
    accommodationOptions,
  ] = await Promise.all([
    dataSource.getTrips(),
    dataSource.getScenarios(),
    dataSource.getEvents(),
    dataSource.getBudgetLines(),
    dataSource.getPayments(),
    dataSource.getSavingsEntries(),
    dataSource.getFxRates(),
    dataSource.getOpenItems(),
    dataSource.getSources(),
    dataSource.getStays(),
    dataSource.getMovements(),
    dataSource.getActivities(),
    dataSource.getLocations(),
    dataSource.getFlightOptions(),
    dataSource.getFlightSegments(),
    dataSource.getAccommodationOptions(),
  ]);

  const sortedTrips = sortTrips(trips);
  const trip = sortedTrips.find((t) => t.id === params.tripId) ?? sortedTrips[0];
  if (!trip) return { status: "no_trip" };

  // Sorted here, once -- same reasoning and comparator as
  // scenarios/page.tsx's own tripEvents, so which event a fresh
  // CreateScenarioForm defaults to doesn't depend on row order either.
  const tripEvents = [...events.filter((e) => e.tripId === trip.id)].sort(
    (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
  );

  const tripScenarios = sortScenarios(scenarios.filter((s) => s.tripId === trip.id));
  const scenario = tripScenarios.find((s) => s.id === params.scenarioId) ?? tripScenarios[0];
  if (!scenario) return { status: "no_scenario", trip, trips: sortedTrips, events: tripEvents };

  const basis = parseBasis(params.basis);
  const savingsView = parseSavingsView(params.savingsView);
  const asOfDate = new Date().toISOString().slice(0, 10);

  const {
    event,
    travelWindow,
    departure,
    tripBudgetLines,
    scenarioBudgetLines,
    contingency,
    rollup,
    tripPayments,
    scenarioPayments,
    tripSavingsEntries,
    obligationsResult,
    savings,
    pots,
    parallelPlan,
  } = buildScenarioSavings({ trip, scenario, events, budgetLines, payments, savingsEntries, rates, basis, asOfDate });

  const scenarioComparison = buildScenarioComparison({
    trip,
    scenarios: tripScenarios,
    viewedScenarioId: scenario.id,
    events,
    budgetLines,
    payments,
    savingsEntries,
    rates,
    movements,
    basis,
    asOfDate,
  });

  const missingFxRates = findMissingFxRates({
    currencies: [...tripBudgetLines.map((line) => line.currency), ...tripPayments.map((payment) => payment.currency)],
    rates,
    asOfDate,
  });

  const travelWindowIssues = checkTravelWindow({
    departureDate: travelWindow.departureDate,
    returnDate: travelWindow.returnDate,
    eventStartDate: event?.startDate ?? null,
    eventEndDate: event?.endDate ?? null,
  });

  const scenarioStays = stays.filter((stay) => stay.scenarioId === scenario.id);
  const scenarioActivities = activities.filter((activity) => activity.scenarioId === scenario.id);
  const tripScenarioIds = new Set(tripScenarios.map((s) => s.id));
  const lineLinks = budgetLineLinks({
    stays: stays.filter((stay) => tripScenarioIds.has(stay.scenarioId)),
    movements: movements.filter((movement) => tripScenarioIds.has(movement.scenarioId)),
    activities: activities.filter((activity) => tripScenarioIds.has(activity.scenarioId)),
    openItems: openItems.filter((item) => item.tripId === trip.id),
    locations,
  });
  // Sorted here, once, rather than relying on the database's row order
  // (unspecified without an explicit "order by") -- every check and the
  // night-by-night strip below reads this same, now-deterministic list.
  const scenarioMovements = movements
    .filter((movement) => movement.scenarioId === scenario.id)
    .sort((a, b) => a.sequence - b.sequence);

  const itineraryTimeline = buildItineraryTimeline(scenarioMovements);
  const dayPlan = buildDayPlan({
    activities: scenarioActivities,
    departureDate: travelWindow.departureDate,
    returnDate: travelWindow.returnDate,
  });
  const activitiesNotWhereYouAre = findActivitiesNotWhereYouAre({
    activities: scenarioActivities,
    stays: scenarioStays,
    movements: scenarioMovements,
  });
  const activitiesWithoutBudgetLine = findActivitiesWithoutBudgetLine(scenarioActivities);
  // Mirrors travelWindow's own dates exactly, never departure's own
  // resolveDepartureDate() fallback -- see this check's own comment for
  // why a consistency check can't guess what the savings plan is allowed
  // to.
  const stayNightsCheck = checkStayNightsMatchWindow({
    stays: scenarioStays,
    movements: scenarioMovements,
    departureDate: travelWindow.departureDate,
    returnDate: travelWindow.returnDate,
  });
  const eventStayCoverage = checkEventStayCoverage({
    stays: scenarioStays,
    eventStartDate: event?.startDate ?? null,
    eventEndDate: event?.endDate ?? null,
  });
  const pathContinuityIssues = checkPathContinuity(scenarioMovements);
  const unaccountedNights = checkNightsAccountedFor(scenarioMovements, scenarioStays);
  const locationName = (locationId: string) => locations.find((l) => l.id === locationId)?.name ?? locationId;
  const movementsMissingBudgetLine = findMovementsMissingBudgetLine(
    scenarioMovements.map((movement) => ({
      id: movement.id,
      fromLocation: locationName(movement.fromLocationId),
      toLocation: locationName(movement.toLocationId),
      budgetLineId: movement.budgetLineId,
    })),
  );
  const budgetLineMatchesStay = checkBudgetLineMatchesStay(scenarioStays, scenarioBudgetLines);
  const budgetLineNightsAddUp = checkBudgetLineNightsAddUp({
    budgetLines: scenarioBudgetLines,
    movements: scenarioMovements,
    departureDate: travelWindow.departureDate,
    returnDate: travelWindow.returnDate,
  });
  const budgetLineDaysAddUp = checkBudgetLineDaysAddUp(scenarioBudgetLines, scenarioMovements);
  const overlappingStays = findOverlappingStays(
    scenarioStays.map((stay) => ({
      id: stay.id,
      locationId: stay.locationId,
      startDate: stay.startDate,
      nights: stay.nights,
    })),
  );

  const scenarioFlightOptions = flightOptions.filter((option) => option.scenarioId === scenario.id);
  const scenarioFlightSegments = flightSegments.filter((segment) =>
    scenarioFlightOptions.some((option) => option.id === segment.flightOptionId),
  );
  const flightOptionEvaluations = scenarioFlightOptions.map((option) =>
    evaluateFlightOption({
      option,
      segments: scenarioFlightSegments.filter((segment) => segment.flightOptionId === option.id),
      event,
      movements: scenarioMovements,
      stays: scenarioStays,
      locations,
      budgetLines: scenarioBudgetLines,
      rates,
      basis,
      asOfDate,
    }),
  );

  const scenarioAccommodationOptions = accommodationOptions.filter((option) =>
    scenarioStays.some((stay) => stay.id === option.stayId),
  );
  const accommodationOptionEvaluations = scenarioAccommodationOptions.map((option) =>
    evaluateAccommodationOption({
      option,
      // Non-null: every accommodation_options.stay_id is a foreign key
      // into this scenario's own stays, so the filter above guarantees
      // a match.
      stay: scenarioStays.find((stay) => stay.id === option.stayId)!,
      source: sources.find((candidate) => candidate.id === option.sourceId) ?? null,
      asOfDate,
    }),
  );

  const itineraryGrid = buildItineraryGrid({
    dayPlan,
    stays: scenarioStays,
    locations,
    accommodationOptions: scenarioAccommodationOptions,
    budgetLines: scenarioBudgetLines,
    payments: tripPayments,
  });

  const tripOpenItems = openItems.filter((item) => item.tripId === trip.id);

  if (obligationsResult.status === "no_departure_date") {
    return {
      status: "ready",
      trip,
      trips: sortedTrips,
      scenario,
      scenarios: tripScenarios,
      event,
      basis,
      savingsView,
      asOfDate,
      rollup,
      travelWindow,
      departure,
      departureSaveBy: null,
      travelWindowIssues,
      savings: null,
      noDepartureDate: true,
      provisional: false,
      obligations: [],
      availableUsd: obligationsResult.availableUsd,
      paidFromSavingsBeyondRecordedUsd: obligationsResult.paidFromSavingsBeyondRecordedUsd,
      pots: null,
      parallelPlan: null,
      scenarioComparison,
      payments: scenarioPayments,
      tripPayments,
      budgetLines: scenarioBudgetLines,
      contingency,
      openItems: tripOpenItems,
      savingsEntries: tripSavingsEntries,
      missingPaymentRates: obligationsResult.missingRates,
      approximatePaid: obligationsResult.approximatePaid,
      sources,
      fxRates: rates,
      missingFxRates,
      stays: scenarioStays,
      movements: scenarioMovements,
      activities: scenarioActivities,
      locations,
      budgetLineLinks: lineLinks,
      itineraryTimeline,
      dayPlan,
      itineraryGrid,
      activitiesNotWhereYouAre,
      activitiesWithoutBudgetLine,
      stayNightsCheck,
      eventStayCoverage,
      pathContinuityIssues,
      unaccountedNights,
      movementsMissingBudgetLine,
      budgetLineMatchesStay,
      budgetLineNightsAddUp,
      budgetLineDaysAddUp,
      overlappingStays,
      flightOptions: scenarioFlightOptions,
      flightSegments: scenarioFlightSegments,
      flightOptionEvaluations,
      accommodationOptions: scenarioAccommodationOptions,
      accommodationOptionEvaluations,
    };
  }

  return {
    status: "ready",
    trip,
    trips: sortedTrips,
    scenario,
    scenarios: tripScenarios,
    event,
    basis,
    savingsView,
    asOfDate,
    rollup,
    travelWindow,
    departure,
    departureSaveBy: obligationsResult.departureSaveBy,
    travelWindowIssues,
    savings,
    noDepartureDate: false,
    provisional: obligationsResult.provisional,
    obligations: obligationsResult.obligations,
    availableUsd: obligationsResult.availableUsd,
    paidFromSavingsBeyondRecordedUsd: obligationsResult.paidFromSavingsBeyondRecordedUsd,
    pots,
    parallelPlan,
    scenarioComparison,
    payments: scenarioPayments,
    tripPayments,
    budgetLines: scenarioBudgetLines,
    contingency,
    openItems: tripOpenItems,
    savingsEntries: tripSavingsEntries,
    missingPaymentRates: obligationsResult.missingRates,
    approximatePaid: obligationsResult.approximatePaid,
    sources,
    fxRates: rates,
    missingFxRates,
    stays: scenarioStays,
    movements: scenarioMovements,
    activities: scenarioActivities,
    locations,
    budgetLineLinks: lineLinks,
    itineraryTimeline,
    dayPlan,
    itineraryGrid,
    activitiesNotWhereYouAre,
    activitiesWithoutBudgetLine,
    stayNightsCheck,
    eventStayCoverage,
    pathContinuityIssues,
    unaccountedNights,
    movementsMissingBudgetLine,
    budgetLineMatchesStay,
    budgetLineNightsAddUp,
    budgetLineDaysAddUp,
    overlappingStays,
    flightOptions: scenarioFlightOptions,
    flightSegments: scenarioFlightSegments,
    flightOptionEvaluations,
    accommodationOptions: scenarioAccommodationOptions,
    accommodationOptionEvaluations,
  };
}
