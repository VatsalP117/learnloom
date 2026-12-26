import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { useWorkspaceMock, defaultWorkspace } = vi.hoisted(() => {
  const createdAt = (daysAgo: number) => {
    const value = new Date();
    value.setDate(value.getDate() - daysAgo);
    value.setHours(8, 0, 0, 0);
    return value.toISOString();
  };

  const newsletter = {
    id: "hero",
    name: "Hero Stream",
    active: true,
    lessonMinutes: 12,
  };
  const lesson = {
    id: "issue-1",
    title: "Hero lesson title",
    status: "generated",
    newsletterId: "hero",
    newsletter,
    createdAt: createdAt(0),
  };
  const reviews = [
    {
      id: "review-1",
      issueId: "issue-1",
      objective: "Recall the mechanism.",
      prompt: "Name the mechanism.",
      answerRubric: "Accurate mechanism.",
      correctiveExplanation: "Reopen the lesson.",
      stage: 0,
      dueAt: createdAt(0),
    },
    {
      id: "review-2",
      issueId: "issue-1",
      objective: "Recall the evidence.",
      prompt: "What evidence supports it?",
      answerRubric: "Accurate evidence.",
      correctiveExplanation: "Reopen the lesson.",
      stage: 0,
      dueAt: createdAt(0),
    },
  ];

  const defaultWorkspace = {
    snapshot: undefined,
    newsletters: [newsletter],
    lessons: [lesson],
    reviews,
    error: "",
    loading: false,
    loadingMore: false,
    hasMore: false,
    loadMore: () => Promise.resolve(),
    reload: () => Promise.resolve(),
  };

  return { useWorkspaceMock: vi.fn(() => defaultWorkspace), defaultWorkspace };
});

vi.mock("./useWorkspace", () => ({
  useWorkspace: useWorkspaceMock,
  invalidateWorkspaceCache: vi.fn(),
}));

import ReviewPage from "./ReviewPage";

describe("redesigned Review page render", () => {
  beforeEach(() => {
    useWorkspaceMock.mockReturnValue(defaultWorkspace);
  });

  it("asks before it shows the answer", () => {
    const markup = renderToStaticMarkup(<ReviewPage />);

    expect(markup).toContain("<h1>Answer from memory</h1>");
    expect(markup).toContain("Hero Stream");
    expect(markup).toContain("Name the mechanism.");
    expect(markup).toContain("2 due now");
    expect(markup).toContain("Show the answer");
    expect(markup).not.toContain("Accurate mechanism.");
    expect(markup).not.toContain("A good answer");
  });

  it("says when nothing is due", () => {
    useWorkspaceMock.mockReturnValue({ ...defaultWorkspace, reviews: [] });
    const markup = renderToStaticMarkup(<ReviewPage />);

    expect(markup).toContain("Nothing to answer today.");
    expect(markup).toContain('href="/reading"');
    expect(markup).not.toContain("Show the answer");
  });

  it("shows loading and errors", () => {
    useWorkspaceMock.mockReturnValue({ ...defaultWorkspace, loading: true, reviews: [] });
    expect(renderToStaticMarkup(<ReviewPage />)).toContain("Finding your questions…");

    useWorkspaceMock.mockReturnValue({ ...defaultWorkspace, error: "The questions are unreachable.", reviews: [] });
    const markup = renderToStaticMarkup(<ReviewPage />);
    expect(markup).toContain("The questions are unreachable.");
    expect(markup).toContain("Try again");
    expect(markup).not.toContain("Nothing to answer today.");
  });
});
