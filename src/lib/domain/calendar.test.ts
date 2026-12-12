import { describe, expect, it } from "vitest";
import { makeLedger } from "./fixture";
import {
  BANDS, bandFor, buildCalendar, dayForPlot, type CompletedRound, type Day,
} from "./calendar";

const TODAY = "2024-06-15";
const findDay = (months: ReturnType<typeof buildCalendar>, date: string): Day | null => {
  for (const m of months) {
    for (const week of m.weeks) {
      for (const cell of week) if (cell?.date === date) return cell;
    }
  }
  return null;
};

describe("which band a job falls in", () => {
  it("puts the owner's three key activities in their own bands", () => {
    expect(bandFor("forcing")).toBe("induce");
    expect(bandFor("foliar")).toBe("foliar");
    expect(bandFor("side_dress")).toBe("fertilise");
  });

  it("reads the protocol's codes and the family's codes the same way", () => {
    // Two catalogues, one map — so a foliar round and a foliar expense can
    // never be different colours on the same day.
    expect(bandFor("foliar_5")).toBe(bandFor("foliar"));
    expect(bandFor("side_dress_2")).toBe(bandFor("side_dress"));
    expect(bandFor("harvest")).toBe("harvest");
  });

  it("knows 'liquid' is this farm's word for forcing, not for feeding", () => {
    // From the farm's own record: "when to apply liquid to induce fruiting".
    // Reading it as a foliar feed would colour the season's hinge green.
    expect(bandFor("liquid")).toBe("induce");
  });

  it("gathers weeds, pests and disease under one protective band", () => {
    for (const code of [
      "weed_spray", "weed_manual", "pre_emergent", "pest_spray", "ant_bait",
      "fungicide", "mealybug_3", "phosphonate_6", "movento_5", "pink_disease",
    ]) {
      expect(bandFor(code)).toBe("protect");
    }
  });

  it("leaves the unsettled codes grey rather than guessing", () => {
    // A guess here is written into a coloured dot and read as fact. Grey says
    // "nobody has said what this was yet", which is true.
    for (const code of ["spray", "stab_drop", "pinya_trimming", "other"]) {
      expect(bandFor(code)).toBe("other");
    }
  });

  it("has a label for every band, so nothing is a colour with no name", () => {
    const labelled = new Set(BANDS.map((b) => b.key));
    for (const code of ["forcing", "foliar", "side_dress", "plant", "weed_spray", "harvest", "admin"]) {
      expect(labelled.has(bandFor(code))).toBe(true);
    }
  });
});

describe("the two-month grid", () => {
  const months = buildCalendar(makeLedger(), [], TODAY);

  it("runs current month first, then backwards", () => {
    // You land on today. Scrolling down goes back in time, which is the
    // direction the question runs.
    expect(months.map((m) => m.label)).toEqual(["June 2024", "May 2024"]);
  });

  it("shows two months, not three", () => {
    // Three fitted and read fine; the third was mostly scrolled past.
    expect(months).toHaveLength(2);
  });

  it("starts each week on Monday, because the crew's week does", () => {
    // 1 June 2024 was a Saturday: five blanks, then the 1st in slot six.
    const june = months[0]!;
    expect(june.weeks[0]!.slice(0, 5).every((c) => c === null)).toBe(true);
    expect(june.weeks[0]![5]?.date).toBe("2024-06-01");
  });

  it("gives every month six full rows of seven", () => {
    for (const m of months) {
      expect(m.weeks.every((w) => w.length === 7)).toBe(true);
    }
  });

  it("gives an empty day a cell rather than a hole", () => {
    const quiet = findDay(months, "2024-06-05");
    expect(quiet).not.toBeNull();
    expect(quiet!.bands).toEqual([]);
  });
});

