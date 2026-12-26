import { useMemo, useState } from "react";
import LearningShell, { AtelierError, AtelierLoading } from "./LearningShell";
import { apiJSON } from "./api";
import { invalidateWorkspaceCache, useWorkspace } from "./useWorkspace";

export default function ReviewPage() {
  const workspace = useWorkspace();
  const [activeIndex, setActiveIndex] = useState(0);
  const [contextOpen, setContextOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [assessmentError, setAssessmentError] = useState("");

  const queue = useMemo(
    () => {
      const lessonsByID = new Map(workspace.lessons.map((lesson) => [lesson.id, lesson]));
      return workspace.reviews.map((review) => {
        const lesson = lessonsByID.get(review.issueId);
        return {
          ...review,
          issueId: review.issueId,
          newsletter: lesson?.newsletter,
          issue: lesson,
        };
      });
    },
    [workspace.lessons, workspace.reviews],
  );
  const due = queue;
  const active = due[activeIndex % Math.max(due.length, 1)];

  async function assess(assessment) {
    if (!active || busy) return;
    setBusy(true);
    setAssessmentError("");
    try {
      await apiJSON(`/api/reviews/${encodeURIComponent(active.id)}/assess`, {
        method: "POST",
        body: {
          assessment,
          idempotencyKey: crypto.randomUUID(),
        },
      });
      setContextOpen(false);
      setActiveIndex(0);
      invalidateWorkspaceCache();
      await workspace.reload();
    } catch (requestError) {
      setAssessmentError(
        requestError instanceof Error
          ? requestError.message
          : "That could not be saved.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <LearningShell active="Reading">
      <section className="loom-page review-page">
        <header className="loom-heading-page">
          <h1>Answer from memory</h1>
          <p>These come from lessons you have finished. Answer before you look back.</p>
        </header>

        {workspace.loading ? <AtelierLoading label="Finding your questions…" /> : null}
        {workspace.error ? <AtelierError message={workspace.error} onRetry={workspace.reload} /> : null}

        {!workspace.loading && !workspace.error && !active ? (
          <section className="review-complete">
            <h2>Nothing to answer today.</h2>
            <p>Questions come back a few days after you finish a lesson.</p>
            <a href="/reading">Back to reading </a>
          </section>
        ) : null}

        {active ? (
          <div className="review-layout">
            <article className="review-card">
              <p className="loom-label">{active.newsletter?.name ?? "Recent lesson"}</p>
              <h2>{active.prompt}</h2>
              <p className="review-instruction">
                Say it out loud or write it down. Then look at the answer and say how close you were.
              </p>
              {!contextOpen ? (
                <button
                  className="loom-button"
                  type="button"
                  onClick={() => setContextOpen(true)}
                >
                  Show the answer
                </button>
              ) : (
                <div className="review-context">
                  <span>What it was about</span>
                  <p>{active.objective}</p>
                  <div className="review-rubric">
                    <span>A good answer</span>
                    <p>{active.answerRubric}</p>
                  </div>
                  <a href={`/issues/${encodeURIComponent(active.issueId)}`}>
                    Open the lesson
                  </a>
                  <div className="review-assessment">
                    <button type="button" disabled={busy} onClick={() => assess("needs_work")}>
                       Missed it
                    </button>
                    <button type="button" disabled={busy} onClick={() => assess("partial")}>
                      Part of it
                    </button>
                    <button type="button" disabled={busy} onClick={() => assess("solid")}>
                       Got it
                    </button>
                  </div>
                  {assessmentError ? <p role="alert">{assessmentError}</p> : null}
                </div>
              )}
            </article>

            <aside className="review-summary">
              <article>
                <strong>{due.length} due now</strong>
                <span>Your choice decides when each one comes back.</span>
              </article>
            </aside>
          </div>
        ) : null}
      </section>
    </LearningShell>
  );
}
