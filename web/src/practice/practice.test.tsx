import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import Cloth from "./Cloth";
import { clothRows, formatMinutes, splitQuote } from "./clothData";
import { isPracticePath } from "./path";
import { SessionStep } from "./SessionPage";
import type { Feedback, PracticeSession } from "./types";

const skills = [{ id: "a", name: "First" }, { id: "b", name: "Second" }];

const feedback: Feedback = {
  diagnosisId: "d", outcome: "missed", unavailable: false, canRecheck: false, disputed: false,
  confidence: 80, quote: "only a 4% chance", break: "The break text.", mend: "The mend text.",
  missing: [], sources: [{ title: "A source", url: "https://example.com" }],
  fullAnswer: "The full answer.", next: "case",
};
const session: PracticeSession = {
  id: "s", subject: "Tests", skill: skills[0], step: "answer", position: 1,
  case: { setting: "Website", prompt: "Is this right?" }, hint: "", followUp: "",
  answer: "", feedback: null, summary: null, maxAnswerLength: 1999,
};

function markup(change: Partial<PracticeSession>, busy = "") {
  return renderToStaticMarkup(
    <SessionStep
      session={{ ...session, ...change }}
      busy={busy}
      send={vi.fn()}
      readSeconds={() => 0}
      onNext={vi.fn()}
    />,
  );
}
const withFeedback = (change: Partial<Feedback>) => markup({
  step: "feedback", answer: "There is only a 4% chance.", feedback: { ...feedback, ...change },
});

describe("cloth", () => {
  it("keeps the last judged result of each day and ignores unjudged ones", () => {
    const at = (day: number, hour: number) => new Date(2026, 11, day, hour).toISOString();
    const rows = clothRows(skills, [
      { sessionId: "3", skillId: "b", result: "unjudged", completedAt: at(27, 9) },
      { sessionId: "2", skillId: "a", result: "mended", completedAt: at(26, 12) },
      { sessionId: "1", skillId: "a", result: "missed", completedAt: at(26, 9) },
    ]);
    expect(rows).toEqual([{ day: "2026-12-26", cells: ["mended", "bare"] }]);
  });

  it("says in a table everything the picture shows", () => {
    const html = renderToStaticMarkup(
      <Cloth skills={skills} rows={[{ day: "2026-12-26", cells: ["mended", "bare"] }]} />,
    );
    expect(html).toContain("26 December");
    expect(html).toContain('<th scope="row">First</th><td>Missed, then mended</td>');
    expect(html).toContain('<th scope="row">Second</th><td>Not tested</td>');
  });
});

it("marks the exact quote and leaves an unknown one alone", () => {
  expect(splitQuote("a b c", "b")).toEqual(["a ", "b", " c"]);
  expect(splitQuote("a b c", "x")).toEqual(["a b c", "", ""]);
  expect(splitQuote("a b c", "")).toEqual(["a b c", "", ""]);
});

it("words short times honestly", () => {
  expect([20, 65, 240].map(formatMinutes)).toEqual(["Less than a minute", "1 minute", "4 minutes"]);
});

it("recognises only practice paths", () => {
  expect(["/practice", "/practice/x", "/practices", "/"].map(isPracticePath)).toEqual([true, true, false, false]);
});

describe("session steps", () => {
  it("asks first and offers a way out", () => {
    const html = markup({});
    expect(html).toContain("Is this right?");
    expect(html).toContain("I have no idea");
    expect(html).toContain("Give me a hint");
  });

  it("does not offer a hint twice or during a follow-up", () => {
    expect(markup({ hint: "Think." })).not.toContain("Give me a hint");
    const followUp = markup({ followUp: "What is assumed?", answer: "No." });
    expect(followUp).not.toContain("Give me a hint");
    expect(followUp).not.toContain("How sure are you?");
    expect(followUp).toContain("No.");
  });

  it("marks where a missed answer breaks", () => {
    const html = withFeedback({});
    expect(html).toContain("<mark>only a 4% chance</mark>");
    expect(html).toContain("The mend text.");
    expect(html).toContain("I disagree");
    expect(html).toContain("Try a new problem");
  });

  it("does not blame the learner for our failure", () => {
    const html = withFeedback({ outcome: "unsure", unavailable: true, canRecheck: true, quote: "" });
    expect(html).toContain("Something failed on our side");
    expect(html).toContain("Check it again");
    expect(html).not.toContain("<mark>");
    expect(html).not.toContain("The break");
  });

  it("shows a worked answer when the learner had no idea", () => {
    const html = withFeedback({ outcome: "no_attempt", quote: "", confidence: null });
    expect(html).toContain("The full answer.");
    expect(html).not.toContain("You said");
  });

  it("confirms a disagreement once", () => {
    const html = withFeedback({ disputed: true });
    expect(html).toContain("will not count against you");
    expect(html).not.toContain("I disagree");
  });

  it("offers to finish an interrupted check", () => {
    const html = markup({ step: "checking", answer: "Mine." });
    expect(html).toContain("Mine.");
    expect(html).toContain("Check it now");
  });
});
