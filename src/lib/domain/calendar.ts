import { formatPeso } from "./money";
import { cycleIsLiveOn } from "./allocation";
import type { ISODate, Ledger } from "./types";

/**
 * What was actually done, by the day it was done on.
 *
 * The Plan tab already answers "what is coming up". This answers the other
 * question, and it is the one the owners ask their consultants with: over the
 * last ninety days, when did each plot get fed, sprayed, forced, picked.
 *
 * Three routes into the books have to be read, not one. Since the inputs
 * build, applying fertiliser usually writes a stock draw and no expense at
 * all, and answering a protocol round writes neither. A calendar reading only
 * `expenses` would show an empty Tuesday on the day the farm fertilised
 * twelve hectares — silently, and precisely on the days that matter most.
 */

export type Band =
  | "induce" | "foliar" | "fertilise" | "plant" | "protect" | "harvest" | "other";

/**
 * The seven kinds of work a dot can mean.
 *
 * Seven, not twenty-two, because this is an index and not a report: the dot
 * says a day was not empty and roughly what kind of day it was, and the modal
 * says what actually happened. Order is the order they appear in a season, so
 * a day's dots read left to right the way the work runs.
 */
export const BANDS: { key: Band; label: string }[] = [
  { key: "plant", label: "Plant & prep" },
  { key: "fertilise", label: "Fertilise" },
  { key: "foliar", label: "Foliar" },
  { key: "protect", label: "Protect" },
  { key: "induce", label: "Induce" },
  { key: "harvest", label: "Harvest" },
  { key: "other", label: "Other" },
];

const BAND_ORDER = new Map(BANDS.map((b, i) => [b.key, i]));

/**
 * Which band a code falls in.
 *
 * Two catalogues share this function: the expense activities the family
 * chose the words for, and the protocol's own rounds. They are different
 * code spaces but the same prefixes, so one map covers both and the two can
 * never disagree about what colour a foliar round is.
 *
 * The seven unsettled codes are deliberately left in "other" rather than
 * guessed at. A guess here would be written into a coloured dot and read as
 * fact; grey says "we have not said what this was yet", which is true, and
 * nudges towards the tidy-up screen that exists to settle them.
 */
export function bandFor(code: string): Band {
  const c = code.toLowerCase();

  if (c === "forcing" || c.startsWith("forcing_") || c === "differentiation") return "induce";
  // "Liquid" is this farm's word for the forcing application, not a feed.
  if (c === "liquid") return "induce";

  if (c === "foliar" || c.startsWith("foliar_")) return "foliar";

  if (c === "side_dress" || c.startsWith("side_dress_")) return "fertilise";
  if (c === "fruiting_formula") return "fertilise";

  if (
    c.startsWith("weed_") || c.startsWith("pre_emergent") || c.startsWith("ant_bait") ||
    c.startsWith("mealybug") || c.startsWith("movento") || c.startsWith("phosphonate") ||
    c === "pest_spray" || c === "fungicide" || c === "scouting" ||
    c === "soil_insecticide" || c === "pink_disease"
  ) {
    return "protect";
  }

  if (
    c === "harvest" || c.startsWith("harvest_") || c.endsWith("_harvest") ||
    c === "stack_haul" || c === "grade" || c === "ripening" ||
    c === "remove_slips" || c === "decrown"
  ) {
    return "harvest";
  }

  if (
    c === "plant" || c === "replant" || c.endsWith("_material") || c === "layout" ||
    c === "land_prep" || c === "clear_crop" || c === "chop_residue" || c === "knockdown" ||
    c.startsWith("soil_test") || c === "amend_soil" || c === "araro" || c === "rip" ||
    c === "deep_till" || c === "moldboard" || c === "harrow" || c === "drainage" ||
    c === "form_beds" || c === "weather_clods" || c === "mortality_check" ||
    c === "peanut_seed" || c === "peanut_shell" || c === "peanut_plant" ||
    c === "other_crop_plant"
  ) {
    return "plant";
  }

  return "other";
}

/** Stock drawn with no round and no labour line to name it is banded by shelf. */
function bandForInputCategory(category: "care" | "protection" | "forcing"): Band {
  if (category === "forcing") return "induce";
  if (category === "protection") return "protect";
  return "fertilise";
}

