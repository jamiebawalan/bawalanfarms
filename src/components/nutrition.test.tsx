/** @vitest-environment jsdom */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Nutrition } from "@/components/nutrition";
import type { PlotNutrition } from "@/lib/domain/nutrition";

const full: PlotNutrition = {
  hectares: 0.6,
  lastFed: "2026-12-21",
  totals: [
    { code: "n", label: "Nitrogen (N)", symbol: "N", kg: 45.08, kgPerHa: 75.133, asElement: null },
    {
      code: "k2o", label: "Potassium (K2O)", symbol: "K2O", kg: 30, kgPerHa: 50,
      asElement: { symbol: "K", kg: 24.903 },
    },
    { code: "b", label: "Boron (B)", symbol: "B", kg: 0.41, kgPerHa: 0.683, asElement: null },
  ],
  applications: [
    {
      drawIds: ["d1", "d2"], date: "2026-12-21", inputType: "urea",
      label: "Urea (46-0-0)", quantity: 60.83, unit: "kg", kg: 60.83,
      nutrients: [{ code: "n", symbol: "N", kg: 27.982 }], missing: null,
    },
    {
      drawIds: ["d3"], date: "2026-11-22", inputType: "ethrel",
      label: "Ethrel (ethephon)", quantity: 1.5, unit: "litre", kg: null,
      nutrients: [], missing: "regulator",
    },
    {
      drawIds: ["d4"], date: "2026-11-14", inputType: "zinc_sulfate",
      label: "Zinc sulfate", quantity: 2, unit: "kg", kg: 2,
      nutrients: [], missing: "unanalysed",
    },
  ],
  unanalysed: [{ label: "Zinc sulfate", quantity: 2, unit: "kg" }],
};

const empty: PlotNutrition = {
  hectares: 0.6, lastFed: null, totals: [], applications: [], unanalysed: [],
};

describe("nutrition on a plot page", () => {
  it("says when the plot was last fed, without being opened", () => {
    const html = renderToStaticMarkup(<Nutrition nutrition={full} />);
    expect(html).toContain("Nutrition applied");
    expect(html).toContain("3 uses");
    expect(html).toContain("last fed");
  });

  it("is collapsed, so it costs no scrolling on a page already long", () => {
    const html = renderToStaticMarkup(<Nutrition nutrition={full} />);
    expect(html).toContain("<details");
    expect(html).not.toContain("<details open");
  });

  it("gives each nutrient a total and a per-hectare figure", () => {
    const html = renderToStaticMarkup(<Nutrition nutrition={full} />);
    expect(html).toContain("45.1 kg");
    expect(html).toContain("75.1 kg/ha");
  });

  it("names the element a laboratory reports, beside the oxide", () => {
    const html = renderToStaticMarkup(<Nutrition nutrition={full} />);
    expect(html).toContain("24.9 kg K");
    expect(html).toContain("the way the sack is labelled");
  });

  it("says ethephon fed nothing rather than leaving the round out", () => {
    const html = renderToStaticMarkup(<Nutrition nutrition={full} />);
    expect(html).toContain("Ethrel (ethephon)");
    expect(html).toContain("Growth regulator");
  });

  it("warns about a product with no analysis instead of counting it as nil", () => {
    const html = renderToStaticMarkup(<Nutrition nutrition={full} />);
    expect(html).toContain("2 kg of Zinc sulfate");
    expect(html).toContain("no analysis on file");
  });

  it("says plainly when nothing has been applied", () => {
    const html = renderToStaticMarkup(<Nutrition nutrition={empty} />);
    expect(html).toContain("Nothing applied yet");
    expect(html).toContain("No fertiliser, foliar spray or forcing has been drawn");
  });

  it("says there is no per-hectare figure for an unsurveyed plot", () => {
    const html = renderToStaticMarkup(
      <Nutrition nutrition={{ ...full, hectares: null }} />,
    );
    expect(html).toContain("never been surveyed");
  });

  it("folds away everything past the sixth use", () => {
    const many = {
      ...full,
      applications: Array.from({ length: 9 }, (_, i) => ({
        ...full.applications[0]!,
        drawIds: [`d${i}`],
        date: `2026-12-${String(i + 1).padStart(2, "0")}`,
      })),
    };
    const html = renderToStaticMarkup(<Nutrition nutrition={many} />);
    expect(html).toContain("Show the other 3 uses");
  });
});
