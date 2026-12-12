import { describe, expect, it } from "vitest";
import { priorTurns, type Turn } from "./ask";

/** A sitting of n questions, each answered except the one just asked. */
function sitting(questions: number): Turn[] {
  const turns: Turn[] = [];
  for (let i = 1; i <= questions; i++) {
    turns.push({ role: "user", text: `question ${i}` });
    if (i < questions) turns.push({ role: "assistant", text: `answer ${i}` });
  }
  return turns;
}

/** What the phone sends: the conversation trimmed to the last twenty turns. */
function asSent(turns: Turn[]): Turn[] {
  return turns.slice(-20);
}

describe("the earlier turns sent ahead of the question", () => {
  it("leaves out the question being asked, which is sent with the farm facts", () => {
    expect(priorTurns(sitting(1))).toEqual([]);
    expect(priorTurns(sitting(2))).toEqual([
      { role: "user", text: "question 1" },
      { role: "assistant", text: "answer 1" },
    ]);
  });

  it("keeps the rest in order, so 'and what about plot 4?' has something to refer to", () => {
    expect(priorTurns(sitting(3)).map((t) => t.text)).toEqual([
      "question 1", "answer 1", "question 2", "answer 2",
    ]);
  });

  // The Messages API will not take an assistant turn as its first message. The
  // phone's trim cuts a question off the front once a sitting passes twenty
  // turns, which is the eleventh question, and every question after that came
  // back a 400 the owner read as "Claude could not answer".
  it("starts on a question however the phone trimmed the conversation", () => {
    for (let questions = 1; questions <= 15; questions++) {
      const earlier = priorTurns(asSent(sitting(questions)));
      if (earlier.length > 0) {
        expect(earlier[0]?.role, `${questions} questions in`).toBe("user");
      }
    }
  });

  it("drops an answer with no question in front of it rather than sending it", () => {
    expect(
      priorTurns([
        { role: "assistant", text: "answer 5" },
        { role: "user", text: "question 6" },
        { role: "assistant", text: "answer 6" },
        { role: "user", text: "question 7" },
      ]),
    ).toEqual([
      { role: "user", text: "question 6" },
      { role: "assistant", text: "answer 6" },
    ]);
  });

  it("sends nothing earlier when there is no question to anchor it", () => {
    expect(priorTurns([{ role: "assistant", text: "answer" }, { role: "user", text: "q" }])).toEqual([]);
  });
});
