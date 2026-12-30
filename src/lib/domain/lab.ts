import type { ISODate, LabBand, LabKind, LabRange, Ledger } from "./types";

/**
 * Laboratory results, read per plot.
 *
 * The farm receives a certificate covering several plots at once; a person
 * standing on plot 14 wants the other half of that — every number anyone has
 * ever had for plot 14, newest first. These functions turn the one shape into
 * the other.
 *
 * A number is judged only where the farm has supplied a target for it, in the
 * target's own unit (0051). Where it has not, the result is shown with no
 * verdict at all rather than an assumed one: the protocol asks about soil K in
 * ppm and the certificate gives cmol/kg, and a green chip computed across that
 * gap would be worse than no chip.
 */

export type LabValue = {
  determination: string;
  label: string;
  /** Empty for pH, which has no unit. */
  unit: string;
  value: number;
  method: string | null;
  /** How it reads against its target, or null when there is no target. */
  band: LabBand | null;
  /**
   * The optimal band's range, written out — "100.00 to 200.00 mg/kg". Null
   * when no optimal band has been entered for this determination.
   */
  expected: string | null;
  /** Where the target came from. Null together with `band`. */
  source: string | null;
  /** The result and its band on one axis. Null when there is no target. */
  bar: LabBar | null;
};

/** Low to high. The screen colours and sorts by this order. */
export const LAB_BANDS: LabBand[] = ["very_low", "suboptimal", "optimal", "high"];

export const LAB_BAND_LABELS: Record<LabBand, string> = {
  very_low: "Very low",
  suboptimal: "Suboptimal",
  optimal: "Optimal",
  high: "High",
};

/**
 * Which band a value falls in, or null when this determination has no target.
 *
 * The lower bound is inclusive and the upper exclusive, so bands meet without
 * overlapping and a value of exactly 200 is high when optimal runs 100 to 200.
 *
 * A range whose unit does not match the result's is not applied. The database
 * refuses to store one (0051), and this is the same refusal on the way out:
 * two layers, because the thing being prevented is a plot being called healthy
 * on arithmetic nobody did.
 */
export function bandFor(
  ranges: LabRange[], determination: string, unit: string, value: number,
): LabRange | null {
  const applicable = ranges.filter(
    (r) => r.determination === determination && r.unit === unit,
  );
  for (const range of applicable) {
    const aboveFloor = range.lowerValue === null || value >= range.lowerValue;
    const belowCeiling = range.upperValue === null || value < range.upperValue;
    if (aboveFloor && belowCeiling) return range;
  }
  return null;
}

/**
 * Where a result and its recommended range sit on one axis, as percentages.
 *
 * The analysis Jamie works from draws each nutrient as a bar against a shaded
 * recommended band, and that picture answers "how far off are we" in a way a
 * number beside a number does not: plot 14's potassium at 1.82 against a
 * floor of 3.0 is obviously half of what it should be, which "1.82%, target
 * 3.00 to 6.50%" makes you work out.
 *
 * The axis is scaled to whichever is larger, the value or the top of the
 * band, plus a margin — so a result far above the band still fits and still
 * reads as far above, and a result inside the band does not fill the track.
 */
export type LabBar = {
  /** Where the bar ends, 0 to 100. */
  valuePct: number;
  /** Where the shaded recommended band starts and ends, 0 to 100. */
  bandStartPct: number;
  bandEndPct: number;
};

export function labBar(ranges: LabRange[], determination: string, unit: string, value: number):
  LabBar | null {
  const optimal = ranges.find(
    (r) => r.determination === determination && r.unit === unit && r.band === "optimal",
  );
  if (optimal === undefined) return null;
  const { lowerValue: low, upperValue: high } = optimal;
  if (low === null || high === null) return null;
  // A tenth of headroom above whichever is taller, so nothing touches the end
  // of the track and "above the band" stays visibly above it.
  const axis = Math.max(value, high) * 1.1;
  if (!(axis > 0)) return null;
  const pct = (n: number) => Math.max(0, Math.min(100, (n / axis) * 100));
  return {
    valuePct: pct(value),
    bandStartPct: pct(low),
    bandEndPct: pct(high),
  };
}

/**
 * The optimal band written out, for showing beside the result.
 *
 * An open-ended optimal band reads as "at least" or "below" rather than as a
 * range with a missing half, which would look like a bug.
 */
