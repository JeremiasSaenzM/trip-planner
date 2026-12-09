export type InfoState =
  | "confirmed"
  | "estimate"
  | "assumption"
  | "decision"
  | "pending"
  | "historical"
  | "conflicting";

export type BudgetCategory = "A" | "B" | "C" | "D" | "E" | "F" | "G" | "H" | "I" | "J";

/** How well-founded a budget line's number is (planning system 07 §8).
 * Separate from InfoState, which says what kind of claim a value is. */
export type Confidence = "low" | "medium" | "high";

/** When a payment's money goes. "paid_during_trip" is cash spent on the
 * trip itself: when is known (during the trip), the calendar date isn't. */
export type PaymentTiming =
  | "paid_now"
  | "due_on_date"
  | "pay_before_arrival"
  | "pay_at_property"
  | "paid_during_trip"
  | "unknown"
  | "optional";

export type RateKind = "observed" | "planning_base" | "planning_conservative";

/** Target is the planning reference; conservative is the financial-safety
 * test (07 §7). Minimum is neither: it's the floor of what's actually
 * been observed, viewable but never the default. Ordered low to high. */
export const BASES = ["minimum", "target", "conservative"] as const;
export type Basis = (typeof BASES)[number];

export type FlightBaggage = "included" | "paid_addon" | "not_allowed" | "unknown";

/** Per night or per stay -- the distinction matters and must not be
 * inferred from arithmetic (phase-6.6-accommodation.md). */
export type AccommodationRateUnit = "per_night" | "per_stay";

/** A stay's role in the trip -- check-event-stay-coverage.ts filters
 * on "event" specifically, which is what makes this a domain
 * discriminant rather than just a data label (contrast MovementMode,
 * in src/lib/data/types.ts, which no domain function branches on). */
export type StayKind = "event" | "independent" | "transit";

/** When in the day an activity happens, when that's known -- how the
 * traveller plans. Optional, and nothing compares it with an activity's
 * exact time: the time is a note, read only to sort within a group. */
export type PartOfDay = "morning" | "afternoon" | "evening";

/** What a budget line's quantity counts, when it has one -- a rate
 * times a count ("Paris nights (13)") rather than a flat amount. Null
 * means flat; see budget_lines_quantity_pair (06.4b migration). */
export type QuantityUnit = "night" | "day" | "person" | "item";

/** not_applicable is distinct from unknown: unknown means a fact is
 * missing and could still resolve either way; not_applicable means
 * there's nothing for this check to resolve (no event to be present
 * for, or an event with no dates yet) -- a settled state, not a gap. */
export type ConstraintStatus = "pass" | "fail" | "unknown" | "not_applicable";

export type HardConstraintResult = {
  status: ConstraintStatus;
  reasons: string[];
};

/** fail outranks unknown, which outranks pass -- a definite problem is
 * never hidden behind a merely-missing piece of information elsewhere. */
export function worstStatus(statuses: ConstraintStatus[]): ConstraintStatus {
  if (statuses.includes("fail")) return "fail";
  if (statuses.includes("unknown")) return "unknown";
  return "pass";
}
