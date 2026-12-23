import { useId } from "react";

import { CONTINGENCY_RATE } from "@/lib/domain/contingency-reserve";
import type { Basis } from "@/lib/domain/types";

import type { Donut } from "./budget-donut";
import { CATEGORY_COLOR_VAR } from "./category-labels";
import { formatUsd } from "./format";

// Plain SVG, no chart library: each arc is a circle's stroke cut to
// length with stroke-dasharray, so this stays a server component with no
// client JavaScript. Geometry in viewBox units.
const SIZE = 140;
const RADIUS = 52;
const STROKE = 20;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
// A thin cut between arcs, in the page colour (it's just unpainted ring),
// so neighbours stay apart even where two hues are a weak pair.
const GAP = 1.6;

/** One stroke from fraction `from` to `to` of the ring. */
function arcDash(from: number, to: number, gap: number) {
  const length = Math.max((to - from) * CIRCUMFERENCE - gap, 0);
  return { strokeDasharray: `${length} ${CIRCUMFERENCE - length}`, strokeDashoffset: -from * CIRCUMFERENCE };
}

// The paid texture: stripes in the page colour over the category's own
// hue, so it reads as a texture in either mode and on every colour --
// never a grey-out.
function hatchBackground(color: string): string {
  return `repeating-linear-gradient(45deg, ${color} 0 2px, var(--paid-hatch) 2px 3.6px)`;
}

export function BudgetDonut({ donut, basis }: { donut: Donut; basis: Basis }) {
  const hatchId = useId();

  if (donut.rows.length === 0) {
    return <p className="text-sm text-zinc-500 dark:text-zinc-400">No budget lines yet.</p>;
  }

  const gap = donut.rows.length > 1 ? GAP : 0;
  const anyPaid = donut.rows.some((row) => row.paid !== "none");
  const hasContingency = donut.rows.some((row) => row.category === "J");

  return (
    <div data-testid="budget-donut">
      {/* Plot first, reading matter underneath, the same shape as the
          savings section. The ring never shrinks to make room for the
          legend: more categories make the card taller instead. */}
      <div className="mt-3 flex justify-center">
        <svg
          viewBox={`0 0 ${SIZE} ${SIZE}`}
          className="h-56 w-56 shrink-0 md:h-64 md:w-64"
          role="img"
          aria-label={`Total ${formatUsd(donut.totalUsd)} at ${basis}, by category; the list below it gives each one.`}
        >
          <defs>
            <pattern id={hatchId} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <line x1="0" y1="0" x2="0" y2="6" stroke="var(--paid-hatch)" strokeWidth="2.6" />
            </pattern>
          </defs>
          <g transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`} fill="none" strokeWidth={STROKE}>
            {donut.rows.map((row) => (
              <circle
                key={row.category}
                cx={SIZE / 2}
                cy={SIZE / 2}
                r={RADIUS}
                stroke={CATEGORY_COLOR_VAR[row.category]}
                {...arcDash(row.start, row.end, gap)}
              />
            ))}
            {/* The paid span, laid over its own arc from where the arc starts. */}
            {donut.rows
              .filter((row) => row.paidEnd > row.start)
              .map((row) => (
                <circle
                  key={`${row.category}-paid`}
                  data-testid={`donut-paid-${row.category}`}
                  cx={SIZE / 2}
                  cy={SIZE / 2}
                  r={RADIUS}
                  stroke={`url(#${hatchId})`}
                  {...arcDash(row.start, row.paidEnd, row.paidEnd === row.end ? gap : 0)}
                />
              ))}
          </g>
          <text
            x={SIZE / 2}
            y={SIZE / 2 - 5}
            textAnchor="middle"
            className="fill-zinc-500 text-[8.5px] font-semibold tracking-[0.08em] dark:fill-zinc-400"
          >
            TOTAL
          </text>
          <text
            x={SIZE / 2}
            y={SIZE / 2 + 11}
            textAnchor="middle"
            className="fill-zinc-900 text-[15px] font-semibold tabular-nums dark:fill-zinc-100"
          >
            {formatUsd(donut.totalUsd)}
          </text>
        </svg>
      </div>

      {/* In buildDonut()'s order (largest first, ties by letter), reading
          left to right, then down. */}
      <ul className="mt-4 grid grid-cols-1 gap-x-6 gap-y-1.5 border-t border-zinc-200 pt-3 sm:grid-cols-2 md:grid-cols-3 dark:border-zinc-800">
        {donut.rows.map((row) => {
          const color = CATEGORY_COLOR_VAR[row.category];
          return (
            <li
              key={row.category}
              data-testid={`donut-legend-${row.category}`}
              className="grid grid-cols-[0.625rem_minmax(0,1fr)_auto] items-baseline gap-x-2 text-xs"
            >
              <span
                aria-hidden
                className="h-2.5 w-2.5 self-center rounded-sm border border-zinc-900/15 dark:border-white/20"
                style={{ background: row.paid === "all" ? hatchBackground(color) : color }}
              />
              <span className="min-w-0 text-zinc-700 dark:text-zinc-300">
                {row.category} &middot; {row.label}
                {row.paid === "all" && (
                  <span className="ml-1.5 rounded bg-cyan-100 px-1 py-px text-[0.625rem] font-bold tracking-wide text-cyan-800 dark:bg-cyan-950 dark:text-cyan-300">
                    FINISHED
                  </span>
                )}
                {row.paid === "part" && (
                  <span className="block text-zinc-500 dark:text-zinc-400">
                    {formatUsd(row.paidUsd)} of {formatUsd(row.amountUsd)} finished
                  </span>
                )}
              </span>
              <span className="text-right font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                {formatUsd(row.amountUsd)}
              </span>
            </li>
          );
        })}
      </ul>
      {(hasContingency || anyPaid) && (
        <p className="mt-3 text-xs text-zinc-500 dark:text-zinc-400">
          {[
            hasContingency && `Contingency is computed: ${Math.round(CONTINGENCY_RATE * 100)}% of A to I.`,
            anyPaid && "Finished lines count at what they actually cost.",
          ]
            .filter(Boolean)
            .join(" ")}
        </p>
      )}
    </div>
  );
}
