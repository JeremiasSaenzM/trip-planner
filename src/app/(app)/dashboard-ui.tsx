import type { TripEvent } from "@/lib/data/types";

import type { ApproximatePaidConversion } from "@/lib/domain/convert-paid-to-usd";

import { approximateRateNote } from "./approximate-rate-text";
import { formatUsd } from "./format";

// Why there's no departure date to plan against, in plain words --
// shared by every page that has to explain a figure it can't compute
// (Overview's savings requirement, Payments' before/during-the-trip
// split), so they never fall back to a silent $0 or a silent single
// bucket instead. Only called when the trip has no departure date
// either (see resolveDepartureDate()).
export function noDepartureReason(event: TripEvent | null): string {
  return event === null
    ? "No departure date yet, and this scenario has no event"
    : "No departure date or event dates yet";
}

export function Card({ children }: { children: React.ReactNode }) {
  return <div className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">{children}</div>;
}

export function CardLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-xs font-medium tracking-wide text-zinc-500 uppercase dark:text-zinc-400">{children}</p>
  );
}

export function RangeFigure({
  label,
  value,
  emphasize,
  testId,
}: {
  label: string;
  value: number;
  emphasize?: boolean;
  testId?: string;
}) {
  return (
    <div>
      <p className="text-xs text-zinc-500 dark:text-zinc-400">{label}</p>
      <p
        data-testid={testId}
        className={emphasize ? "text-2xl font-semibold" : "text-lg text-zinc-600 dark:text-zinc-400"}
      >
        {formatUsd(value)}
      </p>
    </div>
  );
}

// The marker on a total that counts money paid at a planning rate, and
// the one note under it naming which payments and which rate. Rendered
// per affected total, never once per page: a reader has to see which
// figure the approximation is in.
export function ApproximateMark({ conversions }: { conversions: ApproximatePaidConversion[] }) {
  if (conversions.length === 0) return null;
  return (
    <span data-testid="approximate-mark" title="Includes money paid, converted at a planning rate">
      *
    </span>
  );
}

export function ApproximateNote({ conversions }: { conversions: ApproximatePaidConversion[] }) {
  const note = approximateRateNote(conversions);
  if (note === null) return null;
  return (
    <p data-testid="approximate-note" className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
      {note}
    </p>
  );
}

// Capped at the narrow page width (768px) so a caveat on a wide page is
// still a line you can read in one go, not a sentence across the screen.
export function Caveat({ children, tone = "neutral" }: { children: React.ReactNode; tone?: "neutral" | "danger" }) {
  return (
    <p
      role={tone === "danger" ? "alert" : undefined}
      className={
        tone === "danger"
          ? "max-w-3xl rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300"
          : "max-w-3xl rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-300"
      }
    >
      {children}
    </p>
  );
}

// A quiet mark, not a badge: distinct from the four ConstraintBadge
// tones (flight-constraint-badge.tsx) so it can never read as a fourth
// one. Amber, the same colour already used elsewhere on this page for
// "worth double-checking, not broken" (a stale source, an incomplete
// cost) -- never the red/emerald/zinc vocabulary of pass/fail/unknown/
// not_applicable. See phase-6.8-provisional-dates.md.
export function UnconfirmedMarker() {
  return (
    <span
      data-testid="unconfirmed-date-marker"
      aria-label="rests on a date that isn't confirmed yet -- see the note at the top of this page"
      className="ml-0.5 text-amber-600 dark:text-amber-400"
    >
      *
    </span>
  );
}

export function EmptyState({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-zinc-300 p-6 text-sm text-zinc-600 dark:border-zinc-700 dark:text-zinc-400">
      {children}
    </div>
  );
}
