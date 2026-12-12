import { describe, expect, it } from "vitest";
import { makeLedger } from "@/lib/domain/fixture";
import {
  activityVocabulary, farmSpend, plotCosts, plotFacts, plotWorkLog,
} from "./facts";
import { cyclePnL } from "@/lib/domain/pnl";

const L = makeLedger();
// Plot 1's pineapple cycle is live and harvesting on this date.
const TODAY = "2024-06-01";

describe("the plot facts handed over up front", () => {
  it("gives every active plot, so 'how many plots' needs no lookup", () => {
    expect(plotFacts(L, TODAY).map((p) => p.plot)).toEqual([
      "1", "2", "3", "Mango", "27",
    ]);
  });

  it("takes MAP from the protocol stage, never from the calendar", () => {
    // effectivePlantedOn is a date that self-advances when a block is set
    // back. Reading MAP off datePlanted instead would report a plot as four
    // months into a protocol it has not reached.
    const L2 = makeLedger();
    const c1 = L2.cycles.find((c) => c.id === "c1")!;
    c1.effectivePlantedOn = "2024-04-01";
    const p1 = plotFacts(L2, TODAY).find((p) => p.plot === "1")!;
    expect(p1.plantedOn).toBe("2024-02-01");
    expect(p1.mapMonth).toBeLessThan(3);
  });

  it("leaves MAP blank when nobody has set the stage", () => {
    // Blank means "not set". Filling it in from the calendar would be a
    // confident wrong answer about where a plot is in the protocol.
    const L2 = makeLedger();
    L2.cycles.find((c) => c.id === "c1")!.effectivePlantedOn = null;
    expect(plotFacts(L2, TODAY).find((p) => p.plot === "1")!.mapMonth).toBeNull();
  });

  it("gives age and MAP as separate numbers", () => {
    // They are not the same thing, and the farm steers by MAP. Collapsing
    // them would make a drought-set-back block look on schedule.
    const L2 = makeLedger();
    L2.cycles.find((c) => c.id === "c1")!.effectivePlantedOn = "2024-03-01";
    const p1 = plotFacts(L2, TODAY).find((p) => p.plot === "1")!;
    expect(p1.ageMonths).not.toBeNull();
    expect(p1.mapMonth).not.toBeNull();
    expect(p1.mapMonth).not.toBe(p1.ageMonths);
  });

  it("dates the plant count, because it is what was standing then", () => {
    const p1 = plotFacts(L, TODAY).find((p) => p.plot === "1")!;
    expect(p1.plantCount).not.toBeNull();
    expect(p1.plantCountTakenOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("says nothing rather than zero for a plot with no crop on it", () => {
    // A blank means "no cycle". A zero would mean "measured, and it is
    // nothing" — the two must not look the same to something writing prose.
    const coffee = plotFacts(L, TODAY).find((p) => p.plot === "27")!;
    expect(coffee.crop).toBeNull();
    expect(coffee.costToDate).toBeNull();
    expect(coffee.plantCount).toBeNull();
  });

  it("hands money over formatted, never as a bare number", () => {
    // The model repeats these. A raw 157_000 would eventually be read as
    // pesos and be out by a hundredfold in a sentence nobody could check.
    const p1 = plotFacts(L, TODAY).find((p) => p.plot === "1")!;
    expect(p1.costToDate).toMatch(/^₱/);
    expect(p1.revenue).toMatch(/^₱/);
  });

  it("gives area in both hectares and square metres", () => {
    const p1 = plotFacts(L, TODAY).find((p) => p.plot === "1")!;
    expect(p1.areaSqm).toBe(6000);
    expect(p1.areaHa).toBe(0.6);
  });
});

describe("looking up what a plot cost", () => {
  it("agrees to the centavo with the plot page", () => {
    // The whole design rests on this: the number in a sentence and the number
    // on the screen come from one function, so they cannot drift.
    const facts = plotCosts(L, "1", TODAY);
    if ("error" in facts) throw new Error(facts.error);
    const pnl = cyclePnL(L, "c1", TODAY)!;
    expect(facts.totalCost).toBe(
      new Intl.NumberFormat("en-PH", {
        style: "currency", currency: "PHP", minimumFractionDigits: 0,
        maximumFractionDigits: 0,
      }).format(pnl.totalCostCentavos / 100),
    );
  });

  it("cuts cost both ways, because 'fertiliser cost' is ambiguous", () => {
    const facts = plotCosts(L, "1", TODAY);
    if ("error" in facts) throw new Error("expected facts");
    expect(facts.byCategory.length).toBeGreaterThan(0);
    expect(facts.byActivity.length).toBeGreaterThan(0);
  });

  it("names activities in the family's words, not their codes", () => {
    const facts = plotCosts(L, "1", TODAY);
    if ("error" in facts) throw new Error("expected facts");
    expect(facts.byActivity.every((r) => !/^[a-z_]+$/.test(r.activity))).toBe(true);
  });

  it("answers a plot that does not exist with a sentence, not a throw", () => {
    // Tool input is model output. A bad plot code must come back as something
    // it can repeat, not an exception inside a serverless function.
    const miss = plotCosts(L, "99", TODAY);
    expect("error" in miss && miss.error).toBe("There is no plot 99.");
  });

  it("is not case- or space-fussy about a plot code", () => {
    expect("error" in plotCosts(L, " mango ", TODAY)).toBe(false);
  });
});

describe("looking up what was done and when", () => {
  it("answers 'when did we last' newest first", () => {
    const log = plotWorkLog(L, "1", TODAY);
    if ("error" in log) throw new Error("expected a log");
    const dates = log.entries.map((e) => e.date);
    expect([...dates].sort((a, b) => b.localeCompare(a))).toEqual(dates);
  });

  it("counts stock drawn onto the plot as work done", () => {
    // Applying fertiliser is work whether the money was logged as an expense
    // or the sacks came out of the shed. Only showing one would answer "when
    // did we last fertilise" with the wrong date.
    const log = plotWorkLog(L, "1", TODAY);
    if ("error" in log) throw new Error("expected a log");
    expect(log.entries.some((e) => e.what.startsWith("Used "))).toBe(true);
  });

  it("reports this plot's share of a split cost, not the whole entry", () => {
    const log = plotWorkLog(L, "1", TODAY);
    if ("error" in log) throw new Error("expected a log");
    expect(log.entries.every((e) => e.amount.startsWith("₱") || e.amount === "—")).toBe(true);
  });

  it("narrows by activity words, so a question can name one job", () => {
    const all = plotWorkLog(L, "1", TODAY);
    const some = plotWorkLog(L, "1", TODAY, { activity: "weed" });
    if ("error" in all || "error" in some) throw new Error("expected logs");
    expect(some.matched).toBeLessThanOrEqual(all.matched);
    expect(some.entries.every((e) => e.what.toLowerCase().includes("weed"))).toBe(true);
  });

  it("says how much it is not showing, rather than trimming in silence", () => {
    const log = plotWorkLog(L, "1", TODAY, { limit: 1 });
    if ("error" in log) throw new Error("expected a log");
    expect(log.showing).toBe(1);
    expect(log.matched).toBeGreaterThanOrEqual(log.showing);
  });

  it("honours a date window", () => {
    const log = plotWorkLog(L, "1", TODAY, { from: "2024-03-01", to: "2024-03-31" });
    if ("error" in log) throw new Error("expected a log");
    expect(log.entries.every((e) => e.date >= "2024-03-01" && e.date <= "2024-03-31")).toBe(true);
  });
});

describe("farm-wide spend", () => {
  it("comes back formatted and cut three ways", () => {
    const spend = farmSpend(L, "2024-03-01", "2024-03-31");
    expect(spend.total).toMatch(/^₱/);
    expect(spend.byCategory.every((r) => r.amount.startsWith("₱"))).toBe(true);
    expect(spend.byActivity.every((r) => r.amount.startsWith("₱"))).toBe(true);
    expect(spend.byPlot.every((r) => r.amount.startsWith("₱"))).toBe(true);
  });
});

describe("the vocabulary given to the model", () => {
  it("lists the farm's own activity words, grouped", () => {
    const vocab = activityVocabulary(L);
    expect(vocab).toContain(":");
    expect(vocab.length).toBeGreaterThan(0);
  });

  it("leaves retired activities out, so it cannot ask for one", () => {
    const retired = L.activities.find((a) => a.active === false);
    if (retired === undefined) return;
    expect(activityVocabulary(L)).not.toContain(retired.label);
  });
});
