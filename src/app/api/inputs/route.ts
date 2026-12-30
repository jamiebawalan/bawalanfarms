import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

/**
 * Buying stock and drawing stock are different events, and only one of them is
 * a cost. Keeping them on one route makes that pairing obvious in the code the
 * way it is on the screen.
 */

const Purchase = z.object({
  kind: z.literal("purchase"),
  id: z.string().uuid(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  input_type: z.string().min(1),
  quantity: z.number().positive(),
  unit: z.string().min(1),
  unit_cost_centavos: z.number().int().nonnegative(),
  supplier: z.string().optional(),
  note: z.string().optional(),
});

const Draw = z.object({
  kind: z.literal("draw"),
  id: z.string().uuid(),
  purchase_id: z.string().uuid(),
  cycle_id: z.string().uuid(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  quantity: z.number().positive(),
  dose_note: z.string().optional(),
});

/**
 * Selling surplus off the shed. It leaves the lot like a draw, but it names no
 * cycle, because no plot received it. The money it brought in is deliberately
 * not recorded: this app sells pineapples, and a fertiliser sale posted as
 * revenue would land in some plot's harvest P&L.
 */
/*
 * Several lines, because a sale is named by the thing sold and not by the
 * trip to town it came off. Where 30 kg of urea spans two purchases it is two
 * rows here and one act at the shed, and the rows go in together: a sale
 * half-recorded would leave the shed reading a figure nobody can explain.
 */
const Liquidation = z.object({
  kind: z.literal("liquidation"),
  id: z.string().uuid(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  note: z.string().optional(),
  lines: z
    .array(z.object({
      id: z.string().uuid(),
      purchase_id: z.string().uuid(),
      quantity: z.number().positive(),
    }))
    .min(1)
    .max(40),
});

/**
 * A lot that was never bought: the same purchase written down twice.
 *
 * Voided rather than deleted, as a wrongly logged cost is (0022). Deleting is
 * owner-only by policy, and a row vanishing between two readings of the
 * ledger is worse than a row that says what happened to it. A lot that stock
 * was drawn from cannot be voided at all — the database refuses it — because
 * the draws are real work and the plots they cost are still standing.
 */
const Void = z.object({
  kind: z.literal("void"),
  id: z.string().uuid(),
  reason: z.string().min(3).max(200),
});

export async function POST(request: Request) {
  const parsed = z
    .discriminatedUnion("kind", [Purchase, Draw, Liquidation, Void])
    .safeParse(await request.json().catch(() => null));

  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues.map((i) => i.message).join(" ") },
      { status: 400 },
    );
  }

  const supabase = await createClient();

  if (parsed.data.kind === "void") {
    const { data: auth } = await supabase.auth.getUser();
    const { data, error } = await supabase
      .from("input_purchases")
      .update({
        voided_at: new Date().toISOString(),
        voided_by: auth.user?.email ?? null,
        void_reason: parsed.data.reason,
      })
      .eq("id", parsed.data.id)
      .is("voided_at", null)
      .select("id");
    if (error !== null) {
      return NextResponse.json(
        {
          error: /cannot be voided/.test(error.message)
            ? "Stock has already been used out of this lot, so it cannot be taken off."
            : error.message,
        },
        { status: 400 },
      );
    }
    // Nothing updated means it was already void — a replayed queued write.
    return NextResponse.json({ id: parsed.data.id, voided: (data ?? []).length });
  }

  if (parsed.data.kind === "purchase") {
    const { kind, unit_cost_centavos, quantity, ...rest } = parsed.data;
    const { error } = await supabase.from("input_purchases").insert({
      ...rest,
      quantity,
      unit_cost_centavos,
      total_centavos: Math.round(unit_cost_centavos * quantity),
    });
    if (error && !isDuplicate(error.message)) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return NextResponse.json({ id: parsed.data.id });
  }

  const row: {
    id: string;
    purchase_id: string;
    cycle_id: string | null;
    reason: "applied" | "sold";
    date: string;
    quantity: number;
    dose_note?: string | undefined;
  }[] =
    parsed.data.kind === "liquidation"
      ? ((sale) =>
          sale.lines.map((line) => ({
            id: line.id,
            purchase_id: line.purchase_id,
            cycle_id: null,
            reason: "sold" as const,
            date: sale.date,
            quantity: line.quantity,
            dose_note: sale.note,
          })))(parsed.data)
      : [(({ kind, ...draw }) => ({ ...draw, reason: "applied" as const }))(parsed.data)];

  const { error } = await supabase.from("input_draws").insert(row);
  if (error && !isDuplicate(error.message)) {
    if (/over$/.test(error.message) || /holds/.test(error.message)) {
      return NextResponse.json(
        { error: "That is more than the lot has left." },
        { status: 400 },
      );
    }
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  return NextResponse.json({ id: parsed.data.id });
}

/** A replayed queued write hits the primary key. That is success, not failure. */
function isDuplicate(message: string): boolean {
  return /duplicate key value/.test(message);
}
