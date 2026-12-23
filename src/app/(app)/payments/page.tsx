import type { Metadata } from "next";
import { Suspense } from "react";

import { getCurrentUser } from "@/lib/auth";
import type { BudgetLine, Payment, Source } from "@/lib/data/types";
import {
  lineIsClosed,
  paymentAmountIsFixed,
  paymentAmountsByBasis,
  paymentRemaindersByBasis,
} from "@/lib/domain/build-obligations";
import type { Basis } from "@/lib/domain/types";

import { BASIS_LABELS, DashboardControls, TripSwitcher } from "../dashboard-controls";
import { loadDashboardData } from "../dashboard-data";
import { Card, EmptyState, noDepartureReason } from "../dashboard-ui";
import { formatAmount, formatDate } from "../format";
import { AddPaymentForm, PaymentRowActions } from "../payment-write-ui";
import { REFUNDABILITY_LABELS, STATUS_LABELS, TIMING_LABELS } from "../payment-labels";
import { settledAmountStateText } from "../settled-amount-state";
import { groupPaymentsForPage } from "./group-payments";
import { PageWidth } from "../page-width";

export const metadata: Metadata = { title: "Payments" };

export default function PaymentsPage({ searchParams }: PageProps<"/payments">) {
  return (
    <PageWidth width="narrow">
      <h1 className="text-2xl font-semibold tracking-tight">Payments</h1>
      <Suspense fallback={<div className="h-24 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-900" />}>
        <PaymentsScreen searchParams={searchParams} />
      </Suspense>
    </PageWidth>
  );
}

async function PaymentsScreen({ searchParams }: { searchParams: PageProps<"/payments">["searchParams"] }) {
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
        <TripSwitcher basePath="/payments" trips={data.trips} activeTripId={data.trip.id} />
        <EmptyState>No scenario yet for this trip.</EmptyState>
      </div>
    );

  const { payments, event, departure, asOfDate, trip, scenario, budgetLines, tripPayments, sources } = data;

  const addForm = <AddPaymentForm tripId={trip.id} scenarioId={scenario.id} budgetLines={budgetLines} />;

  if (payments.length === 0) {
    return (
      <div className="space-y-6">
        <DashboardControls
          basePath="/payments"
          trips={data.trips}
          activeTripId={data.trip.id}
          scenarios={data.scenarios}
          activeScenarioId={data.scenario.id}
          basis={data.basis}
          savingsView={data.savingsView}
        />
        <Card>{addForm}</Card>
        <EmptyState>No payments recorded for this scenario yet.</EmptyState>
      </div>
    );
  }

  // Two lists, plainly named: what's still to pay, and what's done
  // (groupPaymentsForPage()). A settled payment is only ever in the
  // second -- never under a heading saying when it's due. What's still to
  // pay is split by the departure date the savings plan uses
  // (resolveDepartureDate()); with no departure date there's no line to
  // split on, so say that rather than silently calling it all "before
  // you leave".
  const groups = groupPaymentsForPage(payments, departure?.date ?? null);

  const groupProps = {
    asOfDate,
    budgetLines,
    tripPayments,
    sources,
    basis: data.basis,
    moneySetAsideUsd: data.availableUsd,
  };

  return (
    <div className="space-y-6">
      <DashboardControls
        basePath="/payments"
        trips={data.trips}
        activeTripId={data.trip.id}
        scenarios={data.scenarios}
        activeScenarioId={data.scenario.id}
        basis={data.basis}
        savingsView={data.savingsView}
      />

      <Card>{addForm}</Card>

      <section aria-labelledby="still-to-pay" className="space-y-3">
        <h2 id="still-to-pay" className="text-lg font-semibold">
          Still to pay
        </h2>
        {!groups.split ? (
          <>
            <p data-testid="no-payment-split" className="text-sm text-zinc-600 dark:text-zinc-400">
              {noDepartureReason(event)}, so payments can&apos;t be split into &ldquo;before you leave&rdquo; and
              &ldquo;during the trip&rdquo;.
            </p>
            <PaymentGroup payments={groups.all} {...groupProps} />
          </>
        ) : (
          <>
            <PaymentGroup title="Due before you leave" payments={groups.beforeYouLeave} {...groupProps} />
            <PaymentGroup title="Due during the trip" payments={groups.duringTrip} {...groupProps} />
          </>
        )}
        {(groups.split ? groups.beforeYouLeave.length + groups.duringTrip.length : groups.all.length) === 0 && (
          <p className="text-sm text-zinc-500 dark:text-zinc-400">Nothing left to pay.</p>
        )}
      </section>

      <section aria-labelledby="paid" className="space-y-3">
        <h2 id="paid" className="text-lg font-semibold">
          Paid
        </h2>
        {groups.paid.length === 0 ? (
          <p className="text-sm text-zinc-500 dark:text-zinc-400">Nothing paid in full yet.</p>
        ) : (
          <PaymentGroup payments={groups.paid} {...groupProps} />
        )}
      </section>
    </div>
  );
}

