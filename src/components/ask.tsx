"use client";

import { useRef, useState } from "react";
import { Button, Card, Input, Note } from "./ui";

type Turn = { role: "user" | "assistant"; text: string };

/**
 * Asking the farm a question.
 *
 * Every answer here is already on a screen somewhere. The screens were never
 * the problem; knowing which screen was. So the way in is the question.
 *
 * The conversation lives in this component and nowhere else. It is not saved,
 * because a question is not a record — the farm's books are things people
 * observed, and what Claude said about them at four o'clock on a Tuesday is
 * not one of those things.
 */

/** What people actually want to know, in their own words. */
const STARTERS = [
  "When did we last fertilise plot 17?",
  "How much has plot 17 cost?",
  "How old are the plots?",
  "Which plot has cost the most?",
];

export function Ask() {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  async function send(text: string) {
    const asked = text.trim();
    if (asked.length === 0 || asking) return;

    const next: Turn[] = [...turns, { role: "user", text: asked }];
    setTurns(next);
    setQuestion("");
    setError(null);
    setAsking(true);

    try {
      const response = await fetch("/api/ask", {
        method: "POST",
        headers: { "content-type": "application/json" },
        // Only the last twenty turns go up, matching what the route accepts.
        body: JSON.stringify({ history: next.slice(-20) }),
      });
      const body = (await response.json()) as { answer?: string; error?: string };
      if (!response.ok || typeof body.answer !== "string") {
        setError(body.error ?? "Could not get an answer. Try again.");
      } else {
        setTurns([...next, { role: "assistant", text: body.answer }]);
      }
    } catch {
      setError("Could not reach the farm records. Check the signal and try again.");
    } finally {
      setAsking(false);
      // Deliberately after the state settles, so the newest answer is the
      // thing on screen rather than the question that prompted it.
      requestAnimationFrame(() => endRef.current?.scrollIntoView({ behavior: "smooth" }));
    }
  }

  return (
    <>
      {turns.length === 0 ? (
        <Card title="What do you want to know?">
          <ul className="space-y-2">
            {STARTERS.map((s) => (
              <li key={s}>
                <button
                  type="button"
                  onClick={() => void send(s)}
                  className="min-h-12 w-full rounded-xl border-2 border-line-strong bg-paper px-4 py-2 text-left font-semibold text-ink"
                >
                  {s}
                </button>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {turns.length > 0 ? (
        <div className="mb-5 space-y-4">
          {turns.map((turn, i) => (
            <div
              key={i}
              className={
                turn.role === "user"
                  ? "ml-8 rounded-xl border-2 border-brand bg-brand-tint px-4 py-3"
                  : "mr-8 rounded-xl border-2 border-line bg-paper-sunk px-4 py-3"
              }
            >
              <span className="mb-0.5 block text-sm font-bold uppercase tracking-wide text-ink-soft">
                {turn.role === "user" ? "You asked" : "The records say"}
              </span>
              <p className="whitespace-pre-wrap">{turn.text}</p>
            </div>
          ))}
          {asking ? (
            <div className="mr-8 rounded-xl border-2 border-line bg-paper-sunk px-4 py-3 text-ink-soft">
              Looking it up…
            </div>
          ) : null}
          <div ref={endRef} />
        </div>
      ) : null}

      {error ? <Note tone="danger">{error}</Note> : null}

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void send(question);
        }}
      >
        <Input
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about a plot…"
          aria-label="Your question"
          enterKeyHint="send"
        />
        <Button type="submit" disabled={asking || question.trim().length === 0}>
          {asking ? "…" : "Ask"}
        </Button>
      </form>

      <Note tone="info">
        Answers come from what has actually been logged — nothing is estimated,
        and nothing you ask here is recorded. If the books do not know, it will
        say so rather than guess.
      </Note>
    </>
  );
}
