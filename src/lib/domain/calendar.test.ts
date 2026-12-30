import { describe, expect, it } from "vitest";
import { makeLedger } from "./fixture";
import {
  BANDS, bandFor, blankDay, buildCalendar, dayForPlot, monthForPlot, monthsOfWork,
  type MonthGrid,
  type CompletedRound, type Day,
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

describe("filtering a whole month", () => {
  const months = buildCalendar(makeLedger(), [], "2024-03-20");
  const march = months[0]!;

  const dated = (m: MonthGrid) =>
    m.weeks.flat().filter((c) => c !== null).length;

  it("keeps every day of the month, dots or no dots", () => {
    // The bug this covers: a quiet day came back null, and the grid draws
    // null the same as a cell outside the month. Filtering to a plot that
    // had a slow fortnight showed a month heading over an empty frame — no
    // dates at all — which reads as a broken screen, not a quiet plot.
    expect(dated(monthForPlot(march, "p3"))).toBe(dated(march));
    expect(dated(monthForPlot(march, "p1"))).toBe(dated(march));
  });

  it("still takes the dots off the days that plot was quiet", () => {
    const narrowed = monthForPlot(march, "p3");
    expect(narrowed.weeks.flat().every((c) => c === null || c.bands.length === 0))
      .toBe(true);
  });

  it("leaves the month alone when no plot is chosen", () => {
    const all = monthForPlot(march, null);
    expect(dated(all)).toBe(dated(march));
    expect(all.weeks.flat().some((c) => c !== null && c.bands.length > 0)).toBe(true);
  });

  it("empties a day without moving it", () => {
    const day = findDay(months, "2024-03-10")!;
    const blank = blankDay(day);
    expect(blank.date).toBe(day.date);
    expect(blank.bands).toEqual([]);
    expect(blank.plots).toEqual([]);
    expect(blank.totalCentavos).toBe(0);
  });
});

describe("how far back there is anything to show", () => {
  it("reaches back to the oldest work in the books", () => {
    const ledger = makeLedger();
    const earliest = ledger.expenses.reduce((a, e) => (a < e.date ? a : e.date), "9999");
    const back = monthsOfWork(ledger, [], "2024-03-20");
    const months =
      (2024 - Number(earliest.slice(0, 4))) * 12 + (3 - Number(earliest.slice(5, 7)));
    expect(back).toBe(Math.max(1, Math.min(23, months)));
  });

  it("counts a protocol round nothing else recorded", () => {
    // Answering a round writes no expense and no draw. If this only read the
    // ledger, a plot whose only trace is a round would be unreachable.
    const round: CompletedRound = {
      id: "r1", cycleId: "c1", activityCode: "forcing",
      title: "Force the plot", blockName: null,
      doneOn: "2023-06-04", note: null,
    };
    expect(monthsOfWork(makeLedger(), [round], "2024-03-20")).toBeGreaterThanOrEqual(9);
  });

  it("never goes back further than two years", () => {
    const round: CompletedRound = {
      id: "r1", cycleId: "c1", activityCode: "forcing",
      title: "Force the plot", blockName: null,
      doneOn: "2014-01-04", note: null,
    };
    expect(monthsOfWork(makeLedger(), [round], "2024-03-20")).toBe(23);
  });

  it("still gives the two-month view when the books are empty", () => {
    const bare = { ...makeLedger(), expenses: [], draws: [], allocations: [] };
    expect(monthsOfWork(bare, [], "2024-03-20")).toBe(1);
  });
});

describe("the plot link in a day, on a plot that has been replanted", () => {
  /**
   * Plot 6, 29 December 2026: five inputs recorded against the open cycle,
   * and the modal's "PLOT 6" link opened the cycle that was closed in May.
   * Nothing was mis-recorded — the link was computed from the date alone.
   */
  const replanted = () => {
    const L = makeLedger();
    // The old cycle sits first in the ledger, the way a plot's history does.
    L.cycles = [
      {
        id: "c0", plotId: "p1", crop: "pineapple", status: "closed",
        dateStarted: "2023-01-01", datePlanted: "2023-02-01", dateClosed: "2024-02-28",
        kasamaSharePct: null, targetForcingDate: null, targetHarvestDate: null,
      },
      ...L.cycles,
    ];
    return L;
  };

  const plotRow = (L: ReturnType<typeof makeLedger>, date: string) =>
    findDay(buildCalendar(L, [], "2024-03-20"), date)!.plots.find((p) => p.plotId === "p1")!;

  it("links to the cycle the stock was actually drawn against", () => {
    expect(plotRow(replanted(), "2024-03-10").cycleId).toBe("c1");
  });

  it("links to the cycle the day's labour was allocated to", () => {
    const L = replanted();
    L.draws = [];
    expect(plotRow(L, "2024-03-01").cycleId).toBe("c1");
  });

  it("links to the cycle a protocol round was answered on", () => {
    const L = replanted();
    L.draws = [];
    L.expenses = [];
    L.allocations = [];
    const round: CompletedRound = {
      id: "r9", cycleId: "c1", activityCode: "forcing",
      title: "Force the plot", blockName: null,
      doneOn: "2024-03-11", note: null,
    };
    const day = findDay(buildCalendar(L, [round], "2024-03-20"), "2024-03-11")!;
    expect(day.plots.find((p) => p.plotId === "p1")!.cycleId).toBe("c1");
  });

  it("falls back to the cycle that was live that day, not the first one found", () => {
    // An older allocation saved before the cycle column was filled in.
    const L = replanted();
    L.draws = [];
    for (const a of L.allocations) if (a.plotId === "p1") a.cycleId = null;
    expect(plotRow(L, "2024-03-01").cycleId).toBe("c1");
  });

  it("still reaches the closed cycle for a day inside its own run", () => {
    // History must keep working: a day in 2023 belongs to the old cycle.
    const L = replanted();
    L.draws = [
      { id: "d9", purchaseId: "buy1", cycleId: "c0", reason: "applied", date: "2023-08-10", quantity: 5 },
    ];
    const day = findDay(buildCalendar(L, [], "2023-08-20"), "2023-08-10")!;
    expect(day.plots.find((p) => p.plotId === "p1")!.cycleId).toBe("c0");
  });
});
