import { createContext, useContext, useState, type ReactNode } from "react";
import CalmLoader from "./CalmLoader";
import { Bar, MainNav, type NavLabel } from "./practice/Bar";

const SessionActionsContext = createContext<(() => Promise<void>) | null>(null);

/** The frame around every signed-in page that is not a practice screen. */
export default function LearningShell({ active, children }: { active: NavLabel; children: ReactNode }) {
  return (
    <div className="loom">
      <Bar><MainNav active={active} /></Bar>
      <main className="loom-main">{children}</main>
    </div>
  );
}

export function SessionActionsProvider({
  children,
  onSignOut,
}: {
  children: ReactNode;
  onSignOut: () => Promise<void>;
}) {
  return (
    <SessionActionsContext.Provider value={onSignOut}>
      {children}
    </SessionActionsContext.Provider>
  );
}

/** Renders nothing in demo mode, where there is no session to end. */
export function SignOutButton() {
  const signOut = useContext(SessionActionsContext);
  const [busy, setBusy] = useState(false);
  if (!signOut) return null;
  return (
    <button
      className="loom-link"
      type="button"
      disabled={busy}
      onClick={() => { setBusy(true); signOut().catch(() => setBusy(false)); }}
    >
      {busy ? "Signing out…" : "Log out"}
    </button>
  );
}

export function AtelierLoading({ label = "Loading…" }: { label?: string }) {
  return <CalmLoader label={label} detail="" variant="inline" />;
}

export function AtelierError({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void | Promise<void>;
}) {
  return (
    <div className="loom-failure" role="alert">
      <p><b>That did not work.</b> {message}</p>
      {onRetry ? <button className="loom-link" type="button" onClick={onRetry}>Try again</button> : null}
    </div>
  );
}

export function formatShortDate(value?: string | null) {
  if (!value) return "Recently";
  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
  }).format(new Date(value));
}
