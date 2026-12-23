import type { Metadata } from "next";
import { Suspense } from "react";

import { getCurrentUser } from "@/lib/auth";

import { AddBudgetLineForm, BudgetLineList } from "../budget-line-write-ui";
import { ContingencyReserveRow } from "../contingency-reserve-row";
import { Card, EmptyState } from "../dashboard-ui";
import { DashboardControls, TripSwitcher } from "../dashboard-controls";
import { loadDashboardData } from "../dashboard-data";
import { FxRatesSection } from "../fx-rate-write-ui";
import { PageWidth } from "../page-width";

export const metadata: Metadata = { title: "Budget lines" };

export default function BudgetLinesPage({ searchParams }: PageProps<"/budget-lines">) {
  return (
    <PageWidth width="narrow">
      <h1 className="text-2xl font-semibold tracking-tight">Budget lines</h1>
      <Suspense fallback={<div className="h-24 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-900" />}>
        <BudgetLinesScreen searchParams={searchParams} />
      </Suspense>
    </PageWidth>
  );
}

async function BudgetLinesScreen({
  searchParams,
}: {
  searchParams: PageProps<"/budget-lines">["searchParams"];
}) {
  await getCurrentUser();
  const { trip: tripId, scenario: scenarioId, basis, savings: savingsParam } = await searchParams;
  const data = await loadDashboardData({
    tripId: typeof tripId === "string" ? tripId : undefined,
    scenarioId: typeof scenarioId === "string" ? scenarioId : undefined,
    basis: typeof basis === "string" ? basis : undefined,
    savingsView: typeof savingsParam === "string" ? savingsParam : undefined,
  });

  if (data.status === "no_trip") return <EmptyState>No trip yet.</EmptyState>;
  if (data.status === "no_scenario")
    return (
      <div className="space-y-4">
        <TripSwitcher basePath="/budget-lines" trips={data.trips} activeTripId={data.trip.id} />
        <EmptyState>No scenario yet for this trip.</EmptyState>
      </div>
    );

  const { trip, scenario, budgetLines, contingency, tripPayments, budgetLineLinks, sources, fxRates, missingFxRates } = data;

  return (
    <div className="space-y-6">
      <DashboardControls
        basePath="/budget-lines"
        trips={data.trips}
        activeTripId={data.trip.id}
        scenarios={data.scenarios}
        activeScenarioId={data.scenario.id}
        basis={data.basis}
        savingsView={data.savingsView}
      />

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Budget lines</h2>
        <Card>
          <AddBudgetLineForm tripId={trip.id} scenarioId={scenario.id} sources={sources} />
        </Card>
        <BudgetLineList budgetLines={budgetLines} payments={tripPayments} lineLinks={budgetLineLinks} sources={sources} />
        <ContingencyReserveRow contingency={contingency} />
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">FX rates</h2>
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          Trip-wide, not scoped to a scenario -- these are what converts every non-USD amount above into USD.
        </p>
        <FxRatesSection fxRates={fxRates} missingFxRates={missingFxRates} sources={sources} />
      </section>
    </div>
  );
}
