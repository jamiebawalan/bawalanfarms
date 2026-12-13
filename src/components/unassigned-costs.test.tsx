import { describe, expect, it, vi } from "vitest";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
}));
import { renderToStaticMarkup } from "react-dom/server";
import { UnassignedCosts } from "./unassigned-costs";
import type { Plot, PlotArea } from "@/lib/domain/types";
import type { UnassignedCost } from "@/lib/domain/unassigned";

const PLOTS: Plot[] = [
  { id: "p1", code: "12", label: "Plot 12", sharesOverhead: true, active: true },
  { id: "p2", code: "25", label: "Plot 25", sharesOverhead: true, active: true },
  { id: "pc", code: "27", label: "Coffee (27)", sharesOverhead: true, active: true },
  { id: "old", code: "9", label: "Plot 9", sharesOverhead: true, active: false },
];

const AREAS: PlotArea[] = [
  { plotId: "p1", effectiveFrom: "2015-01-01", areaSqm: 6000 },
  { plotId: "p2", effectiveFrom: "2015-01-01", areaSqm: 2000 },
  // Coffee has never been surveyed.
];

const cost = (p: Partial<UnassignedCost> & { id: string }): UnassignedCost => ({
  kind: "orphan",
  date: "2024-03-01",
  what: "Hand weed",
  category: "Labor",
  amountCentavos: 450_00,
  farmWideReason: null,
  paidTo: null,
  note: null,
  ...p,
});

const render = (costs: UnassignedCost[]) =>
  renderToStaticMarkup(
    <UnassignedCosts
      costs={costs}
      plots={PLOTS}
      areas={AREAS}
      orphanCentavos={costs
        .filter((c) => c.kind === "orphan")
        .reduce((a, c) => a + c.amountCentavos, 0)}
      importedCentavos={costs
        .filter((c) => c.kind === "imported")
        .reduce((a, c) => a + c.amountCentavos, 0)}
    />,
  );

describe("answering the costs with no plot", () => {
  it("says so plainly when there is nothing waiting", () => {
    expect(render([])).toContain("Every cost is either on a plot or confirmed");
  });

  it("shows one cost, not the whole list", () => {
    const html = render([
      cost({ id: "a", what: "Peanut seed", amountCentavos: 50_000_00 }),
      cost({ id: "b", what: "Hand weed" }),
    ]);
    expect(html).toContain("Peanut seed");
    expect(html).not.toContain("Hand weed");
  });

  it("says where in the queue he is, so stopping is a decision not a guess", () => {
    expect(render([cost({ id: "a" }), cost({ id: "b" }), cost({ id: "c" })])).toContain(
      "1 of 3",
    );
  });

  it("shows what the cost says about itself", () => {
    const html = render([
      cost({
        id: "a", what: "Other", date: "2024-03-05", category: "Farm Inputs",
        amountCentavos: 5_000_00, paidTo: "Daddy", note: "Mane Binhi",
      }),
    ]);
    expect(html).toContain("Other");
    expect(html).toContain("Mane Binhi");
    expect(html).toContain("Daddy");
    expect(html).toContain("Farm Inputs");
  });

  it("offers the active plots and not the retired one", () => {
    const html = render([cost({ id: "a" })]);
    expect(html).toContain(">12<");
    expect(html).toContain(">27<");
    expect(html).not.toContain(">9<");
  });

  it("offers whole-farm only on a row that already claims to be whole-farm", () => {
    expect(render([cost({ id: "a", kind: "orphan" })])).not.toContain(
      "really is the whole farm",
    );
    const imported = render([
      cost({ id: "a", kind: "imported", farmWideReason: "vehicle" }),
    ]);
    expect(imported).toContain("really is the whole farm");
  });

  it("says that the import guessed the reason, rather than showing it as a fact", () => {
    const html = render([
      cost({ id: "a", kind: "imported", farmWideReason: "general" }),
    ]);
    expect(html).toContain("it was a guess from the");
  });

  it("separates the two kinds in the totals", () => {
    const html = render([
      cost({ id: "a", kind: "orphan", amountCentavos: 1_000_00 }),
      cost({ id: "b", kind: "imported", amountCentavos: 9_000_00, farmWideReason: "general" }),
    ]);
    expect(html).toContain("No plot at all");
    expect(html).toContain("Whole farm, from the import");
    expect(html).toContain("₱1,000");
    expect(html).toContain("₱9,000");
  });

  it("leaves a way into the whole entry, for the ones the chips cannot answer", () => {
    expect(render([cost({ id: "abc" })])).toContain("/expenses/abc");
  });

  it("explains that more than one plot means an area split", () => {
    expect(render([cost({ id: "a" })])).toContain("split between them by area");
  });
});
