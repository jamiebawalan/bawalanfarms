import type { ISODate, LabKind, Ledger } from "./types";

/**
 * Laboratory results, read per plot.
 *
 * The farm receives a certificate covering several plots at once; a person
 * standing on plot 14 wants the other half of that — every number anyone has
 * ever had for plot 14, newest first. These functions turn the one shape into
 * the other.
 *
 * Nothing here judges a number. The protocol's thresholds are written in
 * different units from the ones the BSWM reports (it asks about soil K in ppm;
 * the certificate gives cmol/kg), and a verdict computed across that gap would
 * be worse than no verdict. The app shows what the lab said.
 */

export type LabValue = {
  determination: string;
  label: string;
  /** Empty for pH, which has no unit. */
  unit: string;
  value: number;
  method: string | null;
};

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
    entry.values.push({
      determination: det.code,
      label: det.label,
      unit: det.unit,
      value: result.value,
      method: det.method,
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
