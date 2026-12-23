import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

// The shell (layout.tsx) sets no width, so a page that doesn't wrap its
// content in <PageWidth> runs edge to edge on a wide screen. This finds
// every page under (app) and fails for any that forgot.

const APP_DIR = join(__dirname);

function findPages(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return findPages(path);
    return entry.name === "page.tsx" ? [path] : [];
  });
}

const pages = findPages(APP_DIR);

describe("every page under (app) sets its own width", () => {
  it("finds the pages", () => {
    expect(pages.length).toBeGreaterThanOrEqual(10);
  });

  it.each(pages.map((path) => [relative(APP_DIR, path).replaceAll("\\", "/"), path]))(
    "%s wraps its content in <PageWidth width=...>",
    (_name, path) => {
      expect(readFileSync(path, "utf-8")).toMatch(/<PageWidth width="(narrow|wide)">/);
    },
  );

  it("only the Overview is wide, for now", () => {
    const wide = pages
      .filter((path) => readFileSync(path, "utf-8").includes('<PageWidth width="wide">'))
      .map((path) => relative(APP_DIR, path).replaceAll("\\", "/"));
    expect(wide).toEqual(["page.tsx"]);
  });
});
