import { useCallback, useEffect, useState } from "react";
import CalmLoader from "./CalmLoader";
import LearningShell, { AtelierError } from "./LearningShell";
import { apiJSON } from "./api";
import { firstLessonPreparation } from "./preparation";
import type { Newsletter, NewsletterDetailResponse } from "./types";

export default function FirstLessonWelcome({ newsletterId }) {
  const [snapshot, setSnapshot] = useState<NewsletterDetailResponse | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async ({ signal }: { signal?: AbortSignal } = {}) => {
    try {
      const result = await apiJSON<NewsletterDetailResponse>(
        `/api/newsletters/${encodeURIComponent(newsletterId)}`,
        { signal },
      );
      setSnapshot(result);
      setError("");
    } catch (requestError) {
      if (requestError.name !== "AbortError") setError(requestError.message);
    }
  }, [newsletterId]);

  const issues = snapshot?.issues ?? [];
  const generated = issues.find((issue) => issue.status === "generated");
  const awaitingApproval = issues.find((issue) => issue.status === "awaiting_approval");
  const waiting = issues.some((issue) => ["queued", "generating"].includes(issue.status));

  useEffect(() => {
    const controller = new AbortController();
    void load({ signal: controller.signal });
    return () => controller.abort();
  }, [load]);

  useEffect(() => {
    if (!waiting || generated || awaitingApproval) return undefined;
    const interval = window.setInterval(() => void load(), 5000);
    return () => window.clearInterval(interval);
  }, [awaitingApproval, generated, load, waiting]);

  useEffect(() => {
    if (!snapshot?.newsletter || (!waiting && !awaitingApproval)) return undefined;
    const recordExit = () => {
      void apiJSON(
        `/api/newsletters/${encodeURIComponent(snapshot.newsletter.id)}/preparation-wait-exited`,
        { method: "POST", keepalive: true },
      ).catch(() => {});
    };
    window.addEventListener("pagehide", recordExit, { once: true });
    return () => window.removeEventListener("pagehide", recordExit);
  }, [awaitingApproval, snapshot, waiting]);

  const plan = snapshot?.newsletter ? orientationPlan(snapshot.newsletter) : null;

  async function enableEmail() {
    if (!snapshot?.newsletter) return;
    setBusy("email");
    setError("");
    try {
      await apiJSON(
        `/api/newsletters/${encodeURIComponent(snapshot.newsletter.id)}/delivery`,
        { method: "POST", body: { enabled: true } },
      );
      await load();
      setNotice("We’ll email this lesson and future lessons in this path when they are ready.");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy("");
    }
  }

  async function leaveSafely() {
    if (snapshot?.newsletter && (waiting || awaitingApproval)) {
      await apiJSON(
        `/api/newsletters/${encodeURIComponent(snapshot.newsletter.id)}/preparation-wait-exited`,
        { method: "POST" },
      ).catch(() => {});
    }
    window.location.assign("/reading");
  }

  if (!snapshot && !error) {
    return <CalmLoader label="Opening your subject…" detail="" />;
  }

  if (!snapshot?.newsletter) {
    return (
      <LearningShell active="Reading">
        <section className="loom-page first-welcome-page"><AtelierError message={error || "This subject could not be opened."} onRetry={load} /></section>
      </LearningShell>
    );
  }

  const newsletter = snapshot.newsletter;
  return (
    <LearningShell active="Reading">
      <section className="loom-page first-welcome-page">
        {error ? <AtelierError message={error} onRetry={load} /> : null}
        <header className="first-welcome-hero">
          <h1>{generated ? "Your first lesson is ready." : awaitingApproval ? "Your sources are ready." : "We are writing your first lesson."}</h1>
          <p>
            {generated
              ? "Read it when you have a few minutes."
              : awaitingApproval
                ? "You asked to see them first. Change any you like, then approve them."
                : firstLessonPreparation.explanation}
          </p>
          <div className="first-welcome-actions">
            {generated ? (
              <a className="loom-button" href={lessonHref(generated.id)}>Read it </a>
            ) : awaitingApproval ? (
              <a className="loom-button" href={`/newsletters/${encodeURIComponent(newsletter.id)}#source-portfolio`}>Check the sources </a>
            ) : (
              <button className="loom-button" type="button" onClick={leaveSafely}>Leave it running </button>
            )}
            <a href={`/newsletters/${encodeURIComponent(newsletter.id)}`}>Change this subject </a>
          </div>
        </header>

        {notice ? <div className="loom-notice" role="status"><span>{notice}</span></div> : null}

        <div className="first-welcome-grid">
          <article className="welcome-plan-card">
            <p className="loom-label">What we plan to cover</p>
            <h2>{plan.title}</h2>
            <p>{plan.objective}</p>
            <ol>
              {plan.concepts.map((concept, index) => (
                <li key={concept}><span>{index + 1}</span><strong>{concept}</strong></li>
              ))}
            </ol>
            <small>This can change once we have read the sources.</small>
          </article>

          <aside className="welcome-preflight">
            <h2>{generated ? "Before you read, try these." : "While you wait, try these."}</h2>
            <p>Answer them without looking anything up. Trying first makes the lesson easier to learn from, even when you get it wrong.</p>
            <ul>
              <li>How do you think it works?</li>
              <li>What would change your mind?</li>
              <li>Where would the simple explanation stop working?</li>
            </ul>
            <small>Compare your answers with the lesson afterwards.</small>
          </aside>
        </div>

        <section className="welcome-status" aria-live="polite">
          <div>
            <strong>Subject</strong>
            <small>{newsletter.learnerGoal}</small>
          </div>
          <div>
            <strong>Sources</strong>
            <small>{awaitingApproval ? "Ready for you to check" : generated ? "Chosen" : "Being found"}</small>
          </div>
          <div>
            <strong>First lesson</strong>
            <small>{generated ? "Ready" : "Not started yet"}</small>
          </div>
        </section>

        {!generated && !newsletter.emailEnabled ? (
          <section className="welcome-notification">
            <div><strong>Want an email when it is ready?</strong><small>This also turns on email for later lessons in this subject.</small></div>
            <button type="button" disabled={busy === "email" || !snapshot.resendConfigured} onClick={enableEmail}>
              {snapshot.resendConfigured ? busy === "email" ? "Enabling…" : "Email me" : "Email is off"}
            </button>
          </section>
        ) : null}
      </section>
    </LearningShell>
  );
}

export function orientationPlan(newsletter: Newsletter) {
  const topic = boundedOrientationText(newsletter.topic, 90);
  const objective = newsletter.learnerLevel === "beginner"
    ? "Learn the basics, how it works, and the usual mistakes."
    : newsletter.learnerLevel === "advanced"
      ? "Test the usual explanation, compare the evidence, and find where it fails."
      : "Explain how it works, check the evidence, and know its limits.";
  return {
    title: `${topic.charAt(0).toUpperCase()}${topic.slice(1)}`,
    objective,
    concepts: [
      "What it is and what it is not",
      "How it works",
      "How good the evidence is, and who disagrees",
      newsletter.learnerGoal ? `Using it to: ${boundedOrientationText(newsletter.learnerGoal, 100)}` : "Where it is useful and where it fails",
    ],
  };
}

function boundedOrientationText(value: string, maximum: number) {
  const clean = value.trim();
  const runes = Array.from(clean);
  return runes.length <= maximum
    ? clean
    : `${runes.slice(0, maximum - 1).join("").trim()}…`;
}

function lessonHref(issueId: string) {
  return `/issues/${encodeURIComponent(issueId)}`;
}
