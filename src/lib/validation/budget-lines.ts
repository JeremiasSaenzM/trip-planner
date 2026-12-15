import { z } from "zod";

import type { BudgetCategory, QuantityUnit } from "@/lib/domain/types";

import {
  changeReason,
  checkAmountOrder,
  checkConfirmedNeedsSource,
  checkQuantityPair,
  confidence,
  currencyCode,
  dateNotInFuture,
  id,
  infoState,
} from "./shared";

// Every category a budget line can be typed into -- all but J. The
// contingency reserve is computed (calculateContingencyReserve()), never
// entered, and the database refuses a stored J line
// (budget_lines_contingency_is_computed). Used by every input that names
// a category: the budget line forms, a payment's new line, /import.
export const budgetCategory = z.enum(["A", "B", "C", "D", "E", "F", "G", "H", "I"] satisfies [
  BudgetCategory,
  ...BudgetCategory[],
], {
  error: (issue) =>
    issue.input === "J"
      ? "J (contingency) is computed as 10% of categories A to I, never entered."
      : "Choose a budget category from A to I.",
});

export const quantityUnit = z.enum(["night", "day", "person", "item"] satisfies [
  QuantityUnit,
  ...QuantityUnit[],
]);

const budgetLineFields = z.object({
  category: budgetCategory,
  description: z.string().trim().min(1),
  amountMin: z.number().nonnegative(),
  amountTarget: z.number().nonnegative(),
  amountConservative: z.number().nonnegative(),
  currency: currencyCode,
  informationState: infoState,
  sourceId: id.optional(),
  notes: z.string().trim().optional(),
  // Optional: absent means "not assessed" (null in budget_lines).
  confidence: confidence.optional(),
  // Both optional: absent means a flat amount, not priced by a count.
  quantity: z.number().optional(),
  quantityUnit: quantityUnit.optional(),
});

function refineBudgetLine(value: z.infer<typeof budgetLineFields>, ctx: z.RefinementCtx) {
  checkAmountOrder(
    ctx,
    { min: value.amountMin, target: value.amountTarget, conservative: value.amountConservative },
    ["amountTarget"],
  );
  checkConfirmedNeedsSource(ctx, value.informationState, value.sourceId, ["sourceId"]);
  checkQuantityPair(ctx, value.quantity, value.quantityUnit, ["quantityUnit"]);
}

// Mirrors budget_lines: budget_lines_amount_order and
// budget_lines_confirmed_needs_source. A new line has nothing to justify
// yet, so no reason required (matches change_log's trigger).
export const createBudgetLineInput = budgetLineFields
  .extend({
    tripId: id,
    scenarioId: id.optional(),
  })
  .superRefine(refineBudgetLine);

// An edit touches a value that already meant something -- change_log's
// trigger refuses the UPDATE without app.change_reason set, so the form
// must collect it up front.
export const updateBudgetLineInput = budgetLineFields
  .extend({
    id,
    reason: changeReason,
  })
  .superRefine(refineBudgetLine);

// delete_budget_line (20261208090000_delete_budget_line_with_payments.sql)
// deletes a line's payments with it only when told to. A line with
// payments needs that answer -- yes or no, never assumed; one without
// has nothing to ask, so withPayments stays null.
export const deleteBudgetLineInput = z
  .object({
    id,
    hasPayments: z.boolean(),
    withPayments: z.boolean().nullable(),
    reason: changeReason,
  })
  .refine((input) => !input.hasPayments || input.withPayments !== null, {
    message: "Say whether to delete its payments with it.",
    path: ["withPayments"],
  });

export const closeBudgetLineInput = z.object({
  id,
  closedOn: dateNotInFuture,
  reason: changeReason,
});

export const reopenBudgetLineInput = z.object({
  id,
  reason: changeReason,
});

export type CreateBudgetLineInput = z.infer<typeof createBudgetLineInput>;
export type UpdateBudgetLineInput = z.infer<typeof updateBudgetLineInput>;
export type DeleteBudgetLineInput = z.infer<typeof deleteBudgetLineInput>;
