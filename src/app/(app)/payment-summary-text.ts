import type { Payment } from "@/lib/data/types";

import { formatAmount, formatDate } from "./format";
import { STATUS_LABELS } from "./payment-labels";

// One payment as the delete form names it: what it is, how much, and
// where it stands -- enough to recognise it before agreeing to delete it.
export function paymentSummaryText(payment: Payment): string {
  if (payment.status === "paid") {
    const paid = formatAmount(payment.paidAmount, payment.currency);
    return `${payment.description} — ${paid}, paid${payment.paidOn ? ` ${formatDate(payment.paidOn)}` : ""}`;
  }
  const amount =
    payment.totalAmount !== null
      ? formatAmount(payment.totalAmount, payment.currency)
      : `${Math.round((payment.share ?? 0) * 100)}% of the line`;
  const paidSoFar = payment.paidAmount > 0 ? `, ${formatAmount(payment.paidAmount, payment.currency)} paid so far` : "";
  return `${payment.description} — ${amount}, ${STATUS_LABELS[payment.status].toLowerCase()}${paidSoFar}`;
}
