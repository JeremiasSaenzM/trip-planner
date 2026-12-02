import type { PaymentForObligations } from "./build-obligations";

export type ActualCost = {
  currency: string;
  amount: number;
};

/**
 * What a budget line actually cost: the money that has left an account
 * for it -- the sum of its payments' paid amounts, per currency. A
 * settled ("paid") payment's paid amount is its real amount
 * (payments_paid_is_settled); a part-payment counts for what has been
 * paid so far, and so does a cancelled payment's non-refunded deposit,
 * because that money is gone too.
 *
 * Computed, never stored. The line's own minimum/target/conservative
 * stay as the record of what was planned, so "planned 28,750, paid
 * 25,000" can be read off side by side -- storing this figure on the
 * line instead would be one more derived value to drift from the
 * payments it came from.
 *
 * Grouped by currency rather than converted: a payment can be in another
 * currency than its line (a confirmed amount in the currency actually
 * charged), and what was paid is a fact in the currency it was paid in.
 * Empty when nothing has been paid.
 */
export function calculateLineActualCost(
  budgetLineId: string,
  payments: Pick<PaymentForObligations, "budgetLineId" | "paidAmount" | "currency">[],
): ActualCost[] {
  const byCurrency = new Map<string, number>();
  for (const payment of payments) {
    if (payment.budgetLineId !== budgetLineId || payment.paidAmount <= 0) continue;
    byCurrency.set(payment.currency, (byCurrency.get(payment.currency) ?? 0) + payment.paidAmount);
  }
  return [...byCurrency.entries()]
    .map(([currency, amount]) => ({ currency, amount }))
    .sort((a, b) => a.currency.localeCompare(b.currency));
}
