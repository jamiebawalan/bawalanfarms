import { areaOn } from "./plots";
import type { ISODate, Ledger } from "./types";

/**
 * How much of each nutrient a plot has actually been given.
 *
 * Worked out from the stock that left the shed for this cycle, so there is
 * nothing extra to record in the field: a fertiliser round, a foliar spray and
 * a forcing both draw stock already, and both get counted here.
 *
 * The figures are what was applied, not what the plant took up. A kilo of
 * nitrogen spread in December is not a kilo of nitrogen in the leaf, and
 * nothing in this file pretends otherwise — it is the other half of the lab
 * result, which says what is there now.
 */

/** Grams, to the thousandth, so a 2 g micronutrient dose does not vanish. */
function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export type NutrientTotal = {
  code: string;
  label: string;
  symbol: string;
  /** Kilos of this nutrient applied to the cycle. */
  kg: number;
  /** Kilos per hectare, null where the plot has never been surveyed. */
  kgPerHa: number | null;
  /**
   * The same figure as the element a laboratory reports, for an oxide.
   *
   * Null for nitrogen and the trace elements, which are already elements. See
   * 0047: a sack's second and third numbers are P2O5 and K2O, and a soil
   * report's are P and K.
   */
  asElement: { symbol: string; kg: number } | null;
};

/**
 * One product put on this plot on one day, with what it carried.
 *
 * A round that ran a lot empty and finished on the next one is recorded as
 * two draws, and that split is bookkeeping the shed does, not something that
 * happened in the field: Anthony spread 60.830 kg of urea once. So draws of
 * the same product on the same day are added up into a single line here.
 */
export type NutrientApplication = {
  /** The draws behind this line, in case one has to be traced back. */
  drawIds: string[];
  date: ISODate;
  inputType: string;
  label: string;
  /** In the product's own unit, as the draw records it. */
  quantity: number;
  unit: string;
  /** Kilos of product, where the pack size is known. Null for a litre. */
  kg: number | null;
  /** What it carried, in the oxide units the sack is labelled in. */
  nutrients: { code: string; symbol: string; kg: number }[];
  /**
   * Why it carried nothing, where it carried nothing.
   *
   * 'regulator' is ethephon: a forcing round is a real event on this plot and
   * belongs in the history, but it feeds nothing and must not be summed.
   * 'unanalysed' is a fertiliser whose analysis nobody has entered — said out
   * loud, because silently counting it as zero would understate the plot.
   */
  missing: "regulator" | "unanalysed" | null;
};

export type PlotNutrition = {
  totals: NutrientTotal[];
  applications: NutrientApplication[];
  /** Hectares the per-hectare column is divided by, null if unsurveyed. */
  hectares: number | null;
  /** Products in the history with no analysis on file, for one warning. */
  unanalysed: { label: string; quantity: number; unit: string }[];
  lastFed: ISODate | null;
};

/**
 * The product's weight in kilos, where that can be known.
 *
 * A draw is recorded in the product's own unit: 3 sacks, 2 kg, 1.5 litres.
 * Percent-by-weight needs kilos, so a litre of anything returns null rather
 * than being assumed to weigh a kilo — the nutrient products are all solids,
 * and a liquid here is a herbicide or the ethephon, neither of which is
 * counted anyway.
 */
export function drawKg(
  quantity: number,
  unit: string,
  kgPerUnit: number | null,
): number | null {
  const u = unit.toLowerCase();
  if (u === "kg") return round3(quantity);
  if (kgPerUnit === null || kgPerUnit <= 0) return null;
  if (u === "litre" || u === "l" || u === "liter") return null;
  return round3(quantity * kgPerUnit);
}

/**
 * Everything applied to one cycle, newest first.
 *
 * Only the 'care' and 'forcing' shelves appear. Herbicide and insecticide
 * leave the shed for this plot too, but they are not nutrition and a section
 * that listed them would bury the four lines that matter under twenty that
 * do not.
 *
 * Draws sold off the farm carry no cycle and never reach this. Voided draws
 * are already gone: the ledger drops them as it loads (see 0045), which is
 * why nothing here looks at voidedAt.
 */
