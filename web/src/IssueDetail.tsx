import { useCallback, useEffect, useRef, useState } from "react";
import CalmLoader from "./CalmLoader";
import { AtelierError } from "./LearningShell";
import { apiFetch, apiJSON } from "./api";
import { normalizeDossier } from "./dossierView";
import { lessonState, updateLessonState } from "./learningState";
import {
  canRevealRetrieval,
  initialRetrievalState,
  resumeLessonProgress,
  type LessonRetrievalResponse,
  type RetrievalResponseState,
} from "./lessonSession";
import type { IssueModerationResponse } from "./types";
import {
  handleReaderReturnClick,
  parseReaderReturnState,
  type ReaderReturnState,
} from "./readerReturn";

interface NoteDraft {
  kind: "note" | "question" | "highlight";
  anchorType: "lesson" | "claim" | "source" | "section";
  anchorId: string;
  body: string;
  quotedText: string;
}

interface LessonNavigationLink {
  issueId: string;
  title: string;
  createdAt: string;
}

interface LessonNavigation {
  previous: LessonNavigationLink | null;
  next: LessonNavigationLink | null;
  nextReviewAt: string | null;
}

interface IssueDetailSnapshot {
  issue: any;
  newsletter: any;
  dossier: any;
  sources: any[];
  feedback: any;
  notes: any[];
  lessonProgress?: {
    progress: number;
    completedAt?: string;
    updatedAt: string;
  } | null;
  retrievals?: LessonRetrievalResponse[];
  navigation?: LessonNavigation;
  site?: {
    visibility: string;
    searchIndexing: boolean;
  } | null;
}

const emptyRetrievalResponse: RetrievalResponseState = {
  response: "",
  skipped: false,
  revealed: false,
  busy: false,
  saving: false,
  error: "",
};

