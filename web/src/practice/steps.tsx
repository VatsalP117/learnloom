import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { confidenceWord, splitQuote } from "./clothData";
import type { Feedback, PracticeSession } from "./types";

const confidences = [
  { value: 20, label: "Guessing" },
  { value: 50, label: "Leaning" },
  { value: 80, label: "Fairly sure" },
  { value: 95, label: "Certain" },
];

export type Send = (action: string, body?: Record<string, unknown>) => Promise<boolean>;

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

export function AnswerStep({
  session,
  busy,
  send,
  readSeconds,
  canHint = true,
  heading: Heading = "h1",
}: {
  session: PracticeSession;
  busy: string;
  send: Send;
  readSeconds: () => number;
  canHint?: boolean;
  /** The landing page already has its own h1. */
  heading?: "h1" | "h2";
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
          <Heading className="loom-question" id="question">
            <span className="loom-soft">One part is missing.</span> {session.followUp}
          </Heading>
          <details className="loom-more"><summary>Show the problem again</summary><p>{session.case.prompt}</p></details>
        </>
      ) : (
        <>
          {session.stage > 0 ? <p className="loom-quiet">From memory. {session.skill.name}.</p> : null}
          {session.position > 1 ? <p className="loom-quiet">The same idea in a new place. {session.case.setting}.</p> : null}
          <Heading className="loom-question" id="question">{session.case.prompt}</Heading>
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
        {session.hint || following || !canHint ? null : (
          <button className="loom-link" type="button" disabled={Boolean(busy)} onClick={() => void send("hint")}>Give me a hint</button>
        )}
        <button className="loom-link" type="button" disabled={Boolean(busy)} onClick={() => void submit(true)}>
          {following ? "I don’t know this part" : "I have no idea"}
        </button>
      </div>
    </form>
  );
}

export function CheckingStep({ answer, busy, onCheck }: { answer: string; busy: string; onCheck?: () => void }) {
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

/** What the learner said, and what we found in it. */
export function Judgement({ session, feedback }: { session: PracticeSession; feedback: Feedback }) {
  const sure = confidenceWord(feedback.confidence);
  return (
    <>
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
    </>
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
