import type { ItineraryCard as ItineraryCardData } from "./itinerary-grid";

// One activity on the itinerary, the same in the week grid and the phone
// day view: its time when it has one, its name, and its place and notes.
// "Pay before you go" is an accent edge AND a text tag -- the tag is what
// survives printing and colour-blindness, so it's never left to colour.
//
// No hooks and no directive: the phone view's client component renders
// it too.
export function ItineraryActivityCard({ card }: { card: ItineraryCardData }) {
  return (
    <div
      data-testid="itinerary-card"
      className={`rounded-[9px] border bg-white px-[11px] py-[10px] dark:bg-zinc-900 ${
        card.payBeforeYouGo
          ? "border-prepay/40 shadow-[inset_3px_0_0_var(--color-prepay)]"
          : "border-zinc-200 dark:border-zinc-800"
      }`}
    >
      {card.time && (
        <p className="text-[11px] font-bold tracking-[0.02em] text-zinc-600 tabular-nums dark:text-zinc-300">{card.time}</p>
      )}
      <p className="text-[13.5px] leading-[1.28] font-semibold tracking-[-0.005em] text-zinc-900 dark:text-zinc-100">
        {card.name}
      </p>
      {card.subLine && (
        <p className="mt-[5px] text-[11px] leading-[1.35] text-zinc-500 dark:text-zinc-400">{card.subLine}</p>
      )}
      {card.payBeforeYouGo && <PayBeforeYouGoTag />}
    </div>
  );
}

export function PayBeforeYouGoTag() {
  return (
    <span className="mt-[7px] inline-block rounded-[4px] bg-prepay-soft px-1.5 py-0.5 text-[10px] font-semibold tracking-[0.04em] text-prepay uppercase">
      Pay before you go
    </span>
  );
}

export const SLOT_LABEL_CLASS =
  "text-[11px] font-semibold tracking-[0.08em] text-zinc-500 uppercase dark:text-zinc-400";
