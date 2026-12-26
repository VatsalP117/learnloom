import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import Cloth from "./Cloth";
import { clothRows, formatAgo, formatMinutes, formatWhen, receiptTitle, splitQuote } from "./clothData";
import { isPracticePath } from "./path";
import { chooseNext, HomeBody } from "./PracticeHome";
import { ReceiptBody } from "./ReceiptPage";
import { wrapText } from "./receiptImage";
import { SessionStep } from "./SessionPage";
import { SkillsBody } from "./SkillsPage";
import type { Feedback, PracticeOverview, PracticeSession, Receipt, Summary } from "./types";

const skills = [{ id: "a", name: "First" }, { id: "b", name: "Second" }];

const feedback: Feedback = {
  diagnosisId: "d", outcome: "missed", unavailable: false, canRecheck: false, disputed: false,
  confidence: 80, quote: "only a 4% chance", break: "The break text.", mend: "The mend text.",
  missing: [], sources: [{ title: "A source", url: "https://example.com" }],
  fullAnswer: "The full answer.", next: "case",
};
const session: PracticeSession = {
  id: "s", subject: "Tests", skill: skills[0], step: "answer", stage: 0, position: 1,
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

it("keeps the old pages out of the new design", () => {
  expect(["/", "/practice", "/practice/x", "/skills", "/practices", "/reading"].map(isPracticePath)).toEqual([true, true, true, true, false, false]);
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

describe("returns", () => {
  const now = new Date(2026, 11, 26, 9);
  const at = (days: number, hour = 9) => new Date(2026, 11, 26 + days, hour).toISOString();
  const overview: PracticeOverview = {
    subject: "Tests", reviewed: true, skills, results: [
      { sessionId: "1", skillId: "a", result: "mended", completedAt: at(-2) },
    ],
    next: { sessionId: "", skill: skills[0], stage: 1, lastSeenAt: at(-2) },
    returns: [
      { skillId: "a", stage: 1, dueAt: at(0) }, { skillId: "b", stage: 2, dueAt: at(-1) },
    ],
  };
  const home = (change: Partial<PracticeOverview>) => renderToStaticMarkup(
    <HomeBody overview={{ ...overview, ...change }} starting={false} onStart={vi.fn()} />,
  );

  it("counts calendar days", () => {
    expect(formatWhen(at(0, 23), now)).toBe("today");
    expect(formatWhen(at(1, 0), now)).toBe("tomorrow");
    expect(formatWhen(at(5), now)).toBe("on 31 December");
    expect(formatAgo(at(-1, 23), now)).toBe("yesterday");
    expect(formatAgo(at(-7), now)).toBe("7 days ago");
  });

  it("asks for the skill named in the email only while it is due", () => {
    expect(chooseNext(overview, "b", now)?.skill.id).toBe("b");
    expect(chooseNext(overview, "b", new Date(at(-3)))?.skill.id).toBe("a");
    expect(chooseNext(overview, "nope", now)?.skill.id).toBe("a");
  });

  it("puts one thing to do first", () => {
    expect(home({})).toContain("Answer from memory");
    const rest = home({ next: null, returns: [{ skillId: "a", stage: 2, dueAt: at(400) }] });
    expect(rest).toContain("Nothing to do today.");
    expect(rest).not.toContain("<button");
  });

  const skillList = (change: Partial<PracticeOverview>) => renderToStaticMarkup(
    <SkillsBody overview={{ ...overview, ...change }} now={now} />,
  );
  it("lists every skill with what comes next for it", () => {
    const list = skillList({ returns: [{ skillId: "a", stage: 1, dueAt: at(1) }] });
    expect(list).toContain("Back tomorrow");
    expect(list).toContain("Not tested");
    expect(skillList({})).toContain('href="/?skill=a"');
  });

  it("links to a receipt once a skill was kept", () => {
    expect(skillList({ returns: [{ skillId: "a", stage: 4, dueAt: null }] })).toContain("/practice/receipt/a");
  });

  const summary: Summary = { result: "unaided", nextDueAt: null, held: false, objective: "", activeSeconds: 60, cases: [] };
  it("says what happens next and never promises a return that is not planned", () => {
    const done = (stage: number, change: Partial<Summary>) =>
      markup({ step: "done", stage, summary: { ...summary, ...change } });
    expect(done(0, { nextDueAt: at(400) })).toContain("It comes back");
    expect(done(1, {})).toContain("it will not come back for now");
    expect(done(3, { held: true })).toContain("See your receipt");
    expect(done(2, { result: "missed", nextDueAt: at(400) })).toContain("This one slipped.");
  });
});

describe("receipt", () => {
  const side = {
    setting: "Website", prompt: "Q", answer: "only a 4% chance", quote: "only a 4% chance",
    result: "missed" as const, help: "none" as const, confidence: 80, answeredAt: new Date(2026, 2, 3, 9).toISOString(),
  };
  const receipt: Receipt = {
    subject: "Tests", skill: skills[0], objective: "Do it.", activeSeconds: 900, sessions: 4,
    first: side, last: { ...side, answer: "Right.", quote: "", result: "unaided", confidence: null },
    results: [{ sessionId: "1", skillId: "a", result: "mended", completedAt: side.answeredAt }],
  };

  it("shows both answers, the time and the cloth in words", () => {
    const html = renderToStaticMarkup(<ReceiptBody receipt={receipt} />);
    for (const text of ["<mark>only a 4% chance</mark>", "Right.", "15 minutes", "4 sessions", "3 March, fairly sure", "missed, then mended", "Only you can see this page"]) {
      expect(html).toContain(text);
    }
  });

  it("does not claim a first failure that did not happen", () => {
    expect(receiptTitle("missed")).toContain("could not");
    expect(receiptTitle("unaided")).not.toContain("could not");
    expect(receiptTitle("unjudged")).not.toContain("could not");
  });

  it("wraps and shortens long answers in the image", () => {
    const measure = (line: string) => line.length;
    expect(wrapText("one two three", 7, 5, measure)).toEqual(["one two", "three"]);
    expect(wrapText("one two three four", 7, 2, measure)).toEqual(["one two", "three…"]);
    expect(wrapText("", 7, 2, measure)).toEqual([]);
  });
});
