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

export const CATEGORY_ORDER: BudgetCategory[] = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"];

// What a budget line can be typed into: every category but J. The
// contingency reserve is computed (calculateContingencyReserve()), and
// the database refuses a stored J line.
export const ENTERABLE_CATEGORY_ORDER: BudgetCategory[] = CATEGORY_ORDER.filter((category) => category !== "J");
