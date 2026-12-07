import type { Payment } from "@/lib/data/types";

export type PaymentPageGroups =
  | { split: false; all: Payment[]; paid: Payment[] }
  | { split: true; beforeYouLeave: Payment[]; duringTrip: Payment[]; paid: Payment[] };

const byDueDate = (a: Payment, b: Payment) => (a.dueDate ?? "9999-99-99").localeCompare(b.dueDate ?? "9999-99-99");

function isDuringTrip(payment: Payment, departureDate: string): boolean {
  if (payment.dueDate === null) return payment.timingType === "paid_during_trip";
  return payment.dueDate >= departureDate;
}

/**
 * The Payments page's sections. Every payment lands in exactly one:
 * a settled one under "Paid" -- what has been paid is the main thing this
 * page is for once a trip is under way, so it stays listed, apart from
 * what's still outstanding -- and the rest by when the money is needed,
 * split at the departure date the savings plan uses. A payment with no
 * date marked "paid during the trip" is listed under the trip: that's
 * when it's paid, even though it's saved for by departure (the pot list
 * says so). Any other undated payment stays before leaving, where it's
 * assumed due. With no departure
 * date there's no line to split on, so everything outstanding is listed
 * together. Each section is sorted by due date, undated last.
 */
export function groupPaymentsForPage(payments: Payment[], departureDate: string | null): PaymentPageGroups {
  const paid = payments.filter((p) => p.status === "paid").sort(byDueDate);
  const outstanding = payments.filter((p) => p.status !== "paid");
  if (departureDate === null) return { split: false, all: [...outstanding].sort(byDueDate), paid };
  return {
    split: true,
    beforeYouLeave: outstanding.filter((p) => !isDuringTrip(p, departureDate)).sort(byDueDate),
    duringTrip: outstanding.filter((p) => isDuringTrip(p, departureDate)).sort(byDueDate),
    paid,
  };
}
