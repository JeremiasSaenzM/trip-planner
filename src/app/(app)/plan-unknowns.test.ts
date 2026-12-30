import { describe, expect, it } from "vitest";

import type { InfoState } from "@/lib/domain/types";

import { buildPlanUnknowns, type PlanUnknownsInput } from "./plan-unknowns";

function line(description: string, informationState: InfoState, closedOn: string | null = null) {
  return { description, informationState, closedOn };
}

function input(overrides: Partial<PlanUnknownsInput> = {}): PlanUnknownsInput {
  return {
    budgetLines: [line("Registration fee", "confirmed")],
    movementCount: 2,
    savingsEntryCount: 1,
    ...overrides,
  };
}

const ids = (rows: ReturnType<typeof buildPlanUnknowns>) => rows.map((row) => row.id);

describe("buildPlanUnknowns", () => {
  it("lists nothing missing for a plan with legs, savings and every open line confirmed", () => {
    expect(buildPlanUnknowns(input())).toEqual([
      { id: "all_confirmed", tag: "done", title: "Every open budget line is confirmed", detail: null },
    ]);
  });

  it("says no travel legs are recorded when the scenario has no movements", () => {
    const rows = buildPlanUnknowns(input({ movementCount: 0 }));
    expect(rows[0]).toMatchObject({ id: "no_movements", tag: "gap", title: "No travel legs recorded" });
  });

  it("says no savings are recorded when there are no savings entries", () => {
    const rows = buildPlanUnknowns(input({ savingsEntryCount: 0 }));
    expect(rows[0]).toMatchObject({ id: "no_savings", tag: "gap", title: "No savings recorded" });
  });

  it("says there are no budget lines rather than reporting nothing missing", () => {
    expect(ids(buildPlanUnknowns(input({ budgetLines: [] })))).toEqual(["no_budget_lines"]);
  });

  it("counts unconfirmed lines against all lines, each state once, most known first", () => {
    const rows = buildPlanUnknowns(
      input({
        budgetLines: [
          line("Fee", "confirmed"),
          line("Hotel", "estimate"),
          line("Food", "estimate"),
          line("Transit", "assumption"),
          line("Flights", "confirmed"),
        ],
      }),
    );
    expect(rows).toEqual([
      {
        id: "unconfirmed_lines",
        tag: "soft",
        title: "3 of 5 budget lines aren't confirmed",
        detail: "2 confirmed · 2 estimate · 1 assumption",
      },
    ]);
  });

  it("uses the singular for one unconfirmed line", () => {
    const rows = buildPlanUnknowns(input({ budgetLines: [line("Fee", "confirmed"), line("Hotel", "pending")] }));
    expect(rows[0].title).toBe("1 of 2 budget lines isn't confirmed");
  });

  // A finished line counts at what it actually cost, so the state its
  // planned figures were in no longer leaves anything unknown.
  it("leaves finished lines out of the unconfirmed count, and says the count is of open lines", () => {
    const rows = buildPlanUnknowns(
      input({
        budgetLines: [
          line("Insurance", "estimate", "2026-12-02"),
          line("Hotel", "estimate"),
          line("Fee", "confirmed"),
        ],
      }),
    );
    expect(rows.find((row) => row.id === "unconfirmed_lines")).toMatchObject({
      title: "1 of the 2 budget lines still open isn't confirmed",
      detail: "1 confirmed · 1 estimate",
    });
  });

  it("names one finished line with the day it closed", () => {
    const rows = buildPlanUnknowns(input({ budgetLines: [line("Fee", "confirmed"), line("Insurance", "estimate", "2026-12-02")] }));
    expect(rows.find((row) => row.id === "finished_lines")).toEqual({
      id: "finished_lines",
      tag: "done",
      title: "Insurance finished",
      detail: "Closed Dec 2, 2026",
    });
  });

  it("names the two most recently finished lines, then counts the rest", () => {
    const rows = buildPlanUnknowns(
      input({
        budgetLines: [
          line("Visa", "confirmed", "2026-10-01"),
          line("Insurance", "confirmed", "2026-12-02"),
          line("Registration fee", "confirmed", "2026-11-30"),
          line("Deposit", "confirmed", "2026-09-15"),
        ],
      }),
    );
    expect(rows.find((row) => row.id === "finished_lines")).toMatchObject({
      title: "4 budget lines finished",
      detail: "Insurance (closed Dec 2, 2026), Registration fee (closed Nov 30, 2026) and 2 more",
    });
  });

  it("names both when exactly two lines are finished, with no count after them", () => {
    const rows = buildPlanUnknowns(
      input({ budgetLines: [line("Visa", "confirmed", "2026-10-01"), line("Insurance", "confirmed", "2026-12-02")] }),
    );
    expect(rows.find((row) => row.id === "finished_lines")?.detail).toBe(
      "Insurance (closed Dec 2, 2026), Visa (closed Oct 1, 2026)",
    );
  });

  it("doesn't say every open line is confirmed when none is open", () => {
    const rows = buildPlanUnknowns(input({ budgetLines: [line("Insurance", "estimate", "2026-12-02")] }));
    expect(ids(rows)).toEqual(["finished_lines"]);
  });

  it("puts gaps first, then soft rows, then done", () => {
    const rows = buildPlanUnknowns({
      budgetLines: [line("Insurance", "confirmed", "2026-12-02"), line("Hotel", "estimate")],
      movementCount: 0,
      savingsEntryCount: 0,
    });
    expect(rows.map((row) => row.tag)).toEqual(["gap", "gap", "soft", "done"]);
  });
});
