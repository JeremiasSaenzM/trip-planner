"use client";

import { useActionState, useEffect, useId, useState } from "react";

import type { Activity, BudgetLine, Location, Source } from "@/lib/data/types";

import { createActivity, deleteActivity, updateActivity } from "./activity-actions";
import { formatDate } from "./format";
import { buttonClass, FormError, inputClass, labelClass, secondaryButtonClass } from "./form-styles";
import { initialFormActionState } from "./form-action-state";
import { INFO_STATE_LABELS } from "./info-state-labels";
import { BudgetLinePicker, InfoStateSelect, LocationPicker } from "./itinerary-write-ui";
import { PART_OF_DAY_LABELS, PART_OF_DAY_ORDER } from "./itinerary-labels";
import { SourcePicker } from "./source-picker";

// Activities: what I do on the trip, and when. Only the name is
// required; every other field starts empty (an empty date is "not placed
// yet", an empty time says nothing) and can be emptied again just as
// easily. Deleting one is a single action that touches nothing else --
// nothing points at an activity.

// "Mar 6, 2031 · Afternoon · 19:30" -- whatever is known, nothing for
// what isn't.
function whenText(activity: Activity): string {
  const parts = [
    activity.activityDate ? formatDate(activity.activityDate) : "Not placed yet",
    activity.partOfDay ? PART_OF_DAY_LABELS[activity.partOfDay] : null,
    activity.startTime ? activity.startTime.slice(0, 5) : null,
  ];
  return parts.filter((part): part is string => part !== null).join(" · ");
}

// Placed ones by day, then not-placed ones by name. Within a day: by part
// of day (an unset one after evening), then by time where there is one.
// Scenario Overview's day-by-day strip groups them properly; this is
// just the list they're edited from.
function sortActivities(activities: Activity[]): Activity[] {
  const partRank = (activity: Activity) =>
    activity.partOfDay ? PART_OF_DAY_ORDER.indexOf(activity.partOfDay) : PART_OF_DAY_ORDER.length;
  return [...activities].sort((a, b) => {
    if (a.activityDate === null || b.activityDate === null) {
      if (a.activityDate !== b.activityDate) return a.activityDate === null ? 1 : -1;
      return a.name.localeCompare(b.name);
    }
    return (
      a.activityDate.localeCompare(b.activityDate) ||
      partRank(a) - partRank(b) ||
      (a.startTime ?? "99").localeCompare(b.startTime ?? "99") ||
      a.name.localeCompare(b.name)
    );
  });
}

