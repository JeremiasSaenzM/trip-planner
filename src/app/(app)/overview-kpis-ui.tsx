import type { ReactNode } from "react";

import type { ApproximatePaidConversion } from "@/lib/domain/convert-paid-to-usd";
import type { Basis } from "@/lib/domain/types";

import { ApproximateMark, ApproximateNote } from "./dashboard-ui";
import { formatDate, formatUsd } from "./format";
import {
  compareSetAsideToStillToPay,
  type NextDeadline,
  type SetAsideAgainstStillToPay,
  type StillToPay,
  type StillToPayDifference,
  type UntilDeparture,
} from "./overview-kpis";

// The top of the Overview: four tiles answering, in order, how far the
// plan is from being paid for, what closing that costs each payday, what
// comes due next, and how long is left. One column on a phone, two from
// sm (tiles 1 and 2 side by side: two halves of one question), all four
// in a row from lg.

function Tile({
  label,
  tone = "neutral",
  testId,
  children,
}: {
  label: ReactNode;
  tone?: "neutral" | "danger";
  testId?: string;
  children: ReactNode;
}) {
  const border = tone === "danger" ? "border-red-300 dark:border-red-900" : "border-zinc-200 dark:border-zinc-800";
  return (
    <div data-testid={testId} className={`flex min-w-0 flex-col rounded-xl border p-4 ${border}`}>
      <p className="text-xs font-medium tracking-wide text-zinc-500 uppercase dark:text-zinc-400">{label}</p>
      {children}
    </div>
  );
}

const SUB = "text-xs text-zinc-500 dark:text-zinc-400";

function signedUsd(amount: number): string {
  return `${amount > 0 ? "+" : "−"}${formatUsd(Math.abs(amount))}`;
}

/** The first two lines by name, then "and N more" -- enough to find them. */
function differenceText(differences: StillToPayDifference[]): string {
  const named = differences
    .slice(0, 2)
    .map((d) => `${d.description} (${signedUsd(d.differenceUsd)}${d.lineHasNoRate ? ", no exchange rate" : ""})`);
  const more = differences.length - named.length;
  return more > 0 ? `${named.join(", ")} and ${more} more` : named.join(" and ");
}

// Set aside against still to pay, in words that claim no more than the
// one subtraction checks: nothing about whether each deadline is met in
// time -- the savings section answers that, pot by pot. Short is a
// planning gap, not a failure (at the conservative basis it nearly always
// is), so it's amber text, never the red the deadline tile keeps for a
// deadline nothing more can meet.
function positionText(position: SetAsideAgainstStillToPay): string {
  if (position.kind === "nothing_to_pay") return "Nothing left to pay";
  if (position.kind === "covered") {
    return formatUsd(position.spareUsd) === "$0" ? "Covered, nothing spare" : `Covered, ${formatUsd(position.spareUsd)} spare`;
  }
  return formatUsd(position.shortUsd) === "$0" ? "Less than $1 short" : `${formatUsd(position.shortUsd)} short`;
}

function StillToPayTile({ figure }: { figure: StillToPay }) {
  const position = compareSetAsideToStillToPay(figure);
  const gap = figure.paidUsd + (figure.stillToPayUsd ?? 0) - figure.tripCostUsd;
  const sharePercent = figure.paidShare === null ? null : Math.round(figure.paidShare * 100);
  return (
    <Tile label="Still to pay" testId="kpi-still-to-pay">
      {figure.stillToPayUsd === null ? (
        // Never $0: with no departure date there's no plan to fund yet,
        // which isn't the same as nothing left to fund.
        <p data-testid="still-to-pay-unknown" className="mt-2 text-base text-zinc-600 dark:text-zinc-400">
          Needs a departure date
        </p>
      ) : (
        <p data-testid="still-to-pay" className="mt-1 text-4xl font-semibold tracking-tight tabular-nums">
          {formatUsd(figure.stillToPayUsd)}
        </p>
      )}
      <div className="mt-auto pt-3">
        {sharePercent !== null && (
          <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
            <div className="h-full rounded-full bg-chart-target" style={{ width: `${Math.min(sharePercent, 100)}%` }} />
          </div>
        )}
        <p data-testid="paid-of-trip-cost" className={`mt-1.5 tabular-nums ${SUB}`}>
          {formatUsd(figure.paidUsd)}
          <ApproximateMark conversions={figure.approximatePaid} /> paid of {formatUsd(figure.tripCostUsd)}
          {sharePercent !== null && <> &middot; {sharePercent}%</>}
        </p>
        <p data-testid="kpi-set-aside" className={`tabular-nums ${SUB}`}>
          {formatUsd(figure.setAsideUsd)} set aside
        </p>
        {position && (
          <p
            data-testid="still-to-pay-position"
            data-kind={position.kind}
            className={`mt-1 text-xs font-medium tabular-nums ${
              position.kind === "short" ? "text-amber-700 dark:text-amber-400" : "text-zinc-700 dark:text-zinc-300"
            }`}
          >
            {positionText(position)}
          </p>
        )}
        {figure.differences.length > 0 && (
          <p data-testid="still-to-pay-difference" className={`mt-1.5 ${SUB}`}>
            Paid and still to pay come to {formatUsd(Math.abs(gap))} {gap > 0 ? "more" : "less"} than the trip cost:{" "}
            {differenceText(figure.differences)}.
          </p>
        )}
        {figure.paidMissingRate.length > 0 && (
          <p className={`mt-1.5 ${SUB}`}>
            {figure.paidMissingRate.length} payment{figure.paidMissingRate.length === 1 ? "" : "s"} paid in a currency
            with no exchange rate, not counted in paid.
          </p>
        )}
        <ApproximateNote conversions={figure.approximatePaid} />
      </div>
    </Tile>
  );
}

