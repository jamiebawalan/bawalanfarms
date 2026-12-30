import { describe, expect, it } from "vitest";
import { makeLedger } from "./fixture";
import { checkInputUse } from "./stock-check";
import type { CompletedRound } from "./calendar";
import type { Ledger } from "./types";

/*
 * The fixture's one input type is a fertiliser, drawn onto two cycles on
 * 2024-03-10 with no fertilising work recorded on that day at all — which is
 * exactly the shape this report exists to show.
 */
const FROM = "2024-01-01";
const TYPE = "fert_21_0_0";

const withExpense = (
  date: string,
  activity: string,
  plotId: string,
  base: Ledger = makeLedger(),
): Ledger => ({
  ...base,
  expenses: [
    ...base.expenses,
    {
      id: `x-${date}-${activity}`,
      date,
      category: "Labor",
      activity,
      attribution: "direct",
      farmWideReason: null,
      capitalAssetId: null,
      labourMode: "daily",
      unitPriceCentavos: 45_000,
      quantity: 2,
      amountCentavos: 90_000,
    },
  ],
  allocations: [
    ...base.allocations,
    {
      expenseId: `x-${date}-${activity}`,
      plotId,
      cycleId: "c1",
      amountCentavos: 90_000,
    },
  ],
});

describe("what the calendar says against what left the shed", () => {
  it("shows stock that nothing explains", () => {
    const check = checkInputUse(makeLedger(), [], TYPE, FROM);
    const row = check.questions.find((r) => r.date === "2024-03-10" && r.plotId === "p1");
    expect(row?.state).toBe("no_work");
    expect(row?.drawn).toBe(10);
  });

  it("counts a day with both as settled and says nothing about it", () => {
    const check = checkInputUse(withExpense("2024-03-10", "side_dress", "p1"), [], TYPE, FROM);
    expect(check.matched).toBe(1);
    expect(check.questions.some((r) => r.date === "2024-03-10" && r.plotId === "p1")).toBe(false);
  });

  it("shows work that took nothing out of the shed", () => {
    const check = checkInputUse(withExpense("2024-04-20", "side_dress", "p1"), [], TYPE, FROM);
    const row = check.questions.find((r) => r.date === "2024-04-20");
    expect(row?.state).toBe("no_stock");
    expect(row?.work).toContain("side_dress");
  });

  /*
   * A man writes up on Friday what he did on Wednesday. Reporting that as two
   * separate faults would bury the ones that are really unexplained.
   */
  it("pairs a draw with work a day or two either side of it", () => {
    const check = checkInputUse(withExpense("2024-03-08", "side_dress", "p1"), [], TYPE, FROM);
    const work = check.questions.find((r) => r.date === "2024-03-08");
    const stock = check.questions.find((r) => r.date === "2024-03-10" && r.plotId === "p1");
    expect(work?.state).toBe("nearby");
    expect(work?.pairedWith).toBe("2024-03-10");
    expect(stock?.state).toBe("nearby");
  });

  it("does not pair work a fortnight away", () => {
    const check = checkInputUse(withExpense("2024-03-24", "side_dress", "p1"), [], TYPE, FROM);
    expect(check.questions.find((r) => r.date === "2024-03-24")?.state).toBe("no_stock");
  });

  it("reads a protocol round as work, though it writes no expense", () => {
    const round: CompletedRound = {
      id: "r1",
      cycleId: "c1",
      activityCode: "side_dress_2",
      title: "Second side-dress",
      blockName: null,
      doneOn: "2024-03-10",
      note: null,
    };
    const check = checkInputUse(makeLedger(), [round], TYPE, FROM);
    expect(check.questions.some((r) => r.date === "2024-03-10" && r.plotId === "p1")).toBe(false);
    expect(check.matched).toBe(1);
  });

  it("ignores work of another kind on the same day", () => {
    // Weeding a plot is not a reason for fertiliser to leave the shed.
    const check = checkInputUse(withExpense("2024-03-10", "deweed", "p1"), [], TYPE, FROM);
    expect(check.questions.find((r) => r.date === "2024-03-10" && r.plotId === "p1")?.state)
      .toBe("no_work");
  });

  it("leaves stock sold off the shed out of it: no plot received it", () => {
    const check = checkInputUse(makeLedger(), [], TYPE, FROM);
    expect(check.rows.some((r) => r.date === "2024-03-12")).toBe(false);
    expect(check.totalDrawn).toBe(14);
  });

  it("says nothing about days before the window", () => {
    expect(checkInputUse(makeLedger(), [], TYPE, "2024-04-01").rows).toHaveLength(0);
  });
});