function ActivityFields({
  activity,
  budgetLines,
  sources,
  locations,
}: {
  activity: Activity | null;
  budgetLines: BudgetLine[];
  sources: Source[];
  locations: Location[];
}) {
  const formId = useId();
  const [sourceChoice, setSourceChoice] = useState(activity?.sourceId ?? "");
  const [locationChoice, setLocationChoice] = useState(activity?.locationId ?? "");
  const field = (name: string) => `${formId}-${name}`;

  return (
    <>
      <div className="space-y-1.5">
        <label htmlFor={field("name")} className={labelClass}>
          Name
        </label>
        <input id={field("name")} name="name" required defaultValue={activity?.name ?? ""} className={inputClass} />
      </div>

      <div className="grid grid-cols-3 gap-2.5">
        <div className="space-y-1.5">
          <label htmlFor={field("date")} className={labelClass}>
            Day (optional)
          </label>
          <input
            id={field("date")}
            name="activityDate"
            type="date"
            defaultValue={activity?.activityDate ?? ""}
            className={inputClass}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor={field("partOfDay")} className={labelClass}>
            When in the day (optional)
          </label>
          <select id={field("partOfDay")} name="partOfDay" defaultValue={activity?.partOfDay ?? ""} className={inputClass}>
            <option value="">Not set</option>
            {PART_OF_DAY_ORDER.map((part) => (
              <option key={part} value={part}>
                {PART_OF_DAY_LABELS[part]}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor={field("time")} className={labelClass}>
            Exact time (optional)
          </label>
          <input
            id={field("time")}
            name="startTime"
            type="time"
            defaultValue={activity?.startTime?.slice(0, 5) ?? ""}
            className={inputClass}
          />
        </div>
      </div>

      <LocationPicker
        name="location"
        label="Place (optional)"
        locations={locations}
        value={locationChoice}
        onChange={setLocationChoice}
        optional
      />

      <BudgetLinePicker id={field("budgetLine")} defaultValue={activity?.budgetLineId ?? ""} budgetLines={budgetLines} />

      <div className="space-y-1.5">
        <label htmlFor={field("bookingReference")} className={labelClass}>
          Booking reference (optional)
        </label>
        <input
          id={field("bookingReference")}
          name="bookingReference"
          defaultValue={activity?.bookingReference ?? ""}
          className={inputClass}
        />
      </div>

      <div className="space-y-1.5">
        <label htmlFor={field("informationState")} className={labelClass}>
          Information state
        </label>
        <InfoStateSelect id={field("informationState")} defaultValue={activity?.informationState ?? "estimate"} />
      </div>

      <SourcePicker name="source" sources={sources} required={false} value={sourceChoice} onChange={setSourceChoice} />

      <div className="space-y-1.5">
        <label htmlFor={field("notes")} className={labelClass}>
          Notes (optional)
        </label>
        <input id={field("notes")} name="notes" defaultValue={activity?.notes ?? ""} className={inputClass} />
      </div>

      {/* Editing asks why; adding doesn't, same as a stay or a movement. */}
      {activity && (
        <div className="space-y-1.5">
          <label htmlFor={field("reason")} className={labelClass}>
            Reason for this change
          </label>
          <input id={field("reason")} name="reason" required className={inputClass} />
        </div>
      )}
    </>
  );
}

export function AddActivityForm({
  scenarioId,
  budgetLines,
  sources,
  locations,
}: {
  scenarioId: string;
  budgetLines: BudgetLine[];
  sources: Source[];
  locations: Location[];
}) {
  const [state, formAction, pending] = useActionState(createActivity, initialFormActionState);

  return (
    <form action={formAction} className="space-y-3" data-testid="add-activity-form">
      <input type="hidden" name="scenarioId" value={scenarioId} />
      <ActivityFields activity={null} budgetLines={budgetLines} sources={sources} locations={locations} />
      {state.status === "error" && <FormError message={state.message} />}
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Adding…" : "Add activity"}
      </button>
    </form>
  );
}

export function ActivityList({
  activities,
  budgetLines,
  sources,
  locations,
}: {
  activities: Activity[];
  budgetLines: BudgetLine[];
  sources: Source[];
  locations: Location[];
}) {
  if (activities.length === 0) {
    return <p className="text-sm text-zinc-500 dark:text-zinc-400">No activities yet.</p>;
  }

  return (
    <div className="space-y-2" data-testid="activities-list">
      {sortActivities(activities).map((activity) => (
        <ActivityRow
          key={activity.id}
          activity={activity}
          budgetLines={budgetLines}
          sources={sources}
          locations={locations}
        />
      ))}
    </div>
  );
}

function ActivityRow({
  activity,
  budgetLines,
  sources,
  locations,
}: {
  activity: Activity;
  budgetLines: BudgetLine[];
  sources: Source[];
  locations: Location[];
}) {
  const [mode, setMode] = useState<"view" | "edit" | "delete">("view");
  const [attempt, setAttempt] = useState(0);

  function startMode(next: "edit" | "delete") {
    setAttempt((value) => value + 1);
    setMode(next);
  }

  const place = activity.locationId ? locations.find((l) => l.id === activity.locationId)?.name : null;
  const budgetLine = activity.budgetLineId ? budgetLines.find((line) => line.id === activity.budgetLineId) : null;
  const details = [
    whenText(activity),
    place ?? null,
    INFO_STATE_LABELS[activity.informationState],
    budgetLine ? budgetLine.description : null,
    activity.bookingReference ? `Ref. ${activity.bookingReference}` : null,
  ].filter((part): part is string => part !== null);

  return (
    <div className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
      {/* Outside the mode switch, so the row stays findable by name while
          editing or deleting it. */}
      <p className="font-medium">{activity.name}</p>
      {mode === "edit" ? (
        <EditActivityForm
          key={attempt}
          activity={activity}
          budgetLines={budgetLines}
          sources={sources}
          locations={locations}
          onDone={() => setMode("view")}
        />
      ) : mode === "delete" ? (
        <DeleteActivityForm key={attempt} activity={activity} onDone={() => setMode("view")} />
      ) : (
        <>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">{details.join(" · ")}</p>
          {activity.notes && <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{activity.notes}</p>}
          <div className="mt-2 flex flex-wrap gap-3 text-sm">
            <button type="button" onClick={() => startMode("edit")} className="text-zinc-600 underline dark:text-zinc-400">
              Edit
            </button>
            <button type="button" onClick={() => startMode("delete")} className="text-red-600 underline dark:text-red-400">
              Delete
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function EditActivityForm({
  activity,
  budgetLines,
  sources,
  locations,
  onDone,
}: {
  activity: Activity;
  budgetLines: BudgetLine[];
  sources: Source[];
  locations: Location[];
  onDone: () => void;
}) {
  const [state, formAction, pending] = useActionState(updateActivity, initialFormActionState);

  useEffect(() => {
    if (state.status === "success") onDone();
  }, [state, onDone]);

  return (
    <form action={formAction} className="mt-2 space-y-2.5">
      <input type="hidden" name="id" value={activity.id} />
      <ActivityFields activity={activity} budgetLines={budgetLines} sources={sources} locations={locations} />
      {state.status === "error" && <FormError message={state.message} />}
      <div className="flex gap-2">
        <button type="submit" disabled={pending} className={buttonClass}>
          {pending ? "Saving…" : "Save"}
        </button>
        <button type="button" onClick={onDone} className={secondaryButtonClass}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function DeleteActivityForm({ activity, onDone }: { activity: Activity; onDone: () => void }) {
  const [state, formAction, pending] = useActionState(deleteActivity, initialFormActionState);
  const formId = useId();

  return (
    <form action={formAction} className="mt-2 space-y-2.5">
      <input type="hidden" name="id" value={activity.id} />
      <p className="text-sm">Delete “{activity.name}”? Nothing else changes.</p>
      <div className="space-y-1.5">
        <label htmlFor={`${formId}-reason`} className={labelClass}>
          Reason for deleting this
        </label>
        <input id={`${formId}-reason`} name="reason" required className={inputClass} />
      </div>
      {state.status === "error" && <FormError message={state.message} />}
      <div className="flex gap-2">
        <button type="submit" disabled={pending} className={buttonClass}>
          {pending ? "Deleting…" : "Delete"}
        </button>
        <button type="button" onClick={onDone} className={secondaryButtonClass}>
          Cancel
        </button>
      </div>
    </form>
  );
}