function RequiredTile({
  basis,
  requiredUsd,
  noRequirement,
  approximatePaid,
}: {
  basis: Basis;
  requiredUsd: number | null;
  /** Shown instead of a figure when there's no requirement to compute. */
  noRequirement: ReactNode | null;
  approximatePaid: ApproximatePaidConversion[];
}) {
  return (
    <Tile label={`Required each payday (${basis})`} testId="kpi-required">
      {noRequirement ?? (
        <>
          <p data-testid="required-monthly-saving" className="mt-1 text-3xl font-semibold tracking-tight tabular-nums">
            {formatUsd(requiredUsd ?? 0)}
            <ApproximateMark conversions={approximatePaid} />
          </p>
          <ApproximateNote conversions={approximatePaid} />
        </>
      )}
    </Tile>
  );
}

function whenText(days: number): string {
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days > 0) return `in ${days} days`;
  return days === -1 ? "yesterday" : `${-days} days ago`;
}

function NextDeadlineTile({ next, hasPlan }: { next: NextDeadline | null; hasPlan: boolean }) {
  // Red only when it can be met from nothing but money already set aside
  // -- past, or no payday left before it -- and that money falls short.
  // Said in words too, never by colour alone. With a payday still to
  // come it's never red: income not yet arrived can still meet it.
  const unmet = next?.unmet ?? false;
  return (
    <Tile
      label="Next deadline"
      tone={unmet ? "danger" : "neutral"}
      testId="kpi-next-deadline"
    >
      {next === null ? (
        <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
          {hasPlan ? "Nothing left to save for" : "No deadlines yet"}
        </p>
      ) : (
        <>
          <p
            data-testid="next-deadline-amount"
            className={`mt-1 text-2xl font-semibold tracking-tight tabular-nums ${unmet ? "text-red-700 dark:text-red-400" : ""}`}
          >
            {formatUsd(next.amountUsd)}
          </p>
          <p className={`tabular-nums ${SUB}`}>
            {formatDate(next.dueDate)} &middot; {whenText(next.daysAway)}
          </p>
          <p
            data-testid="next-deadline-cover"
            className={`mt-auto pt-2 text-xs tabular-nums ${unmet ? "text-red-700 dark:text-red-400" : "text-zinc-500 dark:text-zinc-400"}`}
          >
            {next.covered
              ? `Covered by ${formatUsd(next.setAsideTowardUsd)} set aside`
              : next.unmet
                ? `${formatUsd(next.shortUsd)} short: ${formatUsd(next.setAsideTowardUsd)} set aside, no payday left before it`
                : `${formatUsd(next.shortUsd)} to save before then, ${next.paydaysLeft} payday${next.paydaysLeft === 1 ? "" : "s"} left`}
          </p>
        </>
      )}
    </Tile>
  );
}

function UntilDepartureTile({ until }: { until: UntilDeparture | null }) {
  return (
    <Tile label="Until departure" testId="kpi-until-departure">
      {until === null ? (
        <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">No date yet</p>
      ) : (
        <>
          <p data-testid="days-until-departure" className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">
            {until.days > 0 ? (
              <>
                {until.days}{" "}
                <span className="text-base font-medium text-zinc-500 dark:text-zinc-400">
                  day{until.days === 1 ? "" : "s"}
                </span>
              </>
            ) : until.days === 0 ? (
              "Today"
            ) : (
              "Departed"
            )}
          </p>
          <p className={`tabular-nums ${SUB}`}>{formatDate(until.date)}</p>
          {until.provisional && (
            <p data-testid="departure-provisional" className="mt-auto pt-2 text-xs text-amber-700 dark:text-amber-400">
              Provisional: not confirmed
            </p>
          )}
        </>
      )}
    </Tile>
  );
}

export function OverviewKpis({
  stillToPay,
  basis,
  requiredUsd,
  noRequirement,
  approximatePaid,
  nextDeadline,
  hasPlan,
  untilDeparture,
}: {
  stillToPay: StillToPay;
  basis: Basis;
  requiredUsd: number | null;
  noRequirement: ReactNode | null;
  approximatePaid: ApproximatePaidConversion[];
  nextDeadline: NextDeadline | null;
  /** The savings plan exists (there's a departure date to plan against). */
  hasPlan: boolean;
  untilDeparture: UntilDeparture | null;
}) {
  return (
    <section aria-label="Where you stand" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <StillToPayTile figure={stillToPay} />
      <RequiredTile
        basis={basis}
        requiredUsd={requiredUsd}
        noRequirement={noRequirement}
        approximatePaid={approximatePaid}
      />
      <NextDeadlineTile next={nextDeadline} hasPlan={hasPlan} />
      <UntilDepartureTile until={untilDeparture} />
    </section>
  );
}
