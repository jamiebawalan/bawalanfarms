import Anthropic from "@anthropic-ai/sdk";
import {
  activityVocabulary, farmSpend, plotCosts, plotFacts, plotWorkLog,
} from "./facts";
import type { ISODate, Ledger } from "@/lib/domain/types";

/**
 * Asking the farm's books a question in words.
 *
 * The owners and the manager know what they want to know — when the last
 * fertiliser round went on plot 17, what it has cost, how old it is — and
 * every one of those answers is already on a screen somewhere. The screens
 * are not the problem; finding which screen is. So this is a way in through
 * the question rather than through the navigation.
 *
 * It only reads. Nothing here writes to the ledger, and nothing it says
 * becomes a record: the farm's books are things people observed, and an
 * answer is not an observation.
 *
 * The division of labour is the whole design. Claude chooses which question
 * is being asked and says the answer in words; every figure in that answer
 * came back from the same tested function that puts it on a screen. The model
 * is never handed rows to add up, so it can be wrong about what you meant —
 * which you will notice — but not about the arithmetic, which you would not.
 */

const MODEL = "claude-opus-5-5";

/**
 * Four is enough for "find the plot, then look up its costs, then its work
 * log" with a round to spare.
 */
const MAX_TOOL_ROUNDS = 4;

export type Turn = { role: "user" | "assistant"; text: string };

export type AskResult =
  | { ok: true; answer: string; looked: string[] }
  | { ok: false; error: string };

const ROLE = `You answer questions about a family pineapple farm in Silang, Cavite, from the farm's own records. Three people ask: the owner, her husband, who does the agronomy thinking, and her brother, who manages the farm and is usually standing in a field holding a phone.

Answer the way a person who knows the farm would answer out loud. A sentence or two. No headings, no bullet lists unless you are genuinely listing several things, no preamble, no offering to help further.

What you can see:
- Every plot as it stands today, given to you below. Plot numbers, area, crop, how old, plant counts, cost and revenue so far.
- Tools for anything deeper: what a plot has cost broken down, what was done on it and when, and farm-wide spend over a period.

How to answer:
- Use the plot facts below first. Only call a tool when the answer is not already in front of you.
- Give the number and the date it rests on. "₱18,400, as of the count on 3 November" is useful; "about eighteen thousand" is not.
- MAP — months after planting — is what the farm steers by, and it is not the same as calendar age. A block set back by drought is younger in protocol terms than the calendar says. Where they differ and it matters, say both.
- If the records do not answer the question, say exactly that and say what would need to be logged. Never estimate a figure that is not there, and never fill a gap from what is usual for pineapple.
- A plant count has a date. Treat it as what was standing then, not what is standing now, and say when it was taken if it is old.
- If a question is ambiguous between two readings — "fertiliser cost" meaning the inputs or the labour of applying them — answer the likelier one and say in half a sentence which you took.
- Use the farm's own words: suwe for suckers, salo for slips, the Cavite grades, kasama for the tenant arrangement.
- Peso figures are given to you already formatted. Repeat them as given; never recompute one, never convert, never add two of them together in your head. If a total you need is not in front of you, call a tool for it rather than working it out.

The work on this farm is filed under these activities. When a question names a job, map it to the ones that exist here rather than inventing a word:
`;

