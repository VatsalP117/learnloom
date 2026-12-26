import "@fontsource-variable/geist/index.css";
import "@fontsource-variable/geist-mono/index.css";
import "../practice/loom.css";
import "./landing.css";
import { useEffect, useRef, useState } from "react";
import { appOrigin } from "../config";
import Cloth, { ClothCanvas } from "../practice/Cloth";
import type { ClothRow } from "../practice/clothData";
import { AnswerStep, CheckingStep, Judgement, type Send } from "../practice/steps";
import type { PracticeSession } from "../practice/types";
import { useActiveSeconds } from "../practice/useActiveSeconds";
import { trialQuestion } from "./question";
import { newTrialToken, sendTrial } from "./trial";

const fresh: PracticeSession = {
  id: "landing", subject: "Judging A/B test results", skill: { id: "p-values", name: "p-values" },
  step: "answer", stage: 0, position: 1, case: { setting: "Website", prompt: trialQuestion },
  hint: "", followUp: "", answer: "", feedback: null, summary: null, maxAnswerLength: 1999,
};

export default function LandingPage() {
  const [token] = useState(newTrialToken);
  const [session, setSession] = useState(fresh);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [submission, setSubmission] = useState<Record<string, unknown>>({});
  const active = useActiveSeconds();
  const trialRef = useRef<HTMLElement>(null);

  const send: Send = async (action, body = submission) => {
    if (busy) return false;
    setBusy(action);
    setError("");
    setSubmission(body);
    try {
      setSession(await sendTrial(token, body));
      active.reset();
      return true;
    } catch (cause) {
      setError((cause as Error).message);
      return false;
    } finally {
      setBusy("");
    }
  };

  // Once someone answers, their answer is the page.
  const started = Boolean(busy) || session !== fresh;
  const screen = `${started}-${session.step}-${session.followUp}`;
  const firstScreen = useRef(screen);
  useEffect(() => {
    if (firstScreen.current === screen) return;
    firstScreen.current = "";
    if (!started) return;
    window.scrollTo({ top: 0 });
    trialRef.current?.focus({ preventScroll: true });
  }, [screen, started]);

  return (
    <div className="loom loom-landing">
      <header className="loom-bar">
        <a className="loom-logo" href="/">Learnloom</a>
        <nav aria-label="Main">
          <a className="loom-wide" href="#how-it-works">How it works</a>
          <a href="/evidence">The evidence</a>
          <a href={`${appOrigin}/sign-in`}><b>Sign in</b></a>
        </nav>
      </header>
      <main className="loom-main">
        <section className={started ? "loom-hero loom-hero-started" : "loom-hero"}>
          {started ? null : (
            <div>
              <h1>Everything got faster. Except learning.</h1>
              <p className="loom-lede">Learnloom finds the <b>one thing you have wrong</b>, fixes only that, and checks that you <b>still know it a month later</b>.</p>
            </div>
          )}
          <section className="loom-try" ref={trialRef} tabIndex={-1} aria-label="Try a question">
            {error ? <p className="loom-error" role="alert">{error}</p> : null}
            <Trial session={session} busy={busy} token={token} send={send} readSeconds={active.read} />
          </section>
        </section>
      </main>
      {started ? null : <><Threads /><Story /></>}
      <Foot />
    </div>
  );
}

export function Trial({ session, busy, token, send, readSeconds }: {
  session: PracticeSession;
  busy: string;
  token: string;
  send: Send;
  readSeconds: () => number;
}) {
  const { feedback } = session;
  if (busy === "check") return <CheckingStep answer={session.answer} busy={busy} />;
  if (session.step === "answer") {
    return <AnswerStep key={session.followUp} session={session} busy={busy} send={send} readSeconds={readSeconds} canHint={false} heading="h2" />;
  }
  if (!feedback) return <CheckingStep answer={session.answer} busy={busy} onCheck={() => void send("check")} />;
  const knewIt = feedback.next === "close";
  return (
    <article>
      <Judgement session={session} feedback={feedback} />
      <div className="loom-carry">
        <p>
          {knewIt
            ? <><b>This one is yours already.</b> Seven more skills are waiting, and this one comes back to check you kept it.</>
            : <><b>Now see if it sticks.</b> The next problem needs the same idea in a different place.</>}
        </p>
        <div className="loom-actions">
          {feedback.canRecheck ? (
            <button className="loom-button" type="button" disabled={Boolean(busy)} onClick={() => void send("check")}>Check it again</button>
          ) : null}
          <a className={feedback.canRecheck ? "loom-link" : "loom-button"} href={`${appOrigin}/sign-up#try=${token}`}>Keep this and go on</a>
          <a className="loom-link" href={`${appOrigin}/sign-in#try=${token}`}>I have an account</a>
        </div>
        <p className="loom-quiet loom-hint">You need a free account for the next part. Your answer comes with you. If you stop here, we delete it after seven days.</p>
      </div>
    </article>
  );
}

