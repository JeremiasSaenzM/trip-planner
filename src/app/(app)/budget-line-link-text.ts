import type { Location, Movement, OpenItem, Stay } from "@/lib/data/types";

import { formatDate } from "./format";

// What points at a budget line without being part of it -- stays,
// movements and open items, each an optional pointer. Deleting the line
// unlinks them (20261209090000_optional_pointers_unlink.sql); the delete
// form names them first so nothing loses its link unseen.
export type BudgetLineLinks = {
  stays: string[];
  movements: string[];
  openItems: string[];
};

// One entry per line that anything points at. Stays and movements are
// passed trip-wide, not just the viewed scenario's: a shared line (no
// scenario of its own) can be pointed at from every scenario.
export function budgetLineLinks({
  stays,
  movements,
  openItems,
  locations,
}: {
  stays: Stay[];
  movements: Movement[];
  openItems: OpenItem[];
  locations: Location[];
}): Record<string, BudgetLineLinks> {
  const placeName = (id: string) => locations.find((location) => location.id === id)?.name ?? "an unnamed place";
  const links: Record<string, BudgetLineLinks> = {};
  const entry = (lineId: string) => (links[lineId] ??= { stays: [], movements: [], openItems: [] });

  for (const stay of [...stays].sort((a, b) => a.startDate.localeCompare(b.startDate))) {
    if (stay.budgetLineId === null) continue;
    entry(stay.budgetLineId).stays.push(
      `the stay in ${placeName(stay.locationId)} from ${formatDate(stay.startDate)} (${stay.nights} ${stay.nights === 1 ? "night" : "nights"})`,
    );
  }
  for (const movement of [...movements].sort((a, b) => a.sequence - b.sequence)) {
    if (movement.budgetLineId === null) continue;
    entry(movement.budgetLineId).movements.push(
      `movement ${movement.sequence}: ${placeName(movement.fromLocationId)} → ${placeName(movement.toLocationId)}, ${formatDate(movement.departDate)}`,
    );
  }
  for (const item of [...openItems].sort((a, b) => a.title.localeCompare(b.title))) {
    if (item.relatedBudgetLineId === null) continue;
    entry(item.relatedBudgetLineId).openItems.push(`open item "${item.title}"`);
  }
  return links;
}

function counted(count: number, singular: string, plural: string): string | null {
  if (count === 0) return null;
  return `${count} ${count === 1 ? singular : plural}`;
}

// "2 stays, 1 movement and 1 open item point at this line. They're kept
// and lose the link to it:" -- or null when nothing does.
export function budgetLineLinksSentence(links: BudgetLineLinks): string | null {
  const parts = [
    counted(links.stays.length, "stay", "stays"),
    counted(links.movements.length, "movement", "movements"),
    counted(links.openItems.length, "open item", "open items"),
  ].filter((part): part is string => part !== null);
  if (parts.length === 0) return null;

  const total = links.stays.length + links.movements.length + links.openItems.length;
  const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
  return total === 1
    ? `${list} points at this line. It's kept and loses the link to it:`
    : `${list} point at this line. They're kept and lose the link to it:`;
}
