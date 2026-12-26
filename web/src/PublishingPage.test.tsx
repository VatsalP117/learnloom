import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("./useWorkspace", () => ({
  useWorkspace: () => ({
    newsletters: [],
    loading: false,
  }),
}));

import PublishingPage from "./PublishingPage";
import type { Site } from "./types";

function renderPublishing(site: Site) {
  return renderToStaticMarkup(
    <PublishingPage site={site} onSiteUpdate={vi.fn()} />,
  );
}

describe("PublishingPage search discovery", () => {
  it("keeps search indexing separate from public visibility", () => {
    const markup = renderPublishing({
      username: "maya",
      displayName: "Maya’s Learning Garden",
      visibility: "public",
      searchIndexing: false,
    });

    expect(markup).toContain("Search engines");
    expect(markup).toContain(">Allow</button>");
    expect(markup).toContain("Links still work");
  });

  it("does not allow indexing while the site is private", () => {
    const markup = renderPublishing({
      username: "maya",
      displayName: "Maya’s Learning Garden",
      visibility: "private",
      searchIndexing: false,
    });

    expect(markup).toContain('<button type="button" disabled="">Allow</button>');
  });

  it("shows when the owner has opted into search indexing", () => {
    const markup = renderPublishing({
      username: "maya",
      displayName: "Maya’s Learning Garden",
      visibility: "public",
      searchIndexing: true,
    });

    expect(markup).toContain("Do not allow");
    expect(markup).toContain("Published pages may appear");
  });
});

describe("PublishingPage redesigned shell", () => {
  it("opts into the redesigned dashboard shell and keeps the privacy ladder", () => {
    const markup = renderPublishing({
      username: "maya",
      displayName: "Maya’s Learning Garden",
      visibility: "private",
      searchIndexing: false,
    });

    expect(markup).toContain("publishing-page");
    expect(markup).toContain("What readers see");
    expect(markup).toContain("Who can see what");
    expect(markup).toContain("Site private");
    expect(markup).toContain("Search engines");
    expect(markup).toContain("Publish site");
    expect(markup).toContain(">Allow</button>");
  });

  it("keeps the claim flow and its validation for unclaimed sites", () => {
    const markup = renderToStaticMarkup(
      <PublishingPage site={null} onSiteUpdate={vi.fn()} />,
    );

    expect(markup).toContain("Choose an address.");
    expect(markup).toContain("Your site starts private");
    expect(markup).toContain('minLength="3"');
    expect(markup).toContain('maxLength="30"');
    expect(markup).toContain('pattern="[a-zA-Z][a-zA-Z0-9-]{1,28}[a-zA-Z0-9]"');
    expect(markup).toContain("Create private site");
  });
});
