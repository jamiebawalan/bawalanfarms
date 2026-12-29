import { Empty, Note, Section } from "./ui";
import { formatDate } from "@/lib/domain/dates";
import { formatLabValue, labKindLabel, type PlotLabReport } from "@/lib/domain/lab";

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
              <ul className="mt-2 space-y-1.5">
                {report.values.map((v) => (
                  <li
                    key={v.determination}
                    className="flex items-baseline justify-between gap-3 border-b border-line pb-1.5 last:border-b-0"
                  >
                    <span>{v.label}</span>
                    <span className="shrink-0 whitespace-nowrap tabular font-semibold">
                      {formatLabValue(v.value, v.unit)}
                    </span>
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
