/**
 * Reading laboratory results back out per plot.
 *
 * The fixture is the real thing: the three BSWM certificates of November 2026,
 * which between them make every case this code has to survive. Two of them
 * were sampled on the same morning; all three list their plots in a different
 * column order; and no plot appears on all three.
 */
import { describe, expect, it } from "vitest";
import {
  bandFor, expectedRange, formatLabValue, labBar, labKindLabel, labReportsFor,
  latestLabValue,
} from "./lab";
import { makeLedger } from "./fixture";
import type { LabRange, Ledger } from "./types";

/**
 * Iron, as the D-leaf analysis of the November results has it: 100 to 200
 * mg/kg, open below and open above. The only range the farm has actually
 * supplied, and the three-band shape it comes in.
 */
const IRON: LabRange[] = [
  { determination: "tissue_fe", band: "very_low", unit: "mg/kg", lowerValue: null, upperValue: 70, source: "rule of thumb", note: null },
  { determination: "tissue_fe", band: "suboptimal", unit: "mg/kg", lowerValue: 70, upperValue: 100, source: "D-leaf guidelines", note: null },
  { determination: "tissue_fe", band: "optimal", unit: "mg/kg", lowerValue: 100, upperValue: 200, source: "D-leaf guidelines", note: null },
  { determination: "tissue_fe", band: "high", unit: "mg/kg", lowerValue: 200, upperValue: null, source: "D-leaf guidelines", note: null },
];

const withLab = (): Ledger => ({
  ...makeLedger(),
  labReports: [
    {
      id: "r_soil", reportNo: "2026-S-SC-0827", kind: "soil", laboratory: "BSWM",
      sampledOn: "2026-11-09", issuedOn: "2026-12-18",
      analysisNote: "Date of Analysis: Dec 14 - Nov 25, 2026", note: null,
    },
    {
      id: "r_km", reportNo: "2026-W-PTC-0828", kind: "tissue", laboratory: "BSWM",
      sampledOn: "2026-11-09", issuedOn: "2026-12-23",
      analysisNote: "Date of Analysis: Dec 22, 2026", note: null,
    },
    {
      id: "r_fen", reportNo: "2026-W-PTC-0829", kind: "tissue", laboratory: "BSWM",
      sampledOn: "2026-11-09", issuedOn: "2026-12-22",
      analysisNote: "Date of Analysis: Dec 15 - 22, 2026", note: null,
    },
  ],
  labDeterminations: [
    { code: "soil_ph", label: "pH (H2O, 1:1)", unit: "", kind: "soil", method: null, sortOrder: 10, active: true },
    { code: "soil_exch_k", label: "Exchangeable potassium", unit: "cmol/kg", kind: "soil", method: null, sortOrder: 30, active: true },
    { code: "tissue_n", label: "Total nitrogen", unit: "%", kind: "tissue", method: null, sortOrder: 110, active: true },
    { code: "tissue_k", label: "Total potassium", unit: "%", kind: "tissue", method: null, sortOrder: 120, active: true },
    { code: "tissue_fe", label: "Iron", unit: "mg/kg", kind: "tissue", method: null, sortOrder: 140, active: true },
  ],
  labResults: [
    // Plot 1 stands in for plot 17: soil only.
    { reportId: "r_soil", plotId: "p1", determination: "soil_exch_k", labCode: "S338-1", value: 0.88 },
    { reportId: "r_soil", plotId: "p1", determination: "soil_ph", labCode: "S338-1", value: 7.28 },
    // Plot 2 stands in for plot 14: on both tissue reports, in different
    // column positions, and on neither soil report.
    { reportId: "r_km", plotId: "p2", determination: "tissue_k", labCode: "P339-1", value: 1.82 },
    { reportId: "r_fen", plotId: "p2", determination: "tissue_fe", labCode: "P340-3", value: 147.65 },
    { reportId: "r_fen", plotId: "p2", determination: "tissue_n", labCode: "P340-3", value: 1.45 },
  ],
});

