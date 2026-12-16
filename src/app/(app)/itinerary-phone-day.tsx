"use client";

import { useState } from "react";

import type { DaySlot } from "@/lib/domain/build-day-plan";

import { ItineraryActivityCard, SLOT_LABEL_CLASS } from "./itinerary-card";
import type { ItineraryDay } from "./itinerary-grid";

// The itinerary below md: one day at a time, picked from a row of day
// pills. Built to design/itinerary-phone.html. The only state here is
// which day is selected -- every day arrives fully prepared by
// buildItineraryGrid() on the server, so nothing is fetched or worked
// out in the browser.

const SLOTS: { slot: DaySlot; label: string }[] = [
  { slot: "morning", label: "Morning" },
  { slot: "afternoon", label: "Afternoon" },
  { slot: "evening", label: "Evening" },
];

export function ItineraryPhoneDay({ days, hasUnscheduled }: { days: ItineraryDay[]; hasUnscheduled: boolean }) {
  const [selected, setSelected] = useState(0);
  const day = days[Math.min(selected, days.length - 1)];
  if (!day) return null;
  const slots = hasUnscheduled ? [...SLOTS, { slot: "any_time" as const, label: "Unscheduled" }] : SLOTS;

  return (
    <div data-testid="itinerary-phone-day">
      <div role="group" aria-label="Choose a day" className="-mx-4 flex gap-[7px] overflow-x-auto px-4 pb-4">
        {days.map((candidate, index) => {
          const isSelected = candidate.date === day.date;
          return (
            <button
              key={candidate.date}
              type="button"
              aria-pressed={isSelected}
              aria-label={candidate.longDate}
              onClick={() => setSelected(index)}
              className={`flex-none rounded-[9px] border px-[11px] py-[7px] text-center ${
                isSelected
                  ? "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900"
                  : "border-zinc-200 bg-white text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
              }`}
            >
              <span className="block text-[10px] font-semibold tracking-[0.06em] uppercase opacity-75">
                {candidate.weekday}
              </span>
              <span className="mt-px block text-[15px] font-[650]">{candidate.dayNumber}</span>
            </button>
          );
        })}
      </div>

      <div className="border-t border-zinc-200 dark:border-zinc-800">
        <div className="flex items-baseline justify-between gap-3 pt-4 pb-1">
          <p className="text-[18px] font-[650] tracking-[-0.015em] text-zinc-900 dark:text-zinc-100">{day.longDate}</p>
          {day.chips.length > 0 && (
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">{day.chips.join(" · ")}</p>
          )}
        </div>

        {slots.map(({ slot, label }) => (
          <div
            key={slot}
            className="grid grid-cols-[72px_minmax(0,1fr)] gap-x-3 border-t border-zinc-100 py-[13px] dark:border-zinc-800/60"
          >
            <p className={`${SLOT_LABEL_CLASS} pt-0.5`}>{label}</p>
            <div className="flex flex-col gap-2">
              {day.cells[slot].length === 0 ? (
                <p className="text-[12px] text-zinc-500 dark:text-zinc-400">Nothing planned</p>
              ) : (
                day.cells[slot].map((card) => <ItineraryActivityCard key={card.id} card={card} />)
              )}
            </div>
          </div>
        ))}
      </div>

      <div className="-mx-4 -mb-4 border-t border-zinc-300 bg-zinc-50 px-4 pt-[13px] pb-4 dark:border-zinc-700 dark:bg-zinc-900">
        <p className="text-[10.5px] font-semibold tracking-[0.08em] text-zinc-500 uppercase dark:text-zinc-400">Tonight</p>
        <p data-testid="itinerary-tonight" className="mt-1 text-[13.5px] font-semibold text-zinc-900 dark:text-zinc-100">
          {day.tonight}
        </p>
      </div>
    </div>
  );
}
