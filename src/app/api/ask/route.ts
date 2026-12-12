import { NextResponse } from "next/server";
import { z } from "zod";
import { ask, type Turn } from "@/lib/advice/ask";
import { loadLedger } from "@/lib/db/ledger";
import { todayISO } from "@/lib/domain/dates";

/**
 * Ask the farm's books a question.
 *
 * Read-only by construction: this route loads the ledger and calls Claude,
 * and there is no path from here to a write. Nothing it answers is recorded.
 */

export const dynamic = "force-dynamic";
// A question that needs two lookups and a think takes longer than a default
// invocation is allowed to run.
export const maxDuration = 60;

const Payload = z.object({
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        text: z.string().min(1).max(2000),
      }),
    )
    .min(1)
    // The conversation is held on the phone and sent back whole. A cap keeps
    // a long afternoon of questions from quietly becoming an expensive single
    // request, and twenty turns is far past where anyone would still be on
    // the same subject.
    .max(20),
});

export async function POST(request: Request) {
  const parsed = Payload.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Ask a question first." }, { status: 400 });
  }

  const ledger = await loadLedger();
  const result = await ask(ledger, parsed.data.history as Turn[], todayISO());

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }
  return NextResponse.json({ answer: result.answer, looked: result.looked });
}
