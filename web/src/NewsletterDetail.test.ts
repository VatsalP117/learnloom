import { describe, expect, it } from "vitest";
import {
  capabilityEvidence,
  lessonPresentation,
  latestGeneratedIssue,
  nextSelectedWeekdays,
  publicationAudience,
  recoveryAction,
  rhythmScheduleLabel,
  sourceRoleLabel,
  streamEmptyPresentation,
} from "./NewsletterDetail";

describe("stream lesson presentation", () => {
  it("shows a completed latest lesson as available for review", () => {
    expect(lessonPresentation({ progress: 100, completed: true })).toEqual({
      status: "Finished",
      cta: "Read it again",
      historyCta: "Read again",
      description: "You have finished this one.",
    });
  });

  it("keeps partially read lessons resumable", () => {
    expect(lessonPresentation({ progress: 42, completed: false })).toMatchObject({
      status: "42% read",
      cta: "Carry on",
      historyCta: "Carry on",
    });
  });
});

describe("learning rhythm controls", () => {
  it("keeps at least one selected weekday and supports one-day synthesis", () => {
    expect(nextSelectedWeekdays([1], 1)).toEqual([1]);
    expect(nextSelectedWeekdays([1, 3], 1)).toEqual([3]);
    expect(nextSelectedWeekdays([1, 3], 5)).toEqual([1, 3, 5]);
    expect(nextSelectedWeekdays([1, 3], 5, true)).toEqual([5]);
  });

  it("explains effective cadence instead of hiding automatic slowdown", () => {
    expect(rhythmScheduleLabel({
      id: "stream-1",
      name: "AI evaluation",
      topic: "AI evaluation",
      scheduleTime: "08:30",
      rhythmMode: "daily",
      effectiveRhythmMode: "weekly_synthesis",
      rhythmThrottledAt: "2026-08-12T00:00:00Z",
    })).toBe("Slowed to once a week, 08:30");
  });
});

describe("capability evidence", () => {
  it("uses completed and reviewed concept evidence instead of lesson-count progress", () => {
    expect(capabilityEvidence({
      completedCount: 1,
      reviewAttemptCount: 0,
      confidenceScore: 0,
    })).toContain("not yet answered from memory");
    expect(capabilityEvidence({
      completedCount: 2,
      reviewAttemptCount: 2,
      confidenceScore: 85,
    })).toBe("2 answers from memory, well remembered");
  });
});

describe("publication audience", () => {
  const site = { username: "alan", displayName: "Alan", visibility: "public", searchIndexing: false };
  const stream = { id: "stream-1", name: "Systems", topic: "systems", siteVisible: true };

  it("makes every content state and effective audience explicit", () => {
    expect(publicationAudience({ publicationState: "private" }, site, stream)).toContain("Only you");
    expect(publicationAudience({ publicationState: "draft" }, site, stream)).toContain("Draft");
    expect(publicationAudience({ publicationState: "published" }, { ...site, visibility: "private" }, stream))
      .toContain("site is private");
    expect(publicationAudience({ publicationState: "published" }, site, { ...stream, siteVisible: false }))
      .toContain("subject is private");
    expect(publicationAudience({ publicationState: "published" }, site, stream))
      .toBe("Public. Search engines are asked not to list it");
  });
});

describe("stream preparation and recovery presentation", () => {
  it("sets one honest preparation range while the first lesson is queued", () => {
    expect(streamEmptyPresentation({ status: "queued" })).toEqual({
      title: "Your first lesson is being written.",
      description: expect.stringContaining("5 to 15 minutes"),
    });
  });

  it("does not describe a deferred attempt as an unrequested first lesson", () => {
    expect(streamEmptyPresentation({
      status: "deferred",
      error: "There isn’t enough worthwhile evidence yet.",
    })).toEqual({
      title: "Waiting for better sources.",
      description: "There isn’t enough worthwhile evidence yet.",
    });
  });

  it("makes the source approval pause explicit before lesson generation", () => {
    expect(streamEmptyPresentation({ status: "awaiting_approval" })).toEqual({
      title: "Your sources are ready to check.",
      description: expect.stringContaining("approve them"),
    });
  });

  it("keeps an established stream anchored to its latest usable lesson", () => {
    expect(latestGeneratedIssue([
      { id: "failed-new", status: "failed" },
      { id: "lesson-previous", status: "generated" },
    ])?.id).toBe("lesson-previous");
  });

  it("maps safe failure categories to an executable recovery action", () => {
    expect(recoveryAction({
      status: "failed",
      failureCategory: "content_quality",
      failureRetryable: true,
    }, "discovered")).toMatchObject({ kind: "retry" });

    expect(recoveryAction({
      status: "failed",
      failureCategory: "user_actionable",
      failureRetryable: false,
    }, "provided")).toMatchObject({ kind: "broaden_sources" });

    expect(recoveryAction({
      status: "failed",
      failureCategory: "provider",
      failureRetryable: false,
    }, "hybrid")).toMatchObject({ kind: "contact_support" });
  });

  it("explains source roles without presenting a numeric trust score", () => {
    expect(sourceRoleLabel("official_primary")).toBe("Official or primary");
    expect(sourceRoleLabel("counterweight")).toBe("Another view");
    expect(sourceRoleLabel(undefined, "provided")).toBe("Chosen by you");
  });
});
