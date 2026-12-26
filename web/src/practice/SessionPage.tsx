import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { APIError, apiJSON } from "../api";
import { ClothCanvas } from "./Cloth";
import { confidenceWord, formatMinutes, formatWhen, splitQuote } from "./clothData";
import { Bar, Problem } from "./PracticeApp";
import type { Feedback, PracticeSession, Summary } from "./types";
import { useActiveSeconds } from "./useActiveSeconds";

const confidences = [
  { value: 20, label: "Guessing" },
  { value: 50, label: "Leaning" },
  { value: 80, label: "Fairly sure" },
  { value: 95, label: "Certain" },
];

export function openSession(skillId = "") {
  return apiJSON<PracticeSession>("/api/practice/sessions", {
    method: "POST",
    body: { skillId, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC" },
  });
}

type Send = (action: string, body?: Record<string, unknown>) => Promise<boolean>;

export default function SessionPage({
  sessionId,
  go,
}: {
  sessionId: string;
  go: (path: string) => void;
}) {
  const [session, setSession] = useState<PracticeSession | null>(null);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const active = useActiveSeconds();
  const mainRef = useRef<HTMLElement>(null);
  const path = `/api/practice/sessions/${sessionId}`;

  const load = useCallback((signal?: AbortSignal) => apiJSON<PracticeSession>(path, { signal })
    .then((body) => { setSession(body); setLoadError(""); })
    .catch((cause: Error) => {
      if (cause.name !== "AbortError") setLoadError(cause.message);
    }), [path]);
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  // Each step is a new screen, so move there and tell assistive technology.
  const screen = session ? `${session.step}-${session.position}-${session.followUp}` : "";
  const firstScreen = useRef("");
  useEffect(() => {
    if (!screen) return;
    document.title = "Practice session | Learnloom";
    if (!firstScreen.current) {
      firstScreen.current = screen;
      return;
    }
    window.scrollTo({ top: 0 });
    mainRef.current?.focus({ preventScroll: true });
  }, [screen]);

  const send: Send = async (action, body = {}) => {
    if (busy) return false;
    setBusy(action);
    setError("");
    try {
      const next = await apiJSON<PracticeSession>(`${path}/${action}`, { method: "POST", body });
      if (action === "attempts" || action === "continue") active.reset();
      setSession(next);
      return true;
    } catch (cause) {
      if (cause instanceof APIError && cause.code === "conflict") {
        await load();
        setError("This session moved on in another tab. This is where it is now.");
      } else {
        setError((cause as Error).message);
      }
      return false;
    } finally {
      setBusy("");
    }
  };

  const startNext = async () => {
    setBusy("next");
    try {
      const next = await openSession();
      go(`/practice/${next.id}`);
    } catch {
      // Nothing is due, or we could not start. Home explains both.
      go("/");
    }
  };

  return (
    <>
      <Bar>
        {session?.step === "done" ? null : <a href="/">Save and leave</a>}
      </Bar>
      <main className="loom-main loom-session" ref={mainRef} tabIndex={-1}>
        {loadError ? (
          <Problem title="We could not open this session." message={loadError} onRetry={() => void load()} />
        ) : !session ? (
          <p className="loom-quiet" role="status">Opening your session…</p>
        ) : (
          <>
            {error ? <p className="loom-error" role="alert">{error}</p> : null}
            <SessionStep session={session} busy={busy} send={send} readSeconds={active.read} onNext={startNext} />
          </>
        )}
      </main>
    </>
  );
}

export function SessionStep({
  session,
  busy,
  send,
  readSeconds,
  onNext,
}: {
  session: PracticeSession;
  busy: string;
  send: Send;
  readSeconds: () => number;
  onNext: () => void;
}) {
  if (session.step === "answer") {
    return (
      <AnswerStep
        key={`${session.position}-${session.followUp}`}
        session={session}
        busy={busy}
        send={send}
        readSeconds={readSeconds}
      />
    );
  }
  if (session.step === "checking" || busy === "check") {
    return <CheckingStep answer={session.answer} busy={busy} onCheck={() => void send("check")} />;
  }
  if (session.step === "feedback" && session.feedback) {
    return (
      <FeedbackStep
        key={session.feedback.diagnosisId}
        session={session}
        feedback={session.feedback}
        busy={busy}
        send={send}
        onContinue={() => void send("continue", { activeSeconds: readSeconds() })}
      />
    );
  }
  if (session.summary) {
    return <SummaryStep session={session} summary={session.summary} busy={busy} onNext={onNext} />;
  }
  return null;
}

function readDraft(key: string) {
  try {
    return window.sessionStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

function writeDraft(key: string, value: string) {
  try {
    if (value) window.sessionStorage.setItem(key, value);
    else window.sessionStorage.removeItem(key);
  } catch {
    // Storage can be blocked. The text is still on screen.
  }
}

function AnswerStep({
  session,
  busy,
  send,
  readSeconds,
}: {
  session: PracticeSession;
  busy: string;
  send: Send;
  readSeconds: () => number;
}) {
  const following = Boolean(session.followUp);
  const draftKey = `learnloom-draft-${session.id}-${session.position}-${following ? "f" : "a"}`;
  const [answer, setAnswer] = useState(() => readDraft(draftKey));
  const [confidence, setConfidence] = useState<number | null>(null);
  const [problem, setProblem] = useState("");
  const [sent, setSent] = useState("");
  // The same ID is sent again after a failure, so a retry is never a second answer.
  const submission = useRef({ id: "", content: "" });

  const submit = async (noIdea: boolean) => {
    const text = noIdea ? "" : answer.trim();
    if (!noIdea && !text) return setProblem("Write an answer first, even a rough one.");
    if (!noIdea && !following && confidence === null) return setProblem("Say how sure you are.");
    setProblem("");
    const content = JSON.stringify([text, noIdea, confidence]);
    if (submission.current.content !== content) {
      submission.current = { id: crypto.randomUUID(), content };
    }
    setSent(noIdea ? "" : text);
    const saved = await send("attempts", {
      submissionId: submission.current.id,
      answer: text,
      noIdea,
      confidence: noIdea ? null : confidence,
      activeSeconds: readSeconds(),
    });
    if (saved) writeDraft(draftKey, "");
    else setSent("");
  };

  if (busy === "attempts" && sent) {
    return <CheckingStep answer={following ? `${session.answer}\n\n${sent}` : sent} busy={busy} />;
  }

  return (
    <form
      className="loom-answer"
      onSubmit={(event: FormEvent) => { event.preventDefault(); void submit(false); }}
    >
      {following ? (
        <>
          <p className="loom-quiet">You said</p>
          <Said answer={session.answer} />
          <h1 className="loom-question" id="question">
            <span className="loom-soft">One part is missing.</span> {session.followUp}
          </h1>
          <details className="loom-more"><summary>Show the problem again</summary><p>{session.case.prompt}</p></details>
        </>
      ) : (
        <>
          {session.stage > 0 ? <p className="loom-quiet">From memory. {session.skill.name}.</p> : null}
          {session.position > 1 ? <p className="loom-quiet">The same idea in a new place. {session.case.setting}.</p> : null}
          <h1 className="loom-question" id="question">{session.case.prompt}</h1>
        </>
      )}
      <textarea
        aria-labelledby="question"
        aria-describedby="answer-help"
        aria-invalid={problem ? true : undefined}
        value={answer}
        maxLength={session.maxAnswerLength}
        rows={following ? 3 : 5}
        placeholder={following ? "Add to your answer" : "Answer in your own words"}
        onChange={(event) => { setAnswer(event.target.value); writeDraft(draftKey, event.target.value); }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            void submit(false);
          }
        }}
      />
      <p className="loom-quiet loom-hint" id="answer-help">
        {session.hint ? <><b>Hint.</b> {session.hint}</> : "A few plain sentences are enough. Spelling does not matter."}
      </p>
      {following ? null : (
        <fieldset className="loom-sure">
          <legend>How sure are you?</legend>
          {confidences.map(({ value, label }) => (
            <label key={value}>
              <input
                type="radio"
                name="confidence"
                value={value}
                checked={confidence === value}
                onChange={() => setConfidence(value)}
              />
              <span>{label}</span>
            </label>
          ))}
        </fieldset>
      )}
      {problem ? <p className="loom-error" role="alert">{problem}</p> : null}
      <div className="loom-actions">
        <button className="loom-button" type="submit" disabled={Boolean(busy)}>Check my thinking</button>
        {session.hint || following ? null : (
          <button className="loom-link" type="button" disabled={Boolean(busy)} onClick={() => void send("hint")}>Give me a hint</button>
        )}
        <button className="loom-link" type="button" disabled={Boolean(busy)} onClick={() => void submit(true)}>
          {following ? "I don’t know this part" : "I have no idea"}
        </button>
      </div>
    </form>
  );
}

function CheckingStep({ answer, busy, onCheck }: { answer: string; busy: string; onCheck?: () => void }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!busy) return;
    const timer = window.setTimeout(() => setSlow(true), 6000);
    return () => { window.clearTimeout(timer); setSlow(false); };
  }, [busy]);
  return (
    <section>
      <p className="loom-quiet">You said</p>
      <Said answer={answer} />
      {busy ? (
        <div className="loom-reading" role="status">
          <span className="loom-shuttle" aria-hidden="true" />
          <p>{slow ? "Still reading. Your answer is saved." : "Reading your answer…"}</p>
        </div>
      ) : (
        <div className="loom-reading">
          <p>Your answer is saved, but we did not finish checking it.</p>
          <button className="loom-button" type="button" onClick={onCheck}>Check it now</button>
        </div>
      )}
    </section>
  );
}

