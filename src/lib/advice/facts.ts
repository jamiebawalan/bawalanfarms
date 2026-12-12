import { cyclePnL } from "@/lib/domain/pnl";
import { cycleAgeMonths } from "@/lib/domain/age";
import { mapForPlantedOn } from "@/lib/domain/protocol";
import { areaOn } from "@/lib/domain/plots";
import { labelFor } from "@/lib/domain/labels";
import { periodSpend } from "@/lib/domain/reports";
import { formatPeso } from "@/lib/domain/money";
import { plotIsOccupiedOn } from "@/lib/domain/allocation";
import type { Cycle, ISODate, Ledger, Plot } from "@/lib/domain/types";

/**
 * The facts a question can be answered from.
 *
 * One rule shapes this whole file: the model does language, not arithmetic.
 * Every figure here comes back from the same tested function that puts it on
 * a screen — cyclePnL, periodSpend, areaOn, cycleAgeMonths. Nothing is handed
 * over as raw rows for Claude to add up, because an answer that is confidently
 * ₱40,000 out is worse than no answer at all, and nobody checking it would
 * know. If a number is wrong here it is wrong on the plot page too, which is
 * the only kind of wrong this farm can actually notice and fix.
 *
 * Money crosses the boundary as whole pesos and as formatted text. The model
 * never sees centavos, because it would eventually divide by a hundred in
 * prose and be out by two orders of magnitude.
 */

const pesos = (centavos: number) => Math.round(centavos / 100);

export type PlotFact = {
  plot: string;
  name: string;
  areaSqm: number | null;
  areaHa: number | null;
  crop: string | null;
  status: string | null;
  plantedOn: string | null;
  /** Calendar months since planting. Not the same thing as MAP. */
  ageMonths: number | null;
  /**
   * Months after planting, agronomically — what the protocol runs off.
   *
   * Taken from effectivePlantedOn, never from the calendar planting date.
   * That is the whole point of the field: a block set back by drought is
   * younger in protocol terms than the calendar says, and the farm steers by
   * the protocol number. Null means nobody has set the stage yet — which is
   * worth saying out loud, not quietly filling in from the calendar.
   */
  mapMonth: number | null;
  /** Per block, where a plot is subdivided and the blocks differ. */
  blocks: { name: string; mapMonth: number | null; plants: number | null }[];
  plantCount: number | null;
  plantCountTakenOn: string | null;
  costToDate: string | null;
  revenue: string | null;
};

/**
 * Every plot, as it stands today.
 *
 * Given up front rather than behind a tool call: "how old is plot 17" and
 * "how many plots are there" are the commonest questions, and making them
 * cost a round trip would make the thing feel slow for no gain. There are
 * eighteen plots, so this is small.
 */
export function plotFacts(ledger: Ledger, today: ISODate): PlotFact[] {
  const cropLabel = new Map(ledger.crops.map((c) => [c.code, c.label]));

  return ledger.plots
    .filter((p) => p.active)
    .map((plot) => {
      const cycle = ledger.cycles.find(
        (c) => c.plotId === plot.id && plotIsOccupiedOn(c, today),
      );
      const pnl = cycle === undefined ? null : cyclePnL(ledger, cycle.id, today);
      const areaSqm = areaOn(ledger.plotAreas, plot.id, today);
      const plantedOn = cycle?.datePlanted ?? null;
      const stageDate = cycle?.effectivePlantedOn ?? null;

      const blocks =
        cycle === undefined
          ? []
          : ledger.subPlots
              .filter((b) => b.cycleId === cycle.id)
              .map((b) => ({
                name: b.name,
                mapMonth:
                  b.effectivePlantedOn == null
                    ? null
                    : mapForPlantedOn(b.effectivePlantedOn, today),
                plants: b.plantCount ?? null,
              }));

      return {
        plot: plot.code,
        name: plot.label,
        areaSqm,
        areaHa: areaSqm === null ? null : Math.round((areaSqm / 10_000) * 100) / 100,
        crop: cycle === undefined ? null : cropLabel.get(cycle.crop) ?? cycle.crop,
        status: cycle?.status ?? null,
        plantedOn,
        ageMonths: cycle === undefined ? null : cycleAgeMonths(cycle, today),
        mapMonth: stageDate === null ? null : mapForPlantedOn(stageDate, today),
        blocks,
        plantCount: pnl?.plantCount ?? null,
        plantCountTakenOn: pnl?.plantCountDate ?? null,
        costToDate: pnl === null ? null : formatPeso(pnl.totalCostCentavos),
        revenue: pnl === null ? null : formatPeso(pnl.revenueCentavos),
      };
    });
}

/**
 * The cycle a plot code names, or a reason the model can repeat.
 *
 * Tagged with `ok` rather than probed with `"error" in found`: TypeScript
 * widens both arms of an untagged union with an optional `error`, so the `in`
 * check narrows nothing and every caller silently loses its types.
 */
type Found =
  | { ok: true; plot: Plot; cycle: Cycle }
  | { ok: false; error: string };

function cycleFor(ledger: Ledger, plotCode: string, today: ISODate): Found {
  const plot = ledger.plots.find(
    (p) => p.code.toLowerCase() === plotCode.trim().toLowerCase(),
  );
  if (plot === undefined) return { ok: false, error: `There is no plot ${plotCode}.` };
  const cycle = ledger.cycles.find(
    (c) => c.plotId === plot.id && plotIsOccupiedOn(c, today),
  );
  if (cycle === undefined) {
    return { ok: false, error: `Plot ${plot.code} has no crop growing on it right now.` };
  }
  return { ok: true, plot, cycle };
}

