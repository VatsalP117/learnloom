import { useCallback, useEffect, useState } from "react";
import CalmLoader from "./CalmLoader";
import LearningShell, { AtelierError, formatShortDate } from "./LearningShell";
import { apiJSON } from "./api";
import { lessonState, syncLessonProgress } from "./learningState";
import { invalidateWorkspaceCache } from "./useWorkspace";
import { firstLessonPreparation } from "./preparation";
import type { Newsletter, NewsletterDetailResponse, SourceValidationResponse } from "./types";

export default function NewsletterDetail({ newsletterId }) {
  const [snapshot, setSnapshot] = useState<NewsletterDetailResponse | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(noticeFromLocation());
  const [busy, setBusy] = useState("");
  const [replacement, setReplacement] = useState(null);
  const [publishReview, setPublishReview] = useState(null);
  const [selectedLessons, setSelectedLessons] = useState([]);

  const load = useCallback(async ({ signal }: { signal?: AbortSignal } = {}) => {
    setError("");
    try {
      const nextSnapshot = await apiJSON<NewsletterDetailResponse>(
        `/api/newsletters/${encodeURIComponent(newsletterId)}`,
        { signal },
      );
      syncLessonProgress(nextSnapshot.lessonProgress);
      setSnapshot(nextSnapshot);
    } catch (requestError) {
      if (requestError.name === "AbortError") return;
      setError(requestError.message);
    }
  }, [newsletterId]);

  useEffect(() => {
    const controller = new AbortController();
    load({ signal: controller.signal });
    return () => controller.abort();
  }, [load]);

  useEffect(() => {
    if (!snapshot?.newsletter?.name) return undefined;
    document.title = `${snapshot.newsletter.name} · Learnloom`;
    return () => {
      document.title = "Learnloom";
    };
  }, [snapshot?.newsletter?.name]);

  useEffect(() => {
    const createdJourney = new URLSearchParams(window.location.search).has("created");
    const currentNewsletter = snapshot?.newsletter;
    const waiting = snapshot?.issues?.some((issue) =>
      ["queued", "generating", "awaiting_approval"].includes(issue.status),
    );
    if (!createdJourney || !currentNewsletter || !waiting) return undefined;
    const recordExit = () => {
      void apiJSON(
        `/api/newsletters/${encodeURIComponent(currentNewsletter.id)}/preparation-wait-exited`,
        { method: "POST", keepalive: true },
      ).catch(() => {
        // Funnel measurement must never prevent a safe exit.
      });
    };
    window.addEventListener("pagehide", recordExit, { once: true });
    return () => window.removeEventListener("pagehide", recordExit);
  }, [snapshot]);

  async function submit(action, body, successMessage) {
    setBusy(action);
    setError("");
    try {
      await apiJSON(action, { method: "POST", body });
      invalidateWorkspaceCache(newsletterId);
      await load();
      setNotice(successMessage);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy("");
    }
  }

  function updateRhythm(
    newsletter: Newsletter,
    mode = newsletter.rhythmMode ?? "daily",
    selectedWeekdays = newsletter.selectedWeekdays ?? [1, 2, 3, 4, 5],
    autoThrottleEnabled = newsletter.autoThrottleEnabled ?? true,
  ) {
    return submit(
      `/api/newsletters/${encodeURIComponent(newsletter.id)}/rhythm`,
      {
        mode,
        selectedWeekdays,
        autoThrottleEnabled,
        unopenedLessonLimit: newsletter.unopenedLessonLimit ?? 3,
      },
      rhythmConfirmation(mode),
    );
  }

  async function broadenSourcesAndRetry(issue) {
    if (!snapshot?.newsletter) return;
    const current = snapshot.newsletter;
    setBusy(`broaden:${issue.id}`);
    setError("");
    try {
      await apiJSON(`/api/newsletters/${encodeURIComponent(current.id)}`, {
        method: "PUT",
        body: {
          name: current.name,
          topic: current.topic,
          learnerLevel: current.learnerLevel,
          learnerGoal: current.learnerGoal,
          lessonMinutes: current.lessonMinutes,
          sourceMode: "hybrid",
          sourceReviewMode: current.sourceReviewMode,
          sources: current.sources ?? [],
          scheduleTime: current.scheduleTime,
          timeZone: current.timeZone,
          active: current.active,
          emailEnabled: current.emailEnabled,
          aiExplorationEnabled: current.aiExplorationEnabled,
          siteVisible: current.siteVisible,
        },
      });
      await apiJSON(`/api/issues/${encodeURIComponent(issue.id)}/retry-generation`, {
        method: "POST",
        body: {},
      });
      invalidateWorkspaceCache(newsletterId);
      await load();
      setNotice("Learnloom will now keep your sources and discover additional evidence around them.");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy("");
    }
  }

  async function replaceSource(event) {
    event.preventDefault();
    if (!snapshot?.newsletter || !replacement) return;
    setBusy(`replace:${replacement.id}`);
    setError("");
    try {
      const validation = await apiJSON<SourceValidationResponse>("/api/sources/validate", {
        method: "POST",
        body: {
          sources: [{
            name: replacement.name,
            url: replacement.url,
            limit: 8,
          }],
        },
      });
      if (validation.sources?.[0]?.status !== "ready") {
        throw new Error(validation.sources?.[0]?.message ?? "The replacement source could not be read.");
      }
      await apiJSON(
        `/api/newsletters/${encodeURIComponent(snapshot.newsletter.id)}/sources/${encodeURIComponent(replacement.id)}/replace`,
        {
          method: "POST",
          body: { name: replacement.name, url: replacement.url, limit: 8 },
        },
      );
      invalidateWorkspaceCache(newsletterId);
      setReplacement(null);
      await load();
      setNotice("Future lessons will use the replacement source. Earlier lessons keep their original evidence.");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy("");
    }
  }

  async function changePublication(issue, state) {
    if (state === "published") {
      setPublishReview(issue);
      return;
    }
    await submit(
      `/api/issues/${encodeURIComponent(issue.id)}/publication`,
      { state, audienceConfirmed: false },
      state === "private"
        ? "Lesson is private and removed from publishing review."
        : "Lesson unpublished and kept as a draft.",
    );
  }

  async function confirmPublish() {
    if (!publishReview) return;
    await submit(
      `/api/issues/${encodeURIComponent(publishReview.id)}/publication`,
      { state: "published", audienceConfirmed: true },
      "Lesson published. Anyone with access to your public site can read it.",
    );
    setPublishReview(null);
  }

  async function applyBulkPublication(state) {
    if (!selectedLessons.length) return;
    if (state === "published" && !window.confirm(`Publish ${selectedLessons.length} selected lesson${selectedLessons.length === 1 ? "" : "s"}? Anyone can read them while your site and this subject are public.`)) return;
    await submit(
      `/api/newsletters/${encodeURIComponent(newsletter.id)}/bulk-publication`,
      { issueIds: selectedLessons, state, audienceConfirmed: state === "published" },
      `${selectedLessons.length} lesson${selectedLessons.length === 1 ? "" : "s"} changed to ${state}.`,
    );
    setSelectedLessons([]);
  }

  if (!snapshot && !error) {
    return <CalmLoader label="Opening this subject…" detail="" />;
  }

  const newsletter = snapshot?.newsletter;
  const issues = snapshot?.issues ?? [];
  const latest = issues[0];
  const generated = issues.filter((issue) => issue.status === "generated");
  const latestGenerated = latestGeneratedIssue(issues);
  const preparing = issues.find((issue) => ["queued", "generating"].includes(issue.status));
  const awaitingApproval = issues.find((issue) => issue.status === "awaiting_approval");
  const latestPresentation = latestGenerated
    ? lessonPresentation(lessonState(latestGenerated.id))
    : null;
  const emptyPresentation = streamEmptyPresentation(latest);

  return (
    <LearningShell active="Reading">
      <section className="loom-page stream-overview-page">
        {error ? <AtelierError message={error} onRetry={load} /> : null}
        {newsletter ? (
          <>
            <a className="loom-back" href="/reading">All reading</a>
            <header className="stream-overview-header loom-heading-page with-actions">
              <div>
                <div className="stream-status-row">
                  <span className={`atelier-status ${newsletter.active ? "active" : ""}`}>
                    {newsletter.active ? "Lessons are on" : "Paused"}
                  </span>
                  <span className="stream-path-summary">{newsletterPathSummary(newsletter)}</span>
                </div>
                <h1>{newsletter.name}</h1>
                <p>{newsletter.topic}</p>
              </div>
              <div className="stream-header-actions">
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() =>
                    submit(
                      `/api/newsletters/${encodeURIComponent(newsletter.id)}/active`,
                      { active: !newsletter.active },
                      newsletter.active ? "Paused. No new lessons until you turn it back on." : "Lessons are on again.",
                    )
                  }
                >

                  {newsletter.active ? "Pause" : "Resume"}
                </button>
                <button
                  className="loom-button"
                  type="button"
                  disabled={Boolean(busy) || Boolean(preparing) || Boolean(awaitingApproval)}
                  onClick={() =>
                    submit(
                      `/api/newsletters/${encodeURIComponent(newsletter.id)}/run`,
                      {},
                      `${firstLessonPreparation.shortLabel}. You can leave this page.`,
                    )
                  }
                >

                  {awaitingApproval ? "Waiting for you to check the sources" : preparing ? "Writing a lesson…" : generated.length ? "Write a lesson now" : "Write the first lesson"}
                </button>
              </div>
            </header>

            {notice ? (
              <div className="loom-notice" role="status">

                <span>{notice}</span>
                <button type="button" onClick={() => setNotice("")}>Dismiss</button>
              </div>
            ) : null}

            {preparing ? (
              <section className="stream-preparing">
                <span className="atelier-spinner" />
                <div>
                  <h2>Your next lesson is being written.</h2>
                  <p>
                    We are reading the sources and checking what they say. {firstLessonPreparation.explanation}
                  </p>
                </div>
              </section>
            ) : null}

            {awaitingApproval ? (
              <section className="stream-source-approval">
                <div>
                  <h2>Check the sources before the first lesson is written.</h2>
                  <p>You can prefer, block or replace any source below. Lessons already written do not change.</p>
                </div>
                <button
                  className="loom-button"
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => submit(
                    `/api/newsletters/${encodeURIComponent(newsletter.id)}/approve-source-portfolio`,
                    {},
                    `${firstLessonPreparation.shortLabel}. We are writing from the sources you approved.`,
                  )}
                >Use these sources</button>
              </section>
            ) : null}

            <div className="stream-overview-grid">
              <div className="stream-overview-main">
                {latestGenerated ? (
                  <article className="latest-lesson-card">
                    <div className="latest-lesson-copy">
                      <div className="latest-lesson-heading">
                        <span className="loom-quiet"> Latest lesson</span>
                        <span>{newsletter.lessonMinutes} min</span>
                      </div>
                      <h2>{latestGenerated.title}</h2>
                      <p>{latestPresentation?.description}</p>
                      <div className="latest-lesson-footer">
                        <span>
                          {formatShortDate(latestGenerated.createdAt)}. {latestPresentation?.status}
                        </span>
                        <a className="loom-button" href={lessonHref(latestGenerated.id)}>
                          {latestPresentation?.cta}

                        </a>
                      </div>
                    </div>
                  </article>
                ) : (
                  <article className="latest-lesson-card latest-lesson-card-empty">
                    <h2>{emptyPresentation.title}</h2>
                    <p>{emptyPresentation.description}</p>
                  </article>
                )}

                <section className="stream-history">
                  <div className="section-heading-row">
                    <div>
                      <h2>Lessons</h2>
                    </div>
                  </div>
                  {snapshot.site && issues.some((issue) => issue.status === "generated") ? (
                    <div className="bulk-publication-bar">
                      <button
                        type="button"
                        onClick={() => setSelectedLessons(
                          selectedLessons.length
                            ? []
                            : issues.filter((issue) => issue.status === "generated").map((issue) => issue.id),
                        )}
                      >{selectedLessons.length ? "Clear selection" : "Select all"}</button>
                      <span>{selectedLessons.length} selected</span>
                      <button type="button" disabled={!selectedLessons.length || Boolean(busy)} onClick={() => applyBulkPublication("private")}>Private</button>
                      <button type="button" disabled={!selectedLessons.length || Boolean(busy)} onClick={() => applyBulkPublication("draft")}>Draft</button>
                      <button type="button" disabled={!selectedLessons.length || Boolean(busy)} onClick={() => applyBulkPublication("published")}>Publish</button>
                    </div>
                  ) : null}
                  {issues.length ? (
                    <div className="stream-lesson-list">
                      {issues.map((issue, index) => {
                        const presentation = lessonPresentation(lessonState(issue.id));
                        const status = issue.status === "generated"
                          ? presentation.status
                          : issue.status === "deferred"
                            ? "Waiting for better sources"
                            : humanize(issue.status);
                        return (
                          <article className="stream-lesson-row" key={issue.id}>
                            {snapshot.site && issue.status === "generated" ? (
                              <label className="lesson-selection">
                                <input
                                  type="checkbox"
                                  checked={selectedLessons.includes(issue.id)}
                                  onChange={(event) => setSelectedLessons((current) => event.target.checked
                                    ? [...current, issue.id]
                                    : current.filter((id) => id !== issue.id))}
                                />
                                <span className="sr-only">Select {issue.title}</span>
                              </label>
                            ) : <span className="stream-lesson-index">{index + 1}</span>}
                            <div>
                              <span>{formatShortDate(issue.createdAt)}. {status}</span>
                              <h3>{issue.title ?? issueFallbackTitle(issue.status)}</h3>
                              {snapshot.site && issue.status === "generated" ? (
                                <p className={`lesson-audience ${issue.publicationState ?? "draft"}`}>
                                  {publicationAudience(issue, snapshot.site, newsletter)}
                                </p>
                              ) : null}
                              {issue.error ? <p className="row-error">{issue.error}</p> : null}
                            </div>
                            <div className="stream-lesson-actions">
                              {issue.status === "generated" ? (
                                <>
                                  <a href={lessonHref(issue.id)}>
                                    {presentation.historyCta}
                                  </a>
                                  {snapshot.site ? (
                                    <button
                                      type="button"
                                      disabled={Boolean(busy)}
                                      onClick={() => changePublication(
                                        issue,
                                        issue.publicationState === "published" ? "draft" : "published",
                                      )}
                                    >
                                      {issue.publicationState === "published" ? "Unpublish" : "Publish"}
                                    </button>
                                  ) : null}
                                  {snapshot.site && issue.publicationState === "draft" ? (
                                    <button type="button" disabled={Boolean(busy)} onClick={() => changePublication(issue, "private")}>
                                      Keep private
                                    </button>
                                  ) : null}
                                </>
                              ) : null}
                              {recoveryAction(issue, newsletter.sourceMode)?.kind === "retry" ? (
                                <button
                                  type="button"
                                  disabled={Boolean(busy)}
                                  onClick={() =>
                                    submit(
                                      `/api/issues/${encodeURIComponent(issue.id)}/retry-generation`,
                                      {},
                                      "We are trying that lesson again.",
                                    )
                                  }
                                >
                                   Retry
                                </button>
                              ) : null}
                              {recoveryAction(issue, newsletter.sourceMode)?.kind === "broaden_sources" ? (
                                <button
                                  type="button"
                                  disabled={Boolean(busy)}
                                  onClick={() => broadenSourcesAndRetry(issue)}
                                >
                                   Add more sources and retry
                                </button>
                              ) : null}
                              {recoveryAction(issue, newsletter.sourceMode)?.kind === "contact_support" ? (
                                <a href={supportHref(issue)}>
                                  Contact support
                                </a>
                              ) : null}
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="atelier-state-card">
                      <strong>No lessons yet.</strong>
                      <p>They appear here once they are written.</p>
                    </div>
                  )}
                </section>
              </div>

              <aside className="stream-overview-side">
                <article className="stream-blueprint">
                  <p className="loom-label">What you want from it</p>
                  <h2>{newsletter.learnerGoal || "Understand it better with each lesson."}</h2>
                  <p>
                    {newsletter.lessonMinutes} minutes a lesson.
                  </p>
                </article>

                {snapshot.curriculum ? (
                  <article className="stream-curriculum">
                    <p className="loom-label">What you have covered</p>
                    <h2>{snapshot.curriculum.outcome || newsletter.learnerGoal}</h2>
                    <p className="curriculum-recall-summary">
                      {snapshot.curriculum.recall?.summary || "This fills in once you finish a lesson."}
                    </p>
                    {(snapshot.curriculum.milestones ?? []).length ? (
                      <div className="capability-milestones">
                        {snapshot.curriculum.milestones.slice(0, 8).map((milestone) => (
                          <span key={milestone.key}>
                            <strong>{milestone.statement}</strong>
                            <small>{capabilityEvidence(milestone)}</small>
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="curriculum-empty">Finish the first lesson to start this list.</p>
                    )}
                    {(snapshot.curriculum.currentGaps ?? []).length ? (
                      <section className="curriculum-gaps">
                        <p className="loom-label">Still missing</p>
                        {(snapshot.curriculum.currentGaps ?? []).slice(0, 5).map((gap) => (
                          <p key={gap.key}><strong>{gap.label}</strong><span>{gap.reason}</span></p>
                        ))}
                      </section>
                    ) : null}
                    {snapshot.curriculum.suggestedNextConcepts?.length ? (
                      <section>
                        <p className="loom-label">Likely next</p>
                        <p>{snapshot.curriculum.suggestedNextConcepts.join(", ")}</p>
                      </section>
                    ) : null}
                    {snapshot.curriculum.timeline?.length ? (
                      <section className="curriculum-timeline">
                        <p className="loom-label">Finished lessons</p>
                        {snapshot.curriculum.timeline.slice(0, 5).map((entry) => (
                          <a href={`/issues/${encodeURIComponent(entry.issueId)}`} key={entry.issueId}>
                            <strong>{entry.title}</strong>
                            <small>{entry.concepts.join(", ")}</small>
                          </a>
                        ))}
                      </section>
                    ) : null}
                  </article>
                ) : null}

                <article className="stream-sources">
                  <div className="section-heading-row">
                    <div>
                      <p className="loom-label">Sources</p>
                      <h2>{snapshot.sourceSummary?.healthy ?? 0} working</h2>
                    </div>

                  </div>
                  <div className="source-control-list">
                    {(snapshot.sourceCatalog ?? []).map((source) => (
                      <article className="source-control-row" key={source.id}>
                        <i className={`source-health ${source.health}`} />
                        <span>
                          <a href={source.canonicalUrl} target="_blank" rel="noreferrer">
                            <strong>{source.displayName}</strong>
                          </a>
                          <small>
                            {sourceRoleLabel(source.role, source.origin)}. {source.health === "healthy" ? "Working" : humanize(source.health)}
                          </small>
                          {source.discoveryReason ? <em>{source.discoveryReason}</em> : null}
                        </span>
                        <div className="source-control-actions">
                          {source.preference === "blocked" ? (
                            <button
                              type="button"
                              disabled={Boolean(busy)}
                              onClick={() => submit(
                                `/api/newsletters/${encodeURIComponent(newsletter.id)}/sources/${encodeURIComponent(source.id)}/preference`,
                                { preference: "neutral" },
                                "Source allowed for future lessons.",
                              )}
                            >Allow</button>
                          ) : (
                            <>
                              <button
                                type="button"
                                disabled={Boolean(busy)}
                                onClick={() => submit(
                                  `/api/newsletters/${encodeURIComponent(newsletter.id)}/sources/${encodeURIComponent(source.id)}/preference`,
                                  { preference: source.preference === "preferred" ? "neutral" : "preferred" },
                                  source.preference === "preferred"
                                    ? "Source returned to normal priority."
                                    : "Source preferred for future lessons.",
                                )}
                              >{source.preference === "preferred" ? "Preferred" : "Prefer"}</button>
                              <button
                                type="button"
                                disabled={Boolean(busy)}
                                onClick={() => submit(
                                  `/api/newsletters/${encodeURIComponent(newsletter.id)}/sources/${encodeURIComponent(source.id)}/preference`,
                                  { preference: "blocked" },
                                  "Source blocked from future lessons. Earlier lessons are unchanged.",
                                )}
                              >Block</button>
                              {source.origin === "provided" ? (
                                <button
                                  type="button"
                                  disabled={Boolean(busy)}
                                  onClick={() => setReplacement({
                                    id: source.id,
                                    name: source.displayName,
                                    url: "",
                                  })}
                                >Replace</button>
                              ) : null}
                            </>
                          )}
                        </div>
                        {replacement?.id === source.id ? (
                          <form className="source-replacement" onSubmit={replaceSource}>
                            <label>
                              <span>Replacement name</span>
                              <input
                                maxLength={120}
                                value={replacement.name}
                                onChange={(event) => setReplacement({ ...replacement, name: event.target.value })}
                              />
                            </label>
                            <label>
                              <span>Replacement URL</span>
                              <input
                                type="url"
                                required
                                placeholder="https://…"
                                value={replacement.url}
                                onChange={(event) => setReplacement({ ...replacement, url: event.target.value })}
                              />
                            </label>
                            <div>
                              <button type="button" onClick={() => setReplacement(null)}>Cancel</button>
                              <button className="loom-button" disabled={Boolean(busy)} type="submit">
                                {busy === `replace:${source.id}` ? "Checking…" : "Use replacement"}
                              </button>
                            </div>
                          </form>
                        ) : null}
                      </article>
                    ))}
                  </div>
                  <section className="source-policy-controls">
                    <p className="loom-label">Where lessons come from</p>
                    <div>
                      <button
                        className={newsletter.sourceMode === "provided" ? "selected" : ""}
                        type="button"
                        disabled={Boolean(busy)}
                        onClick={() => submit(
                          `/api/newsletters/${encodeURIComponent(newsletter.id)}/source-mode`,
                          { mode: "provided" },
                          "Future lessons use only your sources.",
                        )}
                      >Only mine</button>
                      <button
                        className={newsletter.sourceMode === "hybrid" ? "selected" : ""}
                        type="button"
                        disabled={Boolean(busy)}
                        onClick={() => submit(
                          `/api/newsletters/${encodeURIComponent(newsletter.id)}/source-mode`,
                          { mode: "hybrid" },
                          "We will use your sources and add others when needed.",
                        )}
                      >Mine and others</button>
                      <button
                        className={newsletter.sourceMode === "discovered" ? "selected" : ""}
                        type="button"
                        disabled={Boolean(busy)}
                        onClick={() => submit(
                          `/api/newsletters/${encodeURIComponent(newsletter.id)}/source-mode`,
                          { mode: "discovered" },
                          "We will find the sources for future lessons.",
                        )}
                      >Find for me</button>
                    </div>
                    <div className="source-review-controls">
                      <button
                        className={newsletter.sourceReviewMode !== "review" ? "selected" : ""}
                        type="button"
                        disabled={Boolean(busy)}
                        onClick={() => submit(
                          `/api/newsletters/${encodeURIComponent(newsletter.id)}/source-review-mode`,
                          { mode: "auto" },
                          "Lessons are written without waiting for you.",
                        )}
                      >Write without asking</button>
                      <button
                        className={newsletter.sourceReviewMode === "review" ? "selected" : ""}
                        type="button"
                        disabled={Boolean(busy)}
                        onClick={() => submit(
                          `/api/newsletters/${encodeURIComponent(newsletter.id)}/source-review-mode`,
                          { mode: "review" },
                          "We will show you the sources before writing.",
                        )}
                      >Show me the sources first</button>
                    </div>
                  </section>
                  {(snapshot.sourceSummary?.needsAttention ?? 0) > 0 ? (
                    <p className="source-warning">
                      {snapshot.sourceSummary.needsAttention} of your sources did not work last time.
                    </p>
                  ) : null}
                </article>

                <article className="stream-rhythm">
                  <p className="loom-label">Schedule</p>
                  <dl>
                    <div><dt>When</dt><dd>{rhythmScheduleLabel(newsletter)}</dd></div>
                    <div><dt>Sent to</dt><dd>{newsletter.emailEnabled ? "Learnloom and email" : "Learnloom"}</dd></div>
                    <div><dt>Ideas beyond the sources</dt><dd>{newsletter.aiExplorationEnabled ? "On, always marked" : "Off"}</dd></div>
                    {snapshot.site ? <div><dt>Public site</dt><dd>{newsletter.siteVisible ? "Allowed" : "Private"}</dd></div> : null}
                  </dl>
                  <section className="rhythm-controls" aria-label="Lesson schedule">
                    <p>Write the next lesson</p>
                    <div className="rhythm-mode-grid">
                      {([
                        ["evidence_led", "When there is something new"],
                        ["daily", "Every day"],
                        ["selected_weekdays", "On chosen days"],
                        ["weekly_synthesis", "Once a week"],
                      ] as const).map(([mode, label]) => (
                        <button
                          className={newsletter.rhythmMode === mode ? "selected" : ""}
                          type="button"
                          disabled={Boolean(busy)}
                          key={mode}
                          onClick={() => updateRhythm(newsletter, mode)}
                        >{label}</button>
                      ))}
                    </div>
                    {["selected_weekdays", "weekly_synthesis"].includes(newsletter.rhythmMode ?? "") ? (
                      <div className="rhythm-weekdays" aria-label="Scheduled weekdays">
                        {weekdayChoices.map(({ value, label }) => (
                          <button
                            className={(newsletter.selectedWeekdays ?? []).includes(value) ? "selected" : ""}
                            type="button"
                            disabled={Boolean(busy)}
                            key={value}
                            aria-label={label}
                            onClick={() => updateRhythm(
                              newsletter,
                              newsletter.rhythmMode,
                              nextSelectedWeekdays(
                                newsletter.selectedWeekdays ?? [1],
                                value,
                                newsletter.rhythmMode === "weekly_synthesis",
                              ),
                            )}
                          >{label.slice(0, 1)}</button>
                        ))}
                      </div>
                    ) : null}
                    <label className="rhythm-throttle-control">
                      <input
                        type="checkbox"
                        checked={newsletter.autoThrottleEnabled ?? true}
                        disabled={Boolean(busy)}
                        onChange={(event) => updateRhythm(
                          newsletter,
                          newsletter.rhythmMode,
                          newsletter.selectedWeekdays,
                          event.target.checked,
                        )}
                      />
                      <span>Slow down when {newsletter.unopenedLessonLimit ?? 3} lessons are waiting to be read</span>
                    </label>
                    {newsletter.rhythmReason ? (
                      <p className={newsletter.rhythmThrottledAt ? "rhythm-reason throttled" : "rhythm-reason"}>
                        {newsletter.rhythmReason}
                      </p>
                    ) : null}
                  </section>
                  {snapshot.site ? <section className="publication-default-controls" aria-label="New lesson publishing default">
                    <p>New lessons on your public site</p>
                    <div>
                      <button
                        className={newsletter.lessonPublicationDefault !== "published" ? "selected" : ""}
                        type="button"
                        disabled={Boolean(busy)}
                        onClick={() => submit(
                          `/api/newsletters/${encodeURIComponent(newsletter.id)}/publication-default`,
                          { state: "draft", audienceConfirmed: false },
                          "New lessons stay as drafts until you publish them.",
                        )}
                      >Keep as drafts</button>
                      <button
                        className={newsletter.lessonPublicationDefault === "published" ? "selected" : ""}
                        type="button"
                        disabled={Boolean(busy)}
                        onClick={() => {
                          if (window.confirm("Publish every new lesson automatically? Anyone can read them while your site and this subject are public.")) {
                            void submit(
                              `/api/newsletters/${encodeURIComponent(newsletter.id)}/publication-default`,
                              { state: "published", audienceConfirmed: true },
                              "New lessons will be published while your site and this subject are public.",
                            );
                          }
                        }}
                      >Publish automatically</button>
                    </div>
                  </section> : null}
                  <button
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() =>
                      submit(
                        `/api/newsletters/${encodeURIComponent(newsletter.id)}/content`,
                        { aiExplorationEnabled: !newsletter.aiExplorationEnabled },
                        newsletter.aiExplorationEnabled
                          ? "Future lessons use only the sources."
                          : "Future lessons can include marked ideas that go beyond the sources.",
                      )
                    }
                  >
                    {newsletter.aiExplorationEnabled ? "Stop adding ideas beyond the sources" : "Add ideas beyond the sources"}
                  </button>
                  {snapshot.site ? <button
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() =>
                      submit(
                        `/api/newsletters/${encodeURIComponent(newsletter.id)}/site`,
                        { visible: !newsletter.siteVisible },
                        newsletter.siteVisible
                          ? "This subject is private."
                          : "This subject can now appear on your public site.",
                      )
                    }
                  >
                    {newsletter.siteVisible ? "Keep this subject private" : "Allow this subject on my site"}
                  </button> : null}
                </article>
              </aside>
            </div>
          </>
        ) : null}
      </section>
      {publishReview ? (
        <div className="publish-review-backdrop" role="presentation" onClick={() => setPublishReview(null)}>
          <section className="publish-review-modal" role="dialog" aria-modal="true" aria-labelledby="publish-review-title" onClick={(event) => event.stopPropagation()}>
            <h2 id="publish-review-title">Who will be able to read this lesson?</h2>
            <div className="publish-audience-preview">
              <strong>{publishReview.title}</strong>
              <p>{publicationAudience({ ...publishReview, publicationState: "published" }, snapshot.site, newsletter)}</p>
            </div>
            <ul>
              <li>{snapshot.site?.visibility === "public" ? "Your site is public." : "Your site is private. Nobody can open the lesson until you make the site public."}</li>
              <li>{newsletter.siteVisible ? "This subject is allowed on your site." : "This subject is private. Nobody can open the lesson until you allow the subject."}</li>
              <li>Search engines {snapshot.site?.searchIndexing ? "may list it" : "are asked not to list it"}. Anyone with the link can still open it.</li>
            </ul>
            <a href={`/issues/${encodeURIComponent(publishReview.id)}`} target="_blank" rel="noreferrer">See the lesson </a>
            <div>
              <button type="button" onClick={() => setPublishReview(null)}>Cancel</button>
              <button className="loom-button" type="button" disabled={Boolean(busy)} onClick={confirmPublish}>Publish</button>
            </div>
          </section>
        </div>
      ) : null}
    </LearningShell>
  );
}

const weekdayChoices = [
  { value: 1, label: "Monday" },
  { value: 2, label: "Tuesday" },
  { value: 3, label: "Wednesday" },
  { value: 4, label: "Thursday" },
  { value: 5, label: "Friday" },
  { value: 6, label: "Saturday" },
  { value: 7, label: "Sunday" },
];

export function nextSelectedWeekdays(current: number[], weekday: number, single = false) {
  if (single) return [weekday];
  const selected = new Set(current);
  if (selected.has(weekday) && selected.size > 1) selected.delete(weekday);
  else selected.add(weekday);
  return [...selected].sort((left, right) => left - right);
}

export function rhythmScheduleLabel(newsletter: Newsletter) {
  const time = newsletter.scheduleTime ?? "08:00";
  const weekdays = newsletter.selectedWeekdays ?? [1, 2, 3, 4, 5];
  const mode = newsletter.effectiveRhythmMode ?? newsletter.rhythmMode ?? "daily";
  if (newsletter.rhythmThrottledAt) return `Slowed to once a week, ${time}`;
  if (mode === "evidence_led") return `When there is something new, ${time}`;
  if (mode === "weekly_synthesis") {
    return `${weekdayChoices.find(({ value }) => value === weekdays[0])?.label ?? "Weekly"}, ${time}`;
  }
  if (mode === "selected_weekdays") return `${weekdays.length} days a week, ${time}`;
  return `Daily, ${time}`;
}

function rhythmConfirmation(mode: string) {
  switch (mode) {
    case "evidence_led": return "We will write only when your sources have something new.";
    case "selected_weekdays": return "Your days are saved.";
    case "weekly_synthesis": return "We will write one lesson a week that ties things together.";
    default: return "We will write one lesson a day.";
  }
}

function humanize(value) {
  if (!value) return "Waiting";
  return value.charAt(0).toUpperCase() + value.slice(1).replaceAll("_", " ");
}

export function sourceRoleLabel(role, origin = "discovered") {
  if (origin === "provided") return "Chosen by you";
  switch (role) {
    case "official_primary": return "Official or primary";
    case "research": return "Research";
    case "practitioner_explainer": return "Practitioner";
    case "reporting_context": return "News and background";
    case "counterweight": return "Another view";
    default: return "Found by Learnloom";
  }
}

export function capabilityEvidence(milestone: {
  completedCount: number;
  reviewAttemptCount: number;
  confidenceScore: number;
}) {
  if (milestone.reviewAttemptCount > 0) {
    return `${milestone.reviewAttemptCount} ${milestone.reviewAttemptCount === 1 ? "answer" : "answers"} from memory, ${recallConfidenceLabel(milestone.confidenceScore)}`;
  }
  return `${milestone.completedCount} ${milestone.completedCount === 1 ? "lesson" : "lessons"} finished, not yet answered from memory`;
}

export function newsletterPathSummary(newsletter: Newsletter) {
  const capabilities = newsletter.capabilityCount ?? 0;
  const recalled = newsletter.recalledCapabilityCount ?? 0;
  if (recalled > 0) return `${recalled} of ${capabilities} ideas answered from memory`;
  if (capabilities > 0) return `${capabilities} ideas covered`;
  return "No lessons finished yet";
}

export function publicationAudience(issue, site, newsletter) {
  const state = issue.publicationState ?? "draft";
  if (state === "private") return "Private. Only you can read it";
  if (state === "draft") return "Draft. Only you can read it";
  if (site?.visibility !== "public") return "Published, but your site is private";
  if (!newsletter.siteVisible) return "Published, but this subject is private";
  return site.searchIndexing
    ? "Public. Search engines may list it"
    : "Public. Search engines are asked not to list it";
}

function recallConfidenceLabel(score: number) {
  if (score >= 75) return "well remembered";
  if (score >= 50) return "partly remembered";
  return "often forgotten";
}

export function lessonPresentation(state: { progress: number; completed: boolean }) {
  if (state.completed) {
    return {
      status: "Finished",
      cta: "Read it again",
      historyCta: "Read again",
      description: "You have finished this one.",
    };
  }
  if (state.progress > 0) {
    return {
      status: `${Math.round(state.progress)}% read`,
      cta: "Carry on",
      historyCta: "Carry on",
      description: "It opens where you left off.",
    };
  }
  return {
    status: "Not read",
    cta: "Read it",
    historyCta: "Read",
    description: "Written from the sources on this page.",
  };
}

export function streamEmptyPresentation(issue) {
  switch (issue?.status) {
    case "queued":
    case "generating":
      return {
        title: "Your first lesson is being written.",
        description: firstLessonPreparation.explanation,
      };
    case "deferred":
      return {
        title: "Waiting for better sources.",
        description: issue.error ?? "We look again at the next scheduled time.",
      };
    case "awaiting_approval":
      return {
        title: "Your sources are ready to check.",
        description: "Look through them below, change any you like, then approve them.",
      };
    case "failed":
      return {
        title: "Your first lesson was not written.",
        description: issue.error ?? "You can try again below.",
      };
    default:
      return {
        title: "No lessons yet.",
        description: `Ask for the first one when you are ready. ${firstLessonPreparation.explanation}`,
      };
  }
}

export function latestGeneratedIssue(issues) {
  return issues.find((issue) => issue.status === "generated");
}

export function recoveryAction(issue, sourceMode) {
  if (issue?.status !== "failed") return null;
  if (issue.failureCategory === "user_actionable" && sourceMode === "provided") {
    return { kind: "broaden_sources", label: "Add more sources and retry" };
  }
  if (issue.failureRetryable !== false) {
    return { kind: "retry", label: "Retry lesson" };
  }
  return { kind: "contact_support", label: "Contact support" };
}

function issueFallbackTitle(status) {
  if (status === "awaiting_approval") return "Sources ready to check";
  if (status === "deferred") return "No lesson written";
  if (status === "failed") return "Lesson not written";
  if (status === "queued" || status === "generating") return "Lesson being written";
  return "Lesson update";
}

function supportHref(issue) {
  const subject = encodeURIComponent(`Lesson preparation help · ${issue.incidentId ?? issue.id}`);
  return `mailto:support@learnloom.blog?subject=${subject}`;
}

function noticeFromLocation() {
  const params = new URLSearchParams(window.location.search);
  return params.has("created")
    ? `Your subject is saved. ${firstLessonPreparation.shortLabel}. You can leave while we write it.`
    : "";
}

function lessonHref(issueId) {
  return `/issues/${encodeURIComponent(issueId)}`;
}
