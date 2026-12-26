import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LessonFeedbackPanel, ReaderReturnLink, askBeforeReading, readerAudienceLabel } from "./IssueDetail";

describe("LessonFeedbackPanel", () => {
  it("hydrates durable learner signals and keeps them optional", () => {
    const markup = renderToStaticMarkup(
      <LessonFeedbackPanel
        issueId="issue-1"
        initialFeedback={{
          difficulty: "right",
          relevance: "very_relevant",
          recallConfidence: "medium",
        }}
      />,
    );

    expect(markup).toContain("How was this lesson?");
    expect(markup).toContain('aria-pressed="true">About right');
    expect(markup).toContain('aria-pressed="true">Very');
    expect(markup).toContain('aria-pressed="true">Some');
    expect(markup).toContain("This is private");
  });
});

describe("reader return control", () => {
  it("renders a real anchor for the contextual origin", () => {
    const markup = renderToStaticMarkup(
      <ReaderReturnLink href="/reading?tab=all" label="reading" />,
    );

    expect(markup).toContain('href="/reading?tab=all"');
    expect(markup).toContain("Back to reading");
  });

  it("renders the parent-stream fallback anchor", () => {
    const markup = renderToStaticMarkup(
      <ReaderReturnLink href="/newsletters/quantum-42" label="Quantum Field Theory" />,
    );

    expect(markup).toContain('href="/newsletters/quantum-42"');
    expect(markup).toContain("Back to Quantum Field Theory");
  });
});

describe("reader audience label", () => {
  const stream = { siteVisible: true };
  const site = { visibility: "public", searchIndexing: false };

  it("reports content state and effective publishing gates", () => {
    expect(readerAudienceLabel({ publicationState: "draft" }, stream, site)).toBe("Draft. Only you can read this");
    expect(readerAudienceLabel({ publicationState: "published" }, stream, { ...site, visibility: "private" }))
      .toContain("site is private");
    expect(readerAudienceLabel({ publicationState: "published" }, stream, site)).toBe("Public, not listed in search");
  });
});

it("asks the first question only before a lesson is started", () => {
  const fresh = { questions: ["Why?"], completed: false, answered: false, progress: 0 };
  expect(askBeforeReading(fresh)).toBe(true);
  expect(askBeforeReading({ ...fresh, questions: [] })).toBe(false);
  expect(askBeforeReading({ ...fresh, completed: true })).toBe(false);
  expect(askBeforeReading({ ...fresh, answered: true })).toBe(false);
  expect(askBeforeReading({ ...fresh, progress: 30 })).toBe(false);
});
