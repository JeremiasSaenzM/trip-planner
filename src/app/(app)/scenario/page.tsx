import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";

import { getCurrentUser } from "@/lib/auth";
import type { Activity, BudgetLine, TripEvent, Location, Movement } from "@/lib/data/types";
import type { InfoState } from "@/lib/domain/types";

import type { DayPlan } from "@/lib/domain/build-day-plan";
import { countDaysOnGround, type ItineraryDay } from "@/lib/domain/build-itinerary-timeline";
import { buildUnconfirmedDateFacts, type UnconfirmedDateFact } from "@/lib/domain/build-unconfirmed-date-facts";
import { describeObservationMismatch } from "@/lib/domain/check-observation-covers-stay";
import { observationAgeDays, SOURCE_STALENESS_DAYS } from "@/lib/domain/observation-age";
import type { ResolvedTravelWindow } from "@/lib/domain/resolve-travel-window";

import { CATEGORY_LABELS } from "../category-labels";
import { CONFIDENCE_LABELS, CONFIDENCE_NOT_ASSESSED } from "../confidence-labels";
import { BASIS_LABELS, DashboardControls, TripSwitcher } from "../dashboard-controls";
import { loadDashboardData, type DashboardData } from "../dashboard-data";
import { dashboardHref } from "../dashboard-query";
import {
  ApproximateMark,
  ApproximateNote,
  Card,
  CardLabel,
  Caveat,
  EmptyState,
  noDepartureReason,
  RangeFigure,
  UnconfirmedMarker,
} from "../dashboard-ui";
import { DeadlinePotList } from "../deadline-pots-ui";
import { AddFlightOptionForm, FlightOptionComparisonTable, FlightOptionList } from "../flight-write-ui";
import { formatDate, formatDateRange, formatObservationAge, formatUsd } from "../format";
import { INFO_STATE_LABELS } from "../info-state-labels";
import { ActivityList, AddActivityForm } from "../activity-write-ui";
import { AddMovementForm, AddStayForm, LocationList, MovementList, StayList } from "../itinerary-write-ui";
import { MOVEMENT_MODE_LABELS, PART_OF_DAY_LABELS } from "../itinerary-labels";
import { ItineraryPhoneDay } from "../itinerary-phone-day";
import { ItineraryHeader, ItineraryWeekGrid } from "../itinerary-week-grid";
import { departureAnchorText } from "../pot-item-text";
import { ParallelSavingsComparisonChart } from "../savings-plan-charts";
import { ScenarioComparisonChart } from "../scenario-comparison-chart";
import type { SavingsView } from "../savings-view";
import { SavingsViewToggle } from "../savings-view-toggle";
import { summarizeBudgetEvidence } from "../scenario-evidence";
import { SOURCE_TIER_LABELS } from "../source-labels";
import { PageWidth } from "../page-width";

export const metadata: Metadata = { title: "Scenario overview" };

// One page that answers "what am I looking at?" for the selected
// scenario. Built only from data the app already stores, through the
// same loadDashboardData() every other page uses -- and wherever
// something isn't stored, it says so rather than filling the gap. That
// absence is information too.
export default function ScenarioOverviewPage({ searchParams }: PageProps<"/scenario">) {
  return (
    <PageWidth width="narrow">
      <h1 className="text-2xl font-semibold tracking-tight">Scenario overview</h1>
      <Suspense fallback={<div className="h-24 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-900" />}>
        <ScenarioOverview searchParams={searchParams} />
      </Suspense>
    </PageWidth>
  );
}

