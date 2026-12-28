import Link from "next/link";
import { Suspense } from "react";

import { Nav } from "./nav";
import { ThemeToggle } from "./theme-toggle";
import { UserMenu } from "./user-menu";

// Shell for every logged-in page. "(app)" is a route group: the parentheses keep
// it out of the URL, so (app)/page.tsx is still "/". /login sits outside the
// group and doesn't get this shell.
//
// The shell itself is static (prerendered). Only parts that read the session,
// like UserMenu, stream in behind <Suspense>, so the frame appears instantly.
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-1 flex-col">
      <header className="sticky top-0 z-10 border-b border-zinc-200 bg-white/95 pt-[env(safe-area-inset-top)] backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/95">
        {/* Full bleed: logo and nav hard left, menu hard right, so the bar
            has no edge for a page's content to line up with -- pages are
            768px or 1152px wide (PageWidth), and the bar doesn't take a
            side. Each side clears its own safe area, for a phone held in
            landscape.

            The left side never shrinks; the right side may (min-w-0), and
            inside it only the email gives way. Without min-w-0 a flex item
            can't get narrower than its contents, so once the nav appears at
            md the right side ran past the window's edge (how far depended on
            the email's length) and the page scrolled sideways. */}
        <div className="flex h-14 w-full items-center justify-between gap-4 pr-[max(1rem,env(safe-area-inset-right))] pl-[max(1rem,env(safe-area-inset-left))]">
          <div className="flex shrink-0 items-center gap-4">
            <Link href="/" className="font-semibold tracking-tight">
              Trip Planner
            </Link>
            <Nav variant="top" />
          </div>
          <div className="flex min-w-0 items-center gap-2">
            <ThemeToggle />
            <Suspense fallback={<div className="h-9 w-20 shrink-0" />}>
              <UserMenu />
            </Suspense>
          </div>
        </div>
      </header>

      {/* Bottom padding keeps content clear of the mobile tab bar (3.5rem + safe area).
          No width here: each page sets its own with <PageWidth> (page-width.tsx),
          since a layout can't tell which page it's showing. */}
      <main className="w-full flex-1 px-4 pt-6 pb-[calc(3.5rem+env(safe-area-inset-bottom)+1.5rem)] md:pb-10">
        {children}
      </main>

      <Nav variant="bottom" />
    </div>
  );
}
