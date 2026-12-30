/** @vitest-environment jsdom */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { LabResults } from "@/components/lab-results";
import type { PlotLabReport } from "@/lib/domain/lab";

const soil: PlotLabReport = {
  reportNo: "2026-S-SC-0827", kind: "soil", laboratory: "BSWM",
  sampledOn: "2026-11-09", issuedOn: "2026-12-18", labCode: "S338-002-4A-091126-07201-1",
  values: [
    {
      determination: "soil_ph", label: "pH (H2O, 1:1)", unit: "", value: 7.28,
      method: null, band: null, expected: null, source: null, bar: null,
    },
    {
      determination: "soil_avail_p", label: "Available phosphorus", unit: "mg/kg",
      value: 10.22, method: null, band: null, expected: null, source: null, bar: null,
    },
  ],
};

const tissue: PlotLabReport = {
  reportNo: "2026-W-PTC-0829", kind: "tissue", laboratory: "BSWM",
  sampledOn: "2026-11-09", issuedOn: "2026-12-22", labCode: null,
  values: [
    {
      determination: "tissue_n", label: "Total nitrogen", unit: "%", value: 1.45,
      method: null, band: null, expected: null, source: null, bar: null,
    },
    {
      determination: "tissue_fe", label: "Iron", unit: "mg/kg", value: 450.88,
      method: null, band: "high", expected: "100.00 to 200.00 mg/kg",
      source: "published D-leaf guidelines",
      bar: { valuePct: 90.9, bandStartPct: 20.2, bandEndPct: 40.4 },
    },
  ],
};

describe("lab results on a plot page", () => {
  it("says when the plot was last sampled, without being opened", () => {
    const html = renderToStaticMarkup(<LabResults reports={[soil, tissue]} />);
    expect(html).toContain("Last sampled");
    expect(html).toContain("2 reports");
  });

  it("says plainly when there is nothing, rather than showing an empty table", () => {
    const html = renderToStaticMarkup(<LabResults reports={[]} />);
    expect(html).toContain("Nothing on file");
    expect(html).toContain("No soil or tissue test has been recorded");
  });

  it("keeps each certificate separate, with the number to quote back", () => {
    const html = renderToStaticMarkup(<LabResults reports={[soil, tissue]} />);
    expect(html).toContain("2026-S-SC-0827");
    expect(html).toContain("2026-W-PTC-0829");
    expect(html).toContain("Soil");
    expect(html).toContain("Leaf tissue");
  });

  it("prints every value with its unit, and pH without one", () => {
    const html = renderToStaticMarkup(<LabResults reports={[soil]} />);
    expect(html).toContain("10.22 mg/kg");
    expect(html).toContain(">7.28<");
  });

  it("warns that the potassium units do not line up with the protocol", () => {
    const html = renderToStaticMarkup(<LabResults reports={[soil]} />);
    expect(html).toContain("cannot be compared directly");
  });

  it("leaves the warning off a plot with only tissue results", () => {
    const html = renderToStaticMarkup(<LabResults reports={[tissue]} />);
    expect(html).not.toContain("cannot be compared directly");
  });

  it("names the band in words, never in colour alone", () => {
    const html = renderToStaticMarkup(<LabResults reports={[tissue]} />);
    expect(html).toContain("High");
  });

  it("puts the target beside the result that has one", () => {
    const html = renderToStaticMarkup(<LabResults reports={[tissue]} />);
    expect(html).toContain("Target 100.00 to 200.00 mg/kg");
  });

  it("says a determination has no target rather than leaving it blank", () => {
    // A blank reads as a pass, and most determinations have no target yet.
    const html = renderToStaticMarkup(<LabResults reports={[soil]} />);
    expect(html).toContain("No target on file");
  });

  it("shows no chip at all where there is no target", () => {
    const html = renderToStaticMarkup(<LabResults reports={[soil]} />);
    for (const label of ["Very low", "Suboptimal", "Optimal", "High"]) {
      expect(html).not.toContain(label);
    }
  });

  it("drops the sample code rather than printing an empty one", () => {
    const html = renderToStaticMarkup(<LabResults reports={[tissue]} />);
    expect(html).not.toContain("Sample ");
  });
});