export type WorkEntry = {
  /** Where it came from, so the modal can say how the farm knows. */
  kind: "labour" | "stock" | "round";
  /**
   * The cycle this record actually landed on, where the record names one.
   * The modal's plot link follows this rather than guessing from the date:
   * a plot that has been replanted has more than one cycle whose start is
   * behind any given day, and guessing picked the wrong one.
   */
  cycleId: string | null;
  band: Band;
  what: string;
  /** What came out of the shed for it, where anything did. */
  detail: string | null;
  /** Formatted, or null where the work cost no cash. */
  amount: string | null;
  amountCentavos: number;
  note: string | null;
};

export type DayPlot = {
  plotId: string | null;
  plotLabel: string;
  cycleId: string | null;
  entries: WorkEntry[];
};

export type Day = {
  date: ISODate;
  /** Distinct bands that day, in season order. One dot each. */
  bands: Band[];
  plots: DayPlot[];
  totalCentavos: number;
};

export type MonthGrid = {
  year: number;
  month: number;
  label: string;
  /** Six rows of seven, Monday first. Null is a day outside this month. */
  weeks: (Day | null)[][];
};

export type CompletedRound = {
  id: string;
  cycleId: string;
  activityCode: string;
  title: string;
  blockName: string | null;
  doneOn: ISODate;
  note: string | null;
};

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/**
 * Everything done in the window, hung on the days it happened.
 *
 * `monthsBack` is how far back to build. The screen opens on two months —
 * three fitted and read fine, but the third was mostly scrolled past — and
 * reveals the earlier ones a tap at a time, so a consultant asking when a
 * plot was last forced can walk back to the month it happened in.
 */
/**
 * Which cycle a plot's row on a day belongs to.
 *
 * The records themselves know: a draw, a protocol round and an expense
 * allocation each carry the cycle they were written against, and the forms
 * that write them only ever offer a cycle that is open. So the entries are
 * the first answer, and the only one that can be checked.
 *
 * Only where nothing on the day names a cycle — an older allocation saved
 * before the column was filled in — does the plot's own history have to be
 * read, and then it is read as history: the cycle that was actually live on
 * that date, newest first. The old code took the first cycle in the ledger
 * whose start was on or before the date, which on a replanted plot is
 * usually a cycle that had already been closed and harvested.
 */
function cycleForDay(
  ledger: Ledger,
  plotId: string,
  date: ISODate,
  entries: WorkEntry[],
): string | null {
  const named = entries.find((e) => e.cycleId !== null)?.cycleId;
  if (named != null) return named;
  return (
    ledger.cycles
      .filter((c) => c.plotId === plotId && cycleIsLiveOn(c, date))
      .sort((a, b) =>
        (b.dateStarted ?? b.datePlanted ?? "").localeCompare(
          a.dateStarted ?? a.datePlanted ?? "",
        ),
      )[0]?.id ?? null
  );
}