/**
 * What a plot has cost, cut both ways.
 *
 * By category says what kind of money it was; by activity says what work it
 * bought. Both, because "fertiliser cost" means the second and "input cost"
 * means the first, and which one somebody meant is usually clear from the
 * question but never from the number alone.
 */
export function plotCosts(ledger: Ledger, plotCode: string, today: ISODate) {
  const found = cycleFor(ledger, plotCode, today);
  if (!found.ok) return { error: found.error };

  const pnl = cyclePnL(ledger, found.cycle.id, today);
  if (pnl === null) return { error: `Nothing is recorded for plot ${plotCode}.` };
  const label = labelFor(ledger);

  return {
    plot: found.plot.code,
    totalCost: formatPeso(pnl.totalCostCentavos),
    directCost: formatPeso(pnl.directCostCentavos),
    stockDrawnOntoIt: formatPeso(pnl.inputDrawCostCentavos),
    shareOfFarmWideCosts: formatPeso(pnl.farmWideShareCentavos),
    revenue: formatPeso(pnl.revenueCentavos),
    costPerPlant:
      pnl.costPerPlantCentavos === null ? null : formatPeso(pnl.costPerPlantCentavos),
    byCategory: pnl.costByCategory.map((r) => ({
      category: r.category,
      amount: formatPeso(r.amountCentavos),
      pesos: pesos(r.amountCentavos),
    })),
    byActivity: pnl.costByActivity.map((r) => ({
      activity: label.get(r.activity) ?? r.activity,
      amount: formatPeso(r.amountCentavos),
      pesos: pesos(r.amountCentavos),
    })),
  };
}

/**
 * What was done on a plot, and when.
 *
 * The answer to "when did we last fertilise" is a date somebody wrote down,
 * so this returns the entries themselves rather than a summary of them. Both
 * kinds of outflow are here: money logged as an expense, and stock drawn out
 * of the shed, which is work done just as much but lives in another table.
 */
export function plotWorkLog(
  ledger: Ledger,
  plotCode: string,
  today: ISODate,
  opts: { activity?: string; from?: string; to?: string; limit?: number } = {},
) {
  const found = cycleFor(ledger, plotCode, today);
  if (!found.ok) return { error: found.error };

  const label = labelFor(ledger);
  const needle = opts.activity?.trim().toLowerCase() ?? null;
  const from = opts.from ?? "0000-01-01";
  const to = opts.to ?? "9999-12-31";

  // What this plot was charged, expense by expense. A cost split across plots
  // must report this plot's share, never the whole entry.
  const shareOf = new Map(
    ledger.allocations
      .filter((a) => a.plotId === found.plot.id)
      .map((a) => [a.expenseId, a.amountCentavos]),
  );

  const rows: {
    date: string;
    what: string;
    category: string;
    amount: string;
    note: string | null;
  }[] = [];

  for (const e of ledger.expenses) {
    const share = shareOf.get(e.id);
    if (share === undefined || e.date < from || e.date > to) continue;
    const what = label.get(e.activity) ?? e.activity;
    if (needle !== null && !what.toLowerCase().includes(needle)) continue;
    rows.push({
      date: e.date,
      what,
      category: e.category,
      amount: formatPeso(share),
      note: e.note ?? null,
    });
  }

  const purchaseById = new Map(ledger.purchases.map((p) => [p.id, p]));
  for (const d of ledger.draws) {
    if (d.cycleId !== found.cycle.id || d.date < from || d.date > to) continue;
    const purchase = purchaseById.get(d.purchaseId);
    const what = `Used ${d.quantity} ${purchase?.unit ?? ""} ${purchase?.inputTypeLabel ?? "stock"}`.trim();
    if (needle !== null && !what.toLowerCase().includes(needle)) continue;
    rows.push({
      date: d.date,
      what,
      category: "Farm Inputs",
      amount:
        purchase === undefined
          ? "—"
          : formatPeso(Math.round(purchase.unitCostCentavos * d.quantity)),
      note: d.doseNote ?? null,
    });
  }

  rows.sort((a, b) => b.date.localeCompare(a.date));
  const limit = Math.min(opts.limit ?? 40, 100);
  return {
    plot: found.plot.code,
    matched: rows.length,
    showing: Math.min(rows.length, limit),
    entries: rows.slice(0, limit),
  };
}

/** Farm-wide spend over a window, for questions that are not about one plot. */
export function farmSpend(ledger: Ledger, from: string, to: string) {
  const spend = periodSpend(ledger, from as ISODate, to as ISODate);
  return {
    from,
    to,
    total: formatPeso(spend.totalCentavos),
    byCategory: spend.byCategory.map((r) => ({
      category: r.key,
      amount: formatPeso(r.amountCentavos),
    })),
    byActivity: spend.byActivity.slice(0, 25).map((r) => ({
      activity: r.label,
      amount: formatPeso(r.amountCentavos),
    })),
    byPlot: spend.byPlot.map((r) => ({
      plot: r.label,
      amount: formatPeso(r.amountCentavos),
    })),
  };
}

/** The words the farm files work under, so the model asks for ones that exist. */
export function activityVocabulary(ledger: Ledger): string {
  const groups = new Map<string, string[]>();
  for (const a of ledger.activities) {
    if (a.active === false) continue;
    groups.set(a.activityGroup, [...(groups.get(a.activityGroup) ?? []), a.label]);
  }
  return [...groups.entries()]
    .map(([group, labels]) => `${group}: ${labels.join(", ")}`)
    .join("\n");
}
