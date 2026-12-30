import { createClient } from "@/lib/supabase/server";
import { readAll } from "./pages";
import { DEFAULT_SETTINGS, type FarmSettings, type Ledger } from "@/lib/domain/types";

/**
 * Loads the whole ledger.
 *
 * That sounds reckless and is not: this farm books about 700 expense rows and
 * twenty-odd sales a year. The entire history is a few hundred kilobytes, and
 * reading it once per report page keeps every figure computed by the same
 * tested functions instead of by a drift-prone second implementation in SQL.
 *
 * If the farm ever grows enough for this to hurt, the fix is a date-windowed
 * version of this one function, not a rewrite of the reports.
 *
 * What "the whole ledger" needs, though, is paging. Supabase answers at most
 * 1,000 rows and says nothing about the rest, so every table that grows with
 * the farm's work is read page by page, in a fixed order, by readAll. Without
 * it the farm would one day report spending less than it had, with nothing on
 * any screen to say so. The small fixed lists — plots, activities, products —
 * are read in one go, because they are vocabulary and cannot run away.
 */
export async function loadLedger(): Promise<Ledger> {
  const supabase = await createClient();

  const [
    plots, plotAreas, cycles, expenses, allocations, purchases, draws, inputTypes,
    harvests, harvestLines, sales, saleLines, plantCounts, capitalAssets,
    buyers, products, activities, crops, subPlots, leaves, leafPlants,
    labReports, labDeterminations, labResults, labRanges, nutrients, inputNutrients,
    boundaries, tasks,
    settings,
  ] = await Promise.all([
    supabase.from("plots").select("*").order("sort_order"),
    readAll((from, to) => supabase.from("plot_areas").select("*").order("id").range(from, to)),
    readAll((from, to) => supabase.from("crop_cycles").select("*").order("id").range(from, to)),
    // A deleted cost is marked void rather than removed (0022), and to every
    // report in this app it is simply not there.
    readAll((from, to) =>
      supabase.from("expenses").select("*").is("voided_at", null).order("id").range(from, to)),
    readAll((from, to) =>
      supabase.from("expense_allocations").select("*").order("id").range(from, to)),
    /*
     * Voided lots are dropped below, in JavaScript, rather than by asking the
     * database for `voided_at is null`.
     *
     * A deploy reaches the farm before anybody runs the migration behind it,
     * and a filter on a column that is not there yet is not a thin feature —
     * it is an error on the one query every screen waits for. Reading the
     * column off the row instead means the worst an unmigrated database can
     * do is show the lots it already shows.
     */
    readAll((from, to) => supabase.from("input_purchases").select("*").order("id").range(from, to)),
    readAll((from, to) => supabase.from("input_draws").select("*").order("id").range(from, to)),
    supabase.from("input_types").select("*").order("label"),
    readAll((from, to) => supabase.from("harvests").select("*").order("id").range(from, to)),
    readAll((from, to) => supabase.from("harvest_lines").select("*").order("id").range(from, to)),
    readAll((from, to) => supabase.from("sales").select("*").order("id").range(from, to)),
    readAll((from, to) => supabase.from("sale_lines").select("*").order("id").range(from, to)),
    readAll((from, to) =>
      supabase.from("plant_count_observations").select("*").order("id").range(from, to)),
    readAll((from, to) => supabase.from("capital_assets").select("*").order("id").range(from, to)),
    supabase.from("buyers").select("*").order("name"),
    supabase.from("products").select("*").order("sort_order"),
    supabase.from("activities").select("*").order("sort_order"),
    supabase.from("crops").select("*").order("label"),
    readAll((from, to) =>
      supabase.from("sub_plots").select("*").order("planted_on").order("id").range(from, to)),
    // Readings taken by the old method are set aside, not deleted (0025). A
    // wrong number on a screen is worse than no number.
    readAll((from, to) =>
      supabase.from("leaf_measurements").select("*").is("superseded_at", null)
        .order("id").range(from, to)),
    readAll((from, to) =>
      supabase.from("leaf_plant_readings").select("*")
        .order("measurement_id").order("plant_no").range(from, to)),
    readAll((from, to) => supabase.from("lab_reports").select("*").order("id").range(from, to)),
    supabase.from("lab_determinations").select("*").order("sort_order"),
    readAll((from, to) =>
      supabase.from("lab_results").select("*")
        .order("report_id").order("plot_id").order("determination").range(from, to)),
    // Not paged: a catalogue of targets, four bands per determination, like
    // lab_determinations beside it. Ordered all the same, so which band a
    // reader finds first never depends on the planner.
    supabase.from("lab_ranges").select("*").order("determination").order("band"),
    supabase.from("nutrients").select("*").order("sort_order"),
    supabase.from("input_nutrients").select("*"),
    readAll((from, to) => supabase.from("plot_boundaries").select("*").order("id").range(from, to)),
    readAll((from, to) => supabase.from("tasks").select("*").order("id").range(from, to)),
    supabase.from("farm_settings").select("*"),
  ]);

  const rows = <T,>(r: { data: T[] | null; error: unknown }, what: string): T[] => {
    if (r.error) throw new Error(`could not load ${what}: ${JSON.stringify(r.error)}`);
    return r.data ?? [];
  };

  /**
   * The same, for a table a newer feature added.
   *
   * A deploy can reach the farm before somebody has run the migration behind
   * it, and when that happens the missing table should cost the feature that
   * needs it — not the expense form, which is the one screen that must work
   * every day. The reports that read these already treat an empty list as
   * "nothing recorded yet", so they degrade to exactly that.
   *
   * Only a missing table is forgiven. Anything else is a real fault and still
   * throws, because a permissions error that silently returned no rows would be
   * a farm quietly reporting that it had spent nothing.
   */
  const optional = <T,>(r: { data: T[] | null; error: unknown }, what: string): T[] => {
    const error = r.error as { code?: string; message?: string } | null;
    if (error) {
      const missing =
        error.code === "42P01" || /does not exist|schema cache/i.test(error.message ?? "");
      if (!missing) {
        throw new Error(`could not load ${what}: ${JSON.stringify(error)}`);
      }
      console.warn(`${what}: table not there yet — run the migration for it.`);
      return [];
    }
    return r.data ?? [];
  };

  const liveExpenses = rows<any>(expenses, "expenses").map((e) => ({
    id: e.id, date: e.date, category: e.category, activity: e.activity,
    activityOtherNote: e.activity_other_note, attribution: e.attribution,
    farmWideReason: e.farm_wide_reason, capitalAssetId: e.capital_asset_id,
    labourMode: e.labour_mode,
    unitPriceCentavos: e.unit_price_centavos === null ? null : Number(e.unit_price_centavos),
    quantity: e.quantity === null ? null : Number(e.quantity),
    amountCentavos: Number(e.amount_centavos),
    paidTo: e.paid_to, note: e.note,
    revisedAt: e.revised_at ?? null,
    importKey: e.import_key ?? null,
    // Undefined until 0040 has run, which reads as "nobody has looked at it".
    plotConfirmedAt: e.plot_confirmed_at ?? null,
  }));
  const live = new Set(liveExpenses.map((e) => e.id));

  /**
   * Stock is stored by code — "fert_0_0_60". Every screen that showed a lot,
   * a draw or a cost driver was printing that code at the farm manager, who
   * is looking at a sack that says muriate of potash. Resolving it once here
   * means no screen has to remember to.
   */
  const inputTypeLabel = new Map<string, string>(
    rows<any>(inputTypes, "input types").map((t) => [String(t.code), String(t.label)]),
  );

  return {
    inputTypes: rows<any>(inputTypes, "input types").map((t) => ({
      code: String(t.code),
      label: String(t.label),
      unit: String(t.unit),
      kgPerUnit: t.kg_per_unit === null || t.kg_per_unit === undefined
        ? null
        : Number(t.kg_per_unit),
      category: (t.category === "protection" || t.category === "forcing"
        ? t.category
        : "care") as "care" | "protection" | "forcing",
      active: Boolean(t.active),
    })),
    plots: rows<any>(plots, "plots").map((p) => ({
      id: p.id, code: p.code, label: p.label,
      sharesOverhead: p.shares_overhead, active: p.active, notes: p.notes,
    })),
    plotAreas: rows<any>(plotAreas, "plot areas").map((a) => ({
      plotId: a.plot_id, effectiveFrom: a.effective_from, areaSqm: Number(a.area_sqm),
    })),
    cycles: rows<any>(cycles, "cycles").map((c) => ({
      id: c.id, plotId: c.plot_id, crop: c.crop, status: c.status,
      dateStarted: c.date_started, datePlanted: c.date_planted, dateClosed: c.date_closed,
      kasamaSharePct: c.kasama_share_pct === null ? null : Number(c.kasama_share_pct),
      targetForcingDate: c.target_forcing_date ?? null,
      targetHarvestDate: c.target_harvest_date ?? null,
      effectivePlantedOn: c.effective_planted_on ?? null,
      plantingMaterialSource: c.planting_material_source, notes: c.notes,
    })),
    expenses: liveExpenses,
    // The allocation rows of a voided cost stay in the database, so they are
    // dropped here too. Leaving them would hand a deleted cost's share back to
    // the plot P&L by the back door.
    allocations: rows<any>(allocations, "allocations")
      .filter((a) => live.has(a.expense_id))
      .map((a) => ({
        expenseId: a.expense_id, plotId: a.plot_id, cycleId: a.cycle_id,
        subPlotId: a.sub_plot_id ?? null,
        amountCentavos: Number(a.amount_centavos),
      })),
    // A lot entered twice is not stock (0043), the way a voided cost is not a
    // cost. The row stays in the database; it leaves every figure.
    purchases: rows<any>(purchases, "input purchases")
      .filter((p) => p.voided_at == null)
      .map((p) => ({
        id: p.id, date: p.date, inputType: p.input_type,
        inputTypeLabel: inputTypeLabel.get(p.input_type) ?? p.input_type,
        quantity: Number(p.quantity),
        unit: p.unit, unitCostCentavos: Number(p.unit_cost_centavos),
        totalCentavos: Number(p.total_centavos), supplier: p.supplier,
      })),
    // A draw that was taken back never left the shed (0045): it holds no
    // stock and charges no plot, so it leaves every figure the way a voided
    // cost does.
    draws: rows<any>(draws, "input draws")
      .filter((d) => d.voided_at == null)
      .map((d) => ({
        id: d.id, purchaseId: d.purchase_id, cycleId: d.cycle_id, date: d.date,
        reason: d.reason === "sold" ? ("sold" as const) : ("applied" as const),
        protocolPlanId: d.protocol_plan_id ?? null,
        quantity: Number(d.quantity), doseNote: d.dose_note,
      })),
    harvests: rows<any>(harvests, "harvests").map((h) => ({
      id: h.id, cycleId: h.cycle_id, date: h.date, note: h.note,
    })),
    harvestLines: rows<any>(harvestLines, "harvest lines").map((l) => ({
      harvestId: l.harvest_id, product: l.product, quantity: Number(l.quantity),
    })),
    sales: rows<any>(sales, "sales").map((s) => ({
      id: s.id, cycleId: s.cycle_id, buyerId: s.buyer_id, date: s.date, note: s.note,
    })),
    saleLines: rows<any>(saleLines, "sale lines").map((l) => ({
      saleId: l.sale_id, product: l.product, quantity: Number(l.quantity),
      unitPriceCentavos: Number(l.unit_price_centavos),
      totalCentavos: Number(l.total_centavos), isBulk: l.is_bulk,
    })),
    plantCounts: rows<any>(plantCounts, "plant counts").map((p) => ({
      cycleId: p.cycle_id, date: p.date, count: p.count, note: p.note,
    })),
    capitalAssets: rows<any>(capitalAssets, "capital assets").map((a) => ({
      id: a.id, name: a.name, purchaseDate: a.purchase_date,
      costCentavos: Number(a.cost_centavos), usefulLifeMonths: a.useful_life_months,
      disposedOn: a.disposed_on, note: a.note,
    })),
    buyers: rows<any>(buyers, "buyers").map((b) => ({ id: b.id, name: b.name })),
    products: rows<any>(products, "products").map((p) => ({
      code: p.code, label: p.label, sortOrder: p.sort_order, isGrade: p.is_grade,
    })),
    activities: rows<any>(activities, "activities").map((a) => ({
      code: a.code, label: a.label, activityGroup: a.activity_group,
      defaultCategory: a.default_category,
      // Null until the migration that adds the column has run, which is the
      // right answer meanwhile: the form simply keeps asking.
      impliesFarmWideReason: a.implies_farm_wide_reason ?? null,
      // Defaults to true for a database the retirement migration has not
      // reached, which is the right answer there: nothing is retired yet.
      active: a.active ?? true,
    })),
    crops: rows<any>(crops, "crops").map((c) => ({ code: c.code, label: c.label })),
    subPlots: optional<any>(subPlots, "sub-plots").map((s) => ({
      id: s.id, cycleId: s.cycle_id, name: s.name, plantedOn: s.planted_on,
      landPct: Number(s.land_pct),
      plantCount: s.plant_count === null ? null : Number(s.plant_count),
      targetForcingDate: s.target_forcing_date ?? null,
      forcedOn: s.forced_on ?? null,
      effectivePlantedOn: s.effective_planted_on ?? null,
      note: s.note ?? null,
    })),
    leafMeasurements: optional<any>(leaves, "leaf measurements").map((l) => ({
      id: l.id, cycleId: l.cycle_id, date: l.date,
      avgLengthCm: Number(l.avg_length_cm),
      sampleSize: l.sample_size === null ? null : Number(l.sample_size),
      avgWeightGrams:
        l.avg_weight_grams === null || l.avg_weight_grams === undefined
          ? null
          : Number(l.avg_weight_grams),
      biomassBasis: l.biomass_basis ?? null,
    })),
    leafPlants: optional<any>(leafPlants, "leaf plant readings").map((r) => ({
      measurementId: r.measurement_id,
      plantNo: Number(r.plant_no),
      lengthCm: Number(r.length_cm),
      weightGrams:
        r.weight_grams === null || r.weight_grams === undefined
          ? null
          : Number(r.weight_grams),
    })),
    labReports: optional<any>(labReports, "lab reports").map((r) => ({
      id: r.id, reportNo: r.report_no, kind: r.kind,
      laboratory: r.laboratory ?? "",
      sampledOn: r.sampled_on, issuedOn: r.issued_on ?? null,
      analysisNote: r.analysis_note ?? null, note: r.note ?? null,
    })),
    labDeterminations: optional<any>(labDeterminations, "lab determinations").map((d) => ({
      code: d.code, label: d.label, unit: d.unit ?? "", kind: d.kind,
      method: d.method ?? null, sortOrder: Number(d.sort_order),
      active: d.active ?? true,
    })),
    labResults: optional<any>(labResults, "lab results").map((r) => ({
      reportId: r.report_id, plotId: r.plot_id, determination: r.determination,
      labCode: r.lab_code ?? null, value: Number(r.value),
    })),
    nutrients: optional<any>(nutrients, "nutrients").map((n) => ({
      code: n.code, label: n.label, symbol: n.symbol,
      element: n.element ?? null,
      elementFactor:
        n.element_factor === null || n.element_factor === undefined
          ? null
          : Number(n.element_factor),
      sortOrder: Number(n.sort_order),
    })),
    inputNutrients: optional<any>(inputNutrients, "input nutrients").map((r) => ({
      inputType: r.input_type, nutrient: r.nutrient,
      percent: Number(r.percent), source: r.source ?? "",
    })),
    labRanges: optional<any>(labRanges, "lab ranges").map((r) => ({
      determination: r.determination, band: r.band, unit: r.unit ?? "",
      lowerValue: r.lower_value === null || r.lower_value === undefined
        ? null : Number(r.lower_value),
      upperValue: r.upper_value === null || r.upper_value === undefined
        ? null : Number(r.upper_value),
      source: r.source ?? "", note: r.note ?? null,
    })),
    boundaries: optional<any>(boundaries, "plot boundaries").map((b) => ({
      plotId: b.plot_id, part: b.part,
      ring: b.ring as [number, number][],
      areaSqm: Number(b.area_sqm),
    })),
    tasks: optional<any>(tasks, "tasks").map((t) => ({
      id: t.id, plotId: t.plot_id, cycleId: t.cycle_id, title: t.title,
      activity: t.activity, dueDate: t.due_date, isCritical: t.is_critical,
      doneAt: t.done_at,
    })),
    settings: readSettings(optional<any>(settings, "farm settings")),
  };
}

/**
 * Settings are rows so the owners can correct them without a deploy. A missing
 * one falls back to the documented default rather than to zero, which would
 * quietly turn a ratio into a divide-by-zero or a 0% utilisation figure.
 */
function readSettings(rows: { key: string; value: number | string }[]): FarmSettings {
  const get = (key: string, fallback: number) => {
    const row = rows.find((r) => r.key === key);
    const value = row === undefined ? NaN : Number(row.value);
    return Number.isFinite(value) && value > 0 ? value : fallback;
  };
  return {
    targetPlantsPerSqm: get(
      "target_plants_per_sqm", DEFAULT_SETTINGS.targetPlantsPerSqm),
    pineappleMonthsToHarvest: get(
      "pineapple_months_to_harvest", DEFAULT_SETTINGS.pineappleMonthsToHarvest),
    dleafForcingCm: get("dleaf_forcing_cm", DEFAULT_SETTINGS.dleafForcingCm),
    monthsForcingToHarvest: get(
      "months_forcing_to_harvest", DEFAULT_SETTINGS.monthsForcingToHarvest),
    dleafSampleSize: get("dleaf_sample_size", DEFAULT_SETTINGS.dleafSampleSize),
  };
}