function PaymentGroup({
  title,
  payments,
  asOfDate,
  budgetLines,
  tripPayments,
  sources,
  basis,
  moneySetAsideUsd,
}: {
  /** A sub-heading inside "Still to pay"; none for a list that is the
   * whole section. */
  title?: string;
  payments: Payment[];
  asOfDate: string;
  budgetLines: BudgetLine[];
  tripPayments: Payment[];
  sources: Source[];
  basis: Basis;
  moneySetAsideUsd: number;
}) {
  if (payments.length === 0) return null;


  return (
    <div className="space-y-2">
      {title && <h3 className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">{title}</h3>}
      <div className="space-y-2">
        {payments.map((payment) => (
          <PaymentRow
            key={payment.id}
            payment={payment}
            asOfDate={asOfDate}
            budgetLines={budgetLines}
            tripPayments={tripPayments}
            sources={sources}
            basis={basis}
            moneySetAsideUsd={moneySetAsideUsd}
          />
        ))}
      </div>
    </div>
  );
}

function PaymentRow({
  payment,
  asOfDate,
  budgetLines,
  tripPayments,
  sources,
  basis,
  moneySetAsideUsd,
}: {
  payment: Payment;
  asOfDate: string;
  budgetLines: BudgetLine[];
  tripPayments: Payment[];
  sources: Source[];
  basis: Basis;
  moneySetAsideUsd: number;
}) {
  const cancellationSoon =
    payment.cancellationDeadline !== null &&
    payment.cancellationDeadline >= asOfDate &&
    payment.cancellationDeadline <= addDays(asOfDate, 30);

  const budgetLine = budgetLines.find((line) => line.id === payment.budgetLineId);

  // At the selected basis, through the same functions the savings plan
  // uses (paymentAmountsByBasis(), paymentRemaindersByBasis()) -- a
  // placeholder stores a share of its line, not an amount, so there is
  // no stored figure to show. "Due later" is what buildObligations()
  // counts for this payment, so this row and the savings plan agree.
  const fixed = paymentAmountIsFixed(payment);
  const total = paymentAmountsByBasis(payment, budgetLine)[basis];
  // On a closed line nothing more is saved for (buildObligations()
  // leaves it out), so nothing is shown as due later either.
  const lineClosed = budgetLine !== undefined && lineIsClosed(budgetLine);
  const dueLater = lineClosed ? 0 : paymentRemaindersByBasis(payment, budgetLine)[basis];
  const otherPaymentsOnBudgetLine = tripPayments.filter(
    (other) => other.budgetLineId === payment.budgetLineId && other.id !== payment.id,
  ).length;
  const lastUnsettledOnLine = !tripPayments.some(
    (other) =>
      other.budgetLineId === payment.budgetLineId &&
      other.id !== payment.id &&
      other.status !== "paid" &&
      other.status !== "cancelled",
  );

  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium">{payment.description}</p>
          <p data-testid="payment-status-summary" className="text-xs text-zinc-500 dark:text-zinc-400">
            {/* A settled payment has no timing left to describe: "Due on
                date" would read as an outstanding bill. */}
            {payment.status === "paid"
              ? `${STATUS_LABELS.paid} · ${settledAmountStateText(payment)} · ${REFUNDABILITY_LABELS[payment.refundability]}`
              : `${STATUS_LABELS[payment.status]} · ${TIMING_LABELS[payment.timingType]} · ${REFUNDABILITY_LABELS[payment.refundability]}`}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p data-testid="payment-amount" className="font-medium">
            {formatAmount(total, payment.currency)}
          </p>
          {/* Said, not left to be inferred: this figure changes with the
              basis toggle until the payment is booked or its amount
              confirmed. */}
          {!fixed && (
            <p data-testid="payment-amount-placeholder" className="text-xs text-zinc-500 dark:text-zinc-400">
              Estimate, follows its budget line ({BASIS_LABELS[basis]})
            </p>
          )}
          {lineClosed && (
            <p data-testid="payment-line-closed" className="text-xs text-zinc-500 dark:text-zinc-400">
              Its budget line was closed on {formatDate(budgetLine!.closedOn!)}: not in the savings plan, and it takes no new
              payments
            </p>
          )}
          {payment.status !== "paid" && payment.paidAmount > 0 && (
            <p data-testid="payment-paid-so-far" className="text-xs text-zinc-500 dark:text-zinc-400">
              {formatAmount(payment.paidAmount, payment.currency)} paid of {formatAmount(total, payment.currency)}
              {!fixed && ` (${BASIS_LABELS[basis]})`}
              {`, ${paidOnText(payment.paidOn, "last")}`}
            </p>
          )}
          {dueLater > 0 && (
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {formatAmount(dueLater, payment.currency)} due later
            </p>
          )}
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-500 dark:text-zinc-400">
        {payment.status === "paid" ? (
          <span data-testid="payment-paid-record">
            {formatAmount(payment.paidAmount, payment.currency)} paid of{" "}
            {formatAmount(payment.totalAmount ?? payment.paidAmount, payment.currency)}, {paidOnText(payment.paidOn)}
          </span>
        ) : (
          <span>
            Due{" "}
            {payment.dueDate
              ? formatDate(payment.dueDate)
              : payment.timingType === "paid_during_trip"
                ? "during the trip"
                : "no date yet"}
          </span>
        )}
        {payment.paidFromSavings > 0 && (
          <span data-testid="payment-from-savings">
            {formatAmount(payment.paidFromSavings, payment.currency)} of it from money set aside
          </span>
        )}
        {payment.cancellationDeadline &&
          (cancellationSoon ? (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-300">
              Cancel by {formatDate(payment.cancellationDeadline)}
            </span>
          ) : (
            <span className="font-medium text-chart-target">
              Free cancellation until {formatDate(payment.cancellationDeadline)}
            </span>
          ))}
      </div>
      <PaymentRowActions
        payment={payment}
        budgetLine={budgetLine}
        atBasis={{ basisLabel: BASIS_LABELS[basis], amount: total, dueLater }}
        otherPaymentsOnBudgetLine={otherPaymentsOnBudgetLine}
        lastUnsettledOnLine={lastUnsettledOnLine}
        moneySetAsideUsd={moneySetAsideUsd}
        sources={sources}
      />
    </Card>
  );
}

// When the money moved, in words -- or saying plainly that nobody
// recorded it (a payment recorded before the date existed), never a
// blank that reads as "today" or a guess.
function paidOnText(paidOn: string | null, prefix?: "last"): string {
  if (paidOn === null) return "date paid not recorded";
  return `${prefix ? "last paid" : "paid"} on ${formatDate(paidOn)}`;
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
