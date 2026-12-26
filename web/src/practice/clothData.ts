import type { Receipt, Result, SessionResult, Skill } from "./types";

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

export function localDay(value: string) {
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

function calendarDays(from: Date, to: Date) {
  const noon = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
  return Math.round((noon(to).getTime() - noon(from).getTime()) / 86_400_000);
}

/** "today", "tomorrow", or a date. Counts calendar days, not hours. */
export function formatWhen(value: string, now = new Date()) {
  const days = calendarDays(now, new Date(value));
  if (days <= 0) return "today";
  if (days === 1) return "tomorrow";
  return `on ${formatDay(localDay(value))}`;
}

export function formatAgo(value: string, now = new Date()) {
  const days = calendarDays(new Date(value), now);
  if (days <= 0) return "earlier today";
  return days === 1 ? "yesterday" : `${days} days ago`;
}

const confidenceWords: [number, string][] = [
  [20, "guessing"], [50, "leaning"], [80, "fairly sure"], [95, "certain"],
];

export function confidenceWord(value: number | null) {
  return confidenceWords.find(([level]) => level === value)?.[1] ?? "";
}

/** The headline says only what the two answers show. */
export function receiptTitle(first: Result) {
  switch (first) {
    case "missed": return "You could not do this the first time. Now you can.";
    case "helped": return "You needed help with this the first time. Now you do not.";
    default: return "A month later, you still have it.";
  }
}

export function weavesOf(receipt: Receipt): Weave[] {
  return receipt.results.map(({ result }) => (result === "unjudged" ? "bare" : result));
}
