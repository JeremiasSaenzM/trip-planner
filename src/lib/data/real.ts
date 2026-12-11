import "server-only";

import { assertWritesAllowed } from "@/lib/demo-mode";
import { createClient } from "@/lib/supabase/server";

import {
  composeDateRange,
  mapAccommodationOptionRow,
  mapActivityRow,
  mapBudgetLineRow,
  mapChangeLogRow,
  mapDecisionRow,
  mapEventRow,
  mapFlightOptionRow,
  mapFlightSegmentRow,
  mapFxRateRow,
  mapLocationRow,
  mapMovementRow,
  mapOpenItemRow,
  mapPaymentRow,
  mapProposalBatchRow,
  mapProposalItemRow,
  mapSavingsEntryRow,
  mapScenarioRow,
  mapSourceRow,
  mapStayRow,
  mapTripRow,
} from "./row-mappers";
import type { DataSource } from "./types";

// PostgREST caps one response at the project's max_rows (1000 by
// default) without saying so: a plain select("*") on a bigger table
// returns the first 1000 rows and no error. change_log is the one table
// that will get there (823 rows in December 2026), and every getter
// feeds the export, the only backup -- so each one pages, ordered by id,
// until it holds the count Postgres reported. A small table is still
// one request.
const PAGE_SIZE = 1000;

async function selectAll(table: string): Promise<Record<string, unknown>[]> {
  const supabase = await createClient();
  const rows: Record<string, unknown>[] = [];
  for (;;) {
    const { data, error, count } = await supabase
      .from(table)
      .select("*", { count: "exact" })
      .order("id")
      .range(rows.length, rows.length + PAGE_SIZE - 1);
    if (error) throw error;
    if (count === null) throw new Error(`No row count came back for ${table}.`);
    const page = data ?? [];
    rows.push(...page);
    if (rows.length >= count) return rows;
    if (page.length === 0) {
      throw new Error(`Read ${rows.length} of ${count} rows from ${table}, then an empty page.`);
    }
  }
}

