/**
 * Adding up what a plot has actually been fed.
 *
 * The fixture is the farm's real shelf: the straights whose grade fixes their
 * analysis, Epsom salt which carries two nutrients and says so on neither of
 * its three numbers, Solubor off a label, zinc sulfate which deliberately has
 * no analysis, the ethephon, and a herbicide that has no business here at all.
 */
import { describe, expect, it } from "vitest";
import { drawKg, formatNutrientKg, nutritionFor } from "./nutrition";
import { makeLedger } from "./fixture";
import type { Ledger } from "./types";

const NUTRIENTS: Ledger["nutrients"] = [
  { code: "n", label: "Nitrogen (N)", symbol: "N", element: null, elementFactor: null, sortOrder: 10 },
  { code: "p2o5", label: "Phosphorus (P2O5)", symbol: "P2O5", element: "P", elementFactor: 0.4364, sortOrder: 20 },
  { code: "k2o", label: "Potassium (K2O)", symbol: "K2O", element: "K", elementFactor: 0.8301, sortOrder: 30 },
  { code: "mg", label: "Magnesium (Mg)", symbol: "Mg", element: null, elementFactor: null, sortOrder: 50 },
  { code: "s", label: "Sulfur (S)", symbol: "S", element: null, elementFactor: null, sortOrder: 60 },
  { code: "b", label: "Boron (B)", symbol: "B", element: null, elementFactor: null, sortOrder: 70 },
];

const src = "fixture";

function fed(): Ledger {
  const base = makeLedger();
  return {
    ...base,
    nutrients: NUTRIENTS,
    inputNutrients: [
      { inputType: "urea", nutrient: "n", percent: 46, source: src },
      { inputType: "fert_21_0_0", nutrient: "n", percent: 21, source: src },
      { inputType: "fert_21_0_0", nutrient: "s", percent: 24, source: src },
      { inputType: "fert_0_0_60", nutrient: "k2o", percent: 60, source: src },
      { inputType: "dap", nutrient: "n", percent: 18, source: src },
      { inputType: "dap", nutrient: "p2o5", percent: 46, source: src },
      { inputType: "epsom", nutrient: "mg", percent: 9.8, source: src },
      { inputType: "epsom", nutrient: "s", percent: 13, source: src },
      { inputType: "solubor", nutrient: "b", percent: 20.5, source: src },
      // zinc_sulfate deliberately absent: the hydrate decides it.
    ],
    inputTypes: [
      ...base.inputTypes,
      { code: "urea", label: "Urea (46-0-0)", unit: "sack", kgPerUnit: 50, category: "care", active: true },
      { code: "fert_0_0_60", label: "Muriate of potash (0-0-60)", unit: "kg", kgPerUnit: 1, category: "care", active: true },
      { code: "epsom", label: "Epsom salt", unit: "kg", kgPerUnit: 1, category: "care", active: true },
      { code: "solubor", label: "Solubor (boron)", unit: "kg", kgPerUnit: 1, category: "care", active: true },
      { code: "zinc_sulfate", label: "Zinc sulfate", unit: "kg", kgPerUnit: 1, category: "care", active: true },
      { code: "ethrel", label: "Ethrel (ethephon)", unit: "litre", kgPerUnit: null, category: "forcing", active: true },
      { code: "glyphosate", label: "Glyphosate (Round-up)", unit: "litre", kgPerUnit: null, category: "protection", active: true },
    ],
    purchases: [
      ...base.purchases,
      lot("buy_urea", "urea", "Urea (46-0-0)", "sack"),
      lot("buy_mop", "fert_0_0_60", "Muriate of potash (0-0-60)", "kg"),
      lot("buy_epsom", "epsom", "Epsom salt", "kg"),
      lot("buy_solubor", "solubor", "Solubor (boron)", "kg"),
      lot("buy_zinc", "zinc_sulfate", "Zinc sulfate", "kg"),
      lot("buy_ethrel", "ethrel", "Ethrel (ethephon)", "litre"),
      lot("buy_gly", "glyphosate", "Glyphosate (Round-up)", "litre"),
    ],
    draws: [
      // Plot 1, cycle c1, 6,000 sqm = 0.6 ha.
      // One sack of urea: 50 kg of product, 23 kg of nitrogen.
      { id: "dn1", purchaseId: "buy_urea", cycleId: "c1", reason: "applied", date: "2024-04-01", quantity: 1 },
      { id: "dn2", purchaseId: "buy_mop", cycleId: "c1", reason: "applied", date: "2024-04-01", quantity: 50 },
      { id: "dn3", purchaseId: "buy_epsom", cycleId: "c1", reason: "applied", date: "2024-03-20", quantity: 10 },
      { id: "dn4", purchaseId: "buy_solubor", cycleId: "c1", reason: "applied", date: "2024-03-20", quantity: 2 },
      { id: "dn5", purchaseId: "buy_zinc", cycleId: "c1", reason: "applied", date: "2024-03-20", quantity: 2 },
      { id: "dn6", purchaseId: "buy_ethrel", cycleId: "c1", reason: "applied", date: "2024-03-15", quantity: 1.5 },
      { id: "dn7", purchaseId: "buy_gly", cycleId: "c1", reason: "applied", date: "2024-03-01", quantity: 3 },
      // Sold off the shed: no cycle, and it fed nothing.
      { id: "dn8", purchaseId: "buy_urea", cycleId: null, reason: "sold", date: "2024-04-02", quantity: 1 },
      // Another cycle entirely.
      { id: "dn9", purchaseId: "buy_urea", cycleId: "c2", reason: "applied", date: "2024-04-01", quantity: 2 },
    ],
  };
}

