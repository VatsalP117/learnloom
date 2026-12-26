import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./useWorkspace", () => ({
  useWorkspace: () => ({
    newsletters: [],
    lessons: [],
    reviews: [],
    loading: false,
    loadingMore: false,
    error: "",
    hasMore: false,
    loadMore: vi.fn(),
    reload: vi.fn(),
  }),
}));

import App from "./App";
import AppGraph from "./AppGraph";

describe("primary app routes", () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        location: {
          origin: "https://app.learnloom.blog",
          pathname: "/",
          search: "",
          hash: "",
        },
      },
    });
  });

  it.each([
    ["/reading", "Read about anything."],
    ["/streams", "Read about anything."],
    ["/library", "Read about anything."],
    ["/review", "Answer from memory"],
    ["/publishing", "Public site"],
  ])("renders %s without the route-level loader", (pathname, expected) => {
    window.location.pathname = pathname;

    const markup = renderToStaticMarkup(<AppGraph />);

    expect(markup).toContain(expected);
    expect(markup).not.toContain("calm-loader");
  });

  it("routes /settings through the lazy Settings chunk fallback", () => {
    window.location.pathname = "/settings";

    const markup = renderToStaticMarkup(<AppGraph />);

    // Server rendering cannot resolve the lazy chunk, so the Suspense
    // fallback stands in; a real browser resolves it and shows the page.
    expect(markup).toContain("Opening…");
    expect(markup).not.toContain("Free beta");
  });

  it("renders the App wrapper fallback while the app graph chunk loads", () => {
    window.location.pathname = "/reading";
    const markup = renderToStaticMarkup(<App />);

    // The wrapper carries only the lazy import boundary, so server rendering
    // shows the Suspense fallback instead of any authenticated page.
    expect(markup).toContain("Opening Learnloom…");
    expect(markup).not.toContain("Read about anything.");
  });
});
