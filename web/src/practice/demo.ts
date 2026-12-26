import type { Outcome, PracticeOverview, PracticeSession, Result } from "./types";

// Development only. It follows the server's steps for one skill with a crude
// reading of the answer, so the screens can be used without a backend.
const cases = [
  {
    setting: "Website",
    prompt: "Version B of your page got 8% more signups than version A, with p = 0.04. A colleague says there is a 96% chance that B is better. Is that right? Explain what the 0.04 tells you.",
    hint: "Ask what the test assumes is true before it calculates 0.04.",
    followUp: "What does the test assume about A and B before it works out 0.04?",
    fullAnswer: "No. The 0.04 assumes A and B are really the same, and says a gap this big or bigger would still appear about 4% of the time. It does not give the chance that B is better.",
  },
  {
    setting: "Medicine",
    prompt: "A trial finds that patients on a new drug recover faster, with p = 0.03. A headline says: 'Only a 3% chance the drug doesn't work.' What is wrong with the headline?",
    hint: "The 3% was calculated while imagining a particular kind of drug. Which kind?",
    followUp: "What has to be imagined about the drug to calculate that 3%?",
    fullAnswer: "The 3% is calculated by assuming the drug does nothing. It says results at least this good would turn up 3% of the time for a useless drug. It is not the chance that the drug is useless.",
  },
];
const skills = [
  ["p-values", "p-values"], ["sample-size", "Sample size"], ["peeking", "Peeking"],
  ["effect-size", "Effect size"], ["many-comparisons", "Many comparisons"],
  ["confounding", "Confounding"], ["base-rates", "Base rates"], ["right-metric", "The right metric"],
].map(([id, name]) => ({ id, name }));
const sessionId = "00000000-0000-4000-8000-000000000001";

let session: PracticeSession | null = null;
let helped = false;
let finished: PracticeOverview["results"] = [];
let past: { outcome: Outcome; helped: boolean; answer: string; quote: string; disputed: boolean }[] = [];

function openCase(position: number): PracticeSession {
  const { setting, prompt } = cases[position - 1];
  helped = false;
  return {
    id: sessionId, subject: "Judging A/B test results", skill: skills[0],
    step: "answer", position, case: { setting, prompt }, hint: "", followUp: "", answer: "",
    feedback: null, summary: null, maxAnswerLength: 1999,
  };
}

const resultOf = (item: (typeof past)[number]): Result =>
  item.disputed || item.outcome === "unsure" ? "unjudged"
    : item.outcome === "solved" ? (item.helped ? "helped" : "unaided") : "missed";

function read(answer: string): { outcome: Outcome; quote: string } {
  const quote = /[^.!?,\n]*\b(only|chance|sure|certain|proves?)\b[^.!?\n]*/i.exec(answer)?.[0].trim() ?? "";
  if (/\b(same|no (real )?(effect|difference)|did nothing|assum)/i.test(answer)) return { outcome: "solved", quote: "" };
  if (quote && !/\b(not|n't|wrong)\b/i.test(quote)) return { outcome: "missed", quote };
  return { outcome: "incomplete", quote: "" };
}

export async function practiceDemo(path: string, body: Record<string, unknown> = {}, method = "GET") {
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  if (path === "/api/practice") {
    const overview: PracticeOverview = {
      subject: "Judging A/B test results", reviewed: false, skills, results: finished,
      next: session && session.step !== "done"
        ? { sessionId, skill: skills[0] }
        : { sessionId: "", skill: skills[finished.length ? 1 : 0] },
    };
    return overview;
  }
  if (path === "/api/practice/sessions" || !session) {
    if (!session || session.step === "done") {
      past = [];
      session = openCase(1);
    }
    return session;
  }
  const action = path.split("/")[5];
  if (method === "GET" || !action) return session;
  const item = cases[session.position - 1];
  if (action === "hint") {
    helped = true;
    session = { ...session, hint: item.hint };
  } else if (action === "attempts") {
    await wait(1200);
    const answer = [session.answer, String(body.answer ?? "")].filter(Boolean).join("\n\n");
    let { outcome, quote } = body.noIdea
      ? { outcome: (session.followUp ? "incomplete" : "no_attempt") as Outcome, quote: "" }
      : read(answer);
    if (outcome === "incomplete" && !session.followUp) {
      helped = true;
      session = { ...session, answer, followUp: item.followUp };
      return session;
    }
    if (/unsure/i.test(answer)) { outcome = "unsure"; quote = ""; }
    past.push({ outcome, helped, answer, quote, disputed: false });
    const missed = outcome === "missed";
    session = {
      ...session, step: "feedback", answer,
      feedback: {
        diagnosisId: crypto.randomUUID(), outcome, quote, disputed: false,
        unavailable: false, canRecheck: false,
        confidence: typeof body.confidence === "number" ? body.confidence : null,
        break: missed ? "You read the p-value as the chance that the result is luck or that the change works. The test never measures that." : "",
        mend: missed ? "Start from the other end. If the change did nothing at all, the p-value says how often you would still see a gap at least this big. It describes the data in a world with no effect. It does not say how likely that world is." : "",
        missing: outcome === "incomplete" ? [item.followUp] : [],
        sources: missed ? [{ title: "The ASA Statement on p-Values: Context, Process, and Purpose (2016)", url: "https://doi.org/10.1080/00031305.2016.1154108" }] : [],
        fullAnswer: item.fullAnswer,
        next: session.position === 1 && (outcome !== "solved" || helped) ? "case" : "close",
      },
    };
  } else if (action === "disputes" && session.feedback) {
    past[past.length - 1].disputed = true;
    session = { ...session, feedback: { ...session.feedback, disputed: true } };
  } else if (action === "continue" && session.feedback) {
    if (session.feedback.next === "case") {
      session = openCase(2);
    } else {
      const results = past.map(resultOf);
      const [first, second] = results;
      const solvedSecond = second === "unaided" || second === "helped";
      const result = !second || second === "unjudged" ? first
        : solvedSecond ? (first === "missed" ? "mended" : "helped") : second;
      finished = [...finished, { sessionId, skillId: skills[0].id, result, completedAt: new Date().toISOString() }];
      session = {
        ...session, step: "done", feedback: null,
        summary: {
          result, objective: "Say what a p-value does and does not tell you.", activeSeconds: 240,
          cases: past.map((entry, index) => ({
            setting: cases[index].setting, prompt: cases[index].prompt, answer: entry.answer,
            quote: entry.disputed ? "" : entry.quote, result: results[index], help: entry.helped ? "hint" : "none",
          })),
        },
      };
    }
  }
  return session;
}
