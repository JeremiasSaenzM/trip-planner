import { describe, expect, it } from "vitest";

import { buildCostBand } from "./cost-band";

describe("buildCostBand", () => {
  const totals = { min: 1000, target: 1250, conservative: 2000 };

  it("places Target between the ends by its own figure", () => {
    const band = buildCostBand(totals, "target");
    expect(band).toMatchObject({ kind: "band", min: 1000, target: 1250, conservative: 2000, targetAt: 0.25 });
  });

  it("marks the selected basis where its figure sits", () => {
    expect(buildCostBand(totals, "minimum")).toMatchObject({ selectedAt: 0 });
    expect(buildCostBand(totals, "target")).toMatchObject({ selectedAt: 0.25 });
    expect(buildCostBand(totals, "conservative")).toMatchObject({ selectedAt: 1 });
  });

  it("anchors Target's label away from an end it sits close to", () => {
    expect(buildCostBand({ min: 0, target: 10, conservative: 100 }, "target")).toMatchObject({ targetLabelAlign: "start" });
    expect(buildCostBand({ min: 0, target: 50, conservative: 100 }, "target")).toMatchObject({ targetLabelAlign: "center" });
    expect(buildCostBand({ min: 0, target: 90, conservative: 100 }, "target")).toMatchObject({ targetLabelAlign: "end" });
  });

  it("puts Target at an end when it equals that end", () => {
    expect(buildCostBand({ min: 500, target: 500, conservative: 900 }, "target")).toMatchObject({ targetAt: 0 });
    expect(buildCostBand({ min: 500, target: 900, conservative: 900 }, "target")).toMatchObject({ targetAt: 1 });
  });

  it("says there's no spread when minimum and conservative are the same figure", () => {
    expect(buildCostBand({ min: 750, target: 750, conservative: 750 }, "conservative")).toEqual({
      kind: "no_spread",
      basis: "conservative",
      value: 750,
    });
  });

  it("treats a difference below half a cent as no spread", () => {
    expect(buildCostBand({ min: 750, target: 750.001, conservative: 750.004 }, "target")).toMatchObject({
      kind: "no_spread",
    });
  });

  // A line with no conservative rate is left out of the conservative
  // total only, so that total can fall below Target. Drawing it would
  // put conservative left of Target; the tile says so instead.
  it("reports totals out of order rather than sorting them", () => {
    expect(buildCostBand({ min: 1000, target: 1250, conservative: 1100 }, "target")).toEqual({
      kind: "out_of_order",
      basis: "target",
      min: 1000,
      target: 1250,
      conservative: 1100,
    });
    expect(buildCostBand({ min: 1300, target: 1250, conservative: 2000 }, "minimum")).toMatchObject({
      kind: "out_of_order",
    });
  });

  it("ignores floating-point residue when checking the order", () => {
    expect(buildCostBand({ min: 1000.001, target: 1000, conservative: 2000 }, "target")).toMatchObject({ kind: "band" });
  });
});