// Real implementation: queries Supabase directly. Every table has an
// "owner_all" RLS policy, so these never add their own owner filter --
// the signed-in user's rows are already all Postgres will return.
//
// Not covered by Vitest: "server-only" only resolves inside Next.js's
// own bundler, not under plain Node/Vitest, so this file (and anything
// that imports it, including ./index) is exercised by hand and by the
// Vercel preview deploy, not by `npm test`. src/lib/auth.ts and
// src/lib/supabase/server.ts already follow the same pattern.
export const realDataSource: DataSource = {
  async getTrips() {
    return (await selectAll("trips")).map(mapTripRow);
  },

  async getSources() {
    return (await selectAll("sources")).map(mapSourceRow);
  },

  async getEvents() {
    return (await selectAll("events")).map(mapEventRow);
  },

  async getScenarios() {
    return (await selectAll("scenarios")).map(mapScenarioRow);
  },

  async getDecisions() {
    return (await selectAll("decisions")).map(mapDecisionRow);
  },

  async getBudgetLines() {
    return (await selectAll("budget_lines")).map(mapBudgetLineRow);
  },

  async getPayments() {
    return (await selectAll("payments")).map(mapPaymentRow);
  },

  async getSavingsEntries() {
    return (await selectAll("savings_entries")).map(mapSavingsEntryRow);
  },

  async getFxRates() {
    return (await selectAll("fx_rates")).map(mapFxRateRow);
  },

  async getOpenItems() {
    return (await selectAll("open_items")).map(mapOpenItemRow);
  },

  async getFlightOptions() {
    return (await selectAll("flight_options")).map(mapFlightOptionRow);
  },

  async getFlightSegments() {
    return (await selectAll("flight_segments")).map(mapFlightSegmentRow);
  },

  async getStays() {
    return (await selectAll("stays")).map(mapStayRow);
  },

  async getActivities() {
    return (await selectAll("activities")).map(mapActivityRow);
  },

  async getMovements() {
    return (await selectAll("movements")).map(mapMovementRow);
  },

  async getLocations() {
    return (await selectAll("locations")).map(mapLocationRow);
  },

  async getAccommodationOptions() {
    return (await selectAll("accommodation_options")).map(mapAccommodationOptionRow);
  },

  // Read-only: change_log has no owner write policy at all (only the
  // SECURITY DEFINER trigger writes it) -- this exists purely for the
  // export feature.
  async getChangeLog() {
    return (await selectAll("change_log")).map(mapChangeLogRow);
  },

  async getProposalBatches() {
    return (await selectAll("proposal_batches")).map(mapProposalBatchRow);
  },

  async getProposalItems() {
    return (await selectAll("proposal_items")).map(mapProposalItemRow);
  },

  async createTrip(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { data, error } = await supabase.from("trips").insert({ name: input.name }).select("*").single();
    if (error) throw error;
    return mapTripRow(data);
  },

  // update_trip (20261109090000_update_trip.sql) -- name and status
  // only; the travel window is updateTripTravelWindow's own, below.
  async updateTrip(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("update_trip", {
      p_id: input.id,
      p_name: input.name,
      p_status: input.status,
      p_reason: input.reason,
    });
    if (error) throw error;
    return mapTripRow(data as Record<string, unknown>);
  },

  // update_trip_travel_window (20261022090000_trip_travel_window.sql) --
  // setting the window is an UPDATE on the trip, so it needs a reason,
  // set in the same call the change_log trigger checks it in.
  async updateTripTravelWindow(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("update_trip_travel_window", {
      p_trip_id: input.tripId,
      p_departure_date: input.departureDate ?? null,
      p_return_date: input.returnDate ?? null,
      p_travel_dates_state: input.travelDatesState,
      p_travel_dates_source_id: input.travelDatesSourceId ?? null,
      p_reason: input.reason,
    });
    if (error) throw error;
    return mapTripRow(data as Record<string, unknown>);
  },

  async createEvent(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("events")
      .insert({
        trip_id: input.tripId,
        name: input.name,
        city: input.city ?? null,
        country: input.country ?? null,
        venue: input.venue ?? null,
        start_date: input.startDate ?? null,
        end_date: input.endDate ?? null,
        timezone: input.timezone ?? null,
        dates_state: input.datesState,
        dates_source_id: input.datesSourceId ?? null,
      })
      .select("*")
      .single();
    if (error) throw error;
    return mapEventRow(data);
  },

  // Edits go through update_event
  // (20261104090000_rename_competitions_to_events.sql), same reason as
  // updateSavingsEntry below: the reason has to be set in the same call.
  async updateEvent(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("update_event", {
      p_id: input.id,
      p_name: input.name,
      p_city: input.city ?? null,
      p_country: input.country ?? null,
      p_venue: input.venue ?? null,
      p_start_date: input.startDate ?? null,
      p_end_date: input.endDate ?? null,
      p_timezone: input.timezone ?? null,
      p_dates_state: input.datesState,
      p_dates_source_id: input.datesSourceId ?? null,
      p_reason: input.reason,
    });
    if (error) throw error;
    return mapEventRow(data as Record<string, unknown>);
  },

  async createScenario(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("scenarios")
      .insert({
        trip_id: input.tripId,
        name: input.name,
        event_id: input.eventId ?? null,
        includes_extension: input.includesExtension,
        notes: input.notes ?? null,
        departure_date: input.departureDate ?? null,
        return_date: input.returnDate ?? null,
        travel_dates_source_id: input.travelDatesSourceId ?? null,
      })
      .select("*")
      .single();
    if (error) throw error;
    return mapScenarioRow(data);
  },

  async updateScenario(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("update_scenario", {
      p_id: input.id,
      p_name: input.name,
      p_event_id: input.eventId ?? null,
      p_departure_date: input.departureDate ?? null,
      p_return_date: input.returnDate ?? null,
      p_travel_dates_state: input.travelDatesState,
      p_travel_dates_source_id: input.travelDatesSourceId ?? null,
      p_reason: input.reason,
    });
    if (error) throw error;
    return mapScenarioRow(data as Record<string, unknown>);
  },

  async deleteScenario(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { error } = await supabase.rpc("delete_scenario", {
      p_id: input.id,
      p_reason: input.reason,
    });
    if (error) throw error;
  },

  async deleteScenarioCascade(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { error } = await supabase.rpc("delete_scenario_cascade", {
      p_id: input.id,
      p_reason: input.reason,
    });
    if (error) throw error;
  },

  // A new entry has nothing prior to justify changing, so change_log's
  // trigger doesn't require a reason for it -- this stays a plain
  // insert, with currency hardcoded to "USD" (see savings-entries.ts's
  // own doc comment on why the form never asks for one).
  async recordSavingsEntry(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("savings_entries")
      .insert({
        trip_id: input.tripId,
        amount: input.amount,
        currency: "USD",
        recorded_on: input.recordedOn,
        note: input.note ?? null,
      })
      .select("*")
      .single();
    if (error) throw error;
    return mapSavingsEntryRow(data);
  },

  // Edits and deletes go through RPCs (20261014200000_savings_entries_writes.sql)
  // that set app.change_reason in the same call the trigger checks it
  // in -- a plain .update()/.delete() has no way to do that, since
  // PostgREST runs each request as a single statement.
  async updateSavingsEntry(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("update_savings_entry", {
      p_id: input.id,
      p_amount: input.amount,
      p_recorded_on: input.recordedOn,
      p_note: input.note ?? null,
      p_reason: input.reason,
    });
    if (error) throw error;
    return mapSavingsEntryRow(data as Record<string, unknown>);
  },

  async deleteSavingsEntry(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { error } = await supabase.rpc("delete_savings_entry", {
      p_id: input.id,
      p_reason: input.reason,
    });
    if (error) throw error;
  },

  // create_payment (20261015093000_payments_writes.sql) does both
  // inserts (the payment, and -- when no budgetLineId is given -- its
  // new budget line) in one call, so they succeed or fail together.
  async createPayment(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("create_payment", {
      p_trip_id: input.tripId,
      p_scenario_id: input.scenarioId ?? null,
      p_budget_line_id: input.budgetLineId ?? null,
      p_category: input.category ?? null,
      p_description: input.description,
      p_currency: input.currency,
      p_total_amount: input.totalAmount ?? null,
      p_share: input.share ?? null,
      p_refundability: input.refundability,
      p_cancellation_deadline: input.cancellationDeadline ?? null,
      p_timing_type: input.timingType,
      p_due_date: input.dueDate ?? null,
    });
    if (error) throw error;
    return mapPaymentRow(data as Record<string, unknown>);
  },

  async recordPayment(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("record_payment", {
      p_payment_id: input.paymentId,
      p_amount: input.amount,
      p_paid_on: input.paidOn,
      p_settles: input.settles,
      p_closes_line: input.closesLine,
      p_from_savings: input.fromSavings,
      p_reason: input.reason,
    });
    if (error) throw error;
    return mapPaymentRow(data as Record<string, unknown>);
  },

  async setPaymentPaidOn(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("set_payment_paid_on", {
      p_payment_id: input.paymentId,
      p_paid_on: input.paidOn,
      p_reason: input.reason,
    });
    if (error) throw error;
    return mapPaymentRow(data as Record<string, unknown>);
  },

  async updatePaymentStatus(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("update_payment_status", {
      p_payment_id: input.paymentId,
      p_status: input.status,
      p_total_amount: input.totalAmount ?? null,
      p_share: input.share ?? null,
      p_reason: input.reason,
    });
    if (error) throw error;
    return mapPaymentRow(data as Record<string, unknown>);
  },

  async updatePaymentDetails(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("update_payment_details", {
      p_payment_id: input.paymentId,
      p_description: input.description,
      p_total_amount: input.totalAmount ?? null,
      p_share: input.share ?? null,
      p_currency: input.currency,
      p_due_date: input.dueDate ?? null,
      p_cancellation_deadline: input.cancellationDeadline ?? null,
      p_dates_state: input.datesState,
      p_dates_source_id: input.datesSourceId ?? null,
      p_timing_type: input.timingType,
      p_information_state: input.informationState,
      p_source_id: input.sourceId ?? null,
      p_refundability: input.refundability,
      p_reason: input.reason,
    });
    if (error) throw error;
    return mapPaymentRow(data as Record<string, unknown>);
  },

  async deletePayment(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { error } = await supabase.rpc("delete_payment", {
      p_payment_id: input.paymentId,
      p_reason: input.reason,
    });
    if (error) throw error;
  },

  // A plain insert (sources' own change_log trigger needs no reason for
  // one, and there's no edit/delete RPC for sources yet -- see
  // CLAUDE.md's Phase 7 backlog). composeDateRange turns whichever of
  // start/end were given into the daterange literal the column expects.
  async createSource(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("sources")
      .insert({
        provider: input.provider,
        tier: input.tier,
        url: input.url ?? null,
        observed_on: input.observedOn,
        applicable_period: composeDateRange(input.applicablePeriodStart, input.applicablePeriodEnd),
        notes: input.notes ?? null,
      })
      .select("*")
      .single();
    if (error) throw error;
    return mapSourceRow(data);
  },

  // Also a plain insert -- unlike create_payment, there's no second
  // table involved, so no RPC is needed just for atomicity.
  async createBudgetLine(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("budget_lines")
      .insert({
        trip_id: input.tripId,
        scenario_id: input.scenarioId ?? null,
        category: input.category,
        description: input.description,
        amount_min: input.amountMin,
        amount_target: input.amountTarget,
        amount_conservative: input.amountConservative,
        currency: input.currency,
        information_state: input.informationState,
        source_id: input.sourceId ?? null,
        notes: input.notes ?? null,
        confidence: input.confidence ?? null,
        quantity: input.quantity ?? null,
        quantity_unit: input.quantityUnit ?? null,
      })
      .select("*")
      .single();
    if (error) throw error;
    return mapBudgetLineRow(data);
  },

  async updateBudgetLine(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("update_budget_line", {
      p_id: input.id,
      p_category: input.category,
      p_description: input.description,
      p_amount_min: input.amountMin,
      p_amount_target: input.amountTarget,
      p_amount_conservative: input.amountConservative,
      p_currency: input.currency,
      p_information_state: input.informationState,
      p_source_id: input.sourceId ?? null,
      p_notes: input.notes ?? null,
      p_confidence: input.confidence ?? null,
      p_quantity: input.quantity ?? null,
      p_quantity_unit: input.quantityUnit ?? null,
      p_reason: input.reason,
    });
    if (error) throw error;
    return mapBudgetLineRow(data as Record<string, unknown>);
  },

  async closeBudgetLine(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("close_budget_line", {
      p_budget_line_id: input.id,
      p_closed_on: input.closedOn,
      p_reason: input.reason,
    });
    if (error) throw error;
    return mapBudgetLineRow(data as Record<string, unknown>);
  },

  async reopenBudgetLine(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("reopen_budget_line", {
      p_budget_line_id: input.id,
      p_reason: input.reason,
    });
    if (error) throw error;
    return mapBudgetLineRow(data as Record<string, unknown>);
  },

  async deleteBudgetLine(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { error } = await supabase.rpc("delete_budget_line", {
      p_id: input.id,
      p_with_payments: input.withPayments,
      p_reason: input.reason,
    });
    if (error) throw error;
  },

  async createFxRate(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("fx_rates")
      .insert({
        currency: input.currency,
        rate_to_usd: input.rateToUsd,
        rate_date: input.rateDate,
        rate_kind: input.rateKind,
        information_state: input.informationState,
        source_id: input.sourceId,
      })
      .select("*")
      .single();
    if (error) throw error;
    return mapFxRateRow(data);
  },

  async updateFxRate(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("update_fx_rate", {
      p_id: input.id,
      p_currency: input.currency,
      p_rate_to_usd: input.rateToUsd,
      p_rate_date: input.rateDate,
      p_rate_kind: input.rateKind,
      p_information_state: input.informationState,
      p_source_id: input.sourceId,
      p_reason: input.reason,
    });
    if (error) throw error;
    return mapFxRateRow(data as Record<string, unknown>);
  },

  // Also a plain insert -- nothing existed before to justify changing,
  // same reasoning as createBudgetLine.
  async createStay(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("stays")
      .insert({
        scenario_id: input.scenarioId,
        location_id: input.locationId,
        start_date: input.startDate,
        nights: input.nights,
        kind: input.kind,
        budget_line_id: input.budgetLineId ?? null,
        information_state: input.informationState,
        source_id: input.sourceId ?? null,
        notes: input.notes ?? null,
        flight_option_id: input.flightOptionId ?? null,
      })
      .select("*")
      .single();
    if (error) throw error;
    return mapStayRow(data);
  },

  async updateStay(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("update_stay", {
      p_id: input.id,
      p_location_id: input.locationId,
      p_start_date: input.startDate,
      p_nights: input.nights,
      p_kind: input.kind,
      p_budget_line_id: input.budgetLineId ?? null,
      p_information_state: input.informationState,
      p_source_id: input.sourceId ?? null,
      p_notes: input.notes ?? null,
      p_flight_option_id: input.flightOptionId ?? null,
      p_reason: input.reason,
    });
    if (error) throw error;
    return mapStayRow(data as Record<string, unknown>);
  },

  async deleteStay(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { error } = await supabase.rpc("delete_stay", {
      p_id: input.id,
      p_reason: input.reason,
    });
    if (error) throw error;
  },

  // An RPC rather than createStay's plain insert, so the name is trimmed
  // and checked with a readable message. No reason, the same as a stay.
  async createActivity(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("create_activity", {
      p_scenario_id: input.scenarioId,
      p_name: input.name,
      p_activity_date: input.activityDate ?? null,
      p_part_of_day: input.partOfDay ?? null,
      p_start_time: input.startTime ?? null,
      p_location_id: input.locationId ?? null,
      p_budget_line_id: input.budgetLineId ?? null,
      p_booking_reference: input.bookingReference ?? null,
      p_information_state: input.informationState,
      p_source_id: input.sourceId ?? null,
      p_notes: input.notes ?? null,
    });
    if (error) throw error;
    return mapActivityRow(data as Record<string, unknown>);
  },

  async updateActivity(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("update_activity", {
      p_id: input.id,
      p_name: input.name,
      p_activity_date: input.activityDate ?? null,
      p_part_of_day: input.partOfDay ?? null,
      p_start_time: input.startTime ?? null,
      p_location_id: input.locationId ?? null,
      p_budget_line_id: input.budgetLineId ?? null,
      p_booking_reference: input.bookingReference ?? null,
      p_information_state: input.informationState,
      p_source_id: input.sourceId ?? null,
      p_notes: input.notes ?? null,
      p_reason: input.reason,
    });
    if (error) throw error;
    return mapActivityRow(data as Record<string, unknown>);
  },

  async deleteActivity(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { error } = await supabase.rpc("delete_activity", {
      p_id: input.id,
      p_reason: input.reason,
    });
    if (error) throw error;
  },

  async createMovement(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("movements")
      .insert({
        scenario_id: input.scenarioId,
        sequence: input.sequence,
        from_location_id: input.fromLocationId,
        to_location_id: input.toLocationId,
        depart_date: input.departDate,
        depart_time: input.departTime ?? null,
        arrive_date: input.arriveDate,
        arrive_time: input.arriveTime ?? null,
        mode: input.mode,
        budget_line_id: input.budgetLineId ?? null,
        booking_reference: input.bookingReference ?? null,
        information_state: input.informationState,
        source_id: input.sourceId ?? null,
        notes: input.notes ?? null,
        flight_option_id: input.flightOptionId ?? null,
      })
      .select("*")
      .single();
    if (error) throw error;
    return mapMovementRow(data);
  },

  async updateMovement(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("update_movement", {
      p_id: input.id,
      p_sequence: input.sequence,
      p_from_location_id: input.fromLocationId,
      p_to_location_id: input.toLocationId,
      p_depart_date: input.departDate,
      p_depart_time: input.departTime ?? null,
      p_arrive_date: input.arriveDate,
      p_arrive_time: input.arriveTime ?? null,
      p_mode: input.mode,
      p_budget_line_id: input.budgetLineId ?? null,
      p_booking_reference: input.bookingReference ?? null,
      p_information_state: input.informationState,
      p_source_id: input.sourceId ?? null,
      p_notes: input.notes ?? null,
      p_flight_option_id: input.flightOptionId ?? null,
      p_reason: input.reason,
    });
    if (error) throw error;
    return mapMovementRow(data as Record<string, unknown>);
  },

  async deleteMovement(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { error } = await supabase.rpc("delete_movement", {
      p_id: input.id,
      p_reason: input.reason,
    });
    if (error) throw error;
  },

  // Also a plain insert -- same reasoning as createStay/createBudgetLine.
  async createLocation(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("locations")
      .insert({
        name: input.name,
        timezone: input.timezone ?? null,
        notes: input.notes ?? null,
      })
      .select("*")
      .single();
    if (error) throw error;
    return mapLocationRow(data);
  },

  async updateLocation(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("update_location", {
      p_id: input.id,
      p_name: input.name,
      p_timezone: input.timezone ?? null,
      p_notes: input.notes ?? null,
      p_reason: input.reason,
    });
    if (error) throw error;
    return mapLocationRow(data as Record<string, unknown>);
  },

  // The FK (locations referenced by stays/movements, no cascade or
  // set-null) is what makes this safe to offer at all: delete_location
  // refuses, naming the referencing row, rather than letting a bare
  // foreign-key violation surface (20261029090100).
  async deleteLocation(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { error } = await supabase.rpc("delete_location", {
      p_id: input.id,
      p_reason: input.reason,
    });
    if (error) throw error;
  },

  // Plain insert -- every option starts life as a candidate, same
  // reasoning as createStay/createMovement (20261028090000).
  async createFlightOption(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("flight_options")
      .insert({
        scenario_id: input.scenarioId,
        label: input.label,
        fare: input.fare,
        bag_fee: input.bagFee,
        mandatory_fees: input.mandatoryFees,
        currency: input.currency,
        information_state: input.informationState,
        source_id: input.sourceId,
        observed_on: input.observedOn,
        baggage: input.baggage,
        separate_tickets: input.separateTickets,
        refundability: input.refundability,
        notes: input.notes ?? null,
      })
      .select("*")
      .single();
    if (error) throw error;
    return mapFlightOptionRow(data);
  },

  async updateFlightOption(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("update_flight_option", {
      p_id: input.id,
      p_label: input.label,
      p_fare: input.fare,
      p_bag_fee: input.bagFee,
      p_mandatory_fees: input.mandatoryFees,
      p_currency: input.currency,
      p_information_state: input.informationState,
      p_source_id: input.sourceId,
      p_observed_on: input.observedOn,
      p_baggage: input.baggage,
      p_separate_tickets: input.separateTickets,
      p_refundability: input.refundability,
      p_status: input.status,
      p_booking_reference: input.bookingReference ?? null,
      p_notes: input.notes ?? null,
      p_reason: input.reason,
    });
    if (error) throw error;
    return mapFlightOptionRow(data as Record<string, unknown>);
  },

  async deleteFlightOption(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { error } = await supabase.rpc("delete_flight_option", {
      p_id: input.id,
      p_reason: input.reason,
    });
    if (error) throw error;
  },

  // Plain insert -- every option starts life as a candidate, same
  // reasoning as createFlightOption.
  async createAccommodationOption(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("accommodation_options")
      .insert({
        stay_id: input.stayId,
        label: input.label,
        property_name: input.propertyName,
        address: input.address ?? null,
        rate_amount: input.rateAmount,
        rate_unit: input.rateUnit,
        nights: input.nights,
        mandatory_fees: input.mandatoryFees,
        currency: input.currency,
        refundability: input.refundability,
        cancellation_deadline: input.cancellationDeadline ?? null,
        booking_reference: input.bookingReference ?? null,
        conditional_rate: input.conditionalRate,
        undiscounted_amount: input.undiscountedAmount ?? null,
        is_hostel: input.isHostel,
        source_id: input.sourceId,
        observed_on: input.observedOn,
        observed_start_date: input.observedStartDate ?? null,
        information_state: input.informationState,
        notes: input.notes ?? null,
      })
      .select("*")
      .single();
    if (error) throw error;
    return mapAccommodationOptionRow(data);
  },

  async updateAccommodationOption(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("update_accommodation_option", {
      p_id: input.id,
      p_label: input.label,
      p_property_name: input.propertyName,
      p_address: input.address ?? null,
      p_rate_amount: input.rateAmount,
      p_rate_unit: input.rateUnit,
      p_nights: input.nights,
      p_mandatory_fees: input.mandatoryFees,
      p_currency: input.currency,
      p_status: input.status,
      p_refundability: input.refundability,
      p_cancellation_deadline: input.cancellationDeadline ?? null,
      p_booking_reference: input.bookingReference ?? null,
      p_conditional_rate: input.conditionalRate,
      p_undiscounted_amount: input.undiscountedAmount ?? null,
      p_is_hostel: input.isHostel,
      p_source_id: input.sourceId,
      p_observed_on: input.observedOn,
      p_observed_start_date: input.observedStartDate ?? null,
      p_information_state: input.informationState,
      p_notes: input.notes ?? null,
      p_reason: input.reason,
    });
    if (error) throw error;
    return mapAccommodationOptionRow(data as Record<string, unknown>);
  },

  async deleteAccommodationOption(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { error } = await supabase.rpc("delete_accommodation_option", {
      p_id: input.id,
      p_reason: input.reason,
    });
    if (error) throw error;
  },

  // A segment is small enough to delete and re-add rather than edit --
  // no updateFlightSegment, matching there being no update_flight_segment
  // RPC (20261028090000).
  async createFlightSegment(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("flight_segments")
      .insert({
        flight_option_id: input.flightOptionId,
        direction: input.direction,
        segment_order: input.segmentOrder,
        from_airport: input.fromAirport,
        to_airport: input.toAirport,
        from_country: input.fromCountry,
        to_country: input.toCountry,
        flight_number: input.flightNumber ?? null,
        depart_at: input.departAt,
        arrive_at: input.arriveAt,
        is_technical_stop: input.isTechnicalStop,
      })
      .select("*")
      .single();
    if (error) throw error;
    return mapFlightSegmentRow(data);
  },

  async deleteFlightSegment(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { error } = await supabase.rpc("delete_flight_segment", {
      p_id: input.id,
      p_reason: input.reason,
    });
    if (error) throw error;
  },

  // Import proposals (20261021090000_import_proposals.sql). Saving a
  // batch is one RPC so its items land together or not at all; approving
  // runs the proposed write and marks the item in one transaction, with
  // change_log recording actor 'claude' and the proposal's own reason.
  async createProposalBatch(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("create_proposal_batch", {
      p_trip_id: input.tripId,
      p_note: input.note ?? null,
      p_raw_text: input.rawText,
      p_items: input.items,
    });
    if (error) throw error;
    return data as string;
  },

  async approveProposal(itemId) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("approve_proposal", { p_item_id: itemId });
    if (error) throw error;
    return mapProposalItemRow(data as Record<string, unknown>);
  },

  async rejectProposal(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("reject_proposal", {
      p_item_id: input.itemId,
      p_reason: input.reason,
      p_cascade: input.cascade,
    });
    if (error) throw error;
    return data as number;
  },

  async closeProposalBatch(input) {
    assertWritesAllowed();
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("close_proposal_batch", {
      p_batch_id: input.batchId,
      p_reason: input.reason,
    });
    if (error) throw error;
    return data as number;
  },
};
