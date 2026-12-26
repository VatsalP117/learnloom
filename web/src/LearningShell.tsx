import {
  BrainCircuit,
  CalendarDays,
  CircleHelp,
  Globe2,
  LibraryBig,
  LogOut,
  Menu,
  PencilLine,
  Plus,
  Settings,
  Sparkles,
  X,
} from "lucide-react";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import CalmLoader from "./CalmLoader";
import BrandMark from "./BrandMark";

const SessionActionsContext = createContext<(() => Promise<void>) | null>(null);

const navigation = [
  { href: "/", label: "Today", icon: CalendarDays, key: "today" },
  { href: "/practice", label: "Practice", icon: PencilLine, key: "practice" },
  { href: "/streams", label: "Streams", icon: Sparkles, key: "streams" },
  { href: "/library", label: "Library", icon: LibraryBig, key: "library" },
  { href: "/review", label: "Review", icon: BrainCircuit, key: "review" },
  { href: "/publishing", label: "Publishing", icon: Globe2, key: "publishing" },
  { href: "/settings", label: "Settings", icon: Settings, key: "settings" },
];

export default function LearningShell({
  active,
  children,
  immersive = false,
  redesigned = false,
}: {
  active: string;
  children: ReactNode;
  immersive?: boolean;
  /** Opt-in warm-neutral dashboard shell shared by redesigned routes. */
  redesigned?: boolean;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const signOut = useContext(SessionActionsContext);

  useEffect(() => {
    setMenuOpen(false);
  }, [active]);

  const handleSignOut = async () => {
    if (!signOut || signingOut) return;
    setSigningOut(true);
    try {
      await signOut();
    } catch {
      setSigningOut(false);
    }
  };

  if (immersive) return children;

  return (
    <div className={redesigned ? "atelier-app atelier-today" : "atelier-app"}>
      <button
        className={`atelier-scrim ${menuOpen ? "visible" : ""}`}
        type="button"
        aria-label="Close navigation"
        onClick={() => setMenuOpen(false)}
      />
      <aside className={`atelier-sidebar ${menuOpen ? "open" : ""}`}>
        <div className="atelier-brand-row">
          <a className="atelier-brand" href="/">
            <span><BrandMark /></span>
            <strong>Learnloom</strong>
            <small>Digital atelier</small>
          </a>
          <button
            className="atelier-mobile-close"
            type="button"
            onClick={() => setMenuOpen(false)}
            aria-label="Close navigation"
          >
            <X size={18} />
          </button>
        </div>

        <a className="atelier-new-entry" href="/newsletters/new">
          <Plus size={15} />
          New learning stream
        </a>

        <nav className="atelier-nav" aria-label="Primary navigation">
          {navigation.map(({ href, label, icon: Icon, key }) => (
            <a className={active === key ? "current" : ""} href={href} key={key}>
              <Icon size={16} />
              <span>{label}</span>
            </a>
          ))}
        </nav>

        <div className="atelier-sidebar-bottom">
          <a href="mailto:support@learnloom.blog"><CircleHelp size={15} />Support</a>
          {signOut ? (
            <button type="button" onClick={handleSignOut} disabled={signingOut}>
              <LogOut size={15} />
              {signingOut ? "Signing out…" : "Log out"}
            </button>
          ) : null}
        </div>
      </aside>

      <div className="atelier-stage">
        <header className="atelier-topbar">
          <button
            className="atelier-menu"
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label="Open navigation"
          >
            <Menu size={19} />
          </button>
          <a className="atelier-mobile-brand" href="/"><span><BrandMark /></span>Learnloom</a>
        </header>
        <main className="atelier-main">{children}</main>
      </div>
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

export function AtelierLoading({ label = "Preparing your learning home…" }: { label?: string }) {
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
    <div className="atelier-state-card error" role="alert">
      <strong>We couldn’t load this part of your learning home.</strong>
      <p>{message}</p>
      {onRetry ? <button type="button" onClick={onRetry}>Try again</button> : null}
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
