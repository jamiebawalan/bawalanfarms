import { describe, expect, it, vi } from "vitest";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
}));
import { renderToStaticMarkup } from "react-dom/server";
import { drawUnits } from "@/lib/domain/draws";
import { DrawForm, LiquidateForm, PurchaseForm } from "./inputs-client";

const LOTS = [
  {
    id: "buy1",
    label: "Muriate of potash",
    date: "2026-11-05",
    unit: "kg",
    remaining: 1400,
    unitCostCentavos: 2200,
    kgPerUnit: null,
  },
];

/** The shed as the draw form sees it: what there is, not which sack. */
const ITEMS = [
  {
    inputType: "fert_0_0_60",
    label: "Muriate of potash",
    unit: "kg",
    category: "care" as const,
    onHand: 1400,
  },
];

/* Two lots of the same thing, the older one half empty and dearer. */
const SHED = [
  {
    purchaseId: "old",
    inputType: "fert_0_0_60",
    date: "2026-11-05",
    remaining: 40,
    unitCostCentavos: 2200,
  },
  {
    purchaseId: "new",
    inputType: "fert_0_0_60",
    date: "2026-12-29",
    remaining: 1360,
    unitCostCentavos: 2000,
  },
];

describe("using stock from the shed", () => {
  it("asks which plot it went onto, because that is the cost", () => {
    const html = renderToStaticMarkup(
      <DrawForm
        items={ITEMS}
        shed={SHED}
        cycles={[{ id: "c1", label: "Plot 1 · pineapple", counts: [] }]}
      />,
    );
    expect(html).toContain("For which cycle?");
    expect(html).toContain("Plot 1 · pineapple");
  });

  it("refuses to pretend when no cycle is running", () => {
    const html = renderToStaticMarkup(<DrawForm items={ITEMS} shed={SHED} cycles={[]} />);
    expect(html).toContain("No cycle is running");
  });

  /*
   * The whole point of the change. Six lots of urea at one price are six
   * chances to charge the wrong sack, and the form used to offer the newest
   * one first.
   */
  it("does not ask which lot", () => {
    const html = renderToStaticMarkup(<DrawForm items={ITEMS} shed={SHED} cycles={[]} />);
    expect(html).not.toContain("From which lot?");
    expect(html).toContain("Muriate of potash (1400 kg)");
  });
});

describe("taking stock off the shed", () => {
  it("walks the lots oldest first, each at what it cost", () => {
    const { draws, costCentavos, shortfall } = drawUnits("fert_0_0_60", 50, SHED, "kg");
    expect(draws.map((d) => [d.purchaseId, d.quantity])).toEqual([
      ["old", 40],
      ["new", 10],
    ]);
    // 40 kg at ₱22 then 10 kg at ₱20, not 50 kg at either price.
    expect(costCentavos).toBe(40 * 2200 + 10 * 2000);
    expect(shortfall).toBe(0);
  });

  it("says so rather than quietly drawing less", () => {
    const { shortfall } = drawUnits("fert_0_0_60", 1500, SHED, "kg");
    expect(shortfall).toBe(100);
  });
});

describe("what can be bought", () => {
  const TYPES = [
    { code: "fert_0_0_60", label: "Muriate of potash (0-0-60)", unit: "kg", kgPerUnit: null, category: "care" as const },
    { code: "diuron", label: "Diuron", unit: "litre", kgPerUnit: null, category: "protection" as const },
    { code: "ethrel", label: "Ethrel (ethephon)", unit: "litre", kgPerUnit: null, category: "forcing" as const },
  ];
  const buy = (types = TYPES) => renderToStaticMarkup(<PurchaseForm inputTypes={types} />);

  // Anthony is in a field with one hand free. Thirty chips in one run put
  // weedkiller next to fertiliser; these are three short runs with headings.
  it("sorts the shed onto shelves", () => {
    const html = buy();
    expect(html).toContain("Crop care");
    expect(html).toContain("Crop protection");
    expect(html).toContain("Forcing");
  });

  it("puts feeding the crop first and forcing last", () => {
    const html = buy();
    expect(html.indexOf("Crop care")).toBeLessThan(html.indexOf("Crop protection"));
    expect(html.indexOf("Crop protection")).toBeLessThan(html.indexOf("Forcing"));
  });

  it("shows no empty shelf", () => {
    const html = buy(TYPES.filter((t) => t.category === "care"));
    expect(html).toContain("Crop care");
    expect(html).not.toContain("Crop protection");
    expect(html).not.toContain("Forcing");
  });

  it("names things the way the protocol and the sack both do", () => {
    // "Muriate of potash" is the husband's and the protocol's word; "0-0-60"
    // is printed on the sack Anthony is holding. Neither alone is enough.
    const html = buy();
    expect(html).toContain("Muriate of potash (0-0-60)");
    expect(html).not.toContain("Fertilizer 0-0-60");
  });
});

describe("selling surplus off the shed", () => {
  const sell = (items = ITEMS) =>
    renderToStaticMarkup(<LiquidateForm items={items} shed={SHED} />);

  it("never asks which cycle or plot it came off", () => {
    // Naming one would charge a plot for stock it never received. That is the
    // whole reason this form exists instead of a draw.
    const html = sell();
    expect(html).not.toContain("For which cycle?");
    expect(html).not.toContain("Plot 1");
  });

  it("shows no value at all until a quantity is typed", () => {
    // A ₱0 panel sitting there would read as "this is worth nothing".
    expect(sell()).not.toContain("Comes off stock on hand");
  });

  it("will not submit an empty form", () => {
    expect(sell()).toContain("disabled=\"\"");
  });

  it("tells him what to do with the money instead of keeping it", () => {
    // The app records no sale, so the proceeds have to leave the float.
    // Saying "hand it to Jamie" is the instruction, not a warning.
    expect(sell()).toContain("Hand the money to Jamie");
    expect(sell()).toContain("rather than spending it from the float");
  });

  it("offers the thing, with how much of it there is", () => {
    // Not the purchases. Six lots of urea at one price made "which lot?"
    // unanswerable at the shed, and it was never the farm's question.
    const html = sell();
    expect(html).toContain("What are you selling?");
    expect(html).toContain("Muriate of potash (1400 kg)");
    expect(html).not.toContain("05 Nov");
  });

  it("says there is nothing to sell rather than showing an empty form", () => {
    const html = sell([]);
    expect(html).toContain("nothing to sell");
    expect(html).not.toContain("How much went out?");
  });
});
