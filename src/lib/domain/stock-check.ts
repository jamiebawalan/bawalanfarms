/**
 * What the calendar says was applied, beside what left the shed.
 *
 * The farm found six lots of urea and had no way to ask the obvious question:
 * on the days somebody was paid to feed a plot, did any fertiliser come out of
 * the shed, and on the days stock came out, was anybody there to apply it? The
 * books hold both halves and had never been made to face each other.
 *
 * It reports and never corrects. A gap here is a question for the man who was
 * in the field, not an error with an obvious fix: a round applied from an
 * opened sack nobody logged and a draw entered against the wrong day look
 * identical from a database.
 */

import { bandFor, type Band, type CompletedRound } from "./calendar";
import type { ISODate, Ledger } from "./types";

/** How far apart the work and the draw may sit and still be the same job. */
export const SAME_JOB_DAYS = 3;

export type UseCheckRow = {
  date: ISODate;
  plotId: string;
  plotLabel: string;
  /** What says the work happened: paid labour, a protocol round, or neither. */
  work: string[];
  /** What left the shed on that day, in the input's own unit. */
  drawn: number;
  unit: string;
  /**
   * matched     — work and stock on the same day.
   * nearby      — the two are a few days apart, which is somebody writing up
   *               on Friday what he did on Wednesday, not a mistake.
   * no_stock    — the work is recorded and nothing came out of the shed.
   * no_work     — stock came out and nothing says who applied it or where.
   */
  state: "matched" | "nearby" | "no_stock" | "no_work";
  /** For `nearby`, the day the other half of it is on. */
  pairedWith: ISODate | null;
};

export type UseCheck = {
  inputType: string;
  label: string;
  unit: string;
  rows: UseCheckRow[];
  matched: number;
  /** Rows worth looking at: everything that is not a clean match. */
  questions: UseCheckRow[];
  totalDrawn: number;
};

/**
 * Which work would have used this input.
 *
 * By shelf, not by name. The protocol's rounds and the family's own expense
 * activities are different code spaces that the calendar already bands the
 * same way, and a side-dress round is the thing that uses urea whichever
 * catalogue named it.
 */
function bandOf(category: "care" | "protection" | "forcing"): Band {
  if (category === "forcing") return "induce";
  if (category === "protection") return "protect";
  return "fertilise";
}

function daysBetween(a: string, b: string): number {
  const ms = Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`);
  return Math.abs(Math.round(ms / 86_400_000));
}

/**
 * The check, for one thing the farm buys, over everything since `from`.
 *
 * Keyed on the plot and the day, because that is the grain a person can
 * answer at: "Plot 6, the 29th". A plot with blocks still reads as the plot —
 * the man feeding it walked the whole thing.
 */
export function checkInputUse(
  ledger: Ledger,
  rounds: readonly CompletedRound[],
  inputType: string,
  from: ISODate,
): UseCheck {
  const type = ledger.inputTypes.find((t) => t.code === inputType);
  const band = bandOf(type?.category ?? "care");
  const plotById = new Map(ledger.plots.map((p) => [p.id, p]));
  const cycleById = new Map(ledger.cycles.map((c) => [c.id, c]));
  const activityLabel = new Map(ledger.activities.map((a) => [a.code, a.label]));
  const lotIds = new Set(
    ledger.purchases.filter((p) => p.inputType === inputType).map((p) => p.id),
  );

  type Cell = { work: string[]; drawn: number };
  const cells = new Map<string, Cell>();
  const key = (plotId: string, date: string) => `${plotId}|${date}`;
  const cell = (plotId: string, date: string): Cell => {
    const found = cells.get(key(plotId, date));
    if (found !== undefined) return found;
    const made: Cell = { work: [], drawn: 0 };
    cells.set(key(plotId, date), made);
    return made;
  };

  // Work paid for in cash. The plainest evidence that somebody was in a field.
  const plotsOf = new Map<string, string[]>();
  for (const a of ledger.allocations) {
    if (a.plotId === null) continue;
    plotsOf.set(a.expenseId, [...(plotsOf.get(a.expenseId) ?? []), a.plotId]);
  }
  for (const e of ledger.expenses) {
    if (e.date < from || bandFor(e.activity) !== band) continue;
    for (const plotId of new Set(plotsOf.get(e.id) ?? [])) {
      cell(plotId, e.date).work.push(activityLabel.get(e.activity) ?? e.activity);
    }
  }

  // Protocol rounds answered "did it", which write no expense at all.
  for (const round of rounds) {
    if (round.doneOn < from || bandFor(round.activityCode) !== band) continue;
    const plotId = cycleById.get(round.cycleId)?.plotId;
    if (plotId === undefined) continue;
    cell(plotId, round.doneOn).work.push(round.title);
  }

  // What actually left the shed. Stock sold off never reached a plot.
  let totalDrawn = 0;
  for (const d of ledger.draws) {
    if (d.reason === "sold" || d.cycleId === null) continue;
    if (d.date < from || !lotIds.has(d.purchaseId)) continue;
    const plotId = cycleById.get(d.cycleId)?.plotId;
    if (plotId === undefined) continue;
    cell(plotId, d.date).drawn += d.quantity;
    totalDrawn += d.quantity;
  }

  const rows: UseCheckRow[] = [...cells.entries()].map(([k, c]) => {
    const [plotId, date] = k.split("|") as [string, ISODate];
    return {
      date,
      plotId,
      plotLabel: plotById.get(plotId)?.label ?? "Unknown plot",
      work: c.work,
      drawn: Math.round(c.drawn * 1000) / 1000,
      unit: type?.unit ?? "",
      state:
        c.work.length > 0 && c.drawn > 0
          ? ("matched" as const)
          : c.work.length > 0
            ? ("no_stock" as const)
            : ("no_work" as const),
      pairedWith: null,
    };
  });

  /*
   * Then the softening pass.
   *
   * A man writes up on Friday what he did on Wednesday, and the app would
   * otherwise report both days as faults: one with work and no stock, one
   * with stock and no work. Pairing them says the same thing without crying
   * twice, and keeps the loud rows for the ones that are really unexplained.
   */
  for (const row of rows) {
    if (row.state === "matched") continue;
    const mate = rows.find(
      (o) =>
        o.plotId === row.plotId &&
        o.date !== row.date &&
        daysBetween(o.date, row.date) <= SAME_JOB_DAYS &&
        ((row.state === "no_stock" && o.state === "no_work") ||
          (row.state === "no_work" && o.state === "no_stock")),
    );
    if (mate !== undefined) {
      // Both halves, in the one pass. Marking only the row being looked at
      // would leave its other half still shouting on its own day.
      row.state = "nearby";
      row.pairedWith = mate.date;
      mate.state = "nearby";
      mate.pairedWith = row.date;
    }
  }

  rows.sort(
    (a, b) =>
      b.date.localeCompare(a.date) ||
      a.plotLabel.localeCompare(b.plotLabel, undefined, { numeric: true }),
  );

  return {
    inputType,
    label: type?.label ?? inputType,
    unit: type?.unit ?? "",
    rows,
    matched: rows.filter((r) => r.state === "matched").length,
    questions: rows.filter((r) => r.state !== "matched"),
    totalDrawn: Math.round(totalDrawn * 1000) / 1000,
  };
}