describe("the reports for one plot", () => {
  it("gives only that plot's numbers", () => {
    const reports = labReportsFor(withLab(), "p1");
    expect(reports).toHaveLength(1);
    expect(reports[0]!.reportNo).toBe("2026-S-SC-0827");
    expect(reports[0]!.values.map((v) => v.value)).toEqual([7.28, 0.88]);
  });

  it("puts the determinations in the order the certificate does", () => {
    // pH is sortOrder 10 and potassium 30; the rows arrived the other way up.
    const [report] = labReportsFor(withLab(), "p1");
    expect(report!.values.map((v) => v.determination)).toEqual([
      "soil_ph", "soil_exch_k",
    ]);
  });

  it("keeps a plot that is on two reports on both of them", () => {
    const reports = labReportsFor(withLab(), "p2");
    expect(reports).toHaveLength(2);
    expect(reports.map((r) => r.reportNo)).toEqual([
      "2026-W-PTC-0829", "2026-W-PTC-0828",
    ]);
  });

  it("orders reports sampled on the same day the same way every time", () => {
    const ledger = withLab();
    const forward = labReportsFor(ledger, "p2").map((r) => r.reportNo);
    const reversed = labReportsFor(
      { ...ledger, labResults: [...ledger.labResults].reverse() }, "p2",
    ).map((r) => r.reportNo);
    expect(reversed).toEqual(forward);
  });

  it("gives nothing for a plot that was never tested", () => {
    expect(labReportsFor(withLab(), "p3")).toEqual([]);
  });

  it("carries the laboratory's own sample code through", () => {
    const [report] = labReportsFor(withLab(), "p1");
    expect(report!.labCode).toBe("S338-1");
  });

  it("skips a result whose report or determination has not loaded", () => {
    const ledger = withLab();
    const orphaned: Ledger = {
      ...ledger,
      labResults: [
        ...ledger.labResults,
        { reportId: "gone", plotId: "p1", determination: "soil_ph", labCode: null, value: 9 },
        { reportId: "r_soil", plotId: "p1", determination: "zinc", labCode: null, value: 9 },
      ],
    };
    const reports = labReportsFor(orphaned, "p1");
    expect(reports).toHaveLength(1);
    expect(reports[0]!.values).toHaveLength(2);
  });
});

describe("the latest figure for one determination", () => {
  it("finds it", () => {
    const latest = latestLabValue(withLab(), "p2", "tissue_n");
    expect(latest).toEqual({
      value: 1.45, unit: "%", sampledOn: "2026-11-09", reportNo: "2026-W-PTC-0829",
    });
  });

  it("prefers the newer sample, not the newer certificate", () => {
    const ledger = withLab();
    // An older sample whose paperwork arrived later. The sample wins.
    const withOlder: Ledger = {
      ...ledger,
      labReports: [
        ...ledger.labReports,
        {
          id: "r_old", reportNo: "2025-W-PTC-0101", kind: "tissue", laboratory: "BSWM",
          sampledOn: "2025-06-01", issuedOn: "2026-12-31", analysisNote: null, note: null,
        },
      ],
      labResults: [
        ...ledger.labResults,
        { reportId: "r_old", plotId: "p2", determination: "tissue_n", labCode: null, value: 0.9 },
      ],
    };
    expect(latestLabValue(withOlder, "p2", "tissue_n")?.value).toBe(1.45);
  });

  it("is null when the plot has no such figure", () => {
    expect(latestLabValue(withLab(), "p1", "tissue_n")).toBeNull();
  });
});

describe("how a number reads", () => {
  it("prints two decimals and the unit", () => {
    expect(formatLabValue(147.65, "mg/kg")).toBe("147.65 mg/kg");
    expect(formatLabValue(1.4, "%")).toBe("1.40%");
  });

  it("leaves pH without one, because it has none", () => {
    expect(formatLabValue(7.28, "")).toBe("7.28");
  });

  it("names the two kinds of sample as the farm does", () => {
    expect(labKindLabel("soil")).toBe("Soil");
    expect(labKindLabel("tissue")).toBe("Leaf tissue");
  });
});

