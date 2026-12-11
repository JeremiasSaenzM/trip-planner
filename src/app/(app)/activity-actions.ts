"use server";

import { revalidatePath } from "next/cache";

import { dataSource } from "@/lib/data";
import { translatePostgresError } from "@/lib/data/error-messages";
import { createActivityInput, deleteActivityInput, updateActivityInput } from "@/lib/validation/activities";

import type { FormActionState } from "./form-action-state";
import { initialFormActionState } from "./form-action-state";
import { resolveOptionalLocationId } from "./location-actions";
import { firstIssueMessage, optionalText } from "./server-action-helpers";
import { resolveSourceId } from "./source-actions";

// Server Actions behind the Scenario Overview page's Activities card
// (activity-write-ui.tsx). All three go through RPCs; update and delete
// take a reason, create doesn't (20261211090000_activity_create_without_reason.sql).
function revalidateAll() {
  revalidatePath("/scenario");
}

// The fields every activity form submits, read the same way for create
// and update. Each optional one is undefined when left empty.
function activityFields(formData: FormData) {
  return {
    name: formData.get("name"),
    activityDate: optionalText(formData.get("activityDate")),
    partOfDay: optionalText(formData.get("partOfDay")),
    startTime: optionalText(formData.get("startTime")),
    budgetLineId: optionalText(formData.get("budgetLineId")),
    bookingReference: optionalText(formData.get("bookingReference")),
    informationState: formData.get("informationState"),
    notes: optionalText(formData.get("notes")),
  };
}

async function resolveLinks(formData: FormData): Promise<{ sourceId?: string; locationId?: string }> {
  return {
    sourceId: await resolveSourceId(formData, "source"),
    locationId: await resolveOptionalLocationId(formData, "location"),
  };
}

export async function createActivity(_previous: FormActionState, formData: FormData): Promise<FormActionState> {
  let links: { sourceId?: string; locationId?: string };
  try {
    links = await resolveLinks(formData);
  } catch (error) {
    return { status: "error", message: (error as Error).message };
  }

  const parsed = createActivityInput.safeParse({
    scenarioId: formData.get("scenarioId"),
    ...activityFields(formData),
    ...links,
  });
  if (!parsed.success) return { status: "error", message: firstIssueMessage(parsed.error) };

  try {
    await dataSource.createActivity(parsed.data);
  } catch (error) {
    return { status: "error", message: translatePostgresError(error as { message: string }) };
  }

  revalidateAll();
  return initialFormActionState;
}

export async function updateActivity(_previous: FormActionState, formData: FormData): Promise<FormActionState> {
  let links: { sourceId?: string; locationId?: string };
  try {
    links = await resolveLinks(formData);
  } catch (error) {
    return { status: "error", message: (error as Error).message };
  }

  const parsed = updateActivityInput.safeParse({
    id: formData.get("id"),
    ...activityFields(formData),
    reason: formData.get("reason"),
    ...links,
  });
  if (!parsed.success) return { status: "error", message: firstIssueMessage(parsed.error) };

  try {
    await dataSource.updateActivity(parsed.data);
  } catch (error) {
    return { status: "error", message: translatePostgresError(error as { message: string }) };
  }

  revalidateAll();
  return { status: "success" };
}

export async function deleteActivity(_previous: FormActionState, formData: FormData): Promise<FormActionState> {
  const parsed = deleteActivityInput.safeParse({
    id: formData.get("id"),
    reason: formData.get("reason"),
  });
  if (!parsed.success) return { status: "error", message: firstIssueMessage(parsed.error) };

  try {
    await dataSource.deleteActivity(parsed.data);
  } catch (error) {
    return { status: "error", message: translatePostgresError(error as { message: string }) };
  }

  revalidateAll();
  return initialFormActionState;
}