/** The learner's words are the largest thing on the screen. */
function Said({ answer, quote = "" }: { answer: string; quote?: string }) {
  const [before, marked, after] = splitQuote(answer, quote);
  return (
    <p className={answer.length > 180 ? "loom-said loom-said-long" : "loom-said"}>
      {before}{marked ? <mark>{marked}</mark> : null}{after}
    </p>
  );
}

function FeedbackStep({
  session,
  feedback,
  busy,
  send,
  onContinue,
}: {
  session: PracticeSession;
  feedback: Feedback;
  busy: string;
  send: Send;
  onContinue: () => void;
}) {
  const [disagreeing, setDisagreeing] = useState(false);
  const sure = confidenceWord(feedback.confidence);
  const judged = ["solved", "missed", "incomplete"].includes(feedback.outcome);
  return (
    <article>
      {feedback.outcome === "no_attempt" ? (
        <h1 className="loom-question">Not knowing is a fine place to start. Here is how someone could answer.</h1>
      ) : (
        <>
          <p className="loom-quiet loom-spread">
            <span>You said</span>
            {sure ? <span className="loom-mono">You were {sure}</span> : null}
          </p>
          <Said answer={session.answer} quote={feedback.outcome === "missed" ? feedback.quote : ""} />
        </>
      )}
      <Verdict session={session} feedback={feedback} />
      {feedback.disputed ? (
        <p className="loom-note" role="status">Noted. This answer will not count against you, and a person will look at it.</p>
      ) : null}
      <div className="loom-actions loom-actions-end">
        {feedback.canRecheck ? (
          <button className="loom-button" type="button" disabled={Boolean(busy)} onClick={() => void send("check")}>Check it again</button>
        ) : null}
        <button
          className={feedback.canRecheck ? "loom-link" : "loom-button"}
          type="button"
          disabled={Boolean(busy)}
          onClick={onContinue}
        >
          {feedback.next === "case" ? "Try a new problem" : "Finish"}
        </button>
        {judged && !feedback.disputed && !disagreeing ? (
          <button className="loom-link" type="button" onClick={() => setDisagreeing(true)}>I disagree</button>
        ) : null}
      </div>
      {disagreeing && !feedback.disputed ? (
        <Disagree
          busy={busy}
          onCancel={() => setDisagreeing(false)}
          onSend={(note) => void send("disputes", { diagnosisId: feedback.diagnosisId, note })}
        />
      ) : null}
    </article>
  );
}

