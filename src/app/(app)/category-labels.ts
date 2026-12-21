import type { BudgetCategory } from "@/lib/domain/types";

// Shared between charts.tsx (the "Budget by category" bars) and the
// payment write forms (the category picker for a new budget line).
export const CATEGORY_LABELS: Record<BudgetCategory, string> = {
  A: "Event fees",
  B: "Transport",
  C: "Lodging",
  D: "Local transit",
  E: "Food",
  F: "Activities",
  G: "Connectivity",
  H: "Insurance",
  I: "Pre-trip",
  J: "Contingency",
};

// Each category's fixed colour (globals.css, --cat-a to --cat-j): the
// same for a letter on every page and in every scenario, never chosen by
// size or rank. A Record, so a new category doesn't compile without one.
export const CATEGORY_COLOR_VAR: Record<BudgetCategory, string> = {
  A: "var(--cat-a)",
  B: "var(--cat-b)",
  C: "var(--cat-c)",
  D: "var(--cat-d)",
  E: "var(--cat-e)",
  F: "var(--cat-f)",
  G: "var(--cat-g)",
  H: "var(--cat-h)",
  I: "var(--cat-i)",
  J: "var(--cat-j)",
};

export const CATEGORY_ORDER: BudgetCategory[] = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"];

// What a budget line can be typed into: every category but J. The
// contingency reserve is computed (calculateContingencyReserve()), and
// the database refuses a stored J line.
export const ENTERABLE_CATEGORY_ORDER: BudgetCategory[] = CATEGORY_ORDER.filter((category) => category !== "J");
