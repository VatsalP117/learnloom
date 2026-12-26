import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import NewsletterCreate from "./NewsletterCreate";

describe("NewsletterCreate", () => {
  it("renders step one with validation and no effects or network", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    try {
      const markup = renderToStaticMarkup(<NewsletterCreate />);

      // Step one: guided heading, progress rail, and step counter.
      expect(markup).toContain("What do you want to read about?");
      expect(markup).toContain("Setup progress");
      expect(markup).toContain("Step 1 of 3");

      // Step-one gating: topic is required and Continue starts disabled.
      expect(markup).toContain('name="topic"');
      expect(markup).toContain("required");
      expect(markup).toContain("Continue");
      expect(markup).toContain('disabled=""');

      // Later steps stay hidden until gated through.
      expect(markup).not.toContain("Find sources for me");
      expect(markup).not.toContain("Start this subject");

      // SSR runs no effects, so the draft restore/autosave never fetch.
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