function Verdict({ session, feedback }: { session: PracticeSession; feedback: Feedback }) {
  const fullAnswer = <p>{feedback.fullAnswer}</p>;
  const pair = (left: ReactNode, right: ReactNode) => (
    <div className="loom-fix"><section>{left}</section><section>{right}</section></div>
  );
  switch (feedback.outcome) {
    case "missed":
      return (
        <>
          {pair(
            <><h2>The break</h2><p>{feedback.break}</p></>,
            <>
              <h2 className="loom-mend">The mend</h2>
              <p>{feedback.mend}</p>
              {feedback.sources.map((source) => (
                <p className="loom-mono" key={source.url}>
                  <a href={source.url} target="_blank" rel="noreferrer">{source.title}</a>
                </p>
              ))}
            </>,
          )}
          <details className="loom-more"><summary>See a full answer</summary>{fullAnswer}</details>
        </>
      );
    case "solved":
      return pair(
        <><h2>That holds</h2><p>{feedback.next === "close" ? "There is nothing to fix." : "You got there with some help. Try the idea once more without it."}</p></>,
        <><h2>How we would say it</h2>{fullAnswer}</>,
      );
    case "incomplete":
      return pair(
        <><h2>Still missing</h2>{feedback.missing.map((question) => <p key={question}>{question}</p>)}</>,
        <><h2>A full answer</h2>{fullAnswer}</>,
      );
    case "no_attempt":
      return (
        <div className="loom-fix loom-fix-one">
          <section>
            <p className="loom-soft">{session.case.prompt}</p>
            <h2>A full answer</h2>
            {fullAnswer}
          </section>
        </div>
      );
    default:
      return pair(
        feedback.unavailable
          ? <><h2>We could not check this</h2><p>Something failed on our side. Your answer is saved and it does not count against you.</p></>
          : <><h2>We are not sure about this one</h2><p>We read your answer twice and the readings disagree. We would rather say so than guess.</p></>,
        <><h2>Compare it yourself</h2>{fullAnswer}</>,
      );
  }
}

