import type { ReactNode } from "react";

// How wide a page's content runs. The width lives on each page, not on
// the shell (layout.tsx), because a layout doesn't know which page it's
// showing -- it isn't re-rendered on navigation -- so it can't give one
// page more room than another. Every page under (app) wraps its content
// in this, and has to say which width it wants: page-width.test.ts fails
// for a page that doesn't, so a new page can't spread to the full screen
// by forgetting.
//
//   narrow -- 768px, what every page had when the shell set it.
//   wide   -- 1152px, for a page laid out as a grid on a wide screen.
const WIDTH_CLASS = {
  narrow: "max-w-3xl",
  wide: "max-w-6xl",
} as const;

export type PageWidthKind = keyof typeof WIDTH_CLASS;

export function PageWidth({ width, children }: { width: PageWidthKind; children: ReactNode }) {
  return <div className={`mx-auto w-full space-y-4 ${WIDTH_CLASS[width]}`}>{children}</div>;
}
