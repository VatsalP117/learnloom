import { APIError, apiJSON } from "../api";
import type { PracticeSession } from "./types";

// The landing page hands over its secret in the part of the link after "#",
// which browsers never send to a server. It waits here while the visitor makes
// an account, which can mean leaving for Google and coming back.
const storageKey = "learnloom-trial";
const lifetime = 7 * 86_400_000;

export function rememberTrial(location: Location = window.location) {
  const token = /^#try=([0-9a-f]{64})$/.exec(location.hash)?.[1];
  if (!token) return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify({ token, savedAt: Date.now() }));
  } catch {
    // Storage can be blocked. The visitor then starts with a fresh question.
  }
  window.history.replaceState(window.history.state, "", location.pathname + location.search);
}

export function pendingTrial(now = Date.now()) {
  try {
    const saved = JSON.parse(window.localStorage.getItem(storageKey) ?? "null");
    return saved && now - saved.savedAt < lifetime && /^[0-9a-f]{64}$/.test(saved.token)
      ? saved.token as string
      : "";
  } catch {
    return "";
  }
}

/**
 * Moves the landing page answer into this account and returns its session. It
 * returns null when there is nothing to move, because that is never a reason to
 * stop someone from getting in.
 */
export async function claimTrial(): Promise<PracticeSession | null> {
  const token = pendingTrial();
  if (!token) return null;
  try {
    const session = await apiJSON<PracticeSession>("/api/practice/claim", {
      method: "POST",
      body: { token, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC" },
    });
    forgetTrial();
    return session;
  } catch (cause) {
    // A lost connection or a server fault is worth another try on the next visit.
    if (cause instanceof APIError && cause.status < 500) forgetTrial();
    return null;
  }
}

function forgetTrial() {
  try {
    window.localStorage.removeItem(storageKey);
  } catch {
    // Nothing to clear.
  }
}