export default function IssueDetail({ issueId }) {
  const [snapshot, setSnapshot] = useState<IssueDetailSnapshot | null>(null);
  const [error, setError] = useState("");
  const returnState: ReaderReturnState | null =
    typeof window === "undefined"
      ? null
      : parseReaderReturnState(window.history.state);
  const [progress, setProgress] = useState(() => lessonState(issueId).progress ?? 0);
  const [completionError, setCompletionError] = useState("");
  const latestProgress = useRef(progress);
  const renderedProgress = useRef(Math.round(progress));
  const persistedProgress = useRef(Math.floor(progress));

  useEffect(() => {
    const controller = new AbortController();
    apiJSON<IssueDetailSnapshot>(`/api/issues/${encodeURIComponent(issueId)}`, {
      signal: controller.signal,
    })
      .then((nextSnapshot) => {
        setSnapshot(nextSnapshot);
        const savedProgress = resumeLessonProgress(
          lessonState(issueId).progress ?? 0,
          nextSnapshot.lessonProgress?.progress ?? 0,
        );
        latestProgress.current = savedProgress;
        renderedProgress.current = Math.round(savedProgress);
        persistedProgress.current = Math.floor(savedProgress);
        setProgress(savedProgress);
        void apiJSON(`/api/issues/${encodeURIComponent(issueId)}/opened`, {
          method: "POST",
        }).catch(() => {
          // Activation measurement must never interrupt reading.
        });
      })
      .catch((requestError) => {
        if (requestError.name !== "AbortError") setError(requestError.message);
      });
    return () => controller.abort();
  }, [issueId]);

  useEffect(() => {
    const savedProgress = snapshot?.lessonProgress?.progress ?? 0;
    if (savedProgress < 1 || savedProgress >= 100) return undefined;
    const frame = window.requestAnimationFrame(() => {
      const available = document.documentElement.scrollHeight - window.innerHeight;
      if (available > 0) {
        window.scrollTo({ top: available * (savedProgress / 100) });
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [snapshot?.lessonProgress?.progress]);

  useEffect(() => {
    if (!snapshot?.issue?.title) return undefined;
    document.title = `${snapshot.issue.title} · Learnloom`;
    return () => {
      document.title = "Learnloom";
    };
  }, [snapshot?.issue?.title]);

  useEffect(() => {
    let frame = 0;
    function measure() {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        // Scrolling the question before the lesson is not reading it.
        if (!document.getElementById("retrieval")) return;
        const available = document.documentElement.scrollHeight - window.innerHeight;
        if (available <= 0) return;
        const next = Math.round(
          Math.min(100, Math.max(0, (window.scrollY / available) * 100)),
        );
        latestProgress.current = next;
        if (next === renderedProgress.current) return;
        renderedProgress.current = next;
        setProgress(next);
      });
    }
    window.addEventListener("scroll", measure, { passive: true });
    measure();
    return () => {
      window.removeEventListener("scroll", measure);
      if (frame) window.cancelAnimationFrame(frame);
      void persistLessonProgress(issueId, latestProgress.current);
      updateLessonState(issueId, {
        progress: Math.max(lessonState(issueId).progress ?? 0, latestProgress.current),
        lastOpenedAt: new Date().toISOString(),
      });
    };
  }, [issueId]);

  useEffect(() => {
    const next = Math.min(99, Math.floor(progress));
    if (next < 1 || next <= persistedProgress.current) return undefined;
    const timeout = window.setTimeout(() => {
      persistedProgress.current = next;
      void persistLessonProgress(issueId, next);
    }, 1500);
    return () => window.clearTimeout(timeout);
  }, [issueId, progress]);

  if (!snapshot && !error) {
    return <CalmLoader label="Opening your lesson…" detail="" />;
  }
  if (error) {
    return <div className="loom loom-page reader-loading-page"><div className="reader-loading"><AtelierError message={error} /></div></div>;
  }

  return (
    <LessonReader
      {...snapshot}
      dossier={normalizeDossier(snapshot.dossier, snapshot.newsletter)}
      returnState={returnState}
      progress={progress}
      completionError={completionError}
      onComplete={async () => {
        setCompletionError("");
        try {
          await apiJSON(`/api/issues/${encodeURIComponent(issueId)}/complete`, {
            method: "POST",
          });
        } catch (requestError) {
          setCompletionError(
            requestError instanceof Error
              ? requestError.message
              : "The lesson could not be marked complete.",
          );
          return false;
        }
        latestProgress.current = 100;
        renderedProgress.current = 100;
        setProgress(100);
        updateLessonState(issueId, {
          progress: 100,
          completed: true,
          completedAt: new Date().toISOString(),
        });
        return true;
      }}
    />
  );
}

async function persistLessonProgress(issueId: string, progress: number) {
  const next = Math.min(99, Math.floor(progress));
  if (next < 1) return;
  try {
    await apiJSON(`/api/issues/${encodeURIComponent(issueId)}/progress`, {
      method: "POST",
      body: { progress: next },
    });
  } catch {
    // Reading remains uninterrupted; local progress is retained for a later sync.
  }
}

function LessonReader({
  issue,
  dossier,
  newsletter,
  sources,
  feedback,
  notes: initialNotes = [],
  retrievals: initialRetrievals = [],
  navigation = { previous: null, next: null, nextReviewAt: null },
  lessonProgress = null,
  progress,
  completionError,
  onComplete,
  site = null,
  returnState = null,
}) {
  const [completed, setCompleted] = useState(() =>
    Boolean(lessonProgress?.completedAt || lessonState(issue.id).completed));
  const [completing, setCompleting] = useState(false);
  const [notes, setNotes] = useState(initialNotes);
  const [noteDraft, setNoteDraft] = useState<NoteDraft | null>(null);
  const questions = dossier.retrievalItems?.length ? dossier.retrievalItems : dossier.retrieval;
  const [retrievals, setRetrievals] = useState(initialRetrievals);
  const [reading, setReading] = useState(() => !askBeforeReading({
    questions,
    completed,
    answered: initialRetrievals.length > 0,
    progress: Math.max(lessonProgress?.progress ?? 0, lessonState(issue.id).progress ?? 0),
  }));
  const lessonType = dossier.lessonType
    ? `${dossier.lessonType.replace("_", " ")} lesson`
    : "Lesson";

  return (
    <div className="loom loom-page focus-reader">
      <div className="reader-progress" aria-hidden="true">
        <i style={{ width: `${progress}%` }} />
      </div>
      <header className="reader-toolbar">
        <ReaderReturnLink
          href={returnState ? returnState.href : `/newsletters/${encodeURIComponent(newsletter.id)}`}
          label={returnState ? returnState.label : newsletter.name}
        />
        <span>{Math.round(progress)}% read</span>
        <div>
          <LessonExportButton issueId={issue.id} />
        </div>
      </header>

      <article className="reader-paper">
        <header className="reader-hero">
          <div className="reader-meta">
            <span> {lessonType}</span>
            <span>{dossier.readTime} min</span>
            <span>{formatDate(issue.createdAt)}</span>
          </div>
          <p className="loom-label">{newsletter.name}</p>
          <h1>{issue.title}</h1>
          <p className="reader-deck">{dossier.deck}</p>
          <div className="reader-grounding">
            <span> {dossier.evidenceStatus === "source_bounded" ? "Uses only its sources" : "Written from its sources"}</span>
            <span>{sources.length} source{sources.length === 1 ? "" : "s"}</span>
            <span>For {({ beginner: "someone new to it", intermediate: "someone who knows the basics", advanced: "someone who knows it well" })[newsletter.learnerLevel] ?? "any level"}</span>
            {site ? <span>{readerAudienceLabel(issue, newsletter, site)}</span> : null}
          </div>
        </header>

        {!reading ? (
          <BeforeReading
            issueId={issue.id}
            question={retrievalItem(questions[0], 0)}
            onRead={(saved) => {
              if (saved) setRetrievals([saved]);
              setReading(true);
              window.scrollTo({ top: 0 });
            }}
          />
        ) : <div className="reader-layout">
          <main className="reader-content">
            <section className="reader-objective">
              <div>
                <p className="loom-label">After this you should be able to</p>
                <p>{dossier.objective}</p>
              </div>
            </section>

            {dossier.whyNow || dossier.continuityBridge ? (
              <section className="reader-orientation">
                {dossier.whyNow ? (
                  <div>
                    <p className="loom-label">Why now</p>
                    <p>{dossier.whyNow}</p>
                  </div>
                ) : null}
                {dossier.continuityBridge ? (
                  <div>
                    <p className="loom-label">How it follows on</p>
                    <p>{dossier.continuityBridge}</p>
                  </div>
                ) : null}
                {dossier.concepts?.length ? (
                  <div className="reader-concepts">
                    <p className="loom-label">What it covers</p>
                    <p>{dossier.concepts.map((concept) => <span key={concept}>{concept}</span>)}</p>
                  </div>
                ) : null}
              </section>
            ) : null}

            {dossier.sections.map((section, index) => (
              <section className="reader-section" id={`section-${index + 1}`} key={section.heading}>
                <p className="loom-label">{section.label}</p>
                <h2>{section.heading}</h2>
                {section.paragraphs.map((paragraph, paragraphIndex) => {
                  const value = typeof paragraph === "string"
                    ? { text: paragraph, sourceIds: [] }
                    : paragraph;
                  return (
                    <p key={`${section.heading}-${paragraphIndex}`}>
                      {value.text}
                      {value.sourceIds.map((sourceID) => {
                        const sourceIndex = sources.findIndex((source) => source.id === sourceID);
                        if (sourceIndex < 0) return null;
                        return (
                          <a
                            className="reader-citation"
                            href={`#source-${sourceID}`}
                            title={`See source ${sourceIndex + 1}`}
                            aria-label={`See source ${sourceIndex + 1}`}
                            key={sourceID}
                          >
                            [{sourceIndex + 1}]
                          </a>
                        );
                      })}
                    </p>
                  );
                })}
                {section.callout ? <blockquote>{section.callout}</blockquote> : null}
              </section>
            ))}

            {dossier.claims?.length ? (
              <details className="reader-evidence-appendix">
                <summary>
                  <span><strong>Check the evidence</strong><small>Each claim, where it came from, and what it does not show.</small></span>

                </summary>
                <section className="reader-claims">
                <h2>What it claims</h2>
                <div>
                  {dossier.claims.map((claim) => {
                    const claimSources = claim.sourceIds
                      .map((sourceID) => sources.find((source) => source.id === sourceID))
                      .filter(Boolean);
                    const citation = [
                      claim.text,
                      ...claimSources.map((source) => `${source.name}: ${source.url}`),
                    ].join("\n");
                    return (
                      <article key={claim.id}>
                        <p>{claim.text}</p>
                        <div>
                          {claimSources.map((source) => (
                            <a href={`#source-${source.id}`} key={source.id}>
                              {source.id}
                            </a>
                          ))}
                        </div>
                        <footer>
                          <CopyButton text={citation} label="Copy citation" />
                          <button
                            type="button"
                            onClick={() => setNoteDraft({
                              kind: "question",
                              anchorType: "claim",
                              anchorId: claim.id,
                              quotedText: claim.text,
                              body: "",
                            })}
                          >
                             Ask about this
                          </button>
                        </footer>
                      </article>
                    );
                  })}
                </div>
                {dossier.limitations?.length ? (
                  <div className="reader-appendix-limits">
                    <p className="loom-label">What it does not show</p>
                    {dossier.limitations.map((limitation) => (
                      <p key={limitation.id}>{limitation.text}</p>
                    ))}
                  </div>
                ) : null}
                <div className="reader-appendix-sources">
                  <p className="loom-label">Source notes</p>
                  {sources.map((source, index) => (
                    <article key={source.id ?? source.url}>
                      <strong>[{index + 1}] {source.name}</strong>
                      {source.summary ? <p>{source.summary}</p> : <p>No note was kept for this source.</p>}
                      <a href={source.url} target="_blank" rel="noreferrer">Open source </a>
                    </article>
                  ))}
                </div>
              </section>
              </details>
            ) : null}

            <RetrievalSection
              issueId={issue.id}
              questions={questions}
              initialResponses={retrievals}
            />

            <section className="reader-application">
              <p className="loom-label"> Try it</p>
              <p>{dossier.application}</p>
            </section>

            <LessonFeedbackPanel issueId={issue.id} initialFeedback={feedback} />

            <section className="reader-complete">
              <h2>{completed ? "Finished." : "Finished reading?"}</h2>
              <p>
                {completed
                  ? "You will be asked about it again in a few days."
                  : "Mark it finished and we will ask you about it again in a few days."}
              </p>
              {completed ? (
                <div className="reader-capability">
                  <div>
                    <p className="loom-label">What it was for</p>
                    <strong>{dossier.objective || "Explain the main idea and where it stops working."}</strong>
                  </div>
                  <div>
                    <p className="loom-label">Likely next</p>
                    <strong>{dossier.nextConcepts?.[0] || "Try the idea somewhere new."}</strong>
                  </div>
                  <div>
                    <p className="loom-label">Asked again</p>
                    <strong>{navigation.nextReviewAt
                      ? formatRelativeReview(navigation.nextReviewAt)
                      : "Now"}</strong>
                  </div>
                </div>
              ) : null}
              {!completed ? (
                <button
                  className="loom-button"
                  type="button"
                  disabled={completing}
                  onClick={async () => {
                    setCompleting(true);
                    if (!(await onComplete())) {
                      setCompleting(false);
                      return;
                    }
                    setCompleted(true);
                  }}
                >
                  {completing ? "Saving…" : "Mark as finished"}
                </button>
              ) : null}
              {completionError ? <p role="alert">{completionError}</p> : null}
              <a href={`/newsletters/${encodeURIComponent(newsletter.id)}`}>
                Back to {newsletter.name}
              </a>
              <div className="reader-adjacent">
                {navigation.previous ? (
                  <a href={`/issues/${encodeURIComponent(navigation.previous.issueId)}`}>
                    <span><small>Previous lesson</small>{navigation.previous.title}</span>
                  </a>
                ) : <span />}
                {navigation.next ? (
                  <a href={`/issues/${encodeURIComponent(navigation.next.issueId)}`}>
                    <span><small>Next lesson</small>{navigation.next.title}</span>
                  </a>
                ) : <span />}
              </div>
            </section>
          </main>

          <aside className="reader-aside">
            <nav>
              <p className="loom-label"> In this lesson</p>
              {dossier.sections.map((section, index) => (
                <a href={`#section-${index + 1}`} key={section.heading}>
                  {section.heading}
                </a>
              ))}
              <a href="#retrieval">Answer from memory</a>
            </nav>
            <div className="reader-sources">
              <p className="loom-label">Sources</p>
              {sources.map((source, index) => (
                <div id={`source-${source.id ?? `S${index + 1}`}`} key={`${source.id}-${source.name}`}>
                  <a
                    href={source.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <span><i>{index + 1}</i>{source.name}</span>

                  </a>
                  <CopyButton
                    text={`${source.name}. ${source.url}`}
                    label={`Copy citation for ${source.name}`}
                    compact
                  />
                </div>
              ))}
              <p>
                Numbers in the text show which source a sentence came from.
              </p>
            </div>
            <LessonNotes
              issueId={issue.id}
              notes={notes}
              setNotes={setNotes}
              draft={noteDraft}
              setDraft={setNoteDraft}
            />
            {site ? <PublisherTrustPanel issue={issue} /> : null}
          </aside>
        </div>}
      </article>
    </div>
  );
}

/**
 * The reader's top-left return control. With validated contextual state
 * it is a real anchor pointed at the origin route; an unmodified primary
 * click travels back in a single history step, while modifier clicks
 * and the parent-stream fallback stay native.
 */
export function ReaderReturnLink({ href, label }: { href: string; label: string }) {
  return (
    <a
      href={href}
      onClick={(event) => {
        handleReaderReturnClick(event, window.history.state);
      }}
    >
       Back to {label}
    </a>
  );
}

export function readerAudienceLabel(issue, newsletter, site) {
  if (issue.publicationState === "private") return "Only you can read this";
  if (issue.publicationState !== "published") return "Draft. Only you can read this";
  if (site?.visibility !== "public") return "Published, but your site is private";
  if (!newsletter.siteVisible) return "Published, but this subject is private";
  return site.searchIndexing ? "Public" : "Public, not listed in search";
}

function PublisherTrustPanel({ issue }) {
  const [moderation, setModeration] = useState(null);
  const [correction, setCorrection] = useState("");
  const [holdReason, setHoldReason] = useState("");
  const [resolutionReasons, setResolutionReasons] = useState({});
  const [status, setStatus] = useState("");

  const refresh = useCallback(async () => {
    const next = await apiJSON<IssueModerationResponse>(
      `/api/issues/${encodeURIComponent(issue.id)}/moderation`,
    );
    setModeration(next);
    setHoldReason(next.reason ?? "");
    setStatus("");
  }, [issue.id]);

  useEffect(() => {
    void refresh().catch((requestError) => setStatus(requestError.message));
  }, [refresh]);

  if (!moderation) {
    return (
      <section className="reader-trust">
        <p className="loom-label"> Public page</p>
        <small>{status || "Loading…"}</small>
      </section>
    );
  }

  async function publishCorrection(event) {
    event.preventDefault();
    setStatus("");
    try {
      await apiJSON(`/api/issues/${encodeURIComponent(issue.id)}/corrections`, {
        method: "POST",
        body: { body: correction },
      });
      setCorrection("");
      await refresh();
      setStatus("Correction published.");
    } catch (requestError) {
      setStatus(requestError.message);
    }
  }

  async function setModerationState(state) {
    setStatus("");
    try {
      await apiJSON(`/api/issues/${encodeURIComponent(issue.id)}/moderation`, {
        method: "POST",
        body: {
          state,
          reason: state === "held" ? holdReason : "Review completed.",
        },
      });
      await refresh();
      setStatus(state === "held" ? "The public page is down." : "The public page is back.");
    } catch (requestError) {
      setStatus(requestError.message);
    }
  }

  async function resolveReport(report, nextStatus) {
    const reason = (resolutionReasons[report.id] ?? "").trim();
    if (!reason) {
      setStatus("Write a reason first.");
      return;
    }
    setStatus("");
    try {
      await apiJSON(`/api/reports/${encodeURIComponent(report.id)}/resolve`, {
        method: "POST",
        body: { status: nextStatus, reason },
      });
      await refresh();
      setStatus(nextStatus === "resolved" ? "Report resolved." : "Report dismissed.");
    } catch (requestError) {
      setStatus(requestError.message);
    }
  }

  return (
    <section className="reader-trust">
      <p className="loom-label"> Public page</p>
      <p>
        {moderation.state === "held"
          ? "You have taken this page down."
          : issue.publicationState === "published"
            ? "This lesson is published."
            : "This lesson is not published."}
      </p>
      <label>
        Reason for taking it down
        <textarea
          maxLength={1000}
          rows={3}
          placeholder="What is wrong with it?"
          value={holdReason}
          onChange={(event) => setHoldReason(event.target.value)}
        />
      </label>
      <div className="reader-trust-actions">
        {moderation.state === "held" ? (
          <button type="button" onClick={() => setModerationState("clear")}>
            Put it back
          </button>
        ) : (
          <button
            type="button"
            disabled={!holdReason.trim()}
            onClick={() => setModerationState("held")}
          >
            Take it down
          </button>
        )}
      </div>

      <form onSubmit={publishCorrection}>
        <label>
          Public correction
          <textarea
            maxLength={2000}
            rows={4}
            placeholder="What changed, and what readers should know."
            value={correction}
            onChange={(event) => setCorrection(event.target.value)}
          />
        </label>
        <button type="submit" disabled={!correction.trim()}>Publish correction</button>
      </form>
      {moderation.corrections?.map((item) => (
        <article className="reader-correction" key={item.id}>
          <p>{item.body}</p>
          <button
            type="button"
            onClick={async () => {
              await apiJSON(`/api/corrections/${encodeURIComponent(item.id)}`, {
                method: "DELETE",
              });
              await refresh();
              setStatus("Correction removed.");
            }}
          >
            Retract
          </button>
        </article>
      ))}

      {moderation.reports?.filter((report) => report.status === "open").map((report) => (
        <article className="reader-report" key={report.id}>
          <strong>{report.category}</strong>
          <p>{report.details || "No additional details supplied."}</p>
          <textarea
            aria-label={`Resolution reason for ${report.category} report`}
            maxLength={1000}
            rows={3}
            placeholder="What you checked and decided."
            value={resolutionReasons[report.id] ?? ""}
            onChange={(event) => setResolutionReasons((current) => ({
              ...current,
              [report.id]: event.target.value,
            }))}
          />
          <div>
            <button type="button" onClick={() => resolveReport(report, "resolved")}>
              Resolve
            </button>
            <button type="button" onClick={() => resolveReport(report, "dismissed")}>
              Dismiss
            </button>
          </div>
        </article>
      ))}
      {status ? <small role="status">{status}</small> : null}
    </section>
  );
}

function LessonExportButton({ issueId }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const response = await apiFetch(
            `/api/issues/${encodeURIComponent(issueId)}/export?format=markdown`,
          );
          if (!response.ok) throw new Error("Export failed");
          const blob = await response.blob();
          const url = URL.createObjectURL(blob);
          const link = document.createElement("a");
          link.href = url;
          link.download = "learnloom-lesson.md";
          link.click();
          URL.revokeObjectURL(url);
        } finally {
          setBusy(false);
        }
      }}
    >
       {busy ? "Exporting…" : "Export"}
    </button>
  );
}

