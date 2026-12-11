import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  COLUMNS_NOT_EXPORTED,
  COLUMNS_NOT_EXPORTED_ON_ANY_TABLE,
  EXPORTED_TABLES,
  gatherExportData,
} from "./build-export";
import { demoDataSource } from "./demo";

// The other half of supabase/tests/database/0330_export_coverage: that
// test pins this list to the real schema, and this one checks the export
// carries everything on it. Read from the .sql file itself, so there's
// one list, not two that could drift.
const pgtap = readFileSync(
  new URL("../../../supabase/tests/database/0330_export_coverage.test.sql", import.meta.url),
  "utf8",
);
const schema = new Map<string, string[]>();
for (const [, table, column] of pgtap.matchAll(/\('([a-z_]+)\.([a-z_]+)'\)/g)) {
  schema.set(table, [...(schema.get(table) ?? []), column]);
}

// Shapes a mapper parses rather than passes through. Everything else gets
// a plain number.
const SHAPED: Record<string, (n: number) => unknown> = {
  "sources.applicable_period": (n) => `[${n},${n + 1})`,
};

// A row where every column holds its own seven-digit number, run through
// the table's mapper: whichever numbers come out are the columns it
// carries. Seven digits each, so one can never turn up inside another.
function columnsCarried(table: string, columns: string[]): Set<string> {
  const entry = EXPORTED_TABLES[table as keyof typeof EXPORTED_TABLES];
  const row: Record<string, unknown> = {};
  columns.forEach((column, i) => {
    const n = 1_000_000 + i * 2;
    row[column] = SHAPED[`${table}.${column}`]?.(n) ?? n;
  });
  const out = JSON.stringify(entry.map(row));
  return new Set(columns.filter((_, i) => out.includes(String(1_000_000 + i * 2))));
}

function excluded(table: string, column: string): boolean {
  return column in COLUMNS_NOT_EXPORTED_ON_ANY_TABLE || column in (COLUMNS_NOT_EXPORTED[table] ?? {});
}

describe("the export covers every table and column", () => {
  it("reads the full list from the pgTAP test", () => {
    // Guards the regex: an empty map would make every check below pass.
    expect(schema.size).toBeGreaterThanOrEqual(20);
    expect(schema.get("payments")).toContain("total_amount");
  });

  it("has an entry for every table in the database, and none for a table that isn't", () => {
    expect(Object.keys(EXPORTED_TABLES).sort()).toEqual([...schema.keys()].sort());
  });

  it.each([...schema.keys()])("%s: every column is exported or says why not", (table) => {
    const columns = schema.get(table)!;
    const carried = columnsCarried(table, columns);
    const missing = columns.filter((column) => !carried.has(column) && !excluded(table, column));
    expect(missing).toEqual([]);
  });

  it("names only real columns as left out, and none the export carries anyway", () => {
    for (const [table, columns] of Object.entries(COLUMNS_NOT_EXPORTED)) {
      const all = schema.get(table) ?? [];
      const carried = columnsCarried(table, all);
      for (const column of Object.keys(columns)) {
        expect(all, `${table}.${column}`).toContain(column);
        expect(carried.has(column), `${table}.${column} is exported after all`).toBe(false);
      }
    }
  });

  it("gathers every table the route sends, under the key the list gives it", async () => {
    const data = await gatherExportData(demoDataSource);
    const keys = Object.values(EXPORTED_TABLES).map((entry) => entry.key);
    expect(Object.keys(data).sort()).toEqual([...keys].sort());
    // The table this test was written for.
    expect(data.accommodationOptions.length).toBeGreaterThan(0);
  });
});