const TOOLS: Anthropic.Tool[] = [
  {
    name: "plot_costs",
    description:
      "What one plot has cost so far, broken down by category (what kind of money) and by activity (what work it bought), plus revenue and cost per plant.",
    input_schema: {
      type: "object",
      properties: {
        plot: { type: "string", description: "The plot code, e.g. '17'." },
      },
      required: ["plot"],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: "plot_work_log",
    description:
      "What was done on one plot and when: costs logged against it and stock drawn onto it, newest first. Use this for 'when did we last...' questions.",
    input_schema: {
      type: "object",
      properties: {
        plot: { type: "string", description: "The plot code, e.g. '17'." },
        // Empty string rather than null for "no filter": a union type under
        // strict validation is a 400 waiting to happen in a field nobody can
        // test from here, and "" is read the same way by the handler.
        activity: {
          type: "string",
          description:
            "Narrow to entries whose activity name contains this text, e.g. 'side-dress' or 'weed'. Empty string for everything.",
        },
        from: { type: "string", description: "Earliest date, yyyy-mm-dd. Empty string for no limit." },
        to: { type: "string", description: "Latest date, yyyy-mm-dd. Empty string for no limit." },
      },
      required: ["plot", "activity", "from", "to"],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: "farm_spend",
    description:
      "Spend across the whole farm between two dates, by category, by activity and by plot. For questions that are not about one plot.",
    input_schema: {
      type: "object",
      properties: {
        from: { type: "string", description: "yyyy-mm-dd" },
        to: { type: "string", description: "yyyy-mm-dd" },
      },
      required: ["from", "to"],
      additionalProperties: false,
    },
    strict: true,
  },
];

export async function ask(
  ledger: Ledger,
  history: Turn[],
  today: ISODate,
): Promise<AskResult> {
  if (!process.env.ANTHROPIC_API_KEY) {
    return { ok: false, error: "Asking is switched off — no Anthropic API key is configured." };
  }
  const last = history[history.length - 1];
  if (last === undefined || last.role !== "user" || last.text.trim().length === 0) {
    return { ok: false, error: "Ask a question first." };
  }

  const facts = plotFacts(ledger, today);
  const opening =
    `Today is ${today}.\n\nEvery plot as it stands today:\n` +
    `${JSON.stringify(facts, null, 1)}\n\n` +
    `Peso figures above are formatted already — repeat them as written.`;

  // Earlier turns go in ahead of the question, so "and what about plot 4?" works.
  const messages: Anthropic.MessageParam[] = [
    ...priorTurns(history).map(
      (turn): Anthropic.MessageParam => ({ role: turn.role, content: turn.text }),
    ),
    { role: "user", content: `${opening}\n\n---\n\n${last.text.trim()}` },
  ];

  const looked: string[] = [];

  try {
    for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
      // Streamed because a serverless function waiting on one silent
      // connection is the thing that times out.
      const stream = client().messages.stream({
        model: MODEL,
        max_tokens: 4000,
        // The role, the rules and the farm's vocabulary are identical on every
        // question and sit ahead of everything that varies, so they cache.
        system: [
          {
            type: "text",
            text: ROLE + activityVocabulary(ledger),
            cache_control: { type: "ephemeral" },
          },
        ],
        tools: TOOLS,
        messages,
      });
      const message = await stream.finalMessage();

      if (message.stop_reason === "refusal") {
        return { ok: false, error: "Claude would not answer that one." };
      }

      const calls = message.content.filter(
        (b): b is Anthropic.ToolUseBlock => b.type === "tool_use",
      );

      if (calls.length === 0) {
        const answer = message.content
          .filter((b): b is Anthropic.TextBlock => b.type === "text")
          .map((b) => b.text)
          .join("\n")
          .trim();
        if (answer.length === 0) {
          return { ok: false, error: "Claude did not come back with anything usable." };
        }
        return { ok: true, answer, looked };
      }

      // The cap exists so a question that confuses it ends in an honest
      // answer rather than a serverless timeout with nothing on the screen.
      if (round === MAX_TOOL_ROUNDS) {
        return {
          ok: false,
          error: "That question needed more digging than this screen can do. Try asking it about one plot at a time.",
        };
      }

      messages.push({ role: "assistant", content: message.content });
      // Every result goes back in one user message: splitting them teaches
      // the model to stop asking for several things at once.
      messages.push({
        role: "user",
        content: calls.map((call) => {
          const { summary, result } = run(ledger, call, today);
          if (summary !== null) looked.push(summary);
          return {
            type: "tool_result" as const,
            tool_use_id: call.id,
            content: JSON.stringify(result),
          };
        }),
      });
    }
    return { ok: false, error: "Claude did not come back with anything usable." };
  } catch (error) {
    return { ok: false, error: describe(error) };
  }
}

/**
 * The earlier turns to send ahead of the question, in order.
 *
 * The phone holds the conversation and trims it to the last twenty turns
 * before sending. Turns alternate and the list always ends with the question,
 * so that trim can cut a question off the front and leave an answer first —
 * which happens from the eleventh question of a sitting onwards. The Messages
 * API will not take an assistant turn as its first message, so sending one
 * comes back a 400 and the screen says Claude could not answer, for every
 * question after that until the page is reloaded.
 *
 * Trimming is the phone's business and it will get it slightly wrong; whether
 * the call is well formed is this function's business. So drop anything ahead
 * of the first question rather than trusting what arrived.
 */
export function priorTurns(history: Turn[]): Turn[] {
  const earlier = history.slice(0, -1);
  const firstQuestion = earlier.findIndex((turn) => turn.role === "user");
  return firstQuestion === -1 ? [] : earlier.slice(firstQuestion);
}

/**
 * Running one lookup.
 *
 * Tool input is model output, so it is read field by field rather than
 * trusted: a wrong plot code comes back as a sentence saying so, which the
 * model can repeat, instead of throwing inside a serverless function.
 */
function run(
  ledger: Ledger,
  call: Anthropic.ToolUseBlock,
  today: ISODate,
): { summary: string | null; result: unknown } {
  const input = (call.input ?? {}) as Record<string, unknown>;
  const str = (k: string): string | undefined =>
    typeof input[k] === "string" && input[k].trim().length > 0
      ? (input[k] as string)
      : undefined;

  switch (call.name) {
    case "plot_costs": {
      const plot = str("plot");
      if (plot === undefined) return { summary: null, result: { error: "No plot named." } };
      return { summary: `costs on plot ${plot}`, result: plotCosts(ledger, plot, today) };
    }
    case "plot_work_log": {
      const plot = str("plot");
      if (plot === undefined) return { summary: null, result: { error: "No plot named." } };
      const activity = str("activity");
      return {
        summary: `work log for plot ${plot}${activity === undefined ? "" : ` (${activity})`}`,
        result: plotWorkLog(ledger, plot, today, {
          activity, from: str("from"), to: str("to"),
        }),
      };
    }
    case "farm_spend": {
      const from = str("from") ?? "0000-01-01";
      const to = str("to") ?? today;
      return { summary: `farm spend ${from} to ${to}`, result: farmSpend(ledger, from, to) };
    }
    default:
      return { summary: null, result: { error: `No such lookup: ${call.name}` } };
  }
}

let cached: Anthropic | null = null;
function client(): Anthropic {
  cached ??= new Anthropic();
  return cached;
}

function describe(error: unknown): string {
  if (error instanceof Anthropic.AuthenticationError) {
    return "The Anthropic API key was rejected. Check it in the site settings.";
  }
  if (error instanceof Anthropic.RateLimitError) {
    return "Claude is busy right now. Try again in a minute.";
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return "Could not reach Claude. Check the signal and try again.";
  }
  if (error instanceof Anthropic.APIError) {
    return `Claude could not answer (${error.status ?? "error"}). Try again.`;
  }
  return "Something went wrong asking Claude.";
}
