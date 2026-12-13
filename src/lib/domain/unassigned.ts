import { areaOn } from "./plots";
import type { Centavos } from "./money";
import type { ISODate, Ledger, Plot, PlotArea } from "./types";

/**
 * The costs that belong to no plot, and whether anybody meant that.
 *
 * Money the farm spent sits in one of three places: on a plot, on the whole
 * farm by a decision somebody made, or nowhere. The third one is the problem
 * this exists to clear. A cost with no plot is skipped by the work calendar
 * (see calendar.ts, where an expense with no allocation is not a day's work),
 * is absent from the plot filter on the cost list, and is in no plot's cost
 * per plant. It is spend that happened and that nothing in the app can show
 * you against the land it happened on.
 *
 * Two different mistakes land there, and they are not equally wrong.
 *
 *   orphan   — attribution says direct or split, and the allocation rows are
 *              not there. Nobody chose this: the entry says it belongs to a
 *              plot and does not say which. Every one is a fault.
 *
 *   imported — the blank-plot rows of the spreadsheet import. The plot column
 *              was empty, so the import recorded them as whole-farm and gave
 *              each a reason inferred from its category, warning as it went.
 *              The warnings went to a screen nobody kept. Some of these are
 *              genuinely overhead; some are a plot's cost whose plot was not
 *              typed. Only somebody who was there can tell them apart.
 *
 * Which is why "whole farm" is an answer here and not a failure state. The
 * queue is asking a question, and "it really is the whole farm's" closes the
 * row as surely as naming a plot does.
 */

export type UnassignedKind = "orphan" | "imported";

export type UnassignedCost = {
  id: string;
  kind: UnassignedKind;
  date: ISODate;
  /** The activity's label where there is one, else its bare code. */
  what: string;
  category: string;
  amountCentavos: Centavos;
  /** What the import inferred, for the rows where it inferred something. */
  farmWideReason: string | null;
  paidTo: string | null;
  note: string | null;
};

export type UnassignedQueue = {
  costs: UnassignedCost[];
  orphanCentavos: Centavos;
  importedCentavos: Centavos;
};

/**
 * Everything still waiting on an answer, biggest first.
 *
 * Biggest first for the same reason the activity queue is: ₱50,000 of peanut
 * seed in the wrong place moves a plot's cost per plant, and ₱180 of coffee
 * for the crew does not. A queue sorted by date is a queue that spends its
 * first afternoon on the small stuff.
 *
 * Orphans come before the imported rows whatever they are worth. An orphan is
 * a fault in the data and an imported whole-farm row is a question about it;
 * clearing the faults first means the queue's own count stops being wrong.
 */
export function unassignedCosts(
  ledger: Ledger,
  activityLabel: ReadonlyMap<string, string>,
): UnassignedQueue {
  const allocated = new Set(ledger.allocations.map((a) => a.expenseId));

  const costs: UnassignedCost[] = [];
  for (const e of ledger.expenses) {
    // Already looked at and confirmed as nobody's plot in particular. The
    // answer is kept on the row so the queue cannot ask twice.
    if (e.plotConfirmedAt) continue;

    let kind: UnassignedKind;
    if (e.attribution === "direct" || e.attribution === "split") {
      if (allocated.has(e.id)) continue;
      kind = "orphan";
    } else if (e.attribution === "farm_wide") {
      // A whole-farm cost entered in the app was a choice somebody made on
      // the form, with a reason they picked. Only the import's blank-plot
      // rows are in question, and the import key is what says so.
      if (!e.importKey) continue;
      kind = "imported";
    } else {
      // Equipment belongs to the farm by definition, not to a plot.
      continue;
    }

    costs.push({
      id: e.id,
      kind,
      date: e.date,
      what: activityLabel.get(e.activity) ?? e.activity,
      category: e.category,
      amountCentavos: e.amountCentavos,
      farmWideReason: e.farmWideReason ?? null,
      paidTo: e.paidTo ?? null,
      // The free text under "Other" is the only thing some of these rows say
      // about themselves, so it is shown wherever it exists.
      note: e.activityOtherNote ?? e.note ?? null,
    });
  }

  costs.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "orphan" ? -1 : 1;
    if (b.amountCentavos !== a.amountCentavos) return b.amountCentavos - a.amountCentavos;
    // A stable tiebreak, so the same queue is in the same order twice. Without
    // it, two ₱500 rows can swap places between loads and the row somebody was
    // about to tap moves under their thumb.
    return a.id < b.id ? -1 : 1;
  });

  const sum = (kind: UnassignedKind) =>
    costs.filter((c) => c.kind === kind).reduce((a, c) => a + c.amountCentavos, 0);

  return {
    costs,
    orphanCentavos: sum("orphan"),
    importedCentavos: sum("imported"),
  };
}

export type PlotChoice = {
  plotId: string;
  code: string;
  label: string;
  /** Square metres in force on the cost's own date, or null if never surveyed. */
  areaSqm: number | null;
};

/**
 * The plots a cost can be given, with the area in force on its own date.
 *
 * Effective-dated, because a plot resurveyed last March must not change how a
 * cost from the year before it is split. It is recomputed for each cost in the
 * queue rather than once for the screen: the queue walks across two years of
 * dates, and a preview built from today's areas would show him a split the
 * server would then save differently.
 *
 * A plot with no area on that date is still offered — it can take the whole of
 * a cost on its own — and only a split across several has to leave it out,
 * which the split itself reports.
 */
export function plotChoicesOn(
  plots: readonly Plot[],
  areas: readonly PlotArea[],
  onDate: ISODate,
): PlotChoice[] {
  return plots
    .filter((p) => p.active)
    .map((p) => ({
      plotId: p.id,
      code: p.code,
      label: p.label,
      areaSqm: areaOn(areas, p.id, onDate),
    }));
}

export function plotChoices(ledger: Ledger, onDate: ISODate): PlotChoice[] {
  return plotChoicesOn(ledger.plots, ledger.plotAreas, onDate);
}