async function ScenarioOverview({ searchParams }: { searchParams: PageProps<"/scenario">["searchParams"] }) {
  await getCurrentUser();
  const { trip: tripId, scenario: scenarioId, basis, savings: savingsParam } = await searchParams;
  const data = await loadDashboardData({
    tripId: typeof tripId === "string" ? tripId : undefined,
    scenarioId: typeof scenarioId === "string" ? scenarioId : undefined,
    basis: typeof basis === "string" ? basis : undefined,
    savingsView: typeof savingsParam === "string" ? savingsParam : undefined,
  });

  if (data.status === "no_trip") return <EmptyState>No trip yet. Start one from Overview.</EmptyState>;
  if (data.status === "no_scenario")
    return (
      <div className="space-y-4">
        <TripSwitcher basePath="/scenario" trips={data.trips} activeTripId={data.trip.id} />
        <EmptyState>No scenario yet for this trip.</EmptyState>
      </div>
    );

  const { scenario, event, rollup, savings, departure, travelWindow, pots, budgetLines, sources, locations } =
    data;
  const binding = savings?.bindingRequirement[data.basis] ?? null;
  const comparisonCharts: Record<SavingsView, ReactNode> = {
    "by-deadline": <ParallelSavingsComparisonChart lines={data.scenarioComparison} asOfDate={data.asOfDate} />,
    "running-total": <ScenarioComparisonChart lines={data.scenarioComparison} basis={data.basis} />,
  };
  const evidence = summarizeBudgetEvidence(budgetLines, sources);
  const unconfirmedDateFacts = buildUnconfirmedDateFacts({
    event: event ? { name: event.name, startDate: event.startDate, datesState: event.datesState } : null,
    departure: departure ? { source: departure.source, confirmed: departure.confirmed } : null,
  });

  return (
    <div className="space-y-6">
      <DashboardControls
        basePath="/scenario"
        trips={data.trips}
        activeTripId={data.trip.id}
        scenarios={data.scenarios}
        activeScenarioId={scenario.id}
        basis={data.basis}
        savingsView={data.savingsView}
      />

      <UnconfirmedDatesBanner facts={unconfirmedDateFacts} />

      <section aria-labelledby="what-this-is" className="space-y-2">
        <h2 id="what-this-is" className="text-lg font-semibold">
          What this is
        </h2>
        <Card>
          <p data-testid="scenario-name" className="text-lg font-semibold">
            {scenario.name}
          </p>
          <dl className="mt-3 space-y-3 text-sm">
            <Fact label="Event">
              {event ? event.name : <Missing>No event linked to this scenario</Missing>}
            </Fact>
            {event && (
              <>
                <Fact label="Host">
                  <HostText event={event} />
                </Fact>
                <Fact label="Event dates">
                  {event.startDate && event.endDate ? (
                    <>
                      {formatDate(event.startDate)} – {formatDate(event.endDate)}{" "}
                      <InfoStateBadge state={event.datesState} />
                    </>
                  ) : (
                    <Missing>Not announced yet</Missing>
                  )}
                </Fact>
              </>
            )}
            <Fact label="Travel window">
              <TravelWindowText window={travelWindow} />
            </Fact>
            <Fact label="Notes">
              {scenario.notes ? (
                <span className="whitespace-pre-line">{scenario.notes}</span>
              ) : (
                <Missing>No notes recorded for this scenario -- the routing isn&apos;t described anywhere yet</Missing>
              )}
            </Fact>
          </dl>
        </Card>
      </section>

      <section aria-labelledby="itinerary" className="space-y-2">
        <h2 id="itinerary" className="text-lg font-semibold">
          Itinerary
        </h2>
        <Card>
          <ItineraryChecks data={data} />
          <div className="mt-4">
            <CardLabel>Night by night</CardLabel>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{daysAwayText(data.movements)}</p>
            <ItineraryStrip days={data.itineraryTimeline} locations={locations} />
          </div>
        </Card>

        <ItinerarySection data={data} />

        <Card>
          <CardLabel>Locations</CardLabel>
          <div className="mt-2">
            <LocationList locations={locations} />
          </div>
        </Card>

        <Card>
          <CardLabel>Stays</CardLabel>
          <div className="mt-2">
            <StayList
              stays={data.stays}
              budgetLines={data.budgetLines}
              flightOptions={data.flightOptions}
              sources={data.sources}
              locations={locations}
              accommodationOptionEvaluations={data.accommodationOptionEvaluations}
            />
          </div>
          <div className="mt-4 border-t border-zinc-200 pt-4 dark:border-zinc-800">
            <AddStayForm
              scenarioId={scenario.id}
              budgetLines={data.budgetLines}
              flightOptions={data.flightOptions}
              sources={data.sources}
              locations={locations}
            />
          </div>
        </Card>

        <Card>
          <CardLabel>Movements</CardLabel>
          <div className="mt-2">
            <MovementList
              movements={data.movements}
              budgetLines={data.budgetLines}
              flightOptions={data.flightOptions}
              sources={data.sources}
              locations={locations}
            />
          </div>
          <div className="mt-4 border-t border-zinc-200 pt-4 dark:border-zinc-800">
            <AddMovementForm
              scenarioId={scenario.id}
              budgetLines={data.budgetLines}
              flightOptions={data.flightOptions}
              sources={data.sources}
              locations={locations}
            />
          </div>
        </Card>

        <Card>
          <CardLabel>Activities</CardLabel>
          <div className="mt-2">
            <ActivityList
              activities={data.activities}
              budgetLines={data.budgetLines}
              sources={data.sources}
              locations={locations}
            />
          </div>
          <div className="mt-4 border-t border-zinc-200 pt-4 dark:border-zinc-800">
            <AddActivityForm
              scenarioId={scenario.id}
              budgetLines={data.budgetLines}
              sources={data.sources}
              locations={locations}
            />
          </div>
        </Card>
      </section>

      <section aria-labelledby="flight-options" className="space-y-2">
        <h2 id="flight-options" className="text-lg font-semibold">
          Flight options
        </h2>
        <Card>
          <FlightOptionList
            evaluations={data.flightOptionEvaluations}
            sources={data.sources}
            asOfDate={data.asOfDate}
          />
          <div className="mt-4 border-t border-zinc-200 pt-4 dark:border-zinc-800">
            <AddFlightOptionForm scenarioId={scenario.id} sources={data.sources} />
          </div>
        </Card>

        {data.flightOptionEvaluations.length >= 2 && (
          <Card>
            <CardLabel>Compare options</CardLabel>
            <div className="mt-2">
              <FlightOptionComparisonTable evaluations={data.flightOptionEvaluations} />
            </div>
          </Card>
        )}
      </section>

      <section aria-labelledby="the-money" className="space-y-2">
        <h2 id="the-money" className="text-lg font-semibold">
          The money
        </h2>
        <Card>
          <div className="flex items-start gap-4">
            <RangeFigure label="Minimum" value={rollup.totals.min} emphasize={data.basis === "minimum"} />
            <RangeFigure label="Target" value={rollup.totals.target} emphasize={data.basis === "target"} />
            <RangeFigure
              label="Conservative"
              value={rollup.totals.conservative}
              emphasize={data.basis === "conservative"}
            />
          </div>
          {rollup.missingRates.length > 0 && (
            <Caveat>
              {rollup.missingRates.length} budget line{rollup.missingRates.length === 1 ? "" : "s"} missing an FX
              rate, excluded from these totals.
            </Caveat>
          )}
          {/* Directly under the range it explains, the way the
              missing-rate caveat above is. */}
          <ApproximateNote conversions={rollup.approximatePaid} />
          <div className="mt-4">
            <CardLabel>Required each payday</CardLabel>
            {binding === null ? (
              <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
                {noDepartureReason(event)}, so there&apos;s no savings requirement to compute.
              </p>
            ) : (
              <p data-testid="scenario-required-saving" className="text-2xl font-semibold tracking-tight">
                {formatUsd(binding)}
                <ApproximateMark conversions={data.approximatePaid} />
                {data.provisional && <UnconfirmedMarker />}
                <span className="ml-1 text-sm font-normal text-zinc-500 dark:text-zinc-400">/month</span>
              </p>
            )}
            {binding !== null && <ApproximateNote conversions={data.approximatePaid} />}
            <p data-testid="selected-basis" className="text-xs text-zinc-500 dark:text-zinc-400">
              Showing the {BASIS_LABELS[data.basis]} basis.
            </p>
          </div>
        </Card>
      </section>

      <section aria-labelledby="when-money-is-needed" className="space-y-2">
        <h2 id="when-money-is-needed" className="text-lg font-semibold">
          When money is needed
        </h2>
        <Card>
          {pots && departure ? (
            <>
              <p className="mb-3 text-sm text-zinc-600 dark:text-zinc-400">{departureAnchorText(departure, data.departureSaveBy)}</p>
              <DeadlinePotList pots={pots} departure={departure} basis={data.basis} showUnconfirmedMarkers />
            </>
          ) : (
            <Missing>
              {noDepartureReason(event)}, so there are no deadlines to save toward.{" "}
              <Link
                href={dashboardHref("/scenarios", {
                  trip: data.trip.id,
                  scenario: scenario.id,
                  basis: data.basis,
                  savings: data.savingsView,
                })}
                className="underline"
              >
                Set the trip&apos;s travel window
              </Link>
            </Missing>
          )}
        </Card>
      </section>

      {data.scenarioComparison.length >= 2 && (
        <section aria-labelledby="compared" className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="compared" className="text-lg font-semibold">
              Compared with the trip&apos;s other scenarios
            </h2>
            <SavingsViewToggle
              basePath="/scenario"
              trip={data.trip.id}
              scenario={scenario.id}
              basis={data.basis}
              savingsView={data.savingsView}
            />
          </div>
          {/* Only the comparison here -- this page has no savings chart of
              its own. Same Record-per-view rule as Overview's. */}
          <Card>{comparisonCharts[data.savingsView]}</Card>
        </section>
      )}

      <section aria-labelledby="built-on" className="space-y-2">
        <h2 id="built-on" className="text-lg font-semibold">
          What this is built on
        </h2>
        <Card>
          {budgetLines.length === 0 ? (
            <Missing>No budget lines in this scenario yet.</Missing>
          ) : (
            <div className="space-y-4 text-sm">
              {evidence.sourced.length === 0 ? (
                <Missing>None of this scenario&apos;s budget lines has a source.</Missing>
              ) : (
                <ul data-testid="sourced-lines" className="space-y-2">
                  {evidence.sourced.map(({ line, source }) => {
                    const ageDays = observationAgeDays(source.observedOn, data.asOfDate);
                    const isStale = ageDays > SOURCE_STALENESS_DAYS;
                    return (
                    <li key={line.id}>
                      <p className="font-medium">{lineName(line)}</p>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        {source.provider} · Tier {source.tier} ({SOURCE_TIER_LABELS[source.tier]}) · observed{" "}
                        {formatDate(source.observedOn)} ({formatObservationAge(ageDays)})
                        {isStale && (
                          <span className="ml-1 text-amber-700 dark:text-amber-400">
                            (may be out of date -- worth checking again)
                          </span>
                        )}
                        {source.url ? (
                          <>
                            {" · "}
                            <a href={source.url} target="_blank" rel="noreferrer" className="underline">
                              {source.url}
                            </a>
                          </>
                        ) : (
                          " · no link recorded"
                        )}
                      </p>
                    </li>
                    );
                  })}
                </ul>
              )}
              <div data-testid="unsourced-lines">
                <p className="font-medium">
                  {evidence.unsourced.length === 0
                    ? "Every budget line has a source."
                    : `${evidence.unsourced.length} budget line${evidence.unsourced.length === 1 ? " has" : "s have"} no source:`}
                </p>
                {evidence.unsourced.length > 0 && <LineNames lines={evidence.unsourced} />}
              </div>
            </div>
          )}
        </Card>
      </section>

      <section aria-labelledby="uncertain" className="space-y-2">
        <h2 id="uncertain" className="text-lg font-semibold">
          What&apos;s uncertain
        </h2>
        <Card>
          {budgetLines.length === 0 ? (
            <Missing>No budget lines in this scenario yet.</Missing>
          ) : (
            <div className="space-y-4 text-sm">
              <div>
                <CardLabel>By information state</CardLabel>
                <ul data-testid="lines-by-state" className="mt-1 space-y-1">
                  {evidence.byState.map((group) => (
                    <li key={group.state}>
                      <InfoStateBadge state={group.state} /> {group.lines.length}:{" "}
                      <span className="text-zinc-600 dark:text-zinc-400">
                        {group.lines.map(lineName).join(", ")}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <CardLabel>By confidence</CardLabel>
                <ul data-testid="lines-by-confidence" className="mt-1 space-y-1">
                  {evidence.byConfidence.map((group) => (
                    <li key={group.confidence ?? "not-assessed"}>
                      {group.confidence ? CONFIDENCE_LABELS[group.confidence] : CONFIDENCE_NOT_ASSESSED}:{" "}
                      {group.lines.length}
                    </li>
                  ))}
                </ul>
              </div>
              <div data-testid="low-confidence-lines">
                <p className="font-medium">
                  {evidence.lowConfidence.length === 0
                    ? "No budget line is rated Low confidence."
                    : `Low confidence (${evidence.lowConfidence.length}):`}
                </p>
                {evidence.lowConfidence.length > 0 && <LineNames lines={evidence.lowConfidence} />}
              </div>
              <div>
                <p className="font-medium">
                  {evidence.unsourced.length === 0 ? "Every line has a source." : `No source (${evidence.unsourced.length}):`}
                </p>
                {evidence.unsourced.length > 0 && <LineNames lines={evidence.unsourced} />}
              </div>
            </div>
          )}
        </Card>
      </section>
    </div>
  );
}

// The one unmissable statement phase-6.8-provisional-dates.md asks
// for, naming the specific unconfirmed fact -- not a badge, not inside
// any Card, so it reads as a running disclosure rather than a per-
// section warning. Each fact also says which figures below carry its
// own marker, so the amber "*" means the same thing whether a reader
// notices it first here or down on a figure (sighted readers; the
// marker's own aria-label makes the same connection for screen readers).
function UnconfirmedDatesBanner({ facts }: { facts: UnconfirmedDateFact[] }) {
  if (facts.length === 0) return null;
  return (
    <div data-testid="unconfirmed-dates-banner" className="space-y-2">
      {facts.map((fact, index) => (
        <Caveat key={index}>
          {fact.statement} {touchedFiguresText(fact)}
        </Caveat>
      ))}
    </div>
  );
}

function touchedFiguresText(fact: UnconfirmedDateFact): string {
  const touched: string[] = [];
  if (fact.touchesFlightOptions) touched.push("the flight option");
  if (fact.touchesPayments) touched.push("the payment due dates");
  if (fact.touchesSavingsDeadline) touched.push("the savings deadline");
  if (touched.length === 0) return "";
  const list = touched.length === 1 ? touched[0] : `${touched.slice(0, -1).join(", ")} and ${touched.at(-1)}`;
  return `Below, ${list} ${touched.length === 1 ? "is" : "are"} marked with *.`;
}

function lineName(line: BudgetLine): string {
  return `${line.description} (${line.category} ${CATEGORY_LABELS[line.category]})`;
}

function LineNames({ lines }: { lines: BudgetLine[] }) {
  return (
    <ul className="mt-1 list-disc space-y-0.5 pl-5 text-zinc-600 dark:text-zinc-400">
      {lines.map((line) => (
        <li key={line.id}>{lineName(line)}</li>
      ))}
    </ul>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium tracking-wide text-zinc-500 uppercase dark:text-zinc-400">{label}</dt>
      <dd className="mt-0.5">{children}</dd>
    </div>
  );
}

// Something the app doesn't have stored, said plainly instead of guessed.
function Missing({ children }: { children: React.ReactNode }) {
  return <span className="text-zinc-500 italic dark:text-zinc-400">{children}</span>;
}

function InfoStateBadge({ state }: { state: InfoState }) {
  const tone =
    state === "confirmed"
      ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
      : state === "conflicting"
        ? "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300"
        : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300";
  return (
    <span data-testid="info-state-badge" className={`rounded-full px-2 py-0.5 text-xs font-medium ${tone}`}>
      {INFO_STATE_LABELS[state]}
    </span>
  );
}

function HostText({ event }: { event: TripEvent }) {
  const place = [event.venue, event.city, event.country].filter(Boolean).join(", ");
  return place ? <>{place}</> : <Missing>Host not announced yet</Missing>;
}

// The five Phase 6.4 checks -- warnings, never blocks. "unknown" (the
// travel window or the event's dates aren't set yet) is
// stated plainly rather than as a Caveat: there's nothing wrong to flag,
// just nothing to compare against yet.
function ItineraryChecks({ data }: { data: Extract<DashboardData, { status: "ready" }> }) {
  const {
    stayNightsCheck,
    eventStayCoverage,
    pathContinuityIssues,
    unaccountedNights,
    movementsMissingBudgetLine,
    budgetLineMatchesStay,
    budgetLineNightsAddUp,
    budgetLineDaysAddUp,
    overlappingStays,
    accommodationOptionEvaluations,
    locations,
    dayPlan,
    activitiesNotWhereYouAre,
    activitiesWithoutBudgetLine,
    travelWindow,
  } = data;
  const locationName = (locationId: string) => locations.find((l) => l.id === locationId)?.name ?? locationId;

  // Error tier, not a warning: an unfounded figure is a defect, and two
  // stays can't both be where you are on the same night (Phase 6.11).
  const observationMismatches = accommodationOptionEvaluations.filter(
    (evaluation) =>
      evaluation.observationCoversStay.status === "night_count_differs" ||
      evaluation.observationCoversStay.status === "dates_differ",
  );

  const nothingToReport =
    stayNightsCheck.status !== "mismatch" &&
    eventStayCoverage.status !== "gap" &&
    pathContinuityIssues.length === 0 &&
    unaccountedNights.length === 0 &&
    movementsMissingBudgetLine.length === 0 &&
    budgetLineMatchesStay.length === 0 &&
    budgetLineNightsAddUp.status !== "mismatch" &&
    budgetLineDaysAddUp.status !== "mismatch" &&
    overlappingStays.length === 0 &&
    observationMismatches.length === 0 &&
    activitiesNotWhereYouAre.length === 0 &&
    dayPlan.outsideWindow.length === 0 &&
    activitiesWithoutBudgetLine.length === 0;

  return (
    <div className="space-y-2">
      {stayNightsCheck.status === "unknown" && (
        <Missing>Travel window not set -- can&apos;t check whether the stays&apos; nights add up.</Missing>
      )}
      {stayNightsCheck.status === "mismatch" && (
        <Caveat>
          Stays total {stayNightsCheck.staysNights} night{stayNightsCheck.staysNights === 1 ? "" : "s"}, but the
          travel window is {stayNightsCheck.windowNights} night
          {stayNightsCheck.windowNights === 1 ? "" : "s"}.
        </Caveat>
      )}
      {eventStayCoverage.status === "unknown" && (
        <Missing>Event dates not set -- can&apos;t check event-stay coverage.</Missing>
      )}
      {eventStayCoverage.status === "gap" && (
        <Caveat>
          No event-kind stay covers {eventStayCoverage.uncoveredNights.length} night
          {eventStayCoverage.uncoveredNights.length === 1 ? "" : "s"}:{" "}
          {eventStayCoverage.uncoveredNights.map((date) => formatDate(date)).join(", ")}.
        </Caveat>
      )}
      {pathContinuityIssues.length > 0 && (
        <Caveat>
          {pathContinuityIssues.length} movement{pathContinuityIssues.length === 1 ? "" : "s"} in this scenario don&apos;t
          connect to the one before: {" "}
          {pathContinuityIssues
            .map(
              (issue) =>
                `#${issue.sequence} starts from ${locationName(issue.actualFromLocationId)}, not ${locationName(issue.expectedFromLocationId)}`,
            )
            .join("; ")}
          .
        </Caveat>
      )}
      {unaccountedNights.length > 0 && (
        <Caveat>
          {unaccountedNights.length} night{unaccountedNights.length === 1 ? "" : "s"} with no stay recorded:{" "}
          {unaccountedNights.map((night) => `${formatDate(night.date)} (${locationName(night.requiredLocationId)})`).join(", ")}.
        </Caveat>
      )}
      {movementsMissingBudgetLine.length > 0 && (
        <Caveat>
          {movementsMissingBudgetLine.length} movement{movementsMissingBudgetLine.length === 1 ? "" : "s"} with no
          budget line yet: {movementsMissingBudgetLine.map((m) => `${m.fromLocation} → ${m.toLocation}`).join(", ")}.
        </Caveat>
      )}
      {budgetLineMatchesStay.length > 0 && (
        <Caveat>
          {budgetLineMatchesStay.length} budget line{budgetLineMatchesStay.length === 1 ? "" : "s"} priced by the
          night don&apos;t match the stay they&apos;re linked to:{" "}
          {budgetLineMatchesStay
            .map((mismatch) => `"${mismatch.description}" (${mismatch.quantity}) vs. ${mismatch.stayNights} nights`)
            .join(", ")}
          .
        </Caveat>
      )}
      {budgetLineNightsAddUp.status === "unknown" && (
        <Missing>Travel window not set -- can&apos;t check whether the night-priced budget lines add up.</Missing>
      )}
      {budgetLineNightsAddUp.status === "mismatch" && (
        <Caveat>
          Night-priced budget lines total {budgetLineNightsAddUp.linesNights} night
          {budgetLineNightsAddUp.linesNights === 1 ? "" : "s"}, but there are {budgetLineNightsAddUp.bedsNights} night
          {budgetLineNightsAddUp.bedsNights === 1 ? "" : "s"} in beds.
        </Caveat>
      )}
      {budgetLineDaysAddUp.status === "mismatch" && (
        <Caveat>
          Food (category E) budget lines priced by the day total {budgetLineDaysAddUp.linesDays} day
          {budgetLineDaysAddUp.linesDays === 1 ? "" : "s"}, but there are {budgetLineDaysAddUp.groundDays} day
          {budgetLineDaysAddUp.groundDays === 1 ? "" : "s"} on the ground.
        </Caveat>
      )}
      {overlappingStays.length > 0 && (
        <Caveat tone="danger">
          {overlappingStays.length} night{overlappingStays.length === 1 ? "" : "s"} covered by two stays at
          different locations at once -- that&apos;s impossible, not uncertain:{" "}
          {overlappingStays
            .map(
              (overlap) =>
                `${formatDate(overlap.date)} (${overlap.stays.map((stay) => locationName(stay.locationId)).join(" and ")})`,
            )
            .join(", ")}
          .
        </Caveat>
      )}
      {activitiesNotWhereYouAre.length > 0 && (
        <Caveat>
          {activityCount(activitiesNotWhereYouAre.length)} somewhere the stays and movements don&apos;t put you that
          day:{" "}
          {activitiesNotWhereYouAre
            .map(
              ({ activity, placesThatDay }) =>
                `"${activity.name}" on ${formatDate(activity.activityDate as string)} in ${locationName(activity.locationId as string)} (you're in ${placesThatDay.map(locationName).join(" and ")})`,
            )
            .join("; ")}
          .
        </Caveat>
      )}
      {dayPlan.outsideWindow.length > 0 && travelWindow.departureDate && travelWindow.returnDate && (
        <Caveat>
          {activityCount(dayPlan.outsideWindow.length)} outside the travel window ({formatDate(travelWindow.departureDate)}{" "}
          – {formatDate(travelWindow.returnDate)}):{" "}
          {dayPlan.outsideWindow
            .map((activity) => `"${activity.name}" (${formatDate(activity.activityDate as string)})`)
            .join(", ")}
          .
        </Caveat>
      )}
      {activitiesWithoutBudgetLine.length > 0 && (
        <Caveat>
          No budget line on {activityCount(activitiesWithoutBudgetLine.length)} -- fine for anything free:{" "}
          {activitiesWithoutBudgetLine.map((activity) => `"${activity.name}"`).join(", ")}.
        </Caveat>
      )}
      {observationMismatches.map((evaluation) => (
        <Caveat key={evaluation.option.id} tone="danger">
          &quot;{evaluation.option.label}&quot;: {describeObservationMismatch(evaluation.observationCoversStay)}
        </Caveat>
      ))}
      {nothingToReport &&
        stayNightsCheck.status !== "unknown" &&
        eventStayCoverage.status !== "unknown" &&
        budgetLineNightsAddUp.status !== "unknown" && (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">Every itinerary check passes.</p>
        )}
    </div>
  );
}

// Generated, never typed in -- buildItineraryTimeline() walks the
// movement chain once; this just renders what comes back, resolving
// each location id to a display name through the lookup passed in --
// buildItineraryTimeline itself never does this (see its own header
// comment: comparing by id, never by name, is the point).
function ItineraryStrip({ days, locations }: { days: ItineraryDay<Movement>[]; locations: Location[] }) {
  const locationName = (locationId: string) => locations.find((l) => l.id === locationId)?.name ?? locationId;

  if (days.length === 0) {
    return <Missing>No movements recorded yet, so there&apos;s nothing to walk night by night.</Missing>;
  }

  return (
    <ol data-testid="itinerary-strip" className="mt-2 space-y-1.5 text-sm">
      {days.map((day) => (
        <li key={day.date}>
          <span className="font-medium">{formatDate(day.date)}</span>
          {day.movements.length > 0 && (
            <span className="text-zinc-600 dark:text-zinc-400">
              {" — "}
              {day.movements.map((movement, index) => (
                <span key={movement.id}>
                  {index > 0 ? " → " : ""}
                  {locationName(movement.fromLocationId)} → {locationName(movement.toLocationId)} (
                  {MOVEMENT_MODE_LABELS[movement.mode]})
                </span>
              ))}
            </span>
          )}
          <span className="ml-1 text-zinc-500 dark:text-zinc-400">
            {day.night.type === "at" && `Night: ${locationName(day.night.locationId)}.`}
            {day.night.type === "in_transit" && "Night: overnight travel."}
            {day.night.type === "home" && "Home."}
          </span>
        </li>
      ))}
    </ol>
  );
}

function activityCount(count: number): string {
  return count === 1 ? "1 activity" : `${count} activities`;
}

// One activity's line in the groups under the itinerary (not placed
// yet, outside the window): its name, then whatever of the exact time,
// place and booking reference it has.
function DayPlanActivityText({ activity, locations }: { activity: Activity; locations: Location[] }) {
  const place = activity.locationId ? locations.find((l) => l.id === activity.locationId)?.name : null;
  const details = [
    activity.startTime ? activity.startTime.slice(0, 5) : null,
    place ?? null,
    activity.bookingReference ? `ref ${activity.bookingReference}` : null,
  ].filter((detail): detail is string => detail !== null);
  return (
    <>
      {activity.name}
      {details.length > 0 && <span className="text-zinc-500 dark:text-zinc-400"> ({details.join(", ")})</span>}
    </>
  );
}

// The itinerary: buildDayPlan()'s days as a week grid (buildItineraryGrid()),
// widened past the page's column on md and up -- seven days need the
// room -- and one day at a time below md. Undated activities and ones dated outside the window stay listed
// below it, so nothing drops out of view.
function ItinerarySection({ data }: { data: Extract<DashboardData, { status: "ready" }> }) {
  const { dayPlan, itineraryGrid, travelWindow, locations } = data;
  const title =
    travelWindow.departureDate && travelWindow.returnDate
      ? `Itinerary · ${formatDateRange(travelWindow.departureDate, travelWindow.returnDate)}`
      : "Itinerary";
  const nothing = dayPlan.days.length === 0 && dayPlan.notPlacedYet.length === 0 && dayPlan.outsideWindow.length === 0;

  return (
    <div data-testid="day-plan" className="space-y-4">
      <div className="md:relative md:left-1/2 md:w-[min(76rem,calc(100vw-3rem))] md:-translate-x-1/2">
        <div className="space-y-[22px] overflow-hidden rounded-xl border border-zinc-200 p-4 md:px-8 md:py-7 dark:border-zinc-800">
          <ItineraryHeader eyebrow={`${data.trip.name} · ${data.scenario.name}`} title={title} />
          {nothing ? (
            <Missing>No activities recorded yet.</Missing>
          ) : (
            <>
              {!dayPlan.hasWindow && (
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Travel window not set -- showing only the days that have something on them.
                </p>
              )}
              {itineraryGrid.rows.length > 0 && (
                <>
                  <div className="hidden md:block">
                    <ItineraryWeekGrid grid={itineraryGrid} />
                  </div>
                  <div className="md:hidden">
                    <ItineraryPhoneDay
                      days={itineraryGrid.rows.flatMap((row) => row.days)}
                      hasUnscheduled={itineraryGrid.hasUnscheduled}
                    />
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </div>
      <DayPlanGroups plan={dayPlan} travelWindow={travelWindow} locations={locations} />
    </div>
  );
}

// What the grid can't place: activities dated outside the travel window
// (also a warning in the checks above), and undated ones -- a group, not
// a problem.
function DayPlanGroups({
  plan,
  travelWindow,
  locations,
}: {
  plan: DayPlan<Activity>;
  travelWindow: ResolvedTravelWindow;
  locations: Location[];
}) {
  if (plan.outsideWindow.length === 0 && plan.notPlacedYet.length === 0) return null;

  return (
    <Card>
      <div className="space-y-3 text-sm">
        {plan.outsideWindow.length > 0 && travelWindow.departureDate && (
          <div data-testid="day-plan-outside-window">
            <p className="font-medium">Outside the travel window</p>
            <ul className="ml-4 space-y-0.5">
              {plan.outsideWindow.map((activity) => (
                <li key={activity.id}>
                  {formatDate(activity.activityDate as string)}
                  {activity.partOfDay ? `, ${PART_OF_DAY_LABELS[activity.partOfDay].toLowerCase()}` : ""}:{" "}
                  <DayPlanActivityText activity={activity} locations={locations} />
                </li>
              ))}
            </ul>
          </div>
        )}
        {plan.notPlacedYet.length > 0 && (
          <div data-testid="day-plan-not-placed">
            <p className="font-medium">Not placed yet</p>
            <ul className="ml-4 space-y-0.5">
              {plan.notPlacedYet.map((activity) => (
                <li key={activity.id}>
                  <DayPlanActivityText activity={activity} locations={locations} />
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Card>
  );
}

// So the food budget line (category E) can be eyeballed against it --
// deliberately counted here, not parsed out of a description (CLAUDE.md).
// countDaysOnGround() is also what checkBudgetLineDaysAddUp compares
// category E's day-quantity lines to, so this text and that check can
// never disagree about what "days on the ground" means.
function daysAwayText(movements: Movement[]): string {
  const daysAway = countDaysOnGround(movements);
  return `${daysAway} day${daysAway === 1 ? "" : "s"} on the ground.`;
}

// Reads the resolved window (resolveTravelWindow(), via loadDashboardData's
// travelWindow), never the trip directly -- so a scenario's own override
// shows here, not silently the trip's dates underneath it.
function TravelWindowText({ window }: { window: ResolvedTravelWindow }) {
  if (!window.departureDate && !window.returnDate) {
    return <Missing>Not set -- savings deadlines run to the event&apos;s first official day</Missing>;
  }
  return (
    <>
      Leave {window.departureDate ? formatDate(window.departureDate) : <Missing>not set</Missing>} · return{" "}
      {window.returnDate ? formatDate(window.returnDate) : <Missing>not set</Missing>}{" "}
      <InfoStateBadge state={window.travelDatesState} />{" "}
      <span className="text-zinc-500 dark:text-zinc-400">
        ({window.origin === "scenario" ? "this scenario's own" : "from the trip"})
      </span>
    </>
  );
}
