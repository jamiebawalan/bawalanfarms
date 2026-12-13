import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { ExpensePayload, humanise, isEntryFault } from "@/lib/expense-payload";
import { areaOn } from "@/lib/domain/plots";
import { splitByArea } from "@/lib/domain/split";
import type { PlotArea } from "@/lib/domain/types";

/**
 * Answering one unassigned cost.
 *
 * Two answers, and they are not symmetrical. Naming the plots rewrites the
 * entry, so it goes through `update_expense` — the same path the correction
 * form uses, which keeps the version before the change in `expense_revisions`.
 * A cost being moved onto a plot for the first time is exactly the kind of
 * change somebody will want to read back in March.
 *
 * Saying it belongs to no plot changes nothing about the money. It records
 * that the question was asked and answered, and nothing else: the row keeps
 * its whole-farm attribution and its reason, and simply stops coming back.
 *
 * The client sends an id and some plots. It never sends the entry, because the
 * entry is already in the database and a queue that re-posted a whole expense
 * from a list it rendered minutes ago is a queue that can overwrite a
 * correction somebody made in between.
 */
const Answer = z.union([
  z.object({
    expense_id: z.string().uuid(),
    plot_ids: z.array(z.string().uuid()).min(1).max(30),
    /** Client-generated, so a retry over bad signal is applied once. */
    revision_id: z.string().uuid().optional(),
  }),
  z.object({
    expense_id: z.string().uuid(),
    confirm_farm_wide: z.literal(true),
  }),
]);

