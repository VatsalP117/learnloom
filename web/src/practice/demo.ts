import type { Outcome, PracticeOverview, PracticeSession, Receipt, ReceiptSide, Result } from "./types";

// Development only. It follows the server's steps for one skill with a crude
// reading of the answer, so the screens can be used without a backend. Each
// finished session moves the demo clock on, so the next return is always due.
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
  ...[
    ["Logistics", "A new route makes deliveries slightly faster, with p = 0.01. A manager writes: 'We are 99% certain the new route is faster.' What would you correct?", "Which world does the test pretend to be in when it works out 0.01?"],
    ["Farming", "A trial of a new fertiliser gives a bigger harvest, with p = 0.02. A farmer who has never studied statistics asks what the 0.02 means. What do you say?", "Begin with: 'Suppose the fertiliser did nothing...'"],
    ["Hiring", "You compare two job ads. The new one gets a few more applicants, with p = 0.20. A recruiter says: 'So there's an 80% chance the new ad is better.' How would you answer?", "Try a sentence that starts with 'If the two ads were equally good...'"],
  ].map(([setting, prompt, hint]) => ({
    setting, prompt, hint, followUp: "What does the test assume before it works out that number?",
    fullAnswer: "The number is worked out by assuming there is no real difference. It says how often a gap this big would still appear. It is not the chance that the claim is true.",
  })),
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
let stage = 0;
let caseIndex = 0;
let clock = Date.now();
const sides: ReceiptSide[] = [];
const day = 86_400_000;
let past: { item: (typeof cases)[number]; outcome: Outcome; helped: boolean; answer: string; quote: string; disputed: boolean; confidence: number | null }[] = [];

function openCase(position: number): PracticeSession {
  const { setting, prompt } = cases[caseIndex++ % cases.length];
  helped = false;
  return {
    id: sessionId, subject: "Judging A/B test results", skill: skills[0],
    step: "answer", stage, position, case: { setting, prompt }, hint: "", followUp: "", answer: "",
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
    const active = session && session.step !== "done";
    const overview: PracticeOverview = {
      subject: "Judging A/B test results", reviewed: false, skills, results: finished,
      next: stage > 3 ? { sessionId: "", skill: skills[1], stage: 0, lastSeenAt: null } : {
        sessionId: active ? sessionId : "", skill: skills[0], stage,
        lastSeenAt: finished.length ? finished[finished.length - 1].completedAt : null,
      },
      returns: finished.length
        ? [{ skillId: skills[0].id, stage: stage, dueAt: stage > 3 ? null : new Date().toISOString() }]
        : [],
    };
    return overview;
  }
  if (path.startsWith("/api/practice/receipts/")) {
    if (stage < 4) throw new Error("Not found.");
    const receipt: Receipt = {
      subject: "Judging A/B test results", skill: skills[0],
      objective: "Say what a p-value does and does not tell you.",
      first: sides[0], last: sides[sides.length - 1],
      activeSeconds: finished.length * 200, sessions: finished.length, results: finished,
    };
    return receipt;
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
  const item = cases.find(({ prompt }) => prompt === session?.case.prompt) ?? cases[0];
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
    past.push({ item, confidence: typeof body.confidence === "number" ? body.confidence : null, outcome, helped, answer, quote, disputed: false });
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
        next: stage === 0 && session.position === 1 && (outcome !== "solved" || helped) ? "case" : "close",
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
      const summaries = past.map((entry, index) => ({
        setting: entry.item.setting, prompt: entry.item.prompt, answer: entry.answer,
        quote: entry.disputed ? "" : entry.quote, result: results[index],
        help: entry.helped ? "hint" as const : "none" as const,
      }));
      const now = new Date(clock).toISOString();
      finished = [...finished, { sessionId, skillId: skills[0].id, result, completedAt: now }];
      sides.push({ ...summaries[0], confidence: past[0].confidence, answeredAt: now });
      const held = stage === 3 && result === "unaided";
      if (stage === 0 || result === "unaided") stage += 1;
      clock += [0, 2, 5, 23, 0][stage] * day;
      session = {
        ...session, step: "done", feedback: null,
        summary: {
          result, held, nextDueAt: held ? null : new Date(clock).toISOString(),
          objective: "Say what a p-value does and does not tell you.", activeSeconds: 240,
          cases: summaries,
        },
      };
    }
  }
  return session;
}
