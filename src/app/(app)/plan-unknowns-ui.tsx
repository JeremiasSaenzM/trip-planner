import type { PlanUnknown, PlanUnknownTag } from "./plan-unknowns";

// The tag is the word, never colour alone. No red: red on the Overview
// means money short on a deadline that's passed, and nothing here is that.
const TAG: Record<PlanUnknownTag, { label: string; className: string }> = {
  gap: { label: "Gap", className: "bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-200" },
  soft: { label: "Soft", className: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300" },
  done: { label: "Done", className: "bg-cyan-100 text-cyan-800 dark:bg-cyan-950 dark:text-cyan-200" },
};

export function PlanUnknownList({ rows }: { rows: PlanUnknown[] }) {
  return (
    <ul data-testid="plan-unknowns" className="mt-1 divide-y divide-zinc-100 dark:divide-zinc-800">
      {rows.map((row) => (
        <li key={row.id} data-testid="plan-unknown" data-id={row.id} className="flex items-start gap-3 py-2 text-sm">
          <span
            className={`mt-0.5 w-12 shrink-0 rounded px-1.5 py-0.5 text-center text-[11px] font-semibold tracking-wide uppercase ${TAG[row.tag].className}`}
          >
            {TAG[row.tag].label}
          </span>
          <div className="min-w-0">
            <p className="font-medium">{row.title}</p>
            {row.detail && <p className="text-xs text-zinc-500 dark:text-zinc-400">{row.detail}</p>}
          </div>
        </li>
      ))}
    </ul>
  );
}
