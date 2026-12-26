import type { Result, SessionResult, Skill } from "./types";

/** What one square of cloth shows. "bare" means nothing was tested. */
export type Weave = Exclude<Result, "unjudged"> | "bare";

export const weaveLabels: Record<Weave, string> = {
  unaided: "Solved with no help",
  helped: "Solved with help",
  missed: "Missed",
  mended: "Missed, then mended",
  bare: "Not tested",
};

export interface ClothRow {
  day: string;
  cells: Weave[];
}

function localDay(value: string) {
  const date = new Date(value);
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * One row for each day with a finished session, oldest first, and one column
 * for each skill. The last session of a day wins. A session we could not judge
 * leaves its square bare.
 */
export function clothRows(skills: Skill[], results: SessionResult[]): ClothRow[] {
  const days = new Map<string, Map<string, Weave>>();
  const ordered = [...results].sort((a, b) => a.completedAt.localeCompare(b.completedAt));
  for (const { completedAt, skillId, result } of ordered) {
    if (result === "unjudged") continue;
    const day = localDay(completedAt);
    const row = days.get(day) ?? new Map<string, Weave>();
    row.set(skillId, result);
    days.set(day, row);
  }
  return [...days].map(([day, row]) => ({
    day,
    cells: skills.map((skill) => row.get(skill.id) ?? "bare"),
  }));
}

export function formatDay(day: string) {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long" }).format(
    new Date(`${day}T12:00:00`),
  );
}

/** Splits an answer around the quoted phrase, so it can be marked in place. */
export function splitQuote(answer: string, quote: string): [string, string, string] {
  const start = quote ? answer.indexOf(quote) : -1;
  if (start < 0) return [answer, "", ""];
  return [answer.slice(0, start), quote, answer.slice(start + quote.length)];
}

export function formatMinutes(seconds: number) {
  if (seconds < 60) return "Less than a minute";
  const minutes = Math.round(seconds / 60);
  return minutes === 1 ? "1 minute" : `${minutes} minutes`;
}
