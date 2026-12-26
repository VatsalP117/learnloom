import { expect, it } from "vitest";
import { lessonToOpen, subjectSummary } from "./ReadingPage";
import type { Issue, Newsletter } from "../types";

const lesson = (id: string, status = "generated") => ({ id, status, newsletterId: "s" }) as Issue;
const states: Record<string, { progress: number; completed: boolean }> = {
  done: { progress: 100, completed: true }, started: { progress: 40, completed: false },
};
const stateFor = (id: string) => states[id] ?? { progress: 0, completed: false };

it("opens the lesson already started before a newer one", () => {
  expect(lessonToOpen([lesson("new"), lesson("started"), lesson("done")], stateFor)?.id).toBe("started");
  expect(lessonToOpen([lesson("queued", "queued"), lesson("new")], stateFor)?.id).toBe("new");
  expect(lessonToOpen([lesson("done")], stateFor)).toBeUndefined();
});

it("sums up a subject in words", () => {
  const subject = { id: "s", active: true } as Newsletter;
  expect(subjectSummary(subject, [], stateFor)).toBe("The first lesson is being prepared");
  expect(subjectSummary(subject, [lesson("done"), lesson("new")], stateFor)).toBe("2 lessons, 1 finished");
  expect(subjectSummary({ ...subject, active: false }, [lesson("new")], stateFor)).toBe("1 lesson. Paused");
});
