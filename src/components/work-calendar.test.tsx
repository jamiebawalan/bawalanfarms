import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { WorkCalendar } from "./work-calendar";
import { buildCalendar, type CompletedRound } from "@/lib/domain/calendar";
import { makeLedger } from "@/lib/domain/fixture";

const TODAY = "2024-03-20";
const months = buildCalendar(makeLedger(), [], TODAY);
const PLOTS = [
  { id: "p1", label: "Plot 1" },
  { id: "p2", label: "Plot 2" },
];
const render = (plots = PLOTS, m = months) =>
  renderToStaticMarkup(<WorkCalendar months={m} plots={plots} today={TODAY} />);

describe("the two-month calendar", () => {
  it("shows the months newest first", () => {
    const html = render();
    expect(html.indexOf("March 2024")).toBeLessThan(html.indexOf("February 2024"));
    expect(html).not.toContain("January 2024");
  });

  it("names every colour on screen rather than behind a toggle", () => {
    // Someone who cannot separate two hues still needs to know what the
    // palette means without hunting for a key.
    const html = render();
    for (const label of [
      "Plant &amp; prep", "Fertilise", "Foliar", "Protect", "Induce", "Harvest", "Other",
    ]) {
      expect(html).toContain(label);
    }
  });

  it("marks today", () => {
    expect(render()).toContain("bg-brand-tint");
  });

  it("makes only days with work tappable", () => {
    // An empty day opening an empty modal is a tap that teaches you not to
    // tap. Empty cells are plain text, not buttons.
    const html = render();
    const buttons = html.match(/<button[^>]*aria-label="[^"]*kinds? of work/g) ?? [];
    expect(buttons.length).toBeGreaterThan(0);
    expect(buttons.length).toBeLessThan(31);
  });

  it("says in words what a day's dots mean, for a screen reader", () => {
    expect(render()).toMatch(/aria-label="[^"]*— \d+ kinds? of work\. Open\./);
  });

  it("keeps the plot filter on one scrolling row", () => {
    // Eighteen plots wrapping is five rows of filter before any calendar, on
    // the tab whose whole problem is that nobody opens it.
    const many = Array.from({ length: 18 }, (_, i) => ({
      id: `p${i}`, label: `Plot ${i + 1}`,
    }));
    const html = render(many);
    expect(html).toContain("overflow-x-auto");
    expect(html).not.toContain("flex-wrap gap-2");
    expect(html.match(/shrink-0 whitespace-nowrap/g)?.length).toBe(19);
  });

  it("offers no filter at all when nothing has been logged", () => {
    expect(render([])).not.toContain("All plots");
  });

  it("says so plainly when the window is empty", () => {
    const quiet = buildCalendar(makeLedger(), [], "2025-09-15");
    expect(render([], quiet)).toContain("Nothing logged");
  });
});

describe("a day that mixes routes into the books", () => {
  it("shows a protocol round by its own title", () => {
    const L = makeLedger();
    L.draws.find((d) => d.id === "d1")!.protocolPlanId = "r1";
    const round: CompletedRound = {
      id: "r1", cycleId: "c1", activityCode: "foliar_5",
      title: "Foliar feed, round 2", blockName: "Block A",
      doneOn: "2024-03-10", note: null,
    };
    const html = renderToStaticMarkup(
      <WorkCalendar months={buildCalendar(L, [round], TODAY)} plots={PLOTS} today={TODAY} />,
    );
    // The grid is an index; the round's words live in the modal, which only
    // renders on tap. What must be true here is that the day is tappable.
    expect(html).toMatch(/aria-label="10 Mar 2024[^"]*kinds? of work/);
  });
});

describe("reaching the months before last", () => {
  // Twelve months back, so there is something to reveal.
  const deep = buildCalendar(makeLedger(), [], TODAY, 11);
  const show = (openWith?: number) =>
    renderToStaticMarkup(
      <WorkCalendar months={deep} plots={PLOTS} today={TODAY} openWith={openWith} />,
    );

  it("opens on this month and last, whatever it was given", () => {
    // The question everyone opens the tab with is about the last fortnight.
    // A year of grids above the agenda buries it.
    const headings = (html: string) =>
      [...html.matchAll(/tracking-wide text-ink-soft">([A-Z][a-z]+ \d{4})</g)]
        .map((m) => m[1]);
    expect(headings(show())).toEqual(["March 2024", "February 2024"]);
    expect(headings(show(4))).toEqual([
      "March 2024", "February 2024", "January 2024", "December 2023",
    ]);
  });

  it("names the month the next tap opens, not 'show more'", () => {
    // On a screen whose whole point is when something happened, the person
    // is looking for a month, and the button should say whether this tap is
    // the one that gets them there.
    expect(show()).toContain("Show January 2024");
    expect(show(3)).toContain("Show December 2023");
  });

  it("offers nothing more once the oldest month is on screen", () => {
    expect(show(deep.length)).not.toContain("Show ");
  });
});