export function buildCalendar(
  ledger: Ledger,
  rounds: CompletedRound[],
  today: ISODate,
  monthsBack = 1,
): MonthGrid[] {
  const cycleById = new Map(ledger.cycles.map((c) => [c.id, c]));
  const plotById = new Map(ledger.plots.map((p) => [p.id, p]));
  const purchaseById = new Map(ledger.purchases.map((p) => [p.id, p]));
  const activityLabel = new Map(ledger.activities.map((a) => [a.code, a.label]));
  const inputCategory = new Map(ledger.inputTypes.map((t) => [t.code, t.category]));

  const [y, m] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
  const first = startOfMonth(y, m - monthsBack);
  const last = endOfMonth(y, m);

  const days = new Map<string, Map<string, WorkEntry[]>>();
  const add = (date: string, plotKey: string, entry: WorkEntry) => {
    if (date < first || date > last) return;
    const byPlot = days.get(date) ?? new Map<string, WorkEntry[]>();
    byPlot.set(plotKey, [...(byPlot.get(plotKey) ?? []), entry]);
    days.set(date, byPlot);
  };

  // 1. Labour and anything else paid for in cash. The ultimate trace that
  //    work happened: somebody was paid to do it on a day.
  const shares = new Map<
    string,
    { plotId: string; cycleId: string | null; amountCentavos: number }[]
  >();
  for (const a of ledger.allocations) {
    if (a.plotId === null) continue;
    shares.set(a.expenseId, [
      ...(shares.get(a.expenseId) ?? []),
      { plotId: a.plotId, cycleId: a.cycleId ?? null, amountCentavos: a.amountCentavos },
    ]);
  }
  for (const e of ledger.expenses) {
    const onPlots = shares.get(e.id) ?? [];
    const band = bandFor(e.activity);
    const what = activityLabel.get(e.activity) ?? e.activity;
    if (onPlots.length === 0) continue; // Farm-wide costs are not a day's work.
    for (const share of onPlots) {
      add(e.date, share.plotId, {
        kind: "labour",
        cycleId: share.cycleId,
        band,
        what,
        detail: null,
        amount: formatPeso(share.amountCentavos),
        amountCentavos: share.amountCentavos,
        note: e.note ?? null,
      });
    }
  }

  // 2. Protocol rounds. These carry the stock they consumed, below.
  const roundById = new Map(rounds.map((r) => [r.id, r]));
  const stockByRound = new Map<string, string[]>();
  for (const d of ledger.draws) {
    if (d.protocolPlanId == null || !roundById.has(d.protocolPlanId)) continue;
    const purchase = purchaseById.get(d.purchaseId);
    stockByRound.set(d.protocolPlanId, [
      ...(stockByRound.get(d.protocolPlanId) ?? []),
      `${d.quantity} ${purchase?.unit ?? ""} ${purchase?.inputTypeLabel ?? "stock"}`.trim(),
    ]);
  }
  for (const round of rounds) {
    const plotId = plotById.get(cycleById.get(round.cycleId)?.plotId ?? "")?.id ?? null;
    if (plotId === null) continue;
    add(round.doneOn, plotId, {
      kind: "round",
      cycleId: round.cycleId,
      band: bandFor(round.activityCode),
      what: round.blockName === null ? round.title : `${round.title} · ${round.blockName}`,
      detail: (stockByRound.get(round.id) ?? []).join(", ") || null,
      amount: null,
      amountCentavos: 0,
      note: round.note,
    });
  }

  // 3. Stock used outside a round. A draw tied to a round is already shown
  //    as part of it; showing it again would put two dots on one job.
  for (const d of ledger.draws) {
    if (d.reason === "sold") continue;
    if (d.protocolPlanId != null && roundById.has(d.protocolPlanId)) continue;
    if (d.cycleId === null) continue;
    const plotId = cycleById.get(d.cycleId)?.plotId ?? null;
    if (plotId === null) continue;
    const purchase = purchaseById.get(d.purchaseId);
    const category = purchase === undefined
      ? "care"
      : inputCategory.get(purchase.inputType) ?? "care";
    const cost = purchase === undefined
      ? 0
      : Math.round(purchase.unitCostCentavos * d.quantity);
    add(d.date, plotId, {
      kind: "stock",
      cycleId: d.cycleId,
      band: bandForInputCategory(category),
      what: `Used ${purchase?.inputTypeLabel ?? "stock"}`,
      detail: `${d.quantity} ${purchase?.unit ?? ""}`.trim(),
      amount: formatPeso(cost),
      amountCentavos: cost,
      note: d.doseNote ?? null,
    });
  }

  const built = new Map<string, Day>();

  for (const [date, byPlot] of days) {
    const plots: DayPlot[] = [...byPlot.entries()]
      .map(([plotId, entries]) => ({
        plotId,
        plotLabel: plotById.get(plotId)?.label ?? "Unknown plot",
        cycleId: cycleForDay(ledger, plotId, date as ISODate, entries),
        entries: entries.sort(
          (a, b) => (BAND_ORDER.get(a.band) ?? 9) - (BAND_ORDER.get(b.band) ?? 9),
        ),
      }))
      .sort((a, b) => a.plotLabel.localeCompare(b.plotLabel, undefined, { numeric: true }));

    built.set(date, {
      date: date as ISODate,
      bands: bandsOf(plots),
      plots,
      totalCentavos: plots.reduce(
        (sum, p) => sum + p.entries.reduce((s, e) => s + e.amountCentavos, 0),
        0,
      ),
    });
  }

  const months: MonthGrid[] = [];
  for (let back = 0; back <= monthsBack; back++) {
    months.push(gridFor(y, m - back, built));
  }
  return months;
}

/** The distinct bands on a day, in season order, for the dots. */
export function bandsOf(plots: DayPlot[]): Band[] {
  const seen = new Set<Band>();
  for (const p of plots) for (const e of p.entries) seen.add(e.band);
  return [...seen].sort((a, b) => (BAND_ORDER.get(a) ?? 9) - (BAND_ORDER.get(b) ?? 9));
}

