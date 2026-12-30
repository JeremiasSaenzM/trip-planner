import type { Basis } from "@/lib/domain/types";

import type { CostBand } from "./cost-band";
import { BASIS_LABELS } from "./dashboard-controls";
import { formatUsd } from "./format";

// What each basis is for (07 §7), said under the headline figure.
const BASIS_ROLE: Record<Basis, string> = {
  minimum: "the floor of what's been observed",
  target: "the planning reference",
  conservative: "the financial-safety test",
};

const HERE = "you are here";

function Here() {
  return (
    <span data-testid="cost-band-here" className="block text-xs font-medium text-zinc-900 dark:text-zinc-100">
      {HERE}
    </span>
  );
}

// One band from minimum to conservative: the two ends named under it,
// Target as a labelled tick above it, and a dot where the selected basis
// sits. The dot's label isn't a fourth label: "you are here" joins the
// label already at that point, so Target selected is one label, not two
// stacked on the same tick.
export function CostBandFigure({ band }: { band: CostBand }) {
  const selectedValue =
    band.kind === "no_spread"
      ? band.value
      : band.basis === "minimum"
        ? band.min
        : band.basis === "conservative"
          ? band.conservative
          : band.target;

  return (
    <div>
      <p data-testid="cost-band-selected" className="mt-1 text-2xl font-semibold tracking-tight">
        {formatUsd(selectedValue)}
      </p>
      <p className="text-xs text-zinc-500 dark:text-zinc-400">
        {BASIS_LABELS[band.basis]}, {BASIS_ROLE[band.basis]}
      </p>
      {band.kind === "band" && <Band band={band} />}
      {band.kind === "no_spread" && (
        <p data-testid="cost-band-no-spread" className="mt-3 text-sm text-zinc-600 dark:text-zinc-400">
          No spread left: minimum, target and conservative are all{" "}
          <span data-testid="trip-cost-range-target">{formatUsd(band.value)}</span>.
        </p>
      )}
      {band.kind === "out_of_order" && (
        <div data-testid="cost-band-out-of-order" className="mt-3 text-sm text-zinc-600 dark:text-zinc-400">
          <p>
            Minimum {formatUsd(band.min)} · Target{" "}
            <span data-testid="trip-cost-range-target">{formatUsd(band.target)}</span> · Conservative{" "}
            {formatUsd(band.conservative)}
          </p>
          <p className="mt-1 text-xs">
            These totals aren&apos;t in order, so there&apos;s no band to draw. A total leaves out any line with no
            rate at its basis, and conservative converts at its own rate.
          </p>
        </div>
      )}
    </div>
  );
}

function Band({ band }: { band: Extract<CostBand, { kind: "band" }> }) {
  const targetLeft = `${band.targetAt * 100}%`;
  const selectedLeft = `${band.selectedAt * 100}%`;
  const targetAnchor =
    band.targetLabelAlign === "start" ? "" : band.targetLabelAlign === "end" ? "-translate-x-full text-right" : "-translate-x-1/2 text-center";

  return (
    <div data-testid="cost-band" className="mt-4">
      {/* Target's label, above its tick. */}
      <div className="relative h-10">
        <p
          data-testid="cost-band-target"
          className={`absolute bottom-2 text-xs whitespace-nowrap text-zinc-600 dark:text-zinc-400 ${targetAnchor}`}
          style={{ left: targetLeft }}
        >
          Target <span data-testid="trip-cost-range-target">{formatUsd(band.target)}</span>
          {band.basis === "target" && <Here />}
        </p>
      </div>
      {/* The band itself: decoration only, every figure on it is in the
          labels around it. */}
      <div aria-hidden className="relative h-2 rounded-full bg-linear-to-r from-chart-target to-chart-conservative">
        <span className="absolute -top-1.5 h-5 w-0.5 -translate-x-1/2 bg-zinc-900 dark:bg-zinc-100" style={{ left: targetLeft }} />
        <span
          data-testid="cost-band-dot"
          className="absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-zinc-900 shadow dark:border-zinc-950 dark:bg-zinc-100"
          style={{ left: selectedLeft }}
        />
      </div>
      <div className="mt-2 flex items-start justify-between gap-4 text-xs text-zinc-600 dark:text-zinc-400">
        <p data-testid="cost-band-min">
          Minimum
          <span className="block text-sm font-medium text-zinc-900 dark:text-zinc-100">{formatUsd(band.min)}</span>
          {band.basis === "minimum" && <Here />}
        </p>
        <p data-testid="cost-band-conservative" className="text-right">
          Conservative
          <span className="block text-sm font-medium text-zinc-900 dark:text-zinc-100">
            {formatUsd(band.conservative)}
          </span>
          {band.basis === "conservative" && <Here />}
        </p>
      </div>
    </div>
  );
}
