import type { ProposalOp, TripStatus } from "@/lib/data/types";
import type { BudgetCategory, Confidence, FlightBaggage, InfoState } from "@/lib/domain/types";
import type { ReferenceLabel } from "@/lib/proposals/review";

import { ACCOMMODATION_RATE_UNIT_LABELS } from "./accommodation-labels";
import { CATEGORY_LABELS } from "./category-labels";
import { CONFIDENCE_LABELS, CONFIDENCE_NOT_ASSESSED } from "./confidence-labels";
import { FLIGHT_BAGGAGE_LABELS, FLIGHT_OPTION_STATUS_LABELS } from "./flight-labels";
import { INFO_STATE_LABELS } from "./info-state-labels";
import { MOVEMENT_MODE_LABELS, PART_OF_DAY_LABELS, STAY_KIND_LABELS } from "./itinerary-labels";
import { REFUNDABILITY_LABELS, TIMING_LABELS } from "./payment-labels";
import { QUANTITY_UNIT_LABELS } from "./quantity-unit-labels";
import { TRIP_STATUS_LABELS } from "./trip-labels";

// Words for the /import review screen. Values are shown with the same
// labels the rest of the app uses (categories, information states, ...),
// so a proposal reads the way the row will once it's written.

export const OP_LABELS: Record<ProposalOp, string> = {
  create_source: "New source",
  create_event: "New event",
  create_scenario: "New scenario",
  create_budget_line: "New budget line",
  create_payment: "New payment",
  create_fx_rate: "New FX rate",
  update_event: "Change event",
  update_scenario: "Change scenario",
  update_budget_line: "Change budget line",
  update_payment: "Change payment",
  update_fx_rate: "Change FX rate",
  update_savings_entry: "Change savings entry",
  create_stay: "New stay",
  create_movement: "New movement",
  update_stay: "Change stay",
  update_movement: "Change movement",
  create_flight_option: "New flight option",
  create_flight_segment: "New flight segment",
  update_flight_option: "Change flight option",
  create_location: "New location",
  update_location: "Change location",
  create_accommodation_option: "New accommodation option",
  update_accommodation_option: "Change accommodation option",
  create_trip: "New trip",
  update_trip: "Change trip",
  create_activity: "New activity",
  update_activity: "Change activity",
};

const FIELD_LABELS: Record<string, string> = {
  provider: "Provider",
  tier: "Tier",
  url: "URL",
  observedOn: "Observation date",
  observedStartDate: "Observed for the stay starting",
  applicablePeriodStart: "Applies from",
  applicablePeriodEnd: "Applies until",
  notes: "Notes",
  note: "Note",
  name: "Name",
  city: "City",
  country: "Country",
  venue: "Venue",
  startDate: "Event first day",
  endDate: "Event final day",
  timezone: "Time zone",
  datesState: "Dates: information state",
  datesSource: "Dates: source",
  event: "Event",
  includesExtension: "Includes an extension",
  scenario: "Scenario",
  departureDate: "Departure date",
  returnDate: "Return date",
  travelDatesState: "Travel dates: information state",
  travelDatesSource: "Travel dates: source",
  category: "Budget category",
  description: "Description",
  amountMin: "Minimum",
  amountTarget: "Target",
  amountConservative: "Conservative",
  currency: "Currency",
  informationState: "Information state",
  source: "Source",
  confidence: "Confidence",
  quantity: "Quantity",
  quantityUnit: "Per",
  budgetLine: "Budget line",
  totalAmount: "Total amount",
  share: "Share of budget line",
  refundability: "Refundability",
  cancellationDeadline: "Cancellation deadline",
  timingType: "Timing",
  dueDate: "Due date",
  rateToUsd: "Rate to USD",
  rateDate: "Rate date",
  rateKind: "Rate kind",
  amount: "Amount (USD)",
  recordedOn: "Date",
  location: "Location",
  nights: "Nights",
  kind: "Kind",
  fromLocation: "From",
  toLocation: "To",
  departDate: "Depart date",
  departTime: "Depart time",
  arriveDate: "Arrive date",
  arriveTime: "Arrive time",
  sequence: "Order in the chain",
  mode: "Mode",
  bookingReference: "Booking reference",
  activityDate: "Day",
  partOfDay: "When in the day",
  startTime: "Time",
  label: "Label",
  fare: "Fare",
  bagFee: "Checked bag fee",
  mandatoryFees: "Mandatory fees",
  baggage: "Baggage",
  separateTickets: "Separate tickets",
  status: "Status",
  flightOption: "Flight option",
  direction: "Direction",
  segmentOrder: "Segment order",
  fromAirport: "From airport",
  toAirport: "To airport",
  fromCountry: "From country",
  toCountry: "To country",
  flightNumber: "Flight number",
  departAt: "Departs",
  arriveAt: "Arrives",
  isTechnicalStop: "Technical stop",
  stay: "Stay",
  propertyName: "Property name",
  address: "Address",
  rateAmount: "Rate",
  rateUnit: "Rate unit",
  conditionalRate: "Rate is conditional",
  undiscountedAmount: "Undiscounted amount",
  isHostel: "Hostel",
};

