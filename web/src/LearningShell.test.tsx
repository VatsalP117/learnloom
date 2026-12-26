import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import LearningShell, { SessionActionsProvider, SignOutButton } from "./LearningShell";

describe("LearningShell", () => {
  it("marks the current part of the app for screen readers", () => {
    const markup = renderToStaticMarkup(<LearningShell active="Reading"><p>Page</p></LearningShell>);
    expect(markup).toContain('<a href="/reading" aria-current="page">Reading</a>');
    expect(markup.match(/aria-current/g)).toHaveLength(1);
    expect(markup).toContain("<p>Page</p>");
  });

  it("offers to log out only when there is a session", () => {
    expect(renderToStaticMarkup(<SignOutButton />)).toBe("");
    expect(renderToStaticMarkup(
      <SessionActionsProvider onSignOut={vi.fn()}><SignOutButton /></SessionActionsProvider>,
    )).toContain("Log out");
  });
});
