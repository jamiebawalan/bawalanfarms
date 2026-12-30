import { Empty, Note, Section } from "./ui";
import { formatDateShort } from "@/lib/domain/dates";
import { formatNutrientKg, type PlotNutrition } from "@/lib/domain/nutrition";

/**
 * A nutrient symbol with its subscripts.
 *
 * Stored as plain 'P2O5' because the database is read by psql and by people
 * writing SQL, and a subscript character there would be unsearchable. The
 * typography is put back here, where it is being read.
 */
function Symbol({ symbol }: { symbol: string }) {
  const parts = symbol.split(/(\d+)/).filter((p) => p !== "");
  return (
    <>
      {parts.map((part, i) =>
        /^\d+$/.test(part) ? <sub key={i}>{part}</sub> : <span key={i}>{part}</span>,
      )}
    </>
  );
}

/** Uses shown before the rest are folded away. */
const SHOWN = 6;

/**
 * What this plot has been fed, and what that came to in nutrients.
 *
 * The other half of the lab results, and sitting beside them for that reason:
 * the certificate says what is in the ground now, this says what was put
 * there. A fertiliser decision is made by reading the two together, which
 * until now meant adding up draws on paper.
 *
 * Collapsed by default, and near the bottom of the page. It answers a
 * question asked when a round is being planned, not one asked every day, and
 * the page above it is already long.
 */
export function Nutrition({ nutrition }: { nutrition: PlotNutrition }) {
  const { totals, applications, hectares, unanalysed, lastFed } = nutrition;

  const summary =
    applications.length === 0
      ? "Nothing applied yet"
      : `${applications.length} use${applications.length === 1 ? "" : "s"}` +
        (lastFed === null ? "" : ` · last fed ${formatDateShort(lastFed)}`);

  const shown = applications.slice(0, SHOWN);
  const rest = applications.slice(SHOWN);

  /*
   * Oxides are named once, under the table, rather than a conversion being
   * printed on every row. The conversion is only wanted when a soil report is
   * open beside it; on every other reading it is noise in the one place that
   * has to stay scannable.
   */
  const oxides = totals.filter((t) => t.asElement !== null);

  return (
    <Section title="Nutrition applied" summary={summary}>
      {applications.length === 0 ? (
        <Empty>
          No fertiliser, foliar spray or forcing has been drawn for this cycle.
        </Empty>
      ) : (
        <>
          <h4 className="mb-2 text-sm font-bold uppercase tracking-wide text-ink-soft">
            This cycle, from stock drawn
          </h4>
          {totals.length === 0 ? (
            <Empty>Nothing drawn so far carries a nutrient analysis.</Empty>
          ) : (
            <table className="w-full">
              <thead>
                <tr className="text-sm font-semibold text-ink-soft">
                  <th className="pb-1.5 text-left font-semibold">Nutrient</th>
                  <th className="pb-1.5 text-right font-semibold">Total</th>
                  <th className="pb-1.5 pl-3 text-right font-semibold">Per hectare</th>
                </tr>
              </thead>
              <tbody>
                {totals.map((t) => (
                  <tr key={t.code} className="border-b border-line last:border-b-0">
                    <td className="py-1.5">
                      {t.label.includes("(") ? (
                        <>
                          {t.label.slice(0, t.label.indexOf("(") + 1)}
                          <Symbol symbol={t.symbol} />
                          {")"}
                        </>
                      ) : (
                        t.label
                      )}
                    </td>
                    <td className="whitespace-nowrap py-1.5 text-right tabular font-semibold">
                      {formatNutrientKg(t.kg)}
                    </td>
                    <td className="whitespace-nowrap py-1.5 pl-3 text-right tabular text-ink-soft">
                      {t.kgPerHa === null ? "—" : `${formatNutrientKg(t.kgPerHa)}/ha`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {oxides.length > 0 ? (
            <Note>
              Phosphorus and potassium are counted the way the sack is labelled,
              as P<sub>2</sub>O<sub>5</sub> and K<sub>2</sub>O. As the elements
              the laboratory reports, that is{" "}
              {oxides.map((t, i) => (
                <span key={t.code}>
                  {i > 0 ? " and " : ""}
                  <b className="tabular">
                    {formatNutrientKg(t.asElement!.kg)} {t.asElement!.symbol}
                  </b>
                </span>
              ))}
              .
            </Note>
          ) : null}

          {hectares === null ? (
            <Note>
              This plot has never been surveyed, so there is no per-hectare
              figure.
            </Note>
          ) : null}

          {unanalysed.length > 0 ? (
            <Note tone="warn">
              Not counted, for want of an analysis:{" "}
              {unanalysed
                .map((u) => `${u.quantity} ${u.unit} of ${u.label}`)
                .join(", ")}
              . Read the guaranteed analysis off the sack and it can be added.
            </Note>
          ) : null}

          <h4 className="mb-2 mt-5 border-t-2 border-line pt-4 text-sm font-bold uppercase tracking-wide text-ink-soft">
            Each use
          </h4>
          <ul className="divide-y-2 divide-line">
            {shown.map((a) => (
              <Use key={a.drawIds.join("-")} use={a} />
            ))}
          </ul>
          {rest.length > 0 ? (
            <details className="mt-1 border-t-2 border-line pt-3">
              <summary className="cursor-pointer list-none font-bold text-brand [&::-webkit-details-marker]:hidden">
                Show the other {rest.length} use{rest.length === 1 ? "" : "s"}
              </summary>
              <ul className="mt-1 divide-y-2 divide-line">
                {rest.map((a) => (
                  <Use key={a.drawIds.join("-")} use={a} />
                ))}
              </ul>
            </details>
          ) : null}

          <Note>
            Counted from the stock drawn for this plot. A use written down twice
            and voided does not count.
          </Note>
        </>
      )}
    </Section>
  );
}

function Use({ use }: { use: PlotNutrition["applications"][number] }) {
  return (
    <li className="py-2.5">
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-bold">{formatDateShort(use.date)}</span>
        <span className="shrink-0 whitespace-nowrap tabular font-semibold">
          {use.quantity} {use.unit}
        </span>
      </div>
      <div className="mt-0.5 text-sm text-ink-soft">
        {use.label}
        {use.missing === "regulator" ? (
          <>
            {" "}
            <span className="rounded-full bg-brand-tint px-2 py-0.5 text-xs font-bold text-brand">
              forcing
            </span>
            <br />
            Growth regulator &mdash; no nutrients.
          </>
        ) : use.missing === "unanalysed" ? (
          <> &middot; <span className="font-semibold text-warn">no analysis on file</span></>
        ) : (
          use.nutrients.map((n) => (
            <span key={n.code}>
              {" "}
              &middot; <span className="tabular">{formatNutrientKg(n.kg)}</span>{" "}
              <Symbol symbol={n.symbol} />
            </span>
          ))
        )}
      </div>
    </li>
  );
}