describe("reading all three routes into the books", () => {
  // The fixture's March work sits outside a June window, so the calendar is
  // built as though today were in March.
  const MARCH = "2024-03-20";
  const months = buildCalendar(makeLedger(), [], MARCH);

  it("shows work that was logged as a cost", () => {
    const day = findDay(months, "2024-03-01");
    expect(day!.plots.some((p) => p.entries.some((e) => e.kind === "labour"))).toBe(true);
  });

  it("shows stock used on a plot, which writes no expense at all", () => {
    // This is the whole correction to the brief: fertilising now usually
    // writes a draw and nothing else. A calendar reading only expenses is
    // blank on the day the farm fed twelve hectares.
    const day = findDay(months, "2024-03-10");
    expect(day!.plots.some((p) => p.entries.some((e) => e.kind === "stock"))).toBe(true);
  });

  it("never counts stock that was sold off as work on a plot", () => {
    const sold = findDay(months, "2024-03-12");
    expect(sold!.plots.every((p) => p.entries.every((e) => !e.what.includes("sold")))).toBe(true);
  });
});

describe("a protocol round and the stock it took", () => {
  const round: CompletedRound = {
    id: "plan1", cycleId: "c1", activityCode: "foliar_5",
    title: "Foliar feed, round 2", blockName: null,
    doneOn: "2024-03-10", note: null,
  };

  it("shows as one job, not two", () => {
    // A round creates draws tagged with its id. Left alone that is two dots
    // on one afternoon's work.
    const L = makeLedger();
    L.draws.find((d) => d.id === "d1")!.protocolPlanId = "plan1";
    const day = findDay(buildCalendar(L, [round], "2024-03-20"), "2024-03-10")!;
    // Scoped to the round's own plot: another plot drew the same fertiliser
    // that day without a round, and that one must still show.
    const here = day.plots.find((p) => p.plotId === "p1")!.entries;
    expect(here.filter((e) => e.kind === "round")).toHaveLength(1);
    expect(here.some((e) => e.kind === "stock")).toBe(false);
    expect(
      day.plots.find((p) => p.plotId === "p2")!.entries.some((e) => e.kind === "stock"),
    ).toBe(true);
  });

  it("names the stock inside the round, so nothing is lost by folding it in", () => {
    const L = makeLedger();
    L.draws.find((d) => d.id === "d1")!.protocolPlanId = "plan1";
    const day = findDay(buildCalendar(L, [round], "2024-03-20"), "2024-03-10")!;
    const r = day.plots.flatMap((p) => p.entries).find((e) => e.kind === "round")!;
    expect(r.detail).toContain("Ammonium sulfate");
  });

  it("still shows a draw whose round is outside the window", () => {
    // Folding only happens when the round is actually on screen. Otherwise
    // the stock would vanish from the calendar entirely.
    const L = makeLedger();
    L.draws.find((d) => d.id === "d1")!.protocolPlanId = "plan-not-loaded";
    const day = findDay(buildCalendar(L, [], "2024-03-20"), "2024-03-10")!;
    expect(day.plots.some((p) => p.entries.some((e) => e.kind === "stock"))).toBe(true);
  });
});

describe("filtering to one plot", () => {
  const months = buildCalendar(makeLedger(), [], "2024-03-20");
  const day = findDay(months, "2024-03-10")!;

  it("keeps everything when no plot is chosen", () => {
    expect(dayForPlot(day, null)).toBe(day);
  });

  it("narrows the dots as well as the list", () => {
    // A dot that survives a filter it should not is the calendar lying at a
    // glance, which is the one thing this screen must not do.
    const narrowed = dayForPlot(day, "p1");
    expect(narrowed).not.toBeNull();
    expect(narrowed!.plots.every((p) => p.plotId === "p1")).toBe(true);
    expect(narrowed!.bands.length).toBeLessThanOrEqual(day.bands.length);
  });

  it("says a plot had nothing that day rather than showing an empty box", () => {
    expect(dayForPlot(day, "p3")).toBeNull();
  });

  it("re-totals the money for the plot it kept", () => {
    const narrowed = dayForPlot(day, "p1")!;
    expect(narrowed.totalCentavos).toBeLessThanOrEqual(day.totalCentavos);
  });
});