const example = { answer: "Yes, ship it. p is 0.04, so there’s ", quote: "only a 4% chance this is luck", end: "." };

const exampleSkills = [
  "p-values", "Sample size", "Peeking", "Effect size", "Many comparisons",
  "Confounding", "Base rates", "The right metric",
].map((name) => ({ id: name, name }));
const exampleRows: ClothRow[] = [
  { day: "2027-01-04", cells: ["missed", "helped", "bare", "bare", "bare", "bare", "bare", "bare"] },
  { day: "2027-01-06", cells: ["unaided", "missed", "mended", "unaided", "bare", "bare", "bare", "bare"] },
  { day: "2027-01-13", cells: ["unaided", "unaided", "helped", "unaided", "missed", "mended", "bare", "bare"] },
  { day: "2027-02-05", cells: ["unaided", "unaided", "unaided", "unaided", "unaided", "unaided", "helped", "missed"] },
];

/** The one decorative cloth. Home shows the learner's own. */
function Threads() {
  return (
    <div className="loom-threads">
      <ClothCanvas
        rows={[
          ["unaided", "unaided", "unaided", "unaided", "unaided", "unaided", "unaided", "unaided", "unaided"],
          ["unaided", "unaided", "mended", "unaided", "unaided", "unaided", "missed", "unaided", "unaided"],
          ["unaided", "unaided", "unaided", "unaided", "unaided", "unaided", "unaided", "unaided", "unaided"],
        ]}
        height={150}
        thread={10}
      />
    </div>
  );
}

function Story() {
  return (
    <div className="loom-story">
      <section id="how-it-works">
        <h2>You answer first. We teach only what you need.</h2>
        <p className="loom-quiet">A common wrong answer to the question above.</p>
        <p className="loom-said">{example.answer}<mark>{example.quote}</mark>{example.end}</p>
        <div className="loom-fix">
          <section>
            <h3>The break</h3>
            <p>We mark the exact words where the reasoning goes wrong. Here, the p-value was read as the chance that the result is luck. The test never measures that.</p>
          </section>
          <section>
            <h3 className="loom-mend">The mend</h3>
            <p>If B did nothing at all, you would still see a gap this big in about 4 of 100 tests. That is all 0.04 says. Then you try it on a new problem.</p>
          </section>
        </div>
        <ol className="loom-days">
          <li><b>Day 2</b><span>A question you have not seen, from memory.</span></li>
          <li><b>Day 7</b><span>Another one, somewhere else.</span></li>
          <li><b>Day 30</b><span>The real test. Pass it with no help and you keep a receipt of both answers.</span></li>
        </ol>
      </section>
      <section>
        <h2>You can see what you kept.</h2>
        <p className="loom-lede">Your answers weave a cloth. <b>Misses stay in it, and so do repairs.</b> There are no streaks or points, because showing up is not the same as knowing. This one is an example.</p>
        <Cloth skills={exampleSkills} rows={exampleRows} />
      </section>
      <section className="loom-pair">
        <div>
          <h2>What is slow about learning, and what is not.</h2>
          <p className="loom-lede">You lose time on things you already know, on not knowing what you misunderstand, and on never being asked again. <b>We cut those.</b></p>
          <p className="loom-lede">Effort, sleep and days in between cannot be cut, <b>so we do not pretend to</b>. We have not yet shown that this is faster than ordinary study. We plan to test it and publish the result.</p>
          <p><a className="loom-link" href="/evidence">Read the evidence and its limits</a></p>
        </div>
        <div>
          <h2>Free while in beta.</h2>
          <p className="loom-lede">No card and no trial clock. Practice covers <b>one subject for now, judging A/B test results</b>, with eight skills. The questions were written with AI, and an expert has not reviewed them yet.</p>
          <p className="loom-lede">You can also get <b>sourced reading on a subject you choose</b>, up to three at a time.</p>
          <p className="loom-actions"><a className="loom-button" href={`${appOrigin}/sign-up`}>Make a free account</a></p>
        </div>
      </section>
    </div>
  );
}

function Foot() {
  return (
    <footer className="loom-foot">
      <span>Learnloom</span>
      <nav aria-label="More">
        <a href="/evidence">The evidence</a>
        <a href="/guides">Guides</a>
        <a href="/privacy">Privacy</a>
        <a href="/terms">Terms</a>
        <a href="mailto:support@learnloom.blog">Contact</a>
      </nav>
    </footer>
  );
}
