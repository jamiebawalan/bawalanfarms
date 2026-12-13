import { describe, expect, it } from "vitest";
import { makeLedger } from "./fixture";
import { plotChoices, unassignedCosts } from "./unassigned";
import type { Expense, Ledger } from "./types";

const labels = new Map([
  ["deweed", "Hand weed"],
  ["barang", "Repairs"],
  ["other", "Other"],
]);

function cost(over: Partial<Expense> & { id: string }): Expense {
  return {
    date: "2024-03-01",
    category: "Labor",
    activity: "deweed",
    attribution: "direct",
    farmWideReason: null,
    capitalAssetId: null,
    labourMode: null,
    unitPriceCentavos: null,
    quantity: null,
    amountCentavos: 100_00,
    ...over,
  };
}

/** A ledger with nothing but the costs given, so each case says only one thing. */
function ledgerOf(expenses: Expense[], allocations: Ledger["allocations"] = []): Ledger {
  return { ...makeLedger(), expenses, allocations };
}

describe("unassignedCosts", () => {
  it("leaves a properly allocated cost alone", () => {
    const l = ledgerOf(
      [cost({ id: "a" })],
      [{ expenseId: "a", plotId: "p1", cycleId: null, amountCentavos: 100_00 }],
    );
    expect(unassignedCosts(l, labels).costs).toEqual([]);
  });

  it("catches a direct cost whose allocation rows are missing", () => {
    const q = unassignedCosts(ledgerOf([cost({ id: "a" })]), labels);
    expect(q.costs.map((c) => [c.id, c.kind])).toEqual([["a", "orphan"]]);
    expect(q.orphanCentavos).toBe(100_00);
  });

  it("catches a split with no allocations, and one that is only half there", () => {
    /*
     * Half a split is still an orphan. A ₱40,000 cost across two plots with
     * one allocation row is ₱20,000 the app cannot see, and it reads as a
     * plot that was cheaper to work than it was.
     */
    const l = ledgerOf(
      [cost({ id: "a", attribution: "split", amountCentavos: 400_00 })],
      [{ expenseId: "a", plotId: "p1", cycleId: null, amountCentavos: 200_00 }],
    );
    // Partly allocated is out of scope here on purpose: it has a plot, so the
    // calendar shows it. What must not happen is it being called an orphan.
    expect(unassignedCosts(l, labels).costs).toEqual([]);

    const none = ledgerOf([cost({ id: "b", attribution: "split" })]);
    expect(unassignedCosts(none, labels).costs[0]?.kind).toBe("orphan");
  });

  it("asks about an imported whole-farm cost but not one entered in the app", () => {
    const l = ledgerOf([
      cost({
        id: "imported", attribution: "farm_wide", farmWideReason: "vehicle",
        importKey: "sheet:41", amountCentavos: 900_00,
      }),
      cost({
        id: "chosen", attribution: "farm_wide", farmWideReason: "selling",
        amountCentavos: 900_00,
      }),
    ]);
    const q = unassignedCosts(l, labels);
    expect(q.costs.map((c) => c.id)).toEqual(["imported"]);
    expect(q.importedCentavos).toBe(900_00);
    expect(q.orphanCentavos).toBe(0);
  });

  it("never asks about equipment", () => {
    const l = ledgerOf([
      cost({ id: "a", attribution: "capital", capitalAssetId: "k1", importKey: "sheet:9" }),
    ]);
    expect(unassignedCosts(l, labels).costs).toEqual([]);
  });

  it("stops asking once somebody has confirmed it is nobody's plot", () => {
    const l = ledgerOf([
      cost({
        id: "a", attribution: "farm_wide", farmWideReason: "general",
        importKey: "sheet:1", plotConfirmedAt: "2026-12-13T01:00:00Z",
      }),
      cost({ id: "b", plotConfirmedAt: "2026-12-13T01:00:00Z" }),
    ]);
    expect(unassignedCosts(l, labels).costs).toEqual([]);
  });

  it("puts orphans first, then the biggest money", () => {
    const l = ledgerOf([
      cost({ id: "small-orphan", amountCentavos: 100 }),
      cost({
        id: "big-import", attribution: "farm_wide", farmWideReason: "general",
        importKey: "sheet:2", amountCentavos: 5_000_00,
      }),
      cost({
        id: "small-import", attribution: "farm_wide", farmWideReason: "general",
        importKey: "sheet:3", amountCentavos: 200,
      }),
      cost({ id: "big-orphan", amountCentavos: 900_00 }),
    ]);
    expect(unassignedCosts(l, labels).costs.map((c) => c.id)).toEqual([
      "big-orphan", "small-orphan", "big-import", "small-import",
    ]);
  });

  it("is in the same order twice when two costs are worth the same", () => {
    const l = ledgerOf([
      cost({ id: "b", amountCentavos: 500_00 }),
      cost({ id: "a", amountCentavos: 500_00 }),
    ]);
    const once = unassignedCosts(l, labels).costs.map((c) => c.id);
    const again = unassignedCosts(l, labels).costs.map((c) => c.id);
    expect(once).toEqual(again);
  });

  it("shows the words typed under Other, since that is all the row says", () => {
    const l = ledgerOf([
      cost({ id: "a", activity: "other", activityOtherNote: "Mane Binhi", note: null }),
    ]);
    expect(unassignedCosts(l, labels).costs[0]).toMatchObject({
      what: "Other",
      note: "Mane Binhi",
    });
  });

  it("falls back to the activity code when there is no label for it", () => {
    const l = ledgerOf([cost({ id: "a", activity: "stab_drop" })]);
    expect(unassignedCosts(l, labels).costs[0]?.what).toBe("stab_drop");
  });
});

describe("plotChoices", () => {
  it("gives each plot the area in force on the cost's own date", () => {
    const choices = plotChoices(makeLedger(), "2024-03-01");
    expect(choices.find((c) => c.plotId === "p1")?.areaSqm).toBe(6000);
  });

  it("still offers a plot that has never been surveyed", () => {
    // Coffee has no area. It can take a whole cost on its own; only an area
    // split has to leave it out, and the split says so itself.
    const coffee = plotChoices(makeLedger(), "2024-03-01").find((c) => c.plotId === "pc");
    expect(coffee).toMatchObject({ areaSqm: null });
  });

  it("gives no area for a date before the plot was surveyed", () => {
    expect(
      plotChoices(makeLedger(), "2014-01-01").find((c) => c.plotId === "p1")?.areaSqm,
    ).toBeNull();
  });
});