function lot(id: string, inputType: string, label: string, unit: string) {
  return {
    id, date: "2024-02-01", inputType, inputTypeLabel: label,
    quantity: 1000, unit, unitCostCentavos: 1000, totalCentavos: 1_000_000,
    supplier: null,
  };
}

describe("nutritionFor", () => {
  it("sums each nutrient across the cycle's draws", () => {
    const n = nutritionFor(fed(), "c1", "p1", "2024-05-01");
    const kg = (code: string) => n.totals.find((t) => t.code === code)?.kg;

    expect(kg("n")).toBe(23); // one 50 kg sack of urea at 46%
    expect(kg("k2o")).toBe(30); // 50 kg of 0-0-60
    expect(kg("mg")).toBe(0.98); // 10 kg of Epsom at 9.8%
    expect(kg("b")).toBe(0.41); // 2 kg of Solubor at 20.5%
    expect(kg("s")).toBe(1.3); // Epsom only; nothing else here carries sulfur
  });

  it("counts a sack by its weight, not as one unit", () => {
    expect(drawKg(1, "sack", 50)).toBe(50);
    expect(drawKg(2.5, "kg", 1)).toBe(2.5);
    // A litre has no weight the app can know, and nothing liquid is counted.
    expect(drawKg(1.5, "litre", null)).toBeNull();
  });

  it("gives the oxides as the elements a laboratory reports", () => {
    const n = nutritionFor(fed(), "c1", "p1", "2024-05-01");
    const k2o = n.totals.find((t) => t.code === "k2o");
    expect(k2o?.asElement).toEqual({ symbol: "K", kg: 24.903 });
    // Nitrogen is already an element and must not be converted.
    expect(n.totals.find((t) => t.code === "n")?.asElement).toBeNull();
  });

  it("divides by the plot's area in force", () => {
    const n = nutritionFor(fed(), "c1", "p1", "2024-05-01");
    expect(n.hectares).toBe(0.6);
    // 23 kg of N over 0.6 ha.
    expect(n.totals.find((t) => t.code === "n")?.kgPerHa).toBe(38.333);
  });

  it("has no per-hectare figure for a plot nobody has surveyed", () => {
    const ledger = fed();
    const n = nutritionFor(
      { ...ledger, plotAreas: [] }, "c1", "p1", "2024-05-01",
    );
    expect(n.hectares).toBeNull();
    expect(n.totals.every((t) => t.kgPerHa === null)).toBe(true);
  });

  it("lists ethephon as a round that fed nothing", () => {
    const n = nutritionFor(fed(), "c1", "p1", "2024-05-01");
    const ethrel = n.applications.find((a) => a.inputType === "ethrel");
    expect(ethrel?.missing).toBe("regulator");
    expect(ethrel?.nutrients).toEqual([]);
    // A growth regulator is not a want of analysis, so it raises no warning.
    expect(n.unanalysed.map((u) => u.label)).not.toContain("Ethrel (ethephon)");
  });

  it("says out loud that an unanalysed fertiliser was not counted", () => {
    const n = nutritionFor(fed(), "c1", "p1", "2024-05-01");
    expect(n.unanalysed).toEqual([
      { label: "Zinc sulfate", quantity: 2, unit: "kg" },
    ]);
    expect(
      n.applications.find((a) => a.inputType === "zinc_sulfate")?.missing,
    ).toBe("unanalysed");
  });

  it("leaves herbicide out of a section about feeding the crop", () => {
    const n = nutritionFor(fed(), "c1", "p1", "2024-05-01");
    expect(n.applications.map((a) => a.inputType)).not.toContain("glyphosate");
  });

  it("ignores stock sold off the farm and other cycles' draws", () => {
    const n = nutritionFor(fed(), "c1", "p1", "2024-05-01");
    const ids = n.applications.flatMap((a) => a.drawIds);
    expect(ids).not.toContain("dn8");
    expect(ids).not.toContain("dn9");
    // c1 took one sack of urea, not three.
    expect(n.totals.find((t) => t.code === "n")?.kg).toBe(23);
  });

  it("never counts a voided draw, because the ledger has already dropped it", () => {
    // 0045 marks a draw written down twice as void and loadLedger filters it
    // out in JavaScript, so this code sees a ledger it is already absent from.
    const ledger = fed();
    const withoutVoided = {
      ...ledger,
      draws: ledger.draws.filter((d) => d.id !== "dn1"),
    };
    const n = nutritionFor(withoutVoided, "c1", "p1", "2024-05-01");
    expect(n.totals.find((t) => t.code === "n")).toBeUndefined();
  });

  it("puts the newest round first and breaks a tie the same way twice", () => {
    const n = nutritionFor(fed(), "c1", "p1", "2024-05-01");
    expect(n.applications.map((a) => a.inputType)).toEqual([
      "fert_0_0_60", "urea", "epsom", "solubor", "zinc_sulfate", "ethrel",
    ]);
    expect(n.lastFed).toBe("2024-04-01");
  });

  it("shows a use that ran one sack empty and finished on the next as one", () => {
    // Anthony spread 60.830 kg of urea once. That it came off two lots is the
    // shed's bookkeeping, and PR 44 takes lots out of the interface for good.
    const ledger = fed();
    const split = {
      ...ledger,
      purchases: [
        ...ledger.purchases,
        lot("buy_urea2", "urea", "Urea (46-0-0)", "kg"),
      ],
      draws: [
        { id: "dx1", purchaseId: "buy_urea2", cycleId: "c1", reason: "applied" as const, date: "2024-04-05", quantity: 40.83 },
        { id: "dx2", purchaseId: "buy_urea2", cycleId: "c1", reason: "applied" as const, date: "2024-04-05", quantity: 20 },
      ],
    };
    const n = nutritionFor(split, "c1", "p1", "2024-05-01");
    expect(n.applications).toHaveLength(1);
    const use = n.applications[0]!;
    expect(use.quantity).toBe(60.83);
    expect(use.drawIds).toEqual(["dx1", "dx2"]);
    expect(use.nutrients).toEqual([{ code: "n", symbol: "N", kg: 27.982 }]);
  });

  it("reports nothing for a cycle that has drawn nothing", () => {
    const n = nutritionFor(fed(), "cm", "pm", "2024-05-01");
    expect(n.applications).toEqual([]);
    expect(n.totals).toEqual([]);
    expect(n.lastFed).toBeNull();
  });

  it("shows no nutrient the plot has never had", () => {
    const n = nutritionFor(fed(), "c1", "p1", "2024-05-01");
    // Nothing on this plot carried phosphorus, so the table has no P2O5 row
    // reading zero — an empty row would look like a measurement.
    expect(n.totals.map((t) => t.code)).toEqual(["n", "k2o", "mg", "s", "b"]);
  });

  it("works with no analyses loaded at all, before the migration is run", () => {
    const ledger = fed();
    const n = nutritionFor(
      { ...ledger, nutrients: [], inputNutrients: [] }, "c1", "p1", "2024-05-01",
    );
    expect(n.totals).toEqual([]);
    // The history is still worth having, and every fertiliser line says why
    // it has no figure rather than claiming it carried nothing.
    expect(n.applications.length).toBe(6);
  });
});

describe("formatNutrientKg", () => {
  it("keeps three significant figures across four orders of magnitude", () => {
    expect(formatNutrientKg(128.4)).toBe("128 kg");
    expect(formatNutrientKg(45.08)).toBe("45.1 kg");
    expect(formatNutrientKg(1.3)).toBe("1.30 kg");
    expect(formatNutrientKg(0.984)).toBe("0.984 kg");
    expect(formatNutrientKg(0)).toBe("0 kg");
  });
});