export async function POST(request: Request) {
  const parsed = Answer.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Nothing to answer." }, { status: 400 });
  }
  const answer = parsed.data;

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (user === null) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const { data: row, error: readFailed } = await supabase
    .from("expenses")
    .select("*")
    .eq("id", answer.expense_id)
    .is("voided_at", null)
    .maybeSingle();
  if (readFailed !== null) {
    return NextResponse.json({ error: readFailed.message }, { status: 400 });
  }
  if (row === null) {
    return NextResponse.json({ error: "That cost is not there any more." }, { status: 404 });
  }
  const e = row as Record<string, any>;

  /*
   * Equipment is the farm's, not a plot's, and `update_expense` refuses to
   * turn one into the other anyway. Caught here so the answer says why.
   */
  if (e.attribution === "capital") {
    return NextResponse.json(
      { error: "That is equipment the farm keeps, so it is not a plot's cost." },
      { status: 400 },
    );
  }

  if ("confirm_farm_wide" in answer) {
    /*
     * Only the record of the decision is written. Not the attribution: an
     * orphan direct cost that really is overhead has to be *corrected* on the
     * form, where the reason gets picked and the change is kept in the
     * revision history, rather than quietly reattributed by a queue.
     */
    if (e.attribution !== "farm_wide") {
      return NextResponse.json(
        {
          error:
            "This one says it belongs to a plot. Open it and correct it to whole-farm, "
            + "so the reason is recorded with the change.",
        },
        { status: 400 },
      );
    }

    const { error } = await supabase
      .from("expenses")
      .update({
        plot_confirmed_at: new Date().toISOString(),
        plot_confirmed_by: user.email ?? null,
      })
      .eq("id", e.id);
    if (error !== null) {
      return NextResponse.json({ error: humanise(error.message) }, { status: 400 });
    }
    return NextResponse.json({ ok: true, confirmed: true });
  }

  // --- naming the plots ---

  const [{ data: plots }, { data: areas }] = await Promise.all([
    supabase.from("plots").select("id, code, label, active"),
    supabase.from("plot_areas").select("plot_id, effective_from, area_sqm"),
  ]);

  const byId = new Map<string, { code: string; label: string }>(
    (plots ?? []).map((p: Record<string, any>) => [String(p.id), { code: String(p.code), label: String(p.label) }]),
  );
  const unknown = answer.plot_ids.filter((id) => !byId.has(id));
  if (unknown.length > 0) {
    return NextResponse.json({ error: "That is not a plot on this farm." }, { status: 400 });
  }
  // Two taps on the same chip must not become a two-way split with itself.
  const plotIds = [...new Set(answer.plot_ids)];

  const effective: PlotArea[] = (areas ?? []).map((a: Record<string, any>) => ({
    plotId: String(a.plot_id),
    effectiveFrom: String(a.effective_from),
    areaSqm: Number(a.area_sqm),
  }));

  const amountCentavos = Number(e.amount_centavos);
  let allocations: { plot_id: string; amount_centavos: number }[];
  /** Plots the split had to leave out. Reported, never swallowed. */
  let excluded: string[] = [];

  if (plotIds.length === 1) {
    allocations = [{ plot_id: plotIds[0]!, amount_centavos: amountCentavos }];
  } else {
    /*
     * By area, which is the convention the family already used in the book.
     * A plot with no surveyed area cannot take an area share — treating
     * unknown as zero would hand its share to its neighbours — so the split
     * says which plots it had to leave out rather than swallowing it.
     */
    const split = splitByArea(
      amountCentavos,
      plotIds.map((id) => ({
        plotId: id,
        label: byId.get(id)!.label,
        areaSqm: areaOn(effective, id, String(e.date)),
      })),
    );
    if (split.lines.length < 2) {
      return NextResponse.json(
        {
          error:
            split.excluded.length > 0
              ? `${split.excluded.map((x) => x.label).join(", ")} has no surveyed area on `
                + `${e.date}, so the cost cannot be split by area. Give it to one plot, or `
                + "survey the plot first."
              : "A split needs at least two plots with a surveyed area.",
        },
        { status: 400 },
      );
    }
    allocations = split.lines.map((l) => ({
      plot_id: l.plotId,
      amount_centavos: l.amountCentavos,
    }));
    // Not an error — the rest of the split is right and worth saving — but it
    // is never silent either. The client shows it.
    excluded = split.excluded.map((x) => x.label);
  }

  /*
   * The whole entry, restated with its plots. `update_expense` replaces rather
   * than patches, so everything the row already said has to be said again —
   * which is why it is read from the database above and not taken from the
   * client.
   */
  const payload = {
    id: String(e.id),
    date: String(e.date),
    category: e.category,
    activity: String(e.activity),
    ...(e.activity_other_note ? { activity_other_note: String(e.activity_other_note) } : {}),
    attribution: allocations.length === 1 ? ("direct" as const) : ("split" as const),
    ...(e.labour_mode ? { labour_mode: e.labour_mode } : {}),
    unit_price_centavos: e.unit_price_centavos === null ? null : Number(e.unit_price_centavos),
    quantity: e.quantity === null ? null : Number(e.quantity),
    amount_centavos: amountCentavos,
    ...(e.paid_to ? { paid_to: String(e.paid_to) } : {}),
    ...(e.note ? { note: String(e.note) } : {}),
    ...(e.photo_path ? { photo_path: String(e.photo_path) } : {}),
    allocations,
    ...(answer.revision_id ? { revision_id: answer.revision_id } : {}),
    revision_note:
      plotIds.length === 1
        ? `Given a plot from the unassigned costs queue: ${byId.get(plotIds[0]!)!.code}.`
        : `Split across ${allocations.length} plots by area from the unassigned costs queue.`,
  };

  const checked = ExpensePayload.safeParse(payload);
  if (!checked.success) {
    return NextResponse.json(
      { error: checked.error.issues.map((i) => i.message).join(" ") },
      { status: 400 },
    );
  }

  const { error } = await supabase.rpc("update_expense", { payload: checked.data });
  if (error) {
    return NextResponse.json(
      { error: humanise(error.message) },
      { status: isEntryFault(error) ? 400 : 500 },
    );
  }

  return NextResponse.json({
    ok: true,
    plots: plotIds.map((id) => byId.get(id)!.code),
    ...(excluded.length > 0 ? { excluded } : {}),
  });
}
