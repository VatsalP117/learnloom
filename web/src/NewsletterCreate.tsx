import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import LearningShell from "./LearningShell";
import { apiJSON } from "./api";
import { firstLessonPreparation } from "./preparation";
import type {
  NewsletterCreateResponse,
  OnboardingAttribution,
  OnboardingDraftResponse,
  SourcePortfolioPreviewResponse,
  SourceValidationResponse,
} from "./types";
import {
  buildNewsletterPayload,
  canSubmitNewsletter,
  draftToFormValues,
  usableSources,
} from "./newsletterForm";
import { streamTemplates, type StreamTemplate } from "./streamTemplates";
import {
  resolveInitialOnboardingDraft,
} from "./startingPath";

const defaultSource = () => ({ name: "", url: "", limit: 8 });
const topicIdeas = [
  "How AI systems learn and fail",
  "Production RAG evaluation",
  "The economics of clean energy",
];
const steps = [
  { number: 1, label: "Subject" },
  { number: 2, label: "Sources" },
  { number: 3, label: "Check and start" },
];

interface SourceValidation {
  status: "ready" | "unavailable";
  itemCount: number;
  message?: string;
}

export default function NewsletterCreate({ sourceDiscovery = false }) {
  const [step, setStep] = useState(1);
  const [sourceMode, setSourceMode] = useState(
    sourceDiscovery ? "discovered" : "provided",
  );
  const [sources, setSources] = useState(
    sourceDiscovery ? [] : [defaultSource()],
  );
  const [busy, setBusy] = useState(false);
  const [validatingSources, setValidatingSources] = useState(false);
  const [sourceValidation, setSourceValidation] = useState<SourceValidation[]>([]);
  const [portfolioPreview, setPortfolioPreview] = useState<SourcePortfolioPreviewResponse | null>(null);
  const [previewError, setPreviewError] = useState("");
  const [reviewBeforeLesson, setReviewBeforeLesson] = useState(false);
  const [showSpecificSources, setShowSpecificSources] = useState(!sourceDiscovery);
  const [selectedTemplate, setSelectedTemplate] = useState<StreamTemplate | null>(null);
  const [error, setError] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [draftReady, setDraftReady] = useState(false);
  const [draftStatus, setDraftStatus] = useState("");
  const [attribution, setAttribution] = useState<OnboardingAttribution | null>(null);
  const [attributionDismissed, setAttributionDismissed] = useState(false);
  const restoredDraft = useRef(false);
  const onboardingDraftID = useRef<string>(crypto.randomUUID());
  const onboardingDraftRevision = useRef(0);
  const draftSaveQueue = useRef<Promise<void>>(Promise.resolve());
  const draftCompleted = useRef(false);

  const [topic, setTopic] = useState("");
  const [name, setName] = useState("");
  const [learnerLevel, setLearnerLevel] = useState("intermediate");
  const [learnerGoal, setLearnerGoal] = useState("");
  const [lessonMinutes, setLessonMinutes] = useState(12);
  const [scheduleTime, setScheduleTime] = useState("08:00");
  const [timeZone, setTimeZone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  const [active, setActive] = useState(true);
  const [emailEnabled, setEmailEnabled] = useState(false);
  const [aiExplorationEnabled, setAIExplorationEnabled] = useState(false);
  const siteVisible = false;

  const validSources = useMemo(() => usableSources(sources), [sources]);
  const sourceReady = canSubmitNewsletter({ topic, sourceMode, sources });
  const stepReady = step === 1 ? topic.trim().length > 0 : step === 2 ? sourceReady : true;
  const showSources = sourceMode === "provided" || sourceMode === "hybrid";

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "auto" });
  }, [step]);

  useEffect(() => {
    const controller = new AbortController();
    let activeRequest = true;
    const restoreDraft = (draft: NonNullable<OnboardingDraftResponse["draft"]>, seeded: boolean) => {
      restoredDraft.current = true;
      onboardingDraftID.current = draft.id;
      onboardingDraftRevision.current = draft.revision;
      const values = draftToFormValues(draft.payload, sourceDiscovery);
      setName(values.name);
      setTopic(values.topic);
      setLearnerLevel(values.learnerLevel);
      setLearnerGoal(values.learnerGoal);
      setLessonMinutes(values.lessonMinutes);
      setScheduleTime(values.scheduleTime);
      setTimeZone(values.timeZone);
      setActive(values.active);
      setEmailEnabled(values.emailEnabled);
      setAIExplorationEnabled(values.aiExplorationEnabled);
      setSourceMode(values.sourceMode);
      setReviewBeforeLesson(values.reviewBeforeLesson);
      setShowSpecificSources(values.showSpecificSources);
      const restoredTemplate = values.templateId
        ? streamTemplates.find((template) =>
            template.id === values.templateId && template.version === values.templateVersion,
          ) ?? null
        : null;
      setSelectedTemplate(restoredTemplate);
      setSources(values.sources.map((source) => ({
        name: source.name,
        url: source.url,
        limit: Number(source.limit ?? 8),
      })));
      setAttribution(values.attribution ?? null);
      const restoredStep = Math.max(1, Math.min(3, draft.step));
      setStep(restoredStep);
      setDraftStatus(seeded
        ? "Started from a shared subject. Nothing is saved to your account until you start it."
        : `Restored setup saved ${formatDraftTime(draft.updatedAt)}.`);
      setDraftReady(true);
      if (restoredStep === 3 && sourceDiscovery && values.sourceMode !== "provided" && values.topic) {
        apiJSON<SourcePortfolioPreviewResponse>(
          "/api/source-portfolio/preview",
          {
            method: "POST",
            body: {
              topic: values.topic,
              learnerGoal: values.learnerGoal,
              learnerLevel: values.learnerLevel,
              onboardingDraftId: draft.id,
            },
            signal: controller.signal,
          },
        )
          .then(setPortfolioPreview)
          .catch((requestError) => {
            if (requestError.name !== "AbortError") setPreviewError(requestError.message);
          });
      }
    };
    const loadDraft = async () => {
      const resolution = await resolveInitialOnboardingDraft({
        getDraft: () => apiJSON<OnboardingDraftResponse>(
          "/api/onboarding/draft",
          { signal: controller.signal },
        ),
        startSeeded: () => apiJSON<OnboardingDraftResponse>(
          "/api/onboarding/draft/start",
          { method: "POST", body: {}, signal: controller.signal },
        ),
        search: window.location.search,
      });
      if (!activeRequest) return;
      const failure = resolution.error instanceof Error ? resolution.error : null;
      if (failure && failure.name !== "AbortError" && !resolution.seeded) {
        setDraftStatus("Setup will remain on this device until syncing is available.");
      }
      if (resolution.draft) {
        // Both the existing draft and a freshly seeded one hydrate unchanged.
        restoreDraft(resolution.draft, resolution.seeded);
        return;
      }
      setDraftReady(true);
    };
    loadDraft().catch((requestError) => {
      if (requestError.name !== "AbortError") {
        setDraftStatus("Setup will remain on this device until syncing is available.");
      }
    });
    return () => {
      activeRequest = false;
      controller.abort();
    };
  }, [sourceDiscovery]);

  const saveDraft = useCallback((stepValue = step) => {
    const meaningful = stepValue > 1 || Boolean(
      topic.trim() || learnerGoal.trim() || name.trim() ||
      sources.some((source) => source.url.trim()),
    );
    if (!draftReady || !meaningful || draftCompleted.current) return Promise.resolve();
    const body = {
      draftId: onboardingDraftID.current,
      expectedRevision: onboardingDraftRevision.current,
      step: stepValue,
      payload: {
        name,
        topic,
        learnerLevel,
        learnerGoal,
        lessonMinutes,
        scheduleTime,
        timeZone,
        active,
        emailEnabled,
        aiExplorationEnabled,
        sourceMode,
        sourceReviewMode: reviewBeforeLesson ? "review" : "auto",
        sources,
        templateId: selectedTemplate?.id,
        templateVersion: selectedTemplate?.version,
        attribution: attribution ?? undefined,
      },
    };
    const queued = draftSaveQueue.current
      .catch(() => {})
      .then(async () => {
        if (draftCompleted.current) return;
        body.expectedRevision = onboardingDraftRevision.current;
        const result = await apiJSON<OnboardingDraftResponse>("/api/onboarding/draft", {
          method: "PUT",
          body,
        });
        if (result.draft) onboardingDraftRevision.current = result.draft.revision;
        setDraftStatus("Setup saved.");
      })
      .catch((requestError) => {
        setDraftStatus(requestError?.code === "conflict"
          ? "This setup changed elsewhere. Reload to use the latest version."
          : "Couldn’t sync setup yet. We’ll retry after your next change.");
        throw requestError;
      });
    const settled = queued.catch(() => {});
    draftSaveQueue.current = settled;
    return settled;
  }, [
    active,
    aiExplorationEnabled,
    attribution,
    draftReady,
    emailEnabled,
    learnerGoal,
    learnerLevel,
    lessonMinutes,
    name,
    reviewBeforeLesson,
    scheduleTime,
    selectedTemplate,
    sourceMode,
    sources,
    step,
    timeZone,
    topic,
  ]);

  useEffect(() => {
    if (!draftReady) return undefined;
    if (restoredDraft.current) {
      restoredDraft.current = false;
      return undefined;
    }
    const timeout = window.setTimeout(() => {
      void saveDraft();
    }, 600);
    return () => {
      window.clearTimeout(timeout);
    };
  }, [draftReady, saveDraft]);

  function addSource() {
    setSourceValidation([]);
    setSources((current) => [...current, defaultSource()]);
  }

  function removeSource(index) {
    setSourceValidation([]);
    setSources((current) => current.filter((_, position) => position !== index));
  }

  function updateSource(index, field, value) {
    setSourceValidation([]);
    setSources((current) =>
      current.map((source, position) =>
        position === index ? { ...source, [field]: value } : source,
      ),
    );
  }

  function handleModeChange(mode) {
    setSourceValidation([]);
    setPortfolioPreview(null);
    setPreviewError("");
    setSourceMode(mode);
    if (mode !== "discovered") setShowSpecificSources(true);
    if (mode === "discovered") {
      setSources([]);
    } else if (sources.length === 0) {
      setSources([defaultSource()]);
    }
  }

  function applyTemplate(template) {
    setSelectedTemplate(template);
    setName(template.name);
    setTopic(template.topic);
    setLearnerGoal(template.learnerGoal);
    setLearnerLevel(template.learnerLevel);
    setLessonMinutes(template.lessonMinutes);
    setSourceMode("provided");
    setShowSpecificSources(true);
    setSources(template.sources.map((source) => ({ ...source })));
    setSourceValidation([]);
    setError("");
  }

  async function validateProvidedSources() {
    if (!showSources) return true;
    setValidatingSources(true);
    setError("");
    try {
      const result = await apiJSON<SourceValidationResponse>("/api/sources/validate", {
        method: "POST",
        body: { sources: validSources, onboardingDraftId: onboardingDraftID.current },
      });
      const validations = result.sources ?? [];
      setSourceValidation(validations);
      if (validations.some((validation) => validation.status !== "ready")) {
        setError("One or more sources could not be read. Fix or replace them before continuing.");
        return false;
      }
      return true;
    } catch (requestError) {
      setError(requestError.message);
      return false;
    } finally {
      setValidatingSources(false);
    }
  }

  async function continueSetup() {
    if (!stepReady) return;
    await saveDraft(step === 1 ? 2 : step);
    if (step === 2 && !(await validateProvidedSources())) return;
    if (step === 2 && sourceDiscovery && sourceMode !== "provided") {
      setValidatingSources(true);
      setPreviewError("");
      try {
        const preview = await apiJSON<SourcePortfolioPreviewResponse>(
          "/api/source-portfolio/preview",
          {
            method: "POST",
            body: {
              topic: topic.trim(),
              learnerGoal: learnerGoal.trim(),
              learnerLevel,
              onboardingDraftId: onboardingDraftID.current,
            },
          },
        );
        setPortfolioPreview(preview);
      } catch (requestError) {
        setPortfolioPreview(null);
        setPreviewError(requestError.message);
      } finally {
        setValidatingSources(false);
      }
    }
    if (step === 2) await saveDraft(3);
    setError("");
    setStep((current) => Math.min(3, current + 1));
  }

  async function submit(event) {
    event.preventDefault();
    if (step < 3) {
      await continueSetup();
      return;
    }

    setBusy(true);
    setError("");
    try {
      draftCompleted.current = true;
      await draftSaveQueue.current;
      const body = buildNewsletterPayload({
        name,
        topic,
        learnerLevel,
        learnerGoal,
        lessonMinutes,
        scheduleTime,
        timeZone,
        active,
        emailEnabled,
        aiExplorationEnabled,
        siteVisible,
        sourceMode,
        sourceReviewMode: reviewBeforeLesson ? "review" : "auto",
        sources: validSources,
        templateId: selectedTemplate?.id,
        templateVersion: selectedTemplate?.version,
        onboardingDraftId: onboardingDraftID.current,
        onboardingDraftRevision: onboardingDraftRevision.current,
      });
      const result = await apiJSON<NewsletterCreateResponse>(
        "/api/newsletters",
        { method: "POST", body },
      );
      window.location.assign(
        `/welcome/${encodeURIComponent(result.newsletter.id)}`,
      );
    } catch (requestError) {
      draftCompleted.current = false;
      setError(requestError.message);
      setBusy(false);
    }
  }

  async function discardSetup() {
    setBusy(true);
    draftCompleted.current = true;
    try {
      await draftSaveQueue.current;
      const params = new URLSearchParams({
        reason: "abandoned",
        draftId: onboardingDraftID.current,
        expectedRevision: String(onboardingDraftRevision.current),
      });
      await apiJSON(
        `/api/onboarding/draft?${params.toString()}`,
        { method: "DELETE" },
      );
    } catch {
      // Leaving remains available even if the best-effort discard cannot sync.
    }
    window.location.assign("/reading");
  }

  return (
    <LearningShell active="Reading">
      <section className="loom-page create-page">
        <div className="create-inner">
          <a className="loom-back" href="/reading">Back to reading</a>
          <section className="create-heading">
            <h1>{step === 1 ? "What do you want to read about?" : step === 2 ? "Where should it come from?" : "Check it before we start."}</h1>
            <p>
              {step === 1
                ? "Name a subject or a question. It can be broad. Each lesson follows on from the last one."
                : step === 2
                  ? "Every lesson is written from sources you can open. You can let us find them or name your own."
                  : "This is where we would start. Choose how long the lessons are and when they come."}
            </p>
          </section>

          {attribution && !attributionDismissed ? (
            <aside className="starting-path-banner" role="note">

              <p>
                Starting from{" "}
                <a href={attribution.canonicalUrl} target="_blank" rel="noopener noreferrer">
                  {attribution.title}
                </a>
                , shared by {attribution.ownerName}.
              </p>
              <button
                type="button"
                aria-label="Dismiss this note"
                onClick={() => setAttributionDismissed(true)}
              >

              </button>
            </aside>
          ) : null}

          <ol className="setup-steps" aria-label="Setup progress">
            {steps.map((item) => (
              <li className={`${step === item.number ? "current" : ""} ${step > item.number ? "complete" : ""}`} key={item.number}>
                <button type="button" disabled={item.number > step} onClick={() => setStep(item.number)}>
                  <span>{item.number}</span>
                  <strong>{item.label}</strong>
                </button>
              </li>
            ))}
          </ol>

          {draftStatus ? <p className="onboarding-draft-status" role="status">{draftStatus}</p> : null}

          {error ? <div className="create-error" role="alert">{error}</div> : null}
          <form className="newsletter-form setup-form" onSubmit={submit}>
            {step === 1 ? (
              <fieldset className="setup-panel">
                <legend className="sr-only">Subject</legend>
                <div className="template-picker">
                  <div>
                    <span className="loom-label">Start from an example</span>
                    <p>Each one comes with sources already chosen. You can change anything.</p>
                  </div>
                  <div className="template-grid">
                    {streamTemplates.map((template) => (
                      <button type="button" key={template.id} onClick={() => applyTemplate(template)}>
                        <strong>{template.name}</strong>
                        <span>{template.outcome}</span>
                        <small>{template.sources.length} sources. {template.lessonMinutes} minutes a lesson</small>
                      </button>
                    ))}
                  </div>
                  {selectedTemplate ? (
                    <article className="template-sample">
                      <span className="loom-label">What a lesson might cover</span>
                      <strong>{selectedTemplate.sample.objective}</strong>
                      <div>
                        {selectedTemplate.sample.concepts.map((concept) => (
                          <span key={concept}>{concept}</span>
                        ))}
                      </div>
                      <p><b>It might ask:</b> {selectedTemplate.sample.retrievalPrompt}</p>
                      <small>The real lesson depends on what your sources say when it is written.</small>
                    </article>
                  ) : null}
                </div>
                <label className="hero-field">
                  <span>Subject or question</span>
                  <textarea
                    name="topic"
                    required
                    maxLength={400}
                    rows={4}
                    autoFocus
                    placeholder="For example, how vaccines are tested"
                    value={topic}
                    onChange={(event) => setTopic(event.target.value)}
                  />
                  <small>{topic.length}/400</small>
                </label>
                <div className="topic-ideas" aria-label="Topic examples">
                  <span>Or try</span>
                  {topicIdeas.map((idea) => (
                    <button type="button" key={idea} onClick={() => setTopic(idea)}>{idea}</button>
                  ))}
                </div>
                <div className="intent-grid">
                  <label>
                    <span>Your current level</span>
                    <select name="learnerLevel" value={learnerLevel} onChange={(event) => setLearnerLevel(event.target.value)}>
                      <option value="beginner">New to it</option>
                      <option value="intermediate">I know the basics</option>
                      <option value="advanced">I know it well</option>
                    </select>
                  </label>
                  <label>
                    <span>What do you want to be able to do? <em>Optional</em></span>
                    <textarea
                      name="learnerGoal"
                      maxLength={500}
                      rows={3}
                      placeholder="For example, explain the trade-offs and make better decisions."
                      value={learnerGoal}
                      onChange={(event) => setLearnerGoal(event.target.value)}
                    />
                  </label>
                </div>
              </fieldset>
            ) : null}

            {step === 2 ? (
              <fieldset className="setup-panel">
                <legend className="sr-only">Sources</legend>
                <div className={`mode-options mode-options-grid ${busy ? "busy" : ""}`}>
                  {sourceDiscovery ? (
                    <label className={`mode-card ${sourceMode === "discovered" ? "selected" : ""}`}>
                      <input type="radio" name="sourceModeRadio" value="discovered" checked={sourceMode === "discovered"} onChange={() => handleModeChange("discovered")} disabled={busy} />
                      <div className="mode-body"><strong>Find sources for me</strong><small>We look for good sources on this subject and check that they work.</small></div>
                    </label>
                  ) : null}
                  {!sourceDiscovery || showSpecificSources ? (
                    <label className={`mode-card ${sourceMode === "provided" ? "selected" : ""}`}>
                      <input type="radio" name="sourceModeRadio" value="provided" checked={sourceMode === "provided"} onChange={() => handleModeChange("provided")} disabled={busy} />
                      <div className="mode-body"><strong>Use only my sources</strong><small>Add the publications, feeds or pages you already trust.</small></div>
                    </label>
                  ) : null}
                  {sourceDiscovery && showSpecificSources ? (
                    <label className={`mode-card ${sourceMode === "hybrid" ? "selected" : ""}`}>
                      <input type="radio" name="sourceModeRadio" value="hybrid" checked={sourceMode === "hybrid"} onChange={() => handleModeChange("hybrid")} disabled={busy} />
                      <div className="mode-body"><strong>Use mine and fill the gaps</strong><small>We add others only when yours do not cover something.</small></div>
                    </label>
                  ) : null}
                </div>

                {sourceDiscovery ? (
                  <button
                    className="specific-sources-toggle"
                    type="button"
                    onClick={() => {
                      if (showSpecificSources) handleModeChange("discovered");
                      setShowSpecificSources((current) => !current);
                    }}
                  >{showSpecificSources ? "Let Learnloom find the sources" : "Name my own sources"}</button>
                ) : null}

                {!sourceDiscovery ? (
                  <div className="source-guidance"><p><strong>You choose the sources.</strong><span>Add at least one feed, publication or page. You can change them later.</span></p></div>
                ) : null}

                {showSources ? (
                  <div className="source-section">
                    <div className="source-section-heading">
                      <div><strong>Your sources</strong><span>One is enough to start.</span></div>
                      <button className="add-source" type="button" disabled={busy || sources.length >= 12} onClick={addSource}>Add source</button>
                    </div>
                    <div className="source-editor">
                      {sources.map((source, index) => (
                        <div key={index}>
                          <div className="source-row guided-source-row">
                            <span className="source-number">{index + 1}</span>
                            <label><span>Source URL</span><input aria-label={`Source ${index + 1} URL`} required type="url" placeholder="https://publication.com or feed.xml" value={source.url} onChange={(event) => updateSource(index, "url", event.target.value)} /></label>
                            <label><span>Label <em>Optional</em></span><input aria-label={`Source ${index + 1} name`} maxLength={120} placeholder="Publication name" value={source.name} onChange={(event) => updateSource(index, "name", event.target.value)} /></label>
                            <button className="remove-source" type="button" aria-label={`Remove source ${index + 1}`} disabled={busy || sources.length === 1} onClick={() => removeSource(index)}></button>
                          </div>
                          {sourceValidation[index] ? (
                            <div className={`source-validation ${sourceValidation[index].status}`}>
                              {sourceValidation[index].status === "ready"
                                ? <><span>Works. {sourceValidation[index].itemCount} recent items found</span></>
                                : <><span aria-hidden="true">!</span><span>{sourceValidation[index].message}</span></>}
                            </div>
                          ) : null}
                        </div>
                      ))}
                    </div>
                    <p className="source-validation-note">
                      We check each source before we start, and read only what is public.
                    </p>
                  </div>
                ) : null}
              </fieldset>
            ) : null}

            {step === 3 ? (
              <div className="review-layout">
                <fieldset className="setup-panel rhythm-panel">
                  <legend className="sr-only">Sources and schedule</legend>
                  <section className="portfolio-preview" aria-labelledby="portfolio-preview-heading">
                    {portfolioPreview?.researchPlan ? (
                      <section className="research-plan-preview" aria-labelledby="research-plan-heading">
                        <span className="loom-label">Likely first lesson</span>
                        <h2 id="research-plan-heading">{portfolioPreview.researchPlan.likelyFirstLesson}</h2>
                        <p>{portfolioPreview.researchPlan.objective}</p>
                        <ol>
                          {portfolioPreview.researchPlan.initialConcepts.map((concept, index) => (
                            <li key={concept}><span>{index + 1}</span>{concept}</li>
                          ))}
                        </ol>
                        <small>
                          It takes {portfolioPreview.researchPlan.minimumPreparationMinutes} to {portfolioPreview.researchPlan.maximumPreparationMinutes} minutes to write. The plan can change once we have read the sources.
                        </small>
                      </section>
                    ) : null}
                    <div className="portfolio-preview-heading">
                      <div>
                        <h2 id="portfolio-preview-heading">Where we would look first</h2>
                      </div>
                      {sourceMode !== "provided" ? <span>{portfolioPreview?.items.length ?? 0} found</span> : null}
                    </div>
                    {sourceMode === "provided" ? (
                      <div className="provided-preview-list">
                        {validSources.map((source) => (
                          <article key={source.url}>

                            <div><strong>{source.name || new URL(source.url).hostname}</strong><small>Your source, checked and working</small></div>
                          </article>
                        ))}
                      </div>
                    ) : portfolioPreview?.items.length ? (
                      <div className="portfolio-preview-list">
                        {portfolioPreview.items.map((source) => (
                          <article key={`${source.role}:${source.url}`}>
                            <span>{sourceRoleLabel(source.role)}</span>
                            <div><strong>{source.title || source.registrableDomain}</strong><small>{source.selectionReason}</small></div>
                            <a href={source.url} target="_blank" rel="noreferrer">Open</a>
                          </article>
                        ))}
                      </div>
                    ) : (
                      <div className="portfolio-preview-unavailable">
                        <strong>{previewError ? "We could not show a preview" : "Nothing found yet"}</strong>
                        <p>{previewError || "We search more widely after you start. You can still ask to see the sources before anything is written."}</p>
                        <button type="button" onClick={() => { setStep(2); setPreviewError(""); }}>Change sources</button>
                      </div>
                    )}
                    {portfolioPreview?.missingRoles.length ? (
                      <p className="portfolio-gap-note">
                        We have not found enough of these yet: {portfolioPreview.missingRoles.map(sourceRoleLabel).join(", ")}. We keep looking before writing.
                      </p>
                    ) : null}
                    <small>These are places to look, not citations. Each lesson lists exactly what it used.</small>
                  </section>

                  <label className="approval-choice">
                    <input type="checkbox" checked={reviewBeforeLesson} onChange={(event) => setReviewBeforeLesson(event.target.checked)} />
                    <span><strong>Show me the sources before the first lesson</strong><small>We stop once the sources are ready. You can block or replace any of them before we write.</small></span>
                  </label>
                  <div className="rhythm-intro"><div><strong>One short lesson a day</strong><p>You can slow this down or pause it at any time.</p></div></div>
                  <div className="form-grid">
                    <label>
                      <span>Lesson length</span>
                      <select name="lessonMinutes" value={lessonMinutes} onChange={(event) => setLessonMinutes(Number(event.target.value))}>
                        <option value="8">8 minutes</option>
                        <option value="12">12 minutes</option>
                        <option value="15">15 minutes</option>
                        <option value="25">25 minutes</option>
                      </select>
                    </label>
                    <label>
                      <span>Ready each day at</span>
                      <input name="scheduleTime" type="time" value={scheduleTime} onChange={(event) => setScheduleTime(event.target.value)} />
                    </label>
                  </div>
                  <label className="delivery-choice">
                    <span><strong>Keep them in Learnloom</strong><small>You find them under Reading.</small></span>
                    <input type="radio" name="deliveryChoice" checked={!emailEnabled} onChange={() => setEmailEnabled(false)} />
                  </label>
                  <label className="delivery-choice">
                    <span><strong>Email them too</strong><small>One email when a lesson is ready.</small></span>
                    <input type="radio" name="deliveryChoice" checked={emailEnabled} onChange={() => setEmailEnabled(true)} />
                  </label>

                  <button className="more-options-toggle" type="button" onClick={() => setShowAdvanced((current) => !current)} aria-expanded={showAdvanced}>
                    {showAdvanced ? "Hide" : "Show"} optional settings
                  </button>
                  {showAdvanced ? (
                    <div className="optional-settings">
                      <label><span>Name <em>Optional</em></span><input name="name" maxLength={80} placeholder="We make one from your subject" value={name} onChange={(event) => setName(event.target.value)} /></label>
                      <label><span>Time zone</span><input name="timeZone" value={timeZone} onChange={(event) => setTimeZone(event.target.value)} /></label>
                      <label className="switch-row"><span><strong>Write lessons on this schedule</strong><small>Turn this off to ask for each one yourself.</small></span><input name="active" type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} /></label>
                      <label className="switch-row"><span><strong>Add ideas that go beyond the sources</strong><small>They are written by AI and always marked.</small></span><input name="aiExplorationEnabled" type="checkbox" checked={aiExplorationEnabled} onChange={(event) => setAIExplorationEnabled(event.target.checked)} /></label>
                    </div>
                  ) : null}
                </fieldset>

                <aside className="setup-review" aria-label="Summary">
                  <p className="loom-label">Your subject</p>
                  <h2>{name.trim() || topic.trim()}</h2>
                  <p>{learnerGoal.trim() || "Short lessons that follow on from each other."}</p>
                  <dl>
                    <div><dt>Sources</dt><dd>{sourceMode === "discovered" ? "Found by Learnloom" : `${validSources.length} of your own${validSources.length === 1 ? "" : "s"}`}</dd></div>
                    <div><dt>First lesson</dt><dd>{reviewBeforeLesson ? "Waits for you to check the sources" : "Starts straight away"}</dd></div>
                    <div><dt>When</dt><dd>Daily at {scheduleTime}</dd></div>
                    <div><dt>Length</dt><dd>{lessonMinutes} minutes</dd></div>
                    <div><dt>Sent to</dt><dd>{emailEnabled ? "Learnloom and email" : "Learnloom"}</dd></div>
                  </dl>
                  <small>
                    {firstLessonPreparation.shortLabel}.
                    You can leave while we write it.
                  </small>
                </aside>
              </div>
            ) : null}

            <div className="form-actions setup-actions">
              {step > 1 ? <button className="create-secondary" type="button" onClick={() => setStep((current) => current - 1)}>Back</button> : <button className="create-secondary" type="button" onClick={discardSetup}>Discard</button>}
              <span>Step {step} of 3</span>
              {step < 3 ? (
                <button className="loom-button" disabled={!stepReady || validatingSources} type="submit">
                  {validatingSources ? "Checking sources…" : "Continue"}
                </button>
              ) : (
                <button className="loom-button create-submit" disabled={busy || !sourceReady} type="submit">{busy ? "Starting…" : "Start this subject"}</button>
              )}
            </div>
          </form>
        </div>
      </section>
    </LearningShell>
  );
}

function sourceRoleLabel(role: string) {
  return ({
    official_primary: "Official",
    research: "Research",
    practitioner_explainer: "Practitioner",
    reporting_context: "News and background",
    counterweight: "Another view",
  })[role] ?? "Other source";
}

function formatDraftTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "recently";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date);
}