describe("which band a result falls in", () => {
  const band = (value: number) => bandFor(IRON, "tissue_fe", "mg/kg", value)?.band ?? null;

  it("reads the farm's own five iron results the way the analysis did", () => {
    // Plots 10, 14 and 24 came back Normal; plots 7 and 23 came back High.
    expect(band(102.32)).toBe("optimal");
    expect(band(147.65)).toBe("optimal");
    expect(band(195.61)).toBe("optimal");
    expect(band(450.88)).toBe("high");
    expect(band(455.61)).toBe("high");
  });

  it("includes the floor and excludes the ceiling, so bands meet cleanly", () => {
    expect(band(100)).toBe("optimal");
    expect(band(200)).toBe("high");
    expect(band(99.99)).toBe("suboptimal");
    expect(band(69.99)).toBe("very_low");
  });

  it("gives no verdict for a determination with no target", () => {
    expect(bandFor(IRON, "tissue_n", "%", 1.45)).toBeNull();
  });

  it("refuses a target whose unit is not the one the lab reported", () => {
    // The whole soil-potassium problem: a ppm target against a cmol/kg result
    // would colour a plot green on arithmetic nobody did.
    const ppm: LabRange[] = [{
      determination: "soil_exch_k", band: "optimal", unit: "ppm",
      lowerValue: 100, upperValue: 200, source: "the protocol", note: null,
    }];
    expect(bandFor(ppm, "soil_exch_k", "cmol/kg", 0.88)).toBeNull();
  });

  it("carries the source through, so a target can be argued with", () => {
    expect(bandFor(IRON, "tissue_fe", "mg/kg", 147.65)?.source).toBe("D-leaf guidelines");
  });
});

describe("the target shown beside a result", () => {
  it("writes the optimal band out in full", () => {
    expect(expectedRange(IRON, "tissue_fe", "mg/kg")).toBe("100.00 to 200.00 mg/kg");
  });

  it("is null where no optimal band has been entered", () => {
    expect(expectedRange(IRON, "tissue_n", "%")).toBeNull();
  });

  it("reads as a bound, not a half-empty range, when it is open-ended", () => {
    const atLeast: LabRange[] = [{
      determination: "tissue_n", band: "optimal", unit: "%",
      lowerValue: 1.3, upperValue: null, source: "x", note: null,
    }];
    expect(expectedRange(atLeast, "tissue_n", "%")).toBe("at least 1.30%");
    const below: LabRange[] = [{
      determination: "tissue_n", band: "optimal", unit: "%",
      lowerValue: null, upperValue: 1.8, source: "x", note: null,
    }];
    expect(expectedRange(below, "tissue_n", "%")).toBe("below 1.80%");
  });
});

describe("a result read together with its target", () => {
  it("attaches the band, the target and the source to the value", () => {
    const ledger: Ledger = { ...withLab(), labRanges: IRON };
    const [report] = labReportsFor(ledger, "p2");
    const iron = report!.values.find((v) => v.determination === "tissue_fe");
    expect(iron!.band).toBe("optimal");
    expect(iron!.expected).toBe("100.00 to 200.00 mg/kg");
    expect(iron!.source).toBe("D-leaf guidelines");
  });

  it("leaves a result with no target with no verdict at all", () => {
    const ledger: Ledger = { ...withLab(), labRanges: IRON };
    const [report] = labReportsFor(ledger, "p2");
    const nitrogen = report!.values.find((v) => v.determination === "tissue_n");
    expect(nitrogen!.band).toBeNull();
    expect(nitrogen!.expected).toBeNull();
    expect(nitrogen!.source).toBeNull();
  });
});

describe("the bar drawn beside a result", () => {
  it("scales the axis so a result far above the band still fits", () => {
    // Plot 7's iron, 450.88 against a band of 100 to 200.
    const bar = labBar(IRON, "tissue_fe", "mg/kg", 450.88)!;
    expect(bar.valuePct).toBeCloseTo(90.91, 1);
    expect(bar.bandStartPct).toBeCloseTo(20.16, 1);
    expect(bar.bandEndPct).toBeCloseTo(40.33, 1);
  });

  it("leaves a result inside the band short of the end of the track", () => {
    // Plot 14's iron, 147.65: the axis is set by the top of the band, not by
    // the value, so an in-range result does not look maxed out.
    const bar = labBar(IRON, "tissue_fe", "mg/kg", 147.65)!;
    expect(bar.valuePct).toBeLessThan(bar.bandEndPct);
    expect(bar.valuePct).toBeGreaterThan(bar.bandStartPct);
    expect(bar.bandEndPct).toBeCloseTo(90.91, 1);
  });

  it("draws nothing where there is no target to draw against", () => {
    expect(labBar(IRON, "tissue_n", "%", 1.45)).toBeNull();
  });

  it("draws nothing for an open-ended band, which has no width", () => {
    const open: LabRange[] = [{
      determination: "tissue_n", band: "optimal", unit: "%",
      lowerValue: 1.5, upperValue: null, source: "x", note: null,
    }];
    expect(labBar(open, "tissue_n", "%", 1.4)).toBeNull();
  });
});
