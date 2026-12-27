import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";

import { getCurrentUser } from "@/lib/auth";
import { TRAVELLER_INCOME_CADENCE } from "@/lib/domain/income-cadence";
import { dataSource } from "@/lib/data";

import { AddEventForm, CreateScenarioForm, CreateTripForm } from "./bootstrap-forms";
import { buildDonut } from "./budget-donut";
import { BudgetDonut } from "./budget-donut-ui";
import { SavingsScheduleChart } from "./charts";
import { DashboardControls, TripSwitcher } from "./dashboard-controls";
import { dashboardHref } from "./dashboard-query";
import { loadDashboardData } from "./dashboard-data";
import { ApproximateMark, ApproximateNote, Card, CardLabel, Caveat, noDepartureReason, RangeFigure } from "./dashboard-ui";
import { DeadlinePotList } from "./deadline-pots-ui";
import { formatUsd } from "./format";
import { buildNextDeadline, buildStillToCover, buildUntilDeparture } from "./overview-kpis";
import { OverviewKpis } from "./overview-kpis-ui";
import { departureAnchorText } from "./pot-item-text";
import { ParallelSavingsChart, ParallelSavingsComparisonChart } from "./savings-plan-charts";
import { ScenarioComparisonChart } from "./scenario-comparison-chart";
import type { SavingsView } from "./savings-view";
import { SavingsViewToggle } from "./savings-view-toggle";
import { RecordSavingsEntryForm, SavingsEntryList } from "./savings-entries-ui";
import { PageWidth } from "./page-width";

export const metadata: Metadata = { title: "Overview" };

export default function OverviewPage({ searchParams }: PageProps<"/">) {
  return (
    <PageWidth width="wide">
      <h1 className="text-2xl font-semibold tracking-tight">Overview</h1>
      <Suspense
        fallback={<div className="h-24 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-900" />}
      >
        <Overview searchParams={searchParams} />
      </Suspense>
    </PageWidth>
  );
}

