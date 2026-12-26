// The new product face. It has its own chunk and stylesheet, so the old
// dashboard styles never reach it. See docs/relaunch/design.md.
import "@fontsource-variable/geist/index.css";
import "@fontsource-variable/geist-mono/index.css";
import "./loom.css";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import PracticeHome from "./PracticeHome";
import ReceiptPage from "./ReceiptPage";
import SessionPage from "./SessionPage";

export default function PracticeApp() {
  const [path, setPath] = useState(() => window.location.pathname);
  useEffect(() => {
    const update = () => setPath(window.location.pathname);
    window.addEventListener("popstate", update);
    return () => window.removeEventListener("popstate", update);
  }, []);
  const go = useCallback((next: string) => {
    window.history.pushState(null, "", next);
    setPath(next);
    window.scrollTo({ top: 0 });
  }, []);

  const sessionId = /^\/practice\/([0-9a-f-]{36})$/.exec(path)?.[1];
  const receiptSkill = /^\/practice\/receipt\/([a-z0-9-]+)$/.exec(path)?.[1];
  return (
    <div className="loom">
      {sessionId
        ? <SessionPage key={sessionId} sessionId={sessionId} go={go} />
        : receiptSkill ? <ReceiptPage skillId={receiptSkill} />
        : <PracticeHome go={go} />}
    </div>
  );
}

export function Bar({ children }: { children?: ReactNode }) {
  return (
    <header className="loom-bar">
      <a className="loom-logo" href="/">Learnloom</a>
      {children}
    </header>
  );
}

export function MainNav() {
  return (
    <nav aria-label="Main">
      <a href="/" aria-current="page">Today</a>
      <a href="/reading">Reading</a>
      <a href="/settings">Settings</a>
    </nav>
  );
}

export function Problem({
  title,
  message,
  onRetry,
}: {
  title: string;
  message: string;
  onRetry: () => void;
}) {
  return (
    <div className="loom-problem" role="alert">
      <h1>{title}</h1>
      <p>{message}</p>
      <button className="loom-button" type="button" onClick={onRetry}>Try again</button>
    </div>
  );
}