export function nutritionFor(
  ledger: Ledger,
  cycleId: string,
  plotId: string,
  onDate: ISODate,
): PlotNutrition {
  const typeByCode = new Map(ledger.inputTypes.map((t) => [t.code, t]));
  const purchaseById = new Map(ledger.purchases.map((p) => [p.id, p]));
  const nutrientByCode = new Map(ledger.nutrients.map((n) => [n.code, n]));

  const analysisFor = new Map<string, { nutrient: string; percent: number }[]>();
  for (const row of ledger.inputNutrients) {
    const list = analysisFor.get(row.inputType) ?? [];
    list.push({ nutrient: row.nutrient, percent: row.percent });
    analysisFor.set(row.inputType, list);
  }

  const byDayAndProduct = new Map<string, NutrientApplication>();
  const totalKg = new Map<string, number>();
  const unanalysed = new Map<string, { label: string; quantity: number; unit: string }>();

  for (const draw of ledger.draws) {
    if (draw.cycleId !== cycleId) continue;
    if (draw.reason !== "applied") continue;
    const purchase = purchaseById.get(draw.purchaseId);
    if (purchase === undefined) continue;
    const type = typeByCode.get(purchase.inputType);
    // A draw whose lot or catalogue row is missing is a half-loaded ledger,
    // not a finding. The rest of the app skips those; so does this.
    if (type === undefined) continue;
    if (type.category === "protection") continue;

    const kg = drawKg(draw.quantity, purchase.unit, type.kgPerUnit);
    const analysis = analysisFor.get(type.code) ?? [];

    const nutrients: { code: string; symbol: string; kg: number }[] = [];
    if (kg !== null) {
      for (const row of analysis) {
        const nutrient = nutrientByCode.get(row.nutrient);
        if (nutrient === undefined) continue;
        const applied = round3((kg * row.percent) / 100);
        if (applied <= 0) continue;
        nutrients.push({ code: nutrient.code, symbol: nutrient.symbol, kg: applied });
        totalKg.set(nutrient.code, (totalKg.get(nutrient.code) ?? 0) + applied);
      }
    }

    let missing: NutrientApplication["missing"] = null;
    if (nutrients.length === 0) {
      missing = type.category === "forcing" ? "regulator" : "unanalysed";
    }

    /*
     * One line per product per day, whichever sacks it came off.
     *
     * Two lots of the same urea are the same urea. Only a draw of a different
     * product, or on a different day, is a different thing that happened.
     */
    const key = `${draw.date}|${type.code}`;
    const seen = byDayAndProduct.get(key);
    if (seen === undefined) {
      byDayAndProduct.set(key, {
        drawIds: [draw.id],
        date: draw.date,
        inputType: type.code,
        label: type.label,
        quantity: round3(draw.quantity),
        unit: purchase.unit,
        kg,
        nutrients,
        missing,
      });
    } else {
      seen.drawIds.push(draw.id);
      seen.quantity = round3(seen.quantity + draw.quantity);
      seen.kg = seen.kg === null || kg === null ? null : round3(seen.kg + kg);
      for (const n of nutrients) {
        const already = seen.nutrients.find((x) => x.code === n.code);
        if (already === undefined) seen.nutrients.push({ ...n });
        else already.kg = round3(already.kg + n.kg);
      }
      // Two lots of one product cannot disagree about whether it is analysed,
      // so the first answer stands for the merged line.
    }
  }

  const order = new Map(ledger.nutrients.map((n) => [n.code, n.sortOrder]));
  const applications = [...byDayAndProduct.values()];
  for (const a of applications) {
    a.nutrients.sort(
      (x, y) =>
        (order.get(x.code) ?? Number.MAX_SAFE_INTEGER) -
        (order.get(y.code) ?? Number.MAX_SAFE_INTEGER),
    );
    if (a.missing === "unanalysed") {
      const seen = unanalysed.get(a.inputType);
      if (seen === undefined) {
        unanalysed.set(a.inputType, {
          label: a.label, quantity: a.quantity, unit: a.unit,
        });
      } else {
        seen.quantity = round3(seen.quantity + a.quantity);
      }
    }
  }

  /*
   * Newest first, and ties broken on the draw's id.
   *
   * A whole round goes in as several lines on one date, inserted together, so
   * without a tiebreak the order of urea against potash would change between
   * page loads for no reason the reader could see. The product's code is the
   * tiebreak, not a draw id, because the line may stand for several draws.
   */
  applications.sort(
    (a, b) =>
      b.date.localeCompare(a.date) ||
      a.inputType.localeCompare(b.inputType),
  );

  const areaSqm = areaOn(ledger.plotAreas, plotId, onDate);
  const hectares = areaSqm === null ? null : areaSqm / 10_000;

  const totals: NutrientTotal[] = ledger.nutrients
    .filter((n) => (totalKg.get(n.code) ?? 0) > 0)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((n) => {
      const kg = round3(totalKg.get(n.code) ?? 0);
      return {
        code: n.code,
        label: n.label,
        symbol: n.symbol,
        kg,
        kgPerHa:
          hectares === null || hectares <= 0 ? null : round3(kg / hectares),
        asElement:
          n.element === null || n.elementFactor === null
            ? null
            : { symbol: n.element, kg: round3(kg * n.elementFactor) },
      };
    });

  return {
    totals,
    applications,
    hectares: hectares === null ? null : Math.round(hectares * 10_000) / 10_000,
    unanalysed: [...unanalysed.values()].sort((a, b) => a.label.localeCompare(b.label)),
    lastFed:
      applications.find((a) => a.nutrients.length > 0)?.date ?? null,
  };
}

/**
 * A nutrient weight as the section prints it.
 *
 * Three significant figures rather than a fixed number of decimals: a cycle
 * takes tens of kilos of nitrogen and tens of grams of boron, and the same
 * rule has to read sensibly for both. 45.1 kg, 0.984 kg.
 */
export function formatNutrientKg(kg: number): string {
  if (kg === 0) return "0 kg";
  const decimals = kg >= 100 ? 0 : kg >= 10 ? 1 : kg >= 1 ? 2 : 3;
  return `${kg.toFixed(decimals)} kg`;
}
