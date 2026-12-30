import { createClient } from "@/lib/supabase/server";
import { loadLedger } from "./ledger";
import { remainingStock } from "@/lib/domain/dosing";
import { plotIsOccupiedOn } from "@/lib/domain/allocation";
import { todayISO } from "@/lib/domain/dates";
import type { Ledger } from "@/lib/domain/types";

/**
 * Everything the three stock screens need, assembled once.
 *
 * Buying, using and selling are three different errands at three different
 * moments, so they are three screens — but they all ask the shed the same
 * questions, and a second copy of this arithmetic is a second place for the
 * remaining-stock figure to be subtly wrong.
 */
export async function loadStockScreen() {
  const ledger = await loadLedger();
  const supabase = await createClient();
  const { data: types } = await supabase
    .from("input_types")
    .select("*")
    .eq("active", true)
    .order("label");

  const today = todayISO();
  const nameOf = new Map<string, string>(
    ledger.inputTypes.map((t) => [t.code, t.label]),
  );

  const lots = ledger.purchases
    .map((p) => {
      const draws = ledger.draws.filter((d) => d.purchaseId === p.id);
      const remaining = remainingStock(p.quantity, draws);
      // Sold stock has already left `remaining`; it is named separately so a
      // lot that shrank without any plot being charged says why.
      const sold = draws
        .filter((d) => d.reason === "sold")
        .reduce((a, d) => a + d.quantity, 0);
      return {
        ...p,
        label: nameOf.get(p.inputType) ?? p.inputTypeLabel,
        sold: Math.round(sold * 1000) / 1000,
        // Nothing has ever come out of it, so it can still be taken off the
        // shed if it was entered twice (0043).
        untouched: draws.length === 0,
        remaining,
        remainingValueCentavos: Math.round(p.unitCostCentavos * remaining),
      };
    })
    .sort((a, b) => b.date.localeCompare(a.date));

  const open = lots.filter((l) => l.remaining > 0.001);

  return {
    ledger,
    lots,
    open,
    stockValueCentavos: open.reduce((a, l) => a + l.remainingValueCentavos, 0),
    // Buying offers only what is active; drawing and selling offer whatever
    // has stock, retired or not, or the last of a retired lot could never
    // leave the shed.
    inputTypes: ((types ?? []) as Record<string, unknown>[]).map((t) => ({
      code: String(t.code),
      label: String(t.label),
      unit: String(t.unit),
      kgPerUnit: t.kg_per_unit === null || t.kg_per_unit === undefined
        ? null
        : Number(t.kg_per_unit),
      category: (t.category === "protection" || t.category === "forcing"
        ? t.category
        : "care") as "care" | "protection" | "forcing",
    })),
    /*
     * Oldest lot first, which is the order the shed is meant to be emptied in
     * and the order every other screen already draws in. The Lots list above
     * reads newest first because that is the order things were bought; a
     * picker inherited that and quietly offered the newest sack first, so
     * months of use piled onto the lot bought that morning while older lots
     * sat untouched.
     */
    lotOptions: [...open]
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((l) => ({
        id: l.id,
        label: l.label,
        // On the chip, because six identical "Urea (46-0-0)" chips cannot be
        // told apart by anybody standing at the shed door.
        date: l.date,
        unit: l.unit,
        remaining: l.remaining,
        unitCostCentavos: l.unitCostCentavos,
        kgPerUnit: kgPerUnitOf(ledger, l.inputType),
      })),
    openCycles: openCyclesOf(ledger, today),
    /*
     * The shed as the man using it sees it: one line per thing, totalled
     * across its lots. Which sack it comes off is the app's arithmetic, not
     * his — and when it was his, six identical chips of urea meant months of
     * use landed on whichever lot was bought most recently.
     */
    shelfItems: shelfItemsOf(ledger, open),
    /* The same lots in the shape the FIFO walk wants. */
    shed: open.map((l) => ({
      purchaseId: l.id,
      inputType: l.inputType,
      date: l.date,
      remaining: l.remaining,
      unitCostCentavos: l.unitCostCentavos,
    })),
    /*
     * Enough of each lot for the buy screen to notice it is being told the
     * same thing twice. Nothing in the database stops a purchase being
     * entered again — the only unique keys are the id the phone made and the
     * import key — and nothing in the app can delete the extra row
     * afterwards, so the one place to catch it is before it is written.
     */
    recentLots: lots.map((l) => ({
      inputType: l.inputType,
      date: l.date,
      quantity: l.quantity,
      unitCostCentavos: l.unitCostCentavos,
    })),
  };
}

function shelfItemsOf(
  ledger: Ledger,
  open: readonly { inputType: string; remaining: number }[],
) {
  const onHand = new Map<string, number>();
  for (const lot of open) {
    onHand.set(lot.inputType, (onHand.get(lot.inputType) ?? 0) + lot.remaining);
  }
  // The whole catalogue, not the active slice: stock bought under a type
  // since retired must still be usable, or the last of it could never leave.
  const byCode = new Map(ledger.inputTypes.map((t) => [t.code, t]));
  return [...onHand.entries()]
    .flatMap(([code, remaining]) => {
      const type = byCode.get(code);
      if (type === undefined) return [];
      return [{
        inputType: code,
        label: type.label,
        unit: type.unit,
        category: type.category,
        onHand: Math.round(remaining * 1000) / 1000,
      }];
    })
    .sort((a, b) => a.label.localeCompare(b.label));
}

function kgPerUnitOf(ledger: Ledger, code: string): number | null {
  // From the whole catalogue, not the active slice: a lot of a retired type
  // still needs its pack weight to suggest a draw quantity.
  return ledger.inputTypes.find((t) => t.code === code)?.kgPerUnit ?? null;
}

function openCyclesOf(ledger: Ledger, today: string) {
  return ledger.cycles
    .filter((c) => plotIsOccupiedOn(c, today))
    .map((c) => ({
      id: c.id,
      label: `${ledger.plots.find((p) => p.id === c.plotId)?.label ?? "Plot"} · ${c.crop}`,
      counts: ledger.plantCounts
        .filter((p) => p.cycleId === c.id)
        .map((p) => ({ date: p.date, count: p.count })),
    }));
}
