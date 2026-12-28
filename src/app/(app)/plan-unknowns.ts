import type { InfoState } from "@/lib/domain/types";

import { formatDate } from "./format";

// "What the plan still doesn't know": what's missing from the plan,
// read only from what the Overview already loads. Counts of what exists
// (nights, activities) don't belong here -- this lists what isn't known
// yet, and what has stopped being a guess.

export type PlanUnknownTag = "gap" | "soft" | "done";

export type PlanUnknown = {
  id: "no_budget_lines" | "no_movements" | "no_savings" | "unconfirmed_lines" | "all_confirmed" | "finished_lines";
  tag: PlanUnknownTag;
  title: string;
  detail: string | null;
};

export type PlanUnknownsInput = {
  /** The scenario's own budget lines plus the trip's shared ones -- never
   * the computed contingency reserve, which is a decision applied to the
   * others, not something to confirm. */
  budgetLines: { description: string; informationState: InfoState; closedOn: string | null }[];
  movementCount: number;
  savingsEntryCount: number;
};

// The order the states are listed in, most known first.
const STATE_ORDER: InfoState[] = [
  "confirmed",
  "historical",
  "decision",
  "estimate",
  "assumption",
  "pending",
  "conflicting",
];

const TAG_ORDER: Record<PlanUnknownTag, number> = { gap: 0, soft: 1, done: 2 };

// Same rule as a refusal (in_the_way_summary()): the first two by name,
// then a count.
const NAMED_LIMIT = 2;

export function buildPlanUnknowns(input: PlanUnknownsInput): PlanUnknown[] {
  const rows: PlanUnknown[] = [];

  if (input.movementCount === 0) {
    rows.push({
      id: "no_movements",
      tag: "gap",
      title: "No travel legs recorded",
      detail: "This scenario has no movements yet, so how you get there and back isn't in the itinerary.",
    });
  }

  if (input.savingsEntryCount === 0) {
    rows.push({
      id: "no_savings",
      tag: "gap",
      title: "No savings recorded",
      detail: "Money set aside counts as $0 until you record some.",
    });
  }

  if (input.budgetLines.length === 0) {
    rows.push({ id: "no_budget_lines", tag: "gap", title: "No budget lines yet", detail: null });
  }

  // A finished line counts at what it actually cost, whatever state its
  // planned figures were in -- so only open lines are still guesses.
  const open = input.budgetLines.filter((line) => line.closedOn === null);
  const unconfirmed = open.filter((line) => line.informationState !== "confirmed");
  if (unconfirmed.length > 0) {
    const anyClosed = open.length < input.budgetLines.length;
    const verb = unconfirmed.length === 1 ? "isn't" : "aren't";
    rows.push({
      id: "unconfirmed_lines",
      tag: "soft",
      title: anyClosed
        ? `${unconfirmed.length} of the ${open.length} budget lines still open ${verb} confirmed`
        : `${unconfirmed.length} of ${open.length} budget lines ${verb} confirmed`,
      detail: STATE_ORDER.map((state) => [state, open.filter((line) => line.informationState === state).length] as const)
        .filter(([, count]) => count > 0)
        .map(([state, count]) => `${count} ${state}`)
        .join(" · "),
    });
  } else if (open.length > 0) {
    rows.push({ id: "all_confirmed", tag: "done", title: "Every open budget line is confirmed", detail: null });
  }

  const closed = input.budgetLines
    .filter((line): line is PlanUnknownsInput["budgetLines"][number] & { closedOn: string } => line.closedOn !== null)
    .sort((a, b) => b.closedOn.localeCompare(a.closedOn) || a.description.localeCompare(b.description));
  if (closed.length === 1) {
    rows.push({
      id: "finished_lines",
      tag: "done",
      title: `${closed[0].description} finished`,
      detail: `Closed ${formatDate(closed[0].closedOn)}`,
    });
  } else if (closed.length > 1) {
    const named = closed
      .slice(0, NAMED_LIMIT)
      .map((line) => `${line.description} (closed ${formatDate(line.closedOn)})`)
      .join(", ");
    const more = closed.length - NAMED_LIMIT;
    rows.push({
      id: "finished_lines",
      tag: "done",
      title: `${closed.length} budget lines finished`,
      detail: more > 0 ? `${named} and ${more} more` : named,
    });
  }

  return rows.sort((a, b) => TAG_ORDER[a.tag] - TAG_ORDER[b.tag]);
}