export function expectedRange(ranges: LabRange[], determination: string, unit: string):
  string | null {
  const optimal = ranges.find(
    (r) => r.determination === determination && r.unit === unit && r.band === "optimal",
  );
  if (optimal === undefined) return null;
  const { lowerValue: low, upperValue: high } = optimal;
  if (low !== null && high !== null) {
    return `${low.toFixed(2)} to ${formatLabValue(high, unit)}`;
  }
  if (low !== null) return `at least ${formatLabValue(low, unit)}`;
  if (high !== null) return `below ${formatLabValue(high, unit)}`;
  return null;
}

export type PlotLabReport = {
  reportNo: string;
  kind: LabKind;
  laboratory: string;
  sampledOn: ISODate;
  issuedOn: ISODate | null;
  /** The lab's code for this plot's bag on this report. */
  labCode: string | null;
  values: LabValue[];
};

/**
 * Every report that tested this plot, newest sample first.
 *
 * Ties break on the report number rather than falling out of whatever order
 * the rows arrived in: all three reports in hand were sampled on the same
 * morning, so without it the page would reorder itself between loads.
 */
export function labReportsFor(ledger: Ledger, plotId: string): PlotLabReport[] {
  const reportById = new Map(ledger.labReports.map((r) => [r.id, r]));
  const detByCode = new Map(ledger.labDeterminations.map((d) => [d.code, d]));

  const byReport = new Map<string, PlotLabReport>();
  for (const result of ledger.labResults) {
    if (result.plotId !== plotId) continue;
    const report = reportById.get(result.reportId);
    const det = detByCode.get(result.determination);
    // A result whose report or determination is missing is a half-loaded
    // ledger, not a finding. Skipping it is how the rest of the app treats a
    // dangling row, and showing an unlabelled number would be worse.
    if (report === undefined || det === undefined) continue;

    let entry = byReport.get(report.id);
    if (entry === undefined) {
      entry = {
        reportNo: report.reportNo,
        kind: report.kind,
        laboratory: report.laboratory,
        sampledOn: report.sampledOn,
        issuedOn: report.issuedOn,
        labCode: result.labCode,
        values: [],
      };
      byReport.set(report.id, entry);
    }
    const range = bandFor(ledger.labRanges, det.code, det.unit, result.value);
    entry.values.push({
      determination: det.code,
      label: det.label,
      unit: det.unit,
      value: result.value,
      method: det.method,
      band: range === null ? null : range.band,
      expected: expectedRange(ledger.labRanges, det.code, det.unit),
      source: range === null ? null : range.source,
      bar: labBar(ledger.labRanges, det.code, det.unit, result.value),
    });
  }

  const order = new Map(ledger.labDeterminations.map((d) => [d.code, d.sortOrder]));
  const rank = (code: string) => order.get(code) ?? Number.MAX_SAFE_INTEGER;
  for (const entry of byReport.values()) {
    entry.values.sort((a, b) => rank(a.determination) - rank(b.determination));
  }

  return [...byReport.values()].sort(
    (a, b) =>
      b.sampledOn.localeCompare(a.sampledOn) || b.reportNo.localeCompare(a.reportNo),
  );
}

/**
 * The most recent figure for one determination on one plot.
 *
 * Decided on the sampling date, not on when the certificate was issued: two
 * reports from the same morning can arrive a week apart, and the question
 * being asked is always "what was in the ground then", never "what came in
 * the post last".
 */
export function latestLabValue(
  ledger: Ledger, plotId: string, determination: string,
): { value: number; unit: string; sampledOn: ISODate; reportNo: string } | null {
  let best: { value: number; unit: string; sampledOn: ISODate; reportNo: string } | null =
    null;
  for (const report of labReportsFor(ledger, plotId)) {
    for (const v of report.values) {
      if (v.determination !== determination) continue;
      if (best === null || report.sampledOn > best.sampledOn) {
        best = {
          value: v.value, unit: v.unit,
          sampledOn: report.sampledOn, reportNo: report.reportNo,
        };
      }
    }
  }
  return best;
}

/**
 * A number as the certificate prints it: two decimals, then the unit.
 *
 * Two decimals rather than the stored precision, because that is what every
 * BSWM certificate gives and a pH of 7.2800 reads as a false claim about how
 * carefully it was measured.
 *
 * pH has no unit at all, and a percentage is written against the number the
 * way everyone writes it. Everything else gets a space.
 */
export function formatLabValue(value: number, unit: string): string {
  const number = value.toFixed(2);
  if (unit === "") return number;
  return unit === "%" ? `${number}%` : `${number} ${unit}`;
}

/** 'Soil' or 'Leaf tissue', for a heading. */
export function labKindLabel(kind: LabKind): string {
  return kind === "soil" ? "Soil" : "Leaf tissue";
}
