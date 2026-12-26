import { demoMode } from "../api";
import type { PracticeSession } from "../practice/types";

/** A secret that links this answer to the account made afterwards. */
export function newTrialToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function sendTrial(token: string, body: Record<string, unknown>): Promise<PracticeSession> {
  if (demoMode) {
    const { practiceDemo } = await import("../practice/demo");
    const session = await practiceDemo("/api/practice/sessions", {}, "POST") as PracticeSession;
    return await practiceDemo(`/api/practice/sessions/${session.id}/attempts`, body, "POST") as PracticeSession;
  }
  const response = await fetch("/api/try", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    credentials: "omit",
    body: JSON.stringify({ ...body, token }),
  }).catch(() => null);
  const result = await response?.json().catch(() => null);
  if (!response?.ok || !result) {
    throw new Error(typeof result?.message === "string"
      ? result.message
      : "We could not reach the server. Your answer is still here, so you can try again.");
  }
  return result as PracticeSession;
}
