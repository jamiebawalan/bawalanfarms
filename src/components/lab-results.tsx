import { cx, Empty, Note, Section } from "./ui";
import { formatDate } from "@/lib/domain/dates";
import {
  formatLabValue, labKindLabel, LAB_BAND_LABELS,
  type LabBar, type PlotLabReport,
} from "@/lib/domain/lab";
import type { LabBand } from "@/lib/domain/types";

/**
 * How a result reads against its target.
 *
 * Never colour alone. Out in a plot at midday the screen is washed out, a
 * third of the family reads it on a phone held at arm's length, and red and
 * green are the two colours people most often cannot tell apart — so the band
 * is written in words inside the chip and the colour only reinforces it.
 *
 * The tints come from the theme tokens, which are redefined under
 * prefers-color-scheme: dark, so this needs no second set of classes.
 */
/**
 * The result drawn against its recommended range.
 *
 * Decoration on its own would not earn the space; this answers "how far off"
 * at a glance, which the two numbers above it do not. Plot 14's potassium at
 * 1.82 against a floor of 3.00 is visibly about half of what it should be.
 *
 * Hidden from screen readers: everything it shows is already in the text
 * above and below it, and a bar announced as a bar is noise.
 */
function BandBar({ bar, band }: { bar: LabBar; band: LabBand | null }) {
  return (
    <div
      aria-hidden
      className="relative mt-1.5 h-2.5 overflow-hidden rounded-full bg-paper-sunk"
    >
      <div
        className="absolute inset-y-0 bg-brand-tint"
        style={{
          left: `${bar.bandStartPct}%`,
          width: `${Math.max(0, bar.bandEndPct - bar.bandStartPct)}%`,
        }}
      />
      <div
        className={cx(
          "absolute inset-y-0 left-0 rounded-full",
          band === "optimal" && "bg-brand",
          (band === "suboptimal" || band === "high") && "bg-warn",
          band === "very_low" && "bg-danger",
          band === null && "bg-line-strong",
        )}
        style={{ width: `${bar.valuePct}%` }}
      />
    </div>
  );
}

function BandChip({ band }: { band: LabBand }) {
  return (
    <span
      className={cx(
        "rounded-lg border-2 px-2 py-0.5 text-sm font-semibold",
        band === "optimal" && "border-brand bg-brand-tint text-brand-strong",
        band === "suboptimal" && "border-warn bg-warn-tint text-warn",
        band === "high" && "border-warn bg-warn-tint text-warn",
        band === "very_low" && "border-danger bg-danger-tint text-danger",
      )}
    >
      {LAB_BAND_LABELS[band]}
    </span>
  );
}

/**
 * What the laboratory said about this plot.
 *
 * Read-only, and collapsed by default: these arrive a few times a year and are
 * looked at when a fertiliser decision is being made, not every day. The
 * summary line carries the one thing worth seeing without opening it — when
 * the plot was last sampled — because the commonest question about a lab
 * result is whether there is a recent one at all.
 *
 * Each report keeps its own heading rather than every number being poured into
 * one table. Two certificates from the same morning carry different
 * determinations in different units, and the report number is what gets quoted
 * back to the lab when a figure looks wrong.
 */
export function LabResults({ reports }: { reports: PlotLabReport[] }) {
  const latest = reports[0];
  const summary =
    latest === undefined
      ? "Nothing on file"
      : `Last sampled ${formatDate(latest.sampledOn)}` +
        ` · ${reports.length} report${reports.length === 1 ? "" : "s"}`;

  return (
    <Section title="Lab results" summary={summary}>
      {reports.length === 0 ? (
        <Empty>No soil or tissue test has been recorded for this plot.</Empty>
      ) : (
        <div className="space-y-5">
          {reports.map((report) => (
            <div key={report.reportNo}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="font-bold">
                  {labKindLabel(report.kind)} · sampled {formatDate(report.sampledOn)}
                </span>
                <span className="tabular text-sm text-ink-soft">{report.reportNo}</span>
              </div>
              <ul className="mt-2 space-y-2">
                {report.values.map((v) => (
                  <li
                    key={v.determination}
                    className="border-b border-line pb-2 last:border-b-0"
                  >
                    <div className="flex items-baseline justify-between gap-3">
                      <span>{v.label}</span>
                      <span className="flex shrink-0 items-baseline gap-2 whitespace-nowrap">
                        {v.band === null ? null : <BandChip band={v.band} />}
                        <span className="tabular font-semibold">
                          {formatLabValue(v.value, v.unit)}
                        </span>
                      </span>
                    </div>
                    {/*
                      The target, where there is one. "No target on file" is
                      said out loud rather than left blank: a blank reads as a
                      pass, and most of these determinations have no target
                      yet.
                    */}
                    {v.bar === null ? null : <BandBar bar={v.bar} band={v.band} />}
                    <p className="mt-1 text-sm text-ink-soft">
                      {v.expected === null
                        ? "No target on file."
                        : `Target ${v.expected}.`}
                    </p>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-sm text-ink-soft">
                {report.laboratory === "" ? null : <>{report.laboratory}. </>}
                {report.issuedOn === null
                  ? "Not yet issued."
                  : `Issued ${formatDate(report.issuedOn)}.`}
                {report.labCode === null ? null : ` Sample ${report.labCode}.`}
              </p>
            </div>
          ))}
          {/*
            The protocol decides DAP against ammonium sulfate on soil P in ppm
            and the MOP rate on soil K in ppm. The BSWM certificate reports
            phosphorus in mg/kg, which is the same thing, but potassium in
            cmol/kg, which is not — so the app deliberately stops at showing
            the number rather than converting it and putting a threshold
            beside it.
          */}
          {reports.some((r) => r.kind === "soil") ? (
            <Note>
              The protocol&rsquo;s potassium thresholds are written in ppm and the
              laboratory reports exchangeable potassium in cmol/kg, so the two
              cannot be compared directly yet.
            </Note>
          ) : null}
        </div>
      )}
    </Section>
  );
}