function Disagree({
  busy,
  onSend,
  onCancel,
}: {
  busy: string;
  onSend: (note: string) => void;
  onCancel: () => void;
}) {
  const [note, setNote] = useState("");
  return (
    <form
      className="loom-disagree"
      onSubmit={(event) => { event.preventDefault(); onSend(note.trim()); }}
    >
      <label htmlFor="disagree-note">What did we get wrong? You can leave this empty.</label>
      <textarea
        id="disagree-note"
        rows={2}
        maxLength={1000}
        value={note}
        autoFocus
        onChange={(event) => setNote(event.target.value)}
      />
      <p className="loom-quiet">A person at Learnloom will read your answer and this note.</p>
      <div className="loom-actions">
        <button className="loom-button" type="submit" disabled={Boolean(busy)}>Send</button>
        <button className="loom-link" type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

type Closing = { title: string; text: string };

const firstClosings: Record<Summary["result"], Closing> = {
  unaided: { title: "You already had this one.", text: "You solved it with no help, so we skipped the lesson." },
  helped: { title: "You can do this with a little help.", text: "The next step is doing it with none." },
  mended: { title: "You missed it, then you mended it.", text: "The second problem was new to you and you solved it." },
  missed: { title: "This one still has a gap.", text: "Now you know exactly where it is, which most study never tells you." },
  unjudged: { title: "We could not judge this one fairly.", text: "Your answers are saved and nothing was marked against you." },
};

const returnClosings: Record<Summary["result"], Closing> = {
  ...firstClosings,
  unaided: { title: "You still have it.", text: "That was a new problem, from memory, with no help." },
  helped: { title: "Nearly there.", text: "You needed a little help, so it comes back before the gap gets longer." },
  missed: { title: "This one slipped.", text: "That is normal, and finding out is the point. It comes back soon with a new problem." },
};

/** What happens to this skill next, in one sentence. */
function whatNext(session: PracticeSession, summary: Summary) {
  if (summary.held) return <>You passed the <b>one-month test</b> with no help. We will not ask again.</>;
  if (!summary.nextDueAt) return <>You have seen <b>every problem we have</b> for this skill, so it will not come back for now.</>;
  const when = <b>{formatWhen(summary.nextDueAt)}</b>;
  return session.stage === 0
    ? <>Getting it right today is not the same as keeping it. It comes back {when} with a problem you have not seen.</>
    : <>It comes back {when} with another new problem.</>;
}

function SummaryStep({
  session,
  summary,
  busy,
  onNext,
}: {
  session: PracticeSession;
  summary: Summary;
  busy: string;
  onNext: () => void;
}) {
  const closing = (session.stage > 0 ? returnClosings : firstClosings)[summary.result];
  return (
    <article>
      <h1 className="loom-closing">{closing.title}</h1>
      <p className="loom-lede">{closing.text}</p>
      <div className={`loom-cases ${summary.cases.length > 1 ? "loom-cases-two" : ""}`}>
        {summary.cases.map((item) => {
          const [before, marked, after] = splitQuote(item.answer, item.quote);
          return (
            <section key={item.prompt}>
              <h2>{item.setting}</h2>
              <p className="loom-soft">{item.prompt}</p>
              <p className="loom-words">
                {item.answer ? <>“{before}{marked ? <mark>{marked}</mark> : null}{after}”</> : "You said you had no idea."}
              </p>
            </section>
          );
        })}
      </div>
      <ClothCanvas rows={[[summary.result === "unjudged" ? "bare" : summary.result]]} height={72} />
      <p className="loom-lede loom-small">
        <b>{formatMinutes(summary.activeSeconds)}</b> of work on <b>{session.skill.name}</b>. {whatNext(session, summary)}
      </p>
      <div className="loom-actions">
        {summary.held ? <a className="loom-button" href={`/practice/receipt/${session.skill.id}`}>See your receipt</a> : null}
        <button className={summary.held ? "loom-link" : "loom-button"} type="button" disabled={Boolean(busy)} onClick={onNext}>What’s next</button>
        <a className="loom-link" href="/">See your cloth</a>
      </div>
    </article>
  );
}