function CopyButton({ text, label, compact = false }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      className={compact ? "reader-copy compact" : "reader-copy"}
      type="button"
      aria-label={label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1500);
        } catch {
          setCopied(false);
        }
      }}
    >

      {copied ? "Copied" : compact ? "Copy" : label}
    </button>
  );
}

function LessonNotes({ issueId, notes, setNotes, draft, setDraft }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function startNote() {
    setDraft({
      kind: "note",
      anchorType: "lesson",
      anchorId: "",
      quotedText: "",
      body: "",
    });
  }

  function startHighlight() {
    const quotedText = window.getSelection()?.toString().trim().slice(0, 1200) ?? "";
    if (!quotedText) {
      setError("Select a passage in the lesson first.");
      return;
    }
    setError("");
    setDraft({
      kind: "highlight",
      anchorType: "lesson",
      anchorId: "",
      quotedText,
      body: "",
    });
  }

  async function save() {
    if (!draft?.body.trim() || saving) return;
    setSaving(true);
    setError("");
    try {
      const note = await apiJSON(`/api/issues/${encodeURIComponent(issueId)}/notes`, {
        method: "POST",
        body: draft,
      });
      setNotes((current) => [note, ...current]);
      setDraft(null);
    } catch (requestError) {
      setError(requestError instanceof Error
        ? requestError.message
        : "The note could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  async function remove(noteId) {
    setError("");
    try {
      await apiJSON(`/api/notes/${encodeURIComponent(noteId)}`, {
        method: "DELETE",
      });
      setNotes((current) => current.filter((note) => note.id !== noteId));
    } catch (requestError) {
      setError(requestError instanceof Error
        ? requestError.message
        : "The note could not be deleted.");
    }
  }

  return (
    <section className="reader-notes" id="lesson-notes">
      <p className="loom-label"> Your notes</p>
      <div className="reader-note-actions">
        <button type="button" onClick={startNote}> Add note</button>
        <button type="button" onClick={startHighlight}> Save selected text</button>
      </div>
      {draft ? (
        <div className="reader-note-composer">
          {draft.quotedText ? <blockquote>{draft.quotedText}</blockquote> : null}
          <textarea
            autoFocus
            maxLength={4000}
            rows={4}
            placeholder={draft.kind === "question"
              ? "What do you want to check?"
              : draft.kind === "highlight"
                ? "Why keep this?"
                : "Put it in your own words"}
            value={draft.body}
            onChange={(event) => setDraft({ ...draft, body: event.target.value })}
          />
          <div>
            <button type="button" onClick={() => setDraft(null)}>Cancel</button>
            <button type="button" disabled={!draft.body.trim() || saving} onClick={save}>
              {saving ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
      ) : null}
      <div className="reader-note-list">
        {notes.map((note) => (
          <article key={note.id}>
            <span>{note.kind}</span>
            {note.quotedText ? <blockquote>{note.quotedText}</blockquote> : null}
            <p>{note.body}</p>
            <button type="button" aria-label="Delete note" onClick={() => remove(note.id)}>Delete</button>
          </article>
        ))}
        {!notes.length && !draft ? <small>No notes yet.</small> : null}
      </div>
      {error ? <p role="alert">{error}</p> : null}
    </section>
  );
}

export function LessonFeedbackPanel({ issueId, initialFeedback }) {
  const [values, setValues] = useState({
    difficulty: initialFeedback?.difficulty ?? "",
    relevance: initialFeedback?.relevance ?? "",
    recallConfidence: initialFeedback?.recallConfidence ?? "",
  });
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);

  async function save() {
    if (!values.difficulty && !values.relevance && !values.recallConfidence) return;
    setSaving(true);
    setStatus("");
    try {
      await apiJSON(`/api/issues/${encodeURIComponent(issueId)}/feedback`, {
        method: "POST",
        body: {
          difficulty: values.difficulty || undefined,
          relevance: values.relevance || undefined,
          recallConfidence: values.recallConfidence || undefined,
        },
      });
      setStatus("Saved.");
    } catch (requestError) {
      setStatus(
        requestError instanceof Error
          ? requestError.message
          : "That could not be saved.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="reader-feedback">
      <h2>How was this lesson?</h2>
      <p>This is private and helps us write the next one.</p>
      <FeedbackChoice
        label="Difficulty"
        value={values.difficulty}
        options={[
          ["too_basic", "Too basic"],
          ["right", "About right"],
          ["too_advanced", "Too advanced"],
        ]}
        onChange={(difficulty) => setValues((current) => ({ ...current, difficulty }))}
      />
      <FeedbackChoice
        label="Useful to you"
        value={values.relevance}
        options={[
          ["not_relevant", "No"],
          ["somewhat_relevant", "Somewhat"],
          ["very_relevant", "Very"],
        ]}
        onChange={(relevance) => setValues((current) => ({ ...current, relevance }))}
      />
      <FeedbackChoice
        label="How much would you remember?"
        value={values.recallConfidence}
        options={[
          ["low", "Little"],
          ["medium", "Some"],
          ["high", "Most of it"],
        ]}
        onChange={(recallConfidence) =>
          setValues((current) => ({ ...current, recallConfidence }))}
      />
      <button
        className="loom-button"
        type="button"
        disabled={
          saving ||
          (!values.difficulty && !values.relevance && !values.recallConfidence)
        }
        onClick={save}
      >
        {saving ? "Saving…" : "Save"}
      </button>
      {status ? <span role="status">{status}</span> : null}
    </section>
  );
}

function FeedbackChoice({ label, value, options, onChange }) {
  return (
    <fieldset>
      <legend>{label}</legend>
      <div>
        {options.map(([optionValue, optionLabel]) => (
          <button
            className={value === optionValue ? "selected" : ""}
            type="button"
            aria-pressed={value === optionValue}
            onClick={() => onChange(optionValue)}
            key={optionValue}
          >
            {optionLabel}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function retrievalItem(question, index: number) {
  return typeof question === "string"
    ? { id: `question-${index + 1}`, prompt: question }
    : question;
}

/** Trying first helps even when the answer is wrong, so a new lesson opens with its question. */
export function askBeforeReading({ questions, completed, answered, progress }: {
  questions?: unknown[];
  completed: boolean;
  answered: boolean;
  progress: number;
}) {
  return Boolean(questions?.length) && !completed && !answered && progress < 5;
}

function BeforeReading({ issueId, question, onRead }) {
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const response = answer.trim();

  async function save() {
    setBusy(true);
    setError("");
    try {
      onRead(await apiJSON<LessonRetrievalResponse>(
        `/api/issues/${encodeURIComponent(issueId)}/retrievals/${encodeURIComponent(question.id)}`,
        { method: "PUT", body: { response, skipped: false } },
      ));
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Your answer could not be saved.");
      setBusy(false);
    }
  }

  return (
    <section className="reader-before">
      <h2>Try this before you read</h2>
      <p>You are not expected to know it. Having a go first makes the lesson easier to learn from, even when the answer is wrong.</p>
      <label className="reader-before-question" htmlFor="before-reading">{question.prompt}</label>
      <div className="loom-answer">
        <textarea
          id="before-reading"
          maxLength={2000}
          placeholder="What do you think?"
          value={answer}
          onChange={(event) => setAnswer(event.target.value)}
        />
        {error ? <p className="loom-error" role="alert">{error}</p> : null}
        <div className="loom-actions">
          <button className="loom-button" type="button" disabled={busy || !canRevealRetrieval(answer)} onClick={() => void save()}>
            {busy ? "Saving…" : "Now show me the lesson"}
          </button>
          <button className="loom-link" type="button" disabled={busy} onClick={() => onRead(null)}>Read it without trying</button>
        </div>
      </div>
    </section>
  );
}

function RetrievalSection({ issueId, questions, initialResponses = [] }) {
  const [responses, setResponses] = useState(() => initialRetrievalState(initialResponses));
  const draftTimers = useRef<Record<string, number>>({});

  useEffect(() => () => {
    Object.values(draftTimers.current).forEach((timer) => window.clearTimeout(timer));
  }, []);

  function updateResponse(promptKey, patch) {
    setResponses((current) => ({
      ...current,
      [promptKey]: {
        response: "",
        skipped: false,
        revealed: false,
        busy: false,
        saving: false,
        error: "",
        ...current[promptKey],
        ...patch,
      },
    }));
  }

  function clearDraftTimer(promptKey) {
    if (draftTimers.current[promptKey]) {
      window.clearTimeout(draftTimers.current[promptKey]);
      delete draftTimers.current[promptKey];
    }
  }

  async function saveDraft(promptKey, response) {
    const value = response.trim();
    if (!canRevealRetrieval(value) || responses[promptKey]?.revealed) return;
    clearDraftTimer(promptKey);
    updateResponse(promptKey, { saving: true, error: "" });
    try {
      const saved = await apiJSON<LessonRetrievalResponse>(
        `/api/issues/${encodeURIComponent(issueId)}/retrievals/${encodeURIComponent(promptKey)}`,
        { method: "PUT", body: { response: value, skipped: false } },
      );
      updateResponse(promptKey, {
        response: saved.response ?? value,
        saving: false,
      });
    } catch (requestError) {
      updateResponse(promptKey, {
        saving: false,
        error: requestError instanceof Error
          ? requestError.message
          : "Your draft answer could not be saved.",
      });
    }
  }

  function scheduleDraft(promptKey, response) {
    clearDraftTimer(promptKey);
    if (!canRevealRetrieval(response)) return;
    draftTimers.current[promptKey] = window.setTimeout(() => {
      delete draftTimers.current[promptKey];
      void saveDraft(promptKey, response);
    }, 700);
  }

  async function reveal(item, skipped) {
    const promptKey = item.id;
    const current = responses[promptKey] ?? emptyRetrievalResponse;
    const response = skipped ? "" : (current.response ?? "").trim();
    if (!skipped && !response) return;
    clearDraftTimer(promptKey);
    updateResponse(promptKey, { busy: true, error: "" });
    try {
      const saved = await apiJSON<LessonRetrievalResponse>(
        `/api/issues/${encodeURIComponent(issueId)}/retrievals/${encodeURIComponent(promptKey)}`,
        { method: "POST", body: { response, skipped } },
      );
      updateResponse(promptKey, {
        response: saved.response ?? response,
        skipped: Boolean(saved.skipped),
        revealed: true,
        busy: false,
      });
    } catch (requestError) {
      updateResponse(promptKey, {
        busy: false,
        error: requestError instanceof Error
          ? requestError.message
          : "Your response could not be saved.",
      });
    }
  }

  return (
    <section className="reader-retrieval" id="retrieval">
      <h2>Answer from memory</h2>
      <p>Write what you remember before you look. Your answers are saved as you go.</p>
      <div>
        {questions.map((question, index) => {
          const item = retrievalItem(question, index);
          const state = responses[item.id] ?? emptyRetrievalResponse;
          return (
          <article key={item.id ?? item.prompt}>
            <p>{item.prompt}</p>
            {!state.revealed ? (
              <div className="retrieval-response">
                <label>
                  <span>Your answer</span>
                  <textarea
                    maxLength={2000}
                    rows={3}
                    value={state.response ?? ""}
                    onChange={(event) => {
                      updateResponse(item.id, { response: event.target.value, error: "" });
                      scheduleDraft(item.id, event.target.value);
                    }}
                    onBlur={(event) => void saveDraft(item.id, event.target.value)}
                    placeholder="A few words are enough"
                  />
                </label>
                <div>
                  <button
                    type="button"
                    disabled={state.busy || state.saving || !canRevealRetrieval(state.response)}
                    onClick={() => void reveal(item, false)}
                  >
                    {state.busy ? "Saving…" : "Compare my answer"}
                  </button>
                  <button
                    type="button"
                    disabled={state.busy || state.saving}
                    onClick={() => void reveal(item, true)}
                  >
                    Show me
                  </button>
                </div>
                {state.saving ? <small>Saving…</small> : null}
                {state.error ? <small role="alert">{state.error}</small> : null}
              </div>
            ) : (
              <div className="retrieval-reveal">
                {state.skipped
                  ? <p>You looked at the answer.</p>
                  : <p><strong>Your answer:</strong> {state.response}</p>}
                <small>
                  <strong>A good answer:</strong>{" "}
                {item.answerRubric || item.correctiveExplanation ||
                  "Look back at the text above. A good answer gives the cause and says where it stops working."}
                </small>
              </div>
            )}
          </article>
          );
        })}
      </div>
    </section>
  );
}

function formatDate(value) {
  return new Intl.DateTimeFormat("en", {
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(new Date(value));
}

function formatRelativeReview(value) {
  const due = new Date(value);
  const days = Math.max(0, Math.ceil((due.getTime() - Date.now()) / 86_400_000));
  if (days === 0) return "Now";
  if (days === 1) return "Tomorrow";
  return `In ${days} days`;
}
