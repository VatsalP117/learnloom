import { useCallback, useEffect, useRef } from "react";

const IDLE_AFTER_MS = 60_000;

/**
 * Counts seconds while the page is visible and the learner did something in the
 * last minute. The returned function gives the count since the last reset.
 */
export function useActiveSeconds() {
  const seconds = useRef(0);
  useEffect(() => {
    let lastSeen = Date.now();
    const seen = () => { lastSeen = Date.now(); };
    const events = ["keydown", "pointermove", "pointerdown", "scroll", "touchstart"] as const;
    for (const name of events) window.addEventListener(name, seen, { passive: true });
    document.addEventListener("visibilitychange", seen);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible" && Date.now() - lastSeen < IDLE_AFTER_MS) {
        seconds.current += 1;
      }
    }, 1000);
    return () => {
      for (const name of events) window.removeEventListener(name, seen);
      document.removeEventListener("visibilitychange", seen);
      window.clearInterval(timer);
    };
  }, []);
  const read = useCallback(() => seconds.current, []);
  const reset = useCallback(() => { seconds.current = 0; }, []);
  return { read, reset };
}
