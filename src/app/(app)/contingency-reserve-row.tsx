import { CONTINGENCY_RATE } from "@/lib/domain/contingency-reserve";

import { formatAmount } from "./format";
import type { ScenarioContingency } from "./scenario-savings";

// The computed contingency reserve, shown where a stored J line would be
// but with nothing to edit, close or delete: it follows the lines above
// it. Laid out like BudgetLineRow so it reads as one more line of the plan.
export function ContingencyReserveRow({ contingency }: { contingency: ScenarioContingency }) {
  const { line, baseComplete } = contingency;
  const percent = `${Math.round(CONTINGENCY_RATE * 100)}%`;

  return (
    <div data-testid="contingency-reserve" className="rounded-xl border border-dashed border-zinc-300 p-4 dark:border-zinc-700">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium">J — {line.description}</p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Computed: {percent} of categories A to I in this scenario, at each of minimum, target and conservative. It
            moves with the lines above, so there&apos;s nothing to edit.
          </p>
          {!baseComplete && (
            <p className="text-xs text-amber-700 dark:text-amber-400">
              Some lines in A to I have no FX rate, so they&apos;re left out of this and it sits too low.
            </p>
          )}
        </div>
        <div className="shrink-0 text-right text-sm">
          <p>{formatAmount(line.amountTarget, line.currency)}</p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            {formatAmount(line.amountMin, line.currency)}–{formatAmount(line.amountConservative, line.currency)}
          </p>
        </div>
      </div>
    </div>
  );
}
