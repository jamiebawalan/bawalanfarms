import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

/**
 * Stock used on a plot, said in one breath.
 *
 * The Stock screen takes one lot at a time, which is right when you are
 * standing at the shed counting sacks. On a plot page it is the wrong shape:
 * a round of work uses four things at once, and four separate trips through
 * a form is four chances to stop halfway and leave a plot half-costed.
 *
 * So this takes the whole set. Every line carries an id made on the phone, so
 * a reply lost to a dropped signal replays without drawing the stock twice —
 * the duplicate key is the proof it already landed, not a failure.
 *
 * Partial success is deliberate. The lines go in as one insert: if the shed
 * cannot cover one of them, none of them land, and he is told which. A plot
 * costed for three of the four things he used would be worse than one costed
 * for none, because only the second is obviously wrong.
 */

const Line = z.object({
  id: z.string().uuid(),
  purchase_id: z.string().uuid(),
  quantity: z.number().positive(),
});

const Body = z.object({
  cycle_id: z.string().uuid(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /** What the stock was used for, where he said. Free text, his words. */
  note: z.string().max(200).optional(),
  lines: z.array(Line).min(1).max(40),
});

/**
 * Taking a draw back.
 *
 * The shed is written up in a field, on a phone, at the end of a long day, so
 * the odd line is wrong: a round written down twice, the wrong plot tapped,
 * an amount out by a decimal. Until this existed none of it could be undone —
 * the protocol card's undo reaches only the draws it made itself — and the
 * cure was an owner in the database console, which in practice meant the
 * wrong figure stayed and quietly costed a plot for ever.
 *
 * Voided, not deleted: the stock goes back and the plot stops being charged,
 * and the row stays to say so.
 */
/*
 * One use, however many purchases it came off.
 *
 * 60 kg of urea that spans two lots is two rows here and one act on the plot.
 * Taking back one of them would leave the plot charged for the other half and
 * the shed holding stock that never came back — so the whole use goes
 * together, which is also the only shape anybody standing on the plot would
 * recognise.
 */
const Void = z
  .object({
    id: z.string().uuid().optional(),
    ids: z.array(z.string().uuid()).min(1).max(40).optional(),
    reason: z.string().min(3).max(200),
  })
  .refine((v) => v.id !== undefined || v.ids !== undefined, {
    message: "Say which draw.",
  });

export async function PATCH(request: Request) {
  const parsed = Void.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Say which draw, and why." }, { status: 400 });
  }

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (auth.user === null) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }

  const { data, error } = await supabase
    .from("input_draws")
    .update({
      voided_at: new Date().toISOString(),
      voided_by: auth.user.email,
      void_reason: parsed.data.reason,
    })
    .in("id", parsed.data.ids ?? [parsed.data.id as string])
    .is("voided_at", null)
    .select("id");

  if (error !== null) {
    return NextResponse.json({ error: humanise(error.message) }, { status: 400 });
  }
  // Nothing updated means it was taken back already, which is where we wanted
  // to be: a replayed write, not a failure.
  return NextResponse.json({ ok: true, voided: (data ?? []).length });
}

export async function POST(request: Request) {
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues.map((i) => i.message).join(" ") },
      { status: 400 },
    );
  }

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const email = auth.user?.email ?? null;

  const { cycle_id, date, note, lines } = parsed.data;
  const { error } = await supabase.from("input_draws").insert(
    lines.map((l) => ({
      id: l.id,
      purchase_id: l.purchase_id,
      cycle_id,
      reason: "applied",
      date,
      quantity: l.quantity,
      dose_note: note,
      created_by: email,
    })),
  );

  if (error !== null && !isDuplicate(error.message)) {
    return NextResponse.json({ error: humanise(error.message) }, { status: 400 });
  }
  return NextResponse.json({ drawn: lines.length });
}

/** A replayed queued write hits the primary key. That is success, not failure. */
function isDuplicate(message: string): boolean {
  return /duplicate key value/.test(message);
}

/**
 * The database's words are precise and unreadable in a field. These are the
 * two refusals this route can actually provoke.
 */
function humanise(message: string): string {
  if (/column .*voided_at/.test(message) || /voided_at.*does not exist/.test(message)) {
    return "Taking a draw back is not in this database yet — run migration 0045.";
  }
  if (/holds/.test(message) || /over$/.test(message)) {
    return "The shed does not have that much left. Nothing was taken out — check the amounts and try again.";
  }
  if (/is closed/.test(message)) {
    return "This cycle is closed. Reopen it before recording anything against it.";
  }
  return message;
}