/** The same day, narrowed to one plot. Null when that plot had nothing. */
export function dayForPlot(day: Day, plotId: string | null): Day | null {
  if (plotId === null) return day;
  const plots = day.plots.filter((p) => p.plotId === plotId);
  if (plots.length === 0) return null;
  return {
    ...day,
    plots,
    bands: bandsOf(plots),
    totalCentavos: plots.reduce(
      (sum, p) => sum + p.entries.reduce((s, e) => s + e.amountCentavos, 0),
      0,
    ),
  };
}

/**
 * The same day with nothing on it.
 *
 * A filtered-out day is still a day of that month. Returning null for it
 * would collapse the cell to the blank used for the lead-in before the 1st,
 * and the month would lose its numbers: filtering to a quiet plot showed an
 * empty frame with a heading, which reads as "the calendar is broken" rather
 * than "this plot was quiet".
 */
export function blankDay(day: Day): Day {
  return { ...day, bands: [], plots: [], totalCentavos: 0 };
}

/**
 * One month, narrowed to one plot.
 *
 * The grid keeps its shape: every day of the month stays a day of the month
 * and only its dots go. The first version returned null for a quiet day,
 * which the grid draws the same as a cell outside the month — so filtering to
 * a plot that had a slow fortnight produced a month heading above an empty
 * frame with no dates in it.
 */
export function monthForPlot(month: MonthGrid, plotId: string | null): MonthGrid {
  return {
    ...month,
    weeks: month.weeks.map((week) =>
      week.map((cell) =>
        cell === null ? null : dayForPlot(cell, plotId) ?? blankDay(cell),
      ),
    ),
  };
}

/**
 * How many months back the books have anything to show, from `today`.
 *
 * The calendar can only reveal months it was given, so the server builds back
 * to the oldest work there is rather than to a round number. Capped at two
 * years: a cycle runs about eighteen months, so two years always covers the
 * whole of the one before this one, and nobody scrolls past that on a phone.
 */
export function monthsOfWork(
  ledger: Ledger,
  rounds: CompletedRound[],
  today: ISODate,
  cap = 23,
): number {
  const allocated = new Set(ledger.allocations.map((a) => a.expenseId));
  const dates: string[] = [
    ...ledger.expenses.filter((e) => allocated.has(e.id)).map((e) => e.date),
    ...ledger.draws.filter((d) => d.reason !== "sold" && d.cycleId !== null).map((d) => d.date),
    ...rounds.map((r) => r.doneOn),
  ];
  if (dates.length === 0) return 1;

  const earliest = dates.reduce((a, b) => (a < b ? a : b));
  const months =
    (Number(today.slice(0, 4)) - Number(earliest.slice(0, 4))) * 12 +
    (Number(today.slice(5, 7)) - Number(earliest.slice(5, 7)));
  return Math.max(1, Math.min(cap, months));
}

function startOfMonth(year: number, month1: number): string {
  const d = new Date(Date.UTC(year, month1 - 1, 1));
  return d.toISOString().slice(0, 10);
}

function endOfMonth(year: number, month1: number): string {
  const d = new Date(Date.UTC(year, month1, 0));
  return d.toISOString().slice(0, 10);
}

/**
 * One month as six rows of seven, Monday first.
 *
 * Monday first because the farm's week starts when the crew does, and a grid
 * that puts Sunday first splits the working week across two rows.
 */
function gridFor(year: number, month1: number, built: Map<string, Day>): MonthGrid {
  const firstOfMonth = new Date(`${startOfMonth(year, month1)}T00:00:00Z`);
  const y = firstOfMonth.getUTCFullYear();
  const m = firstOfMonth.getUTCMonth();
  const daysInMonth = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  // getUTCDay() is 0 for Sunday; shift so Monday is 0.
  const lead = (firstOfMonth.getUTCDay() + 6) % 7;

  const cells: (Day | null)[] = Array.from({ length: lead }, () => null);
  for (let day = 1; day <= daysInMonth; day++) {
    const iso = new Date(Date.UTC(y, m, day)).toISOString().slice(0, 10);
    cells.push(
      built.get(iso) ?? {
        date: iso as ISODate, bands: [], plots: [], totalCentavos: 0,
      },
    );
  }
  while (cells.length % 7 !== 0) cells.push(null);

  const weeks: (Day | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));

  return { year: y, month: m + 1, label: `${MONTH_NAMES[m]} ${y}`, weeks };
}