const RATE_KIND_LABELS: Record<string, string> = {
  observed: "Observed",
  planning_base: "Planning (base)",
  planning_conservative: "Planning (conservative)",
};

export function fieldLabel(field: string): string {
  return FIELD_LABELS[field] ?? field;
}

export function referenceText(label: ReferenceLabel | null | undefined): string {
  if (!label) return "None";
  switch (label.kind) {
    case "existing":
      return label.label;
    case "item":
      return `${label.label} (item ${label.position + 1} of this batch, ${label.status})`;
    case "unknown":
      return `Unknown (${label.id})`;
  }
}

export function formatProposalValue(field: string, value: unknown): string {
  if (value === null || value === undefined) {
    return field === "confidence" ? CONFIDENCE_NOT_ASSESSED : "None";
  }
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value !== "string") return String(value);

  switch (field) {
    case "category":
      return `${value} — ${CATEGORY_LABELS[value as BudgetCategory] ?? value}`;
    case "informationState":
    case "datesState":
    case "travelDatesState":
      return INFO_STATE_LABELS[value as InfoState] ?? value;
    case "confidence":
      return CONFIDENCE_LABELS[value as Confidence] ?? value;
    case "refundability":
      return REFUNDABILITY_LABELS[value as keyof typeof REFUNDABILITY_LABELS] ?? value;
    case "timingType":
      return TIMING_LABELS[value as keyof typeof TIMING_LABELS] ?? value;
    case "rateKind":
      return RATE_KIND_LABELS[value] ?? value;
    case "kind":
      return STAY_KIND_LABELS[value as keyof typeof STAY_KIND_LABELS] ?? value;
    case "mode":
      return MOVEMENT_MODE_LABELS[value as keyof typeof MOVEMENT_MODE_LABELS] ?? value;
    case "quantityUnit":
      return QUANTITY_UNIT_LABELS[value as keyof typeof QUANTITY_UNIT_LABELS] ?? value;
    case "baggage":
      return FLIGHT_BAGGAGE_LABELS[value as FlightBaggage] ?? value;
    case "status":
      // flight_option/accommodation_option status and trip status
      // reuse the one field name -- safe only because their value
      // sets never overlap ("candidate"/"selected"/"rejected"/"booked"
      // vs. "planning"/"confirmed"/"completed"/"cancelled"), so a value
      // never matches the wrong map.
      return (
        FLIGHT_OPTION_STATUS_LABELS[value as keyof typeof FLIGHT_OPTION_STATUS_LABELS] ??
        TRIP_STATUS_LABELS[value as TripStatus] ??
        value
      );
    case "partOfDay":
      return PART_OF_DAY_LABELS[value as keyof typeof PART_OF_DAY_LABELS] ?? value;
    case "rateUnit":
      return ACCOMMODATION_RATE_UNIT_LABELS[value as keyof typeof ACCOMMODATION_RATE_UNIT_LABELS] ?? value;
    default:
      return value;
  }
}