async function Overview({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  await getCurrentUser();
  const { trip: tripId, scenario: scenarioId, basis, savings: savingsParam } = await searchParams;
  const [data, proposalItems] = await Promise.all([
    loadDashboardData({
      tripId: typeof tripId === "string" ? tripId : undefined,
      scenarioId: typeof scenarioId === "string" ? scenarioId : undefined,
      basis: typeof basis === "string" ? basis : undefined,
      savingsView: typeof savingsParam === "string" ? savingsParam : undefined,
    }),
    dataSource.getProposalItems(),
  ]);
  const pendingProposals = proposalItems.filter((item) => item.status === "pending").length;

  if (data.status === "no_trip") {
    return <CreateTripForm />;
  }
  if (data.status === "no_scenario") {
    return (
      <div className="space-y-4">
        <TripSwitcher basePath="/" trips={data.trips} activeTripId={data.trip.id} />
        {data.events.length === 0 ? (
          <AddEventForm tripId={data.trip.id} />
        ) : (
          <CreateScenarioForm tripId={data.trip.id} events={data.events} />
        )}
      </div>
    );
  }

  const {
    rollup,
    savings,
    provisional,
    noDepartureDate,
    availableUsd,
    obligations,
    parallelPlan,
    event,
    savingsEntries,
    departure,
    travelWindowIssues,
    pots,
  } = data;
  const binding = savings?.bindingRequirement[data.basis] ?? null;
  const comparing = data.scenarioComparison.length >= 2;

  const savingsCharts: Record<SavingsView, ReactNode> = {
    "by-deadline": (
      <>
        {parallelPlan && pots && (
          <Card>
            <CardLabel>One pot per payment</CardLabel>
            <ParallelSavingsChart plan={parallelPlan} pots={pots} availableUsd={availableUsd} asOfDate={data.asOfDate} />
          </Card>
        )}
        {/* The same chart, drawn for every scenario of the trip at once. */}
        {comparing && (
          <Card>
            <CardLabel>All scenarios compared</CardLabel>
            <ParallelSavingsComparisonChart lines={data.scenarioComparison} asOfDate={data.asOfDate} />
          </Card>
        )}
      </>
    ),
    "running-total": (
      <>
        {savings && binding !== null && (
          <Card>
            <CardLabel>Savings schedule</CardLabel>
            <SavingsScheduleChart
              schedule={savings.schedule}
              obligations={obligations}
              availableUsd={availableUsd}
              bindingRequirementUsd={binding}
              asOfDate={data.asOfDate}
              basis={data.basis}
              departureSaveBy={data.departureSaveBy}
            />
          </Card>
        )}
        {comparing && (
          <Card>
            <CardLabel>All scenarios compared</CardLabel>
            <ScenarioComparisonChart lines={data.scenarioComparison} basis={data.basis} />
          </Card>
        )}
      </>
    ),
  };

  return (
    <div className="space-y-6">
      {pendingProposals > 0 && (
        <Caveat>
          <Link
            href={dashboardHref("/import", {
              trip: data.trip.id,
              scenario: data.scenario.id,
              basis: data.basis,
              savings: data.savingsView,
            })}
            className="font-medium underline"
          >
            {pendingProposals} research proposal{pendingProposals === 1 ? "" : "s"} waiting for review
          </Link>
          {" "}-- nothing from them is in these figures until you approve it.
        </Caveat>
      )}

      <DashboardControls
        basePath="/"
        trips={data.trips}
        activeTripId={data.trip.id}
        scenarios={data.scenarios}
        activeScenarioId={data.scenario.id}
        basis={data.basis}
        savingsView={data.savingsView}
      />

      {/* One quiet line, not a Caveat box: nothing is wrong, it's a
          reminder of what this view is. 07 §7: Target is the planning
          reference, Conservative the financial-safety test. */}
      {data.basis === "minimum" && (
        <p data-testid="minimum-basis-note" className="max-w-3xl text-xs text-zinc-600 dark:text-zinc-400">
          Minimum is the floor of what&apos;s been observed, not a savings plan -- plan on Target, test against
          Conservative.
        </p>
      )}

      {provisional && departure && (
        <Caveat>
          {departure.source === "trip"
            ? "Your departure date isn't confirmed yet"
            : "The event dates for this scenario aren't confirmed yet"}
          , so every savings figure below is provisional.
        </Caveat>
      )}

      {travelWindowIssues.includes("leaves_too_late") && (
        <Caveat tone="danger">
          Your departure date is on or after the event&apos;s first day -- you need to be there before it begins.
        </Caveat>
      )}
      {travelWindowIssues.includes("returns_too_early") && (
        <Caveat tone="danger">
          Your return date is on or before the event&apos;s final day -- you can only leave once it has ended.
        </Caveat>
      )}

      {savings?.hasPastDueShortfall && (
        <Caveat tone="danger">
          A deadline has already passed unfunded: you&apos;re short{" "}
          {formatUsd(savings.shortfallNow[data.basis])} right now.
        </Caveat>
      )}

      {data.missingPaymentRates.length > 0 && (
        <Caveat>
          {data.missingPaymentRates.length} payment{data.missingPaymentRates.length === 1 ? "" : "s"} missing an
          FX rate, excluded from the figure below.
        </Caveat>
      )}

      <OverviewKpis
        stillToCover={buildStillToCover({
          rollup,
          obligations: noDepartureDate ? null : obligations,
          payments: data.payments,
          rates: data.fxRates,
          asOfDate: data.asOfDate,
          basis: data.basis,
          availableUsd,
        })}
        basis={data.basis}
        requiredUsd={binding}
        noRequirement={
          noDepartureDate ? (
            // Never $0 here: that would read as "nothing to save", when the
            // truth is "can't say yet".
            <p data-testid="no-savings-requirement" className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
              {noDepartureReason(event)}, so there&apos;s no savings requirement to compute.{" "}
              <Link
                href={dashboardHref("/scenarios", {
                  trip: data.trip.id,
                  scenario: data.scenario.id,
                  basis: data.basis,
                  savings: data.savingsView,
                })}
                className="underline"
              >
                Set the trip&apos;s travel window
              </Link>
            </p>
          ) : null
        }
        approximatePaid={data.approximatePaid}
        nextDeadline={pots ? buildNextDeadline({ pots, availableUsd, asOfDate: data.asOfDate, incomeCadence: TRAVELLER_INCOME_CADENCE }) : null}
        hasPlan={pots !== null}
        untilDeparture={buildUntilDeparture(departure, data.asOfDate)}
      />
      {!noDepartureDate && departure && (
        <p data-testid="departure-anchor" className="-mt-3 max-w-3xl text-xs text-zinc-500 dark:text-zinc-400">
          {departureAnchorText(departure, data.departureSaveBy)}
        </p>
      )}

      {/* Phase 7a: one savings view at a time, each this scenario's own
          chart and, with two or more scenarios, the same chart drawn for
          every scenario of the trip. A Record over every SavingsView, so a
          new view (Phase 7's saving-method selector) doesn't build until
          it has its charts. */}
      <section aria-label="Saving over time" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-medium tracking-wide text-zinc-500 uppercase dark:text-zinc-400">
            Saving over time
          </p>
          <SavingsViewToggle
            basePath="/"
            trip={data.trip.id}
            scenario={data.scenario.id}
            basis={data.basis}
            savingsView={data.savingsView}
          />
        </div>
        {savingsCharts[data.savingsView]}
      </section>

      {/* From lg, two cards to a row. Money set aside comes straight after
          the savings charts, beside the deadlines it's saved toward; on a
          phone it reads first of the two. */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardLabel>Money set aside</CardLabel>
          <p data-testid="available-balance" className="mt-1 text-lg font-semibold tracking-tight">
            {formatUsd(availableUsd)}
            <ApproximateMark conversions={data.approximatePaid} />
          </p>
          <ApproximateNote conversions={data.approximatePaid} />
          <p className="mb-3 text-xs text-zinc-500 dark:text-zinc-400">
            Available, after what&apos;s been paid out of it. Payments made from elsewhere don&apos;t touch it.
          </p>
          {/* Never a negative balance: more paid from savings than the
              savings on record means savings are missing from the record. */}
          {data.paidFromSavingsBeyondRecordedUsd > 0 && (
            <p
              data-testid="paid-from-savings-beyond-recorded"
              className="mb-3 rounded-md bg-amber-50 px-2 py-1 text-xs text-amber-800 dark:bg-amber-950 dark:text-amber-300"
            >
              More paid from savings than recorded: {formatUsd(data.paidFromSavingsBeyondRecordedUsd)} paid from money
              set aside isn&apos;t in the savings recorded below. Record the savings it came from.
            </p>
          )}
          <RecordSavingsEntryForm tripId={data.trip.id} />
          <div className="mt-4">
            <SavingsEntryList entries={savingsEntries} />
          </div>
        </Card>

        {pots && departure && (
          <Card>
            <CardLabel>When money is needed</CardLabel>
            <div className="mt-2">
              <DeadlinePotList pots={pots} departure={departure} basis={data.basis} />
            </div>
          </Card>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardLabel>
            Trip cost range
            <ApproximateMark conversions={rollup.approximatePaid} />
          </CardLabel>
          <div className="mt-1 flex items-start gap-4">
            <RangeFigure label="Min" value={rollup.totals.min} />
            <RangeFigure label="Target" value={rollup.totals.target} emphasize testId="trip-cost-range-target" />
            <RangeFigure label="Conservative" value={rollup.totals.conservative} />
          </div>
          {rollup.missingRates.length > 0 && (
            <Caveat>
              {rollup.missingRates.length} budget line{rollup.missingRates.length === 1 ? "" : "s"} missing an FX
              rate, excluded from these totals.
            </Caveat>
          )}
          <ApproximateNote conversions={rollup.approximatePaid} />
        </Card>

        <Card>
          <CardLabel>
            {rollup.allConfirmed ? "All budget lines confirmed" : "Budget still has estimates"}
          </CardLabel>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            {Object.entries(rollup.statesPresent)
              .filter(([, count]) => count > 0)
              .map(([state, count]) => `${count} ${state}`)
              .join(", ") || "No budget lines yet."}
          </p>
        </Card>
      </div>

      <Card>
        <CardLabel>Where the money goes</CardLabel>
        <BudgetDonut donut={buildDonut(rollup, data.basis)} basis={data.basis} />
      </Card>
    </div>
  );
}

