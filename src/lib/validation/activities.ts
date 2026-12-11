import { z } from "zod";

import type { PartOfDay } from "@/lib/domain/types";

import { changeReason, checkConfirmedNeedsSource, id, infoState } from "./shared";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a YYYY-MM-DD date");
const isoTime = z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, "Use an HH:MM time");

export const partOfDay = z.enum(["morning", "afternoon", "evening"] satisfies [PartOfDay, ...PartOfDay[]]);

// Only the name is required (and the scenario, on create; a reason on
// update and delete -- creating needs none, like a stay or a movement). Every other
// field is optional and independent of the rest: a time with no date, a
// date with no place, an "evening" at 9am -- all accepted, none of them
// checked against each other (20261210090000_activities.sql).
const activityFields = z.object({
  name: z.string().trim().min(1, "Give the activity a name"),
  activityDate: isoDate.optional(),
  partOfDay: partOfDay.optional(),
  startTime: isoTime.optional(),
  locationId: id.optional(),
  budgetLineId: id.optional(),
  bookingReference: z.string().trim().optional(),
  informationState: infoState,
  sourceId: id.optional(),
  notes: z.string().trim().optional(),
});

function refineActivity(value: z.infer<typeof activityFields>, ctx: z.RefinementCtx) {
  checkConfirmedNeedsSource(ctx, value.informationState, value.sourceId, ["sourceId"]);
}

export const createActivityInput = activityFields.extend({ scenarioId: id }).superRefine(refineActivity);
export const updateActivityInput = activityFields.extend({ id, reason: changeReason }).superRefine(refineActivity);
export const deleteActivityInput = z.object({ id, reason: changeReason });

export type CreateActivityInput = z.infer<typeof createActivityInput>;
export type UpdateActivityInput = z.infer<typeof updateActivityInput>;
export type DeleteActivityInput = z.infer<typeof deleteActivityInput>;
