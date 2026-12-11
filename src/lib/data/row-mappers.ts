// Row mappers: one per table, from the snake_case row Postgres returns
// to the camelCase type the app uses. Kept out of real.ts (which is
// "server-only" and can't load under Vitest) so export-coverage.test.ts
// can check that each one carries every column the export should.

import type {
  AccommodationOption,
  Activity,
  BudgetLine,
  ChangeLogEntry,
  Decision,
  FlightOption,
  FlightSegment,
  FxRate,
  Location,
  Movement,
  OpenItem,
  Payment,
  ProposalBatch,
  ProposalItem,
  SavingsEntry,
  Scenario,
  Source,
  Stay,
  Trip,
  TripEvent,
} from "./types";

// Shared by the getters below and by the matching create* methods, so a
// freshly-inserted row and a row fetched later map to the same shape.
export function mapTripRow(row: Record<string, unknown>): Trip {
  return {
    id: row.id as string,
    name: row.name as string,
    status: row.status as Trip["status"],
    departureDate: row.departure_date as string | null,
    returnDate: row.return_date as string | null,
    travelDatesState: row.travel_dates_state as Trip["travelDatesState"],
    travelDatesSourceId: row.travel_dates_source_id as string | null,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

export function mapEventRow(row: Record<string, unknown>): TripEvent {
  return {
    id: row.id as string,
    tripId: row.trip_id as string,
    name: row.name as string,
    city: row.city as string | null,
    country: row.country as string | null,
    venue: row.venue as string | null,
    startDate: row.start_date as string | null,
    endDate: row.end_date as string | null,
    timezone: row.timezone as string | null,
    datesState: row.dates_state as TripEvent["datesState"],
    datesSourceId: row.dates_source_id as string | null,
    isSelected: row.is_selected as boolean,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

// Postgres sends a daterange column back as its literal text form, e.g.
// "[2027-01-01,2027-02-01)" -- either bound can be empty (unbounded), and
// the whole value can be null (no period given at all).
export function parseDateRange(value: string | null): Source["applicablePeriod"] {
  if (!value) return null;
  const match = /^[[(]([^,]*),([^,]*)[\])]$/.exec(value);
  if (!match) return null;
  return { start: match[1] || null, end: match[2] || null };
}

// The inverse, for writing: composes whichever of start/end were given
// into the same literal form Postgres expects on insert. Both empty
// means "no period at all" (null), not an empty range.
export function composeDateRange(start: string | undefined, end: string | undefined): string | null {
  if (!start && !end) return null;
  return `[${start ?? ""},${end ?? ""})`;
}

export function mapSourceRow(row: Record<string, unknown>): Source {
  return {
    id: row.id as string,
    provider: row.provider as string,
    tier: row.tier as number,
    url: row.url as string | null,
    observedOn: row.observed_on as string,
    applicablePeriod: parseDateRange(row.applicable_period as string | null),
    notes: row.notes as string | null,
    createdAt: row.created_at as string,
  };
}

export function mapFxRateRow(row: Record<string, unknown>): FxRate {
  return {
    id: row.id as string,
    currency: row.currency as string,
    rateToUsd: row.rate_to_usd as number,
    rateDate: row.rate_date as string,
    rateKind: row.rate_kind as FxRate["rateKind"],
    informationState: row.information_state as FxRate["informationState"],
    sourceId: row.source_id as string,
  };
}

export function mapScenarioRow(row: Record<string, unknown>): Scenario {
  return {
    id: row.id as string,
    tripId: row.trip_id as string,
    name: row.name as string,
    eventId: row.event_id as string | null,
    includesExtension: row.includes_extension as boolean,
    notes: row.notes as string | null,
    departureDate: row.departure_date as string | null,
    returnDate: row.return_date as string | null,
    travelDatesState: row.travel_dates_state as Scenario["travelDatesState"],
    travelDatesSourceId: row.travel_dates_source_id as string | null,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

export function mapSavingsEntryRow(row: Record<string, unknown>): SavingsEntry {
  return {
    id: row.id as string,
    tripId: row.trip_id as string,
    amount: row.amount as number,
    currency: row.currency as SavingsEntry["currency"],
    recordedOn: row.recorded_on as string,
    note: row.note as string | null,
    createdAt: row.created_at as string,
  };
}

export function mapDecisionRow(row: Record<string, unknown>): Decision {
  return {
    id: row.id as string,
    tripId: row.trip_id as string,
    eventId: row.event_id as string | null,
    title: row.title as string,
    rationale: row.rationale as string | null,
    decidedOn: row.decided_on as string,
    decidedBy: row.decided_by as Decision["decidedBy"],
    reversible: row.reversible as boolean,
    supersededBy: row.superseded_by as string | null,
    sourceId: row.source_id as string | null,
    createdAt: row.created_at as string,
  };
}

export function mapBudgetLineRow(row: Record<string, unknown>): BudgetLine {
  return {
    id: row.id as string,
    tripId: row.trip_id as string,
    scenarioId: row.scenario_id as string | null,
    category: row.category as BudgetLine["category"],
    description: row.description as string,
    amountMin: row.amount_min as number,
    amountTarget: row.amount_target as number,
    amountConservative: row.amount_conservative as number,
    currency: row.currency as string,
    informationState: row.information_state as BudgetLine["informationState"],
    sourceId: row.source_id as string | null,
    notes: row.notes as string | null,
    confidence: row.confidence as BudgetLine["confidence"],
    quantity: row.quantity as number | null,
    quantityUnit: row.quantity_unit as BudgetLine["quantityUnit"],
    autoCreated: row.auto_created as boolean,
    closedOn: row.closed_on as string | null,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

export function mapLocationRow(row: Record<string, unknown>): Location {
  return {
    id: row.id as string,
    ownerId: row.owner_id as string,
    name: row.name as string,
    timezone: row.timezone as string | null,
    notes: row.notes as string | null,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

export function mapStayRow(row: Record<string, unknown>): Stay {
  return {
    id: row.id as string,
    scenarioId: row.scenario_id as string,
    locationId: row.location_id as string,
    startDate: row.start_date as string,
    nights: row.nights as number,
    kind: row.kind as Stay["kind"],
    budgetLineId: row.budget_line_id as string | null,
    informationState: row.information_state as Stay["informationState"],
    sourceId: row.source_id as string | null,
    notes: row.notes as string | null,
    flightOptionId: row.flight_option_id as string | null,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

export function mapActivityRow(row: Record<string, unknown>): Activity {
  return {
    id: row.id as string,
    scenarioId: row.scenario_id as string,
    name: row.name as string,
    activityDate: row.activity_date as string | null,
    partOfDay: row.part_of_day as Activity["partOfDay"],
    startTime: row.start_time as string | null,
    locationId: row.location_id as string | null,
    budgetLineId: row.budget_line_id as string | null,
    bookingReference: row.booking_reference as string | null,
    informationState: row.information_state as Activity["informationState"],
    sourceId: row.source_id as string | null,
    notes: row.notes as string | null,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

export function mapMovementRow(row: Record<string, unknown>): Movement {
  return {
    id: row.id as string,
    scenarioId: row.scenario_id as string,
    sequence: row.sequence as number,
    fromLocationId: row.from_location_id as string,
    toLocationId: row.to_location_id as string,
    departDate: row.depart_date as string,
    departTime: row.depart_time as string | null,
    arriveDate: row.arrive_date as string,
    arriveTime: row.arrive_time as string | null,
    mode: row.mode as Movement["mode"],
    budgetLineId: row.budget_line_id as string | null,
    bookingReference: row.booking_reference as string | null,
    informationState: row.information_state as Movement["informationState"],
    sourceId: row.source_id as string | null,
    notes: row.notes as string | null,
    flightOptionId: row.flight_option_id as string | null,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

export function mapFlightOptionRow(row: Record<string, unknown>): FlightOption {
  return {
    id: row.id as string,
    scenarioId: row.scenario_id as string,
    label: row.label as string,
    status: row.status as FlightOption["status"],
    fare: row.fare as number,
    bagFee: row.bag_fee as number,
    mandatoryFees: row.mandatory_fees as number,
    currency: row.currency as string,
    informationState: row.information_state as FlightOption["informationState"],
    sourceId: row.source_id as string,
    observedOn: row.observed_on as string,
    baggage: row.baggage as FlightOption["baggage"],
    separateTickets: row.separate_tickets as boolean,
    refundability: row.refundability as FlightOption["refundability"],
    bookingReference: row.booking_reference as string | null,
    notes: row.notes as string | null,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

export function mapAccommodationOptionRow(row: Record<string, unknown>): AccommodationOption {
  return {
    id: row.id as string,
    stayId: row.stay_id as string,
    label: row.label as string,
    propertyName: row.property_name as string,
    address: row.address as string | null,
    rateAmount: row.rate_amount as number,
    rateUnit: row.rate_unit as AccommodationOption["rateUnit"],
    nights: row.nights as number,
    mandatoryFees: row.mandatory_fees as number,
    currency: row.currency as string,
    status: row.status as AccommodationOption["status"],
    refundability: row.refundability as AccommodationOption["refundability"],
    cancellationDeadline: row.cancellation_deadline as string | null,
    bookingReference: row.booking_reference as string | null,
    conditionalRate: row.conditional_rate as boolean,
    undiscountedAmount: row.undiscounted_amount as number | null,
    isHostel: row.is_hostel as boolean,
    sourceId: row.source_id as string,
    observedOn: row.observed_on as string,
    observedStartDate: row.observed_start_date as string | null,
    informationState: row.information_state as AccommodationOption["informationState"],
    notes: row.notes as string | null,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

export function mapFlightSegmentRow(row: Record<string, unknown>): FlightSegment {
  return {
    id: row.id as string,
    flightOptionId: row.flight_option_id as string,
    direction: row.direction as FlightSegment["direction"],
    segmentOrder: row.segment_order as number,
    fromAirport: row.from_airport as string,
    toAirport: row.to_airport as string,
    fromCountry: row.from_country as string,
    toCountry: row.to_country as string,
    flightNumber: row.flight_number as string | null,
    departAt: row.depart_at as string,
    arriveAt: row.arrive_at as string,
    isTechnicalStop: row.is_technical_stop as boolean,
    createdAt: row.created_at as string,
  };
}

export function mapProposalItemRow(row: Record<string, unknown>): ProposalItem {
  return {
    id: row.id as string,
    batchId: row.batch_id as string,
    position: row.position as number,
    ref: row.ref as string | null,
    op: row.op as ProposalItem["op"],
    targetId: row.target_id as string | null,
    payload: row.payload,
    dependsOn: row.depends_on as number[],
    reason: row.reason as string,
    status: row.status as ProposalItem["status"],
    decisionReason: row.decision_reason as string | null,
    decidedAt: row.decided_at as string | null,
    resultId: row.result_id as string | null,
    createdAt: row.created_at as string,
  };
}

export function mapPaymentRow(row: Record<string, unknown>): Payment {
  return {
    id: row.id as string,
    budgetLineId: row.budget_line_id as string,
    scenarioId: row.scenario_id as string | null,
    description: row.description as string,
    // Exactly one of the two is set (payments_share_or_total).
    totalAmount: row.total_amount === null ? null : Number(row.total_amount),
    share: row.share === null ? null : Number(row.share),
    paidAmount: row.paid_amount as number,
    paidOn: row.paid_on as string | null,
    paidFromSavings: Number(row.paid_from_savings ?? 0),
    currency: row.currency as string,
    dueDate: row.due_date as string | null,
    cancellationDeadline: row.cancellation_deadline as string | null,
    datesState: row.dates_state as Payment["datesState"],
    datesSourceId: row.dates_source_id as string | null,
    timingType: row.timing_type as Payment["timingType"],
    status: row.status as Payment["status"],
    informationState: row.information_state as Payment["informationState"],
    sourceId: row.source_id as string | null,
    refundability: row.refundability as Payment["refundability"],
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}


export function mapOpenItemRow(row: Record<string, unknown>): OpenItem {
  return {
    id: row.id as OpenItem["id"],
    tripId: row.trip_id as OpenItem["tripId"],
    eventId: row.event_id as OpenItem["eventId"],
    title: row.title as OpenItem["title"],
    description: row.description as OpenItem["description"],
    dueDate: row.due_date as OpenItem["dueDate"],
    datesState: row.dates_state as OpenItem["datesState"],
    datesSourceId: row.dates_source_id as OpenItem["datesSourceId"],
    category: row.category as OpenItem["category"],
    status: row.status as OpenItem["status"],
    relatedBudgetLineId: row.related_budget_line_id as OpenItem["relatedBudgetLineId"],
    relatedPaymentId: row.related_payment_id as OpenItem["relatedPaymentId"],
    createdAt: row.created_at as OpenItem["createdAt"],
    resolvedAt: row.resolved_at as OpenItem["resolvedAt"],
  };
}

export function mapChangeLogRow(row: Record<string, unknown>): ChangeLogEntry {
  return {
    id: row.id as ChangeLogEntry["id"],
    tableName: row.table_name as ChangeLogEntry["tableName"],
    rowId: row.row_id as ChangeLogEntry["rowId"],
    action: row.action as ChangeLogEntry["action"],
    oldData: row.old_data as ChangeLogEntry["oldData"],
    newData: row.new_data as ChangeLogEntry["newData"],
    reason: row.reason as ChangeLogEntry["reason"],
    actor: row.actor as ChangeLogEntry["actor"],
    changedAt: row.changed_at as ChangeLogEntry["changedAt"],
    changedBy: row.changed_by as ChangeLogEntry["changedBy"],
  };
}

export function mapProposalBatchRow(row: Record<string, unknown>): ProposalBatch {
  return {
    id: row.id as ProposalBatch["id"],
    tripId: row.trip_id as ProposalBatch["tripId"],
    note: row.note as ProposalBatch["note"],
    rawText: row.raw_text as ProposalBatch["rawText"],
    createdAt: row.created_at as ProposalBatch["createdAt"],
  };
}
