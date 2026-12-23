import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { getCurrentUser } from "@/lib/auth";
import { dataSource } from "@/lib/data";
import type { ProposalItem } from "@/lib/data/types";

import { TripSwitcher } from "../dashboard-controls";
import { parseBasis } from "../dashboard-query";
import { Card, Caveat, EmptyState } from "../dashboard-ui";
import { PasteProposalsForm } from "../import-ui";
import { parseSavingsView } from "../savings-view";
import { sortTrips } from "../trip-order";
import { PageWidth } from "../page-width";

export const metadata: Metadata = { title: "Import research" };

export default function ImportPage({ searchParams }: PageProps<"/import">) {
  return (
    <PageWidth width="narrow">
      <h1 className="text-2xl font-semibold tracking-tight">Import research</h1>
      <Suspense fallback={<div className="h-24 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-900" />}>
        <ImportScreen searchParams={searchParams} />
      </Suspense>
    </PageWidth>
  );
}

// Reached from Export ("Import research") and from Overview's notice
// when proposals are waiting -- deliberately not a nav tab. Both links
// carry the dashboard's selection, so ?trip= arrives here already set
// to the trip you were looking at.
async function ImportScreen({ searchParams }: { searchParams: PageProps<"/import">["searchParams"] }) {
  await getCurrentUser();
  const { trip: tripParam, basis: basisParam, savings: savingsParam } = await searchParams;
  const [trips, batches, items] = await Promise.all([
    dataSource.getTrips(),
    dataSource.getProposalBatches(),
    dataSource.getProposalItems(),
  ]);

  // The batch attaches to the trip chosen here (?trip=, carried like on
  // every dashboard page). Same fallback as the dashboard: a missing or
  // stale id means the first trip -- but the banner below names it and
  // the switcher next to it changes it, before anything is pasted.
  const sortedTrips = sortTrips(trips);
  const trip = sortedTrips.find((t) => t.id === tripParam) ?? sortedTrips[0];
  if (!trip) return <EmptyState>No trip yet. Start one from Overview.</EmptyState>;

  const newestFirst = [...batches].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        {/* Basis and savings view aren't used on this page, only passed
            through so the switcher's links keep them for the next page. */}
        <div className="flex flex-wrap items-center gap-1">
          <TripSwitcher
            basePath="/import"
            trips={sortedTrips}
            activeTripId={trip.id}
            basis={typeof basisParam === "string" ? parseBasis(basisParam) : undefined}
            savingsView={typeof savingsParam === "string" ? parseSavingsView(savingsParam) : undefined}
          />
        </div>
        {/* A pasted batch attaches to exactly this trip -- the form
            submits its id, not "whichever trip sorts first" -- so it has
            to be named before anyone pastes, not discovered after
            create_scenario has already run against the wrong trip. */}
        <Caveat>
          <span data-testid="import-trip">
            This batch will be attached to <strong>{trip.name}</strong>.
          </span>
          {trips.length > 1 && " To attach it to a different trip, pick that trip above before pasting."}
        </Caveat>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Paste the proposals block from a research session. Nothing is written to your plan until you approve
          it, item by item -- each one goes through the same checks as entering it by hand.
        </p>
        {/* key: switching trips remounts the form, so an error shown for
            one trip's paste isn't left on screen under another's name. */}
        <PasteProposalsForm key={trip.id} tripId={trip.id} />
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Pasted batches</h2>
        {newestFirst.length === 0 ? (
          <p className="text-sm text-zinc-500 dark:text-zinc-400">Nothing pasted yet.</p>
        ) : (
          <div className="space-y-2">
            {newestFirst.map((batch) => {
              const counts = countByStatus(items.filter((item) => item.batchId === batch.id));
              return (
                <Card key={batch.id}>
                  <Link href={`/import/${batch.id}`} className="font-medium underline">
                    {batch.note ?? "Untitled batch"}
                  </Link>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Pasted {batch.createdAt.slice(0, 10)} · {counts.pending} pending · {counts.approved} approved ·{" "}
                    {counts.rejected} rejected
                  </p>
                </Card>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

function countByStatus(items: ProposalItem[]) {
  return {
    pending: items.filter((item) => item.status === "pending").length,
    approved: items.filter((item) => item.status === "approved").length,
    rejected: items.filter((item) => item.status === "rejected").length,
  };
}
