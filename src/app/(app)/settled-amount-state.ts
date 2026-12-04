import type { Payment } from "@/lib/data/types";

import { INFO_STATE_LABELS } from "./info-state-labels";

// What a settled payment's row says about its amount. Settling confirms
// it, evidenced by the recording itself (date, amount, reason, in
// change_log) -- not a sources row. A payment settled before that rule
// whose date nobody has recorded yet isn't confirmed until the date is
// added, and says so rather than showing the old planned figure's state.
export function settledAmountStateText(
  payment: Pick<Payment, "status" | "informationState" | "paidOn">,
): string | null {
  if (payment.status !== "paid") return null;
  if (payment.informationState === "confirmed")
    return INFO_STATE_LABELS.confirmed;
  if (payment.paidOn === null)
    return `${INFO_STATE_LABELS.confirmed} once you add the date paid`;
  return INFO_STATE_LABELS[payment.informationState];
}

// A settled payment's amount state is a fact: the edit form shows it but
// doesn't offer to change it (update_payment_details refuses too).
export function settledAmountStateIsLocked(
  payment: Pick<Payment, "status">,
): boolean {
  return payment.status === "paid";
}

// Confirmed needs a source, or -- for a settled payment -- its own
// recording, complete once the date paid is in (payments_confirmed_needs_source).
export function confirmedNeedsSourceChosen(
  payment: Pick<Payment, "status" | "paidOn">,
  informationState: Payment["informationState"],
): boolean {
  if (informationState !== "confirmed") return false;
  return !(payment.status === "paid" && payment.paidOn !== null);
}
