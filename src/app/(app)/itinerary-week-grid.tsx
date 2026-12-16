import type { CSSProperties } from "react";

import type { DaySlot } from "@/lib/domain/build-day-plan";

import { ItineraryActivityCard, SLOT_LABEL_CLASS } from "./itinerary-card";
import type { ItineraryDay, ItineraryGrid, ItineraryRow } from "./itinerary-grid";

// The itinerary on md and up: days across in rows of up to seven, parts
// of the day down, the stays' nights under each row. Built to
// design/itinerary-week-grid.html, on the app's own tokens. Empty cells
// stay empty: the shape of the week is the information.

const SLOTS: { slot: DaySlot; label: string }[] = [
  { slot: "morning", label: "Morning" },
  { slot: "afternoon", label: "Afternoon" },
  { slot: "evening", label: "Evening" },
];

function columnsStyle(columns: number): CSSProperties {
  return { gridTemplateColumns: `76px repeat(${columns}, minmax(0, 1fr))` };
}

export function ItineraryHeader({ eyebrow, title }: { eyebrow: string; title: string }) {
  return (
    <div className="flex items-end justify-between gap-6">
      <div>
        <p className="text-[11px] font-semibold tracking-[0.1em] text-zinc-500 uppercase dark:text-zinc-400">{eyebrow}</p>
        <h3 className="mt-[7px] text-[23px] leading-[1.15] font-[650] tracking-[-0.02em] text-zinc-900 md:text-[31px] md:leading-[1.1] dark:text-zinc-100">
          {title}
        </h3>
      </div>
      <div className="hidden items-center gap-[22px] pb-1 md:flex">
        <LegendEntry payBeforeYouGo label="Pay before you go" />
        <LegendEntry payBeforeYouGo={false} label="Nothing to pay before you go" />
      </div>
    </div>
  );
}

function LegendEntry({ payBeforeYouGo, label }: { payBeforeYouGo: boolean; label: string }) {
  return (
    <div className="flex items-center gap-[7px]">
      <span
        aria-hidden
        className={`inline-block size-3 rounded-[3px] border bg-white dark:bg-zinc-900 ${
          payBeforeYouGo
            ? "border-prepay/40 shadow-[inset_3px_0_0_var(--color-prepay)]"
            : "border-zinc-200 dark:border-zinc-800"
        }`}
      />
      <span className="text-[11.5px] text-zinc-600 dark:text-zinc-300">{label}</span>
    </div>
  );
}

export function ItineraryWeekGrid({ grid }: { grid: ItineraryGrid }) {
  return (
    <div data-testid="itinerary-week-grid" className="space-y-8">
      {grid.rows.map((row) => (
        <WeekRow key={row.days[0].date} row={row} grid={grid} />
      ))}
    </div>
  );
}

function WeekRow({ row, grid }: { row: ItineraryRow; grid: ItineraryGrid }) {
  // A short last row keeps the full column count, so its columns line up
  // with the rows above; the missing days are blank, not stretched.
  const padding = Array.from({ length: grid.columns - row.days.length }, (_, index) => index);
  const slots = grid.hasUnscheduled ? [...SLOTS, { slot: "any_time" as const, label: "Unscheduled" }] : SLOTS;

  return (
    <div>
      <div className="grid items-start gap-x-3" style={columnsStyle(grid.columns)}>
        <div />
        {row.days.map((day) => (
          <DayHead key={day.date} day={day} />
        ))}
        {padding.map((index) => (
          <div key={`head-pad-${index}`} />
        ))}

        {slots.map(({ slot, label }) => (
          <SlotRow key={slot} slot={slot} label={label} days={row.days} padding={padding} />
        ))}
      </div>
      {grid.hasWindow && <NightsBand row={row} columns={grid.columns} />}
    </div>
  );
}

function DayHead({ day }: { day: ItineraryDay }) {
  return (
    <div data-testid="itinerary-day" data-date={day.date} className="pb-[9px]">
      <p className="text-[11px] font-semibold tracking-[0.06em] text-zinc-500 uppercase dark:text-zinc-400">
        {day.weekday}
      </p>
      <p className="mt-0.5 text-[21px] font-semibold tracking-[-0.01em] text-zinc-900 dark:text-zinc-100">
        {day.shortDate}
      </p>
      {day.chips.map((chip) => (
        <span
          key={chip}
          className="mt-1.5 mr-1 inline-block rounded-[4px] bg-zinc-100 px-1.5 py-0.5 text-[10.5px] font-semibold tracking-[0.05em] text-zinc-600 uppercase dark:bg-zinc-800 dark:text-zinc-300"
        >
          {chip}
        </span>
      ))}
    </div>
  );
}

function SlotRow({
  slot,
  label,
  days,
  padding,
}: {
  slot: DaySlot;
  label: string;
  days: ItineraryDay[];
  padding: number[];
}) {
  return (
    <>
      <p className={`${SLOT_LABEL_CLASS} pt-[18px]`}>{label}</p>
      {days.map((day) => (
        <div
          key={day.date}
          data-testid={`itinerary-cell-${slot}`}
          data-date={day.date}
          className="flex min-h-[104px] flex-col gap-2 border-t border-zinc-200 py-[10px] dark:border-zinc-800"
        >
          {day.cells[slot].map((card) => (
            <ItineraryActivityCard key={card.id} card={card} />
          ))}
        </div>
      ))}
      {padding.map((index) => (
        <div key={`${slot}-pad-${index}`} />
      ))}
    </>
  );
}

// Each stay is one bar over the nights it covers in this row; the day
// after a stay's last night, when no other stay starts, reads "Check
// out". Placed in column order so the grid keeps them on one line.
function NightsBand({ row, columns }: { row: ItineraryRow; columns: number }) {
  const items = [
    ...row.stayBars.map((bar) => ({ kind: "bar" as const, column: bar.startColumn, bar })),
    ...row.checkOutColumns.map((column) => ({ kind: "check_out" as const, column })),
  ].sort((a, b) => a.column - b.column);

  return (
    <div
      data-testid="itinerary-nights"
      className="mt-1 grid items-center gap-x-3 gap-y-1.5 border-t border-zinc-200 pt-[14px] dark:border-zinc-800"
      style={columnsStyle(columns)}
    >
      <p className={SLOT_LABEL_CLASS}>Nights</p>
      {items.length === 0 && (
        <p className="text-[11px] text-zinc-500 dark:text-zinc-400" style={{ gridColumn: `2 / span ${row.days.length}` }}>
          No stay recorded
        </p>
      )}
      {items.map((item) =>
        item.kind === "bar" ? (
          <div
            key={`bar-${item.column}-${item.bar.name}`}
            data-testid="itinerary-stay-bar"
            className="flex items-baseline gap-2.5 rounded-[7px] border border-zinc-200 bg-zinc-50 px-3 py-[9px] dark:border-zinc-800 dark:bg-zinc-900"
            style={{ gridColumn: `${item.column + 2} / span ${item.bar.span}` }}
          >
            <span className="truncate text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">{item.bar.name}</span>
            <span className="shrink-0 text-[11px] text-zinc-500 dark:text-zinc-400">
              {item.bar.nights === 1 ? "1 night" : `${item.bar.nights} nights`}
            </span>
          </div>
        ) : (
          <p
            key={`check-out-${item.column}`}
            className="text-[11px] text-zinc-500 dark:text-zinc-400"
            style={{ gridColumn: `${item.column + 2}` }}
          >
            Check out
          </p>
        ),
      )}
    </div>
  );
}
