import { describe, expect, it, vi } from "vitest";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
}));
import { renderToStaticMarkup } from "react-dom/server";
import { Ask } from "./ask";

const render = () => renderToStaticMarkup(<Ask />);

describe("asking the farm a question", () => {
  it("opens with questions people actually ask, not a blank box", () => {
    // A bare text field on a phone is a wall. These are the four things the
    // owners said they wanted to know, in their own words.
    const html = render();
    expect(html).toContain("When did we last fertilise");
    expect(html).toContain("How much has plot 17 cost");
    expect(html).toContain("How old are the plots");
  });

  it("gives every starter a thumb-sized target", () => {
    expect(render().match(/min-h-12/g)?.length).toBeGreaterThanOrEqual(4);
  });

  it("will not send an empty question", () => {
    expect(render()).toContain('disabled=""');
  });

  it("says plainly that nothing is estimated and nothing is kept", () => {
    // It answers from the books and writes nothing back. Both halves matter:
    // one says how far to trust it, the other that asking is free.
    const html = render();
    expect(html).toContain("nothing is estimated");
    expect(html).toContain("nothing you ask here is recorded");
  });

  it("labels the two sides of the conversation", () => {
    // "The records say", not "Claude says": what is on screen is the farm's
    // own ledger read back, and the wording should not suggest otherwise.
    expect(render()).toContain("What do you want to know?");
  });
});
