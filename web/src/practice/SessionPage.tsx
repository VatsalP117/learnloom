import { useCallback, useEffect, useRef, useState } from "react";
import { APIError, apiJSON } from "../api";
import { ClothCanvas } from "./Cloth";
import { formatMinutes, formatWhen, splitQuote } from "./clothData";
import { Bar } from "./Bar";
import { Problem } from "./PracticeApp";
import { AnswerStep, CheckingStep, Judgement, type Send } from "./steps";
import type { Feedback, PracticeSession, Summary } from "./types";
import { useActiveSeconds } from "./useActiveSeconds";

export function openSession(skillId = "") {
  return apiJSON<PracticeSession>("/api/practice/sessions", {
    method: "POST",
    body: { skillId, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC" },
  });
}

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
  const judged = ["solved", "missed", "incomplete"].includes(feedback.outcome);
  return (
    <article>
      <Judgement session={session} feedback={feedback} />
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
