// Styles for the reading pages. The practice screens do not load them.
import "@fontsource-variable/geist/index.css";
import "@fontsource-variable/geist-mono/index.css";
import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import CalmLoader from "./CalmLoader";
import "./practice/loom.css";
import "./reading/pages.css";
import PublishingPage from "./PublishingPage";
import ReviewPage from "./ReviewPage";
import ReadingPage from "./reading/ReadingPage";
import type { NotificationPreferences, Site } from "./types";
import { isPracticePath } from "./practice/path";
import { readerNavigationState } from "./readerReturn";

const IssueDetail = lazy(() => import("./IssueDetail"));
const FirstLessonWelcome = lazy(() => import("./FirstLessonWelcome"));
const NewsletterCreate = lazy(() => import("./NewsletterCreate"));
const NewsletterDetail = lazy(() => import("./NewsletterDetail"));
const SettingsPage = lazy(() => import("./SettingsPage"));

interface AppGraphProps {
  capabilities?: { sourceDiscovery?: boolean };
  site?: Site | null;
  onSiteUpdate?: (site: Site) => void;
  initialNotifications?: NotificationPreferences;
  onNotificationsUpdate?: (notifications: NotificationPreferences) => void;
}

export default function AppGraph({
  capabilities = {},
  site = null,
  onSiteUpdate,
  initialNotifications,
  onNotificationsUpdate,
}: AppGraphProps) {
  const [location, setLocation] = useState(
    () => `${window.location.pathname}${window.location.search}${window.location.hash}`,
  );
  const path = new URL(location, window.location.origin).pathname;

  useEffect(() => {
    const updateLocation = () => {
      setLocation(`${window.location.pathname}${window.location.search}${window.location.hash}`);
    };
    const navigate = (event: globalThis.MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) return;

      const anchor = (event.target as Element | null)?.closest("a");
      if (!anchor || anchor.target || anchor.hasAttribute("download")) return;

      const next = new URL(anchor.href, window.location.href);
      if (
        next.origin !== window.location.origin ||
        !["http:", "https:"].includes(next.protocol) ||
        isPracticePath(next.pathname) ||
        (next.pathname === window.location.pathname &&
          next.search === window.location.search &&
          next.hash)
      ) return;

      const href = `${next.pathname}${next.search}${next.hash}`;
      event.preventDefault();
      window.history.pushState(
        readerNavigationState({
          destination: href,
          currentPathname: window.location.pathname,
          currentSearch: window.location.search,
          currentHash: window.location.hash,
          origin: window.location.origin,
          historyState: window.history.state,
          documentTitle: document.title,
        }),
        "",
        href,
      );
      updateLocation();
      window.scrollTo({ top: 0 });
    };

    window.addEventListener("popstate", updateLocation);
    document.addEventListener("click", navigate);
    return () => {
      window.removeEventListener("popstate", updateLocation);
      document.removeEventListener("click", navigate);
    };
  }, []);

  useEffect(() => {
    // Warm the lazy Settings chunk after the app mounts (and on first
    // pointer/focus intent toward the Settings link) so the first visit to
    // /settings opens without a chunk-load pause. The timer is idle work and
    // never delays initial app rendering.
    let warmed = false;
    const warmSettingsChunk = () => {
      if (warmed) return;
      warmed = true;
      void import("./SettingsPage");
    };
    const warmTimer = window.setTimeout(warmSettingsChunk, 1_500);
    const warmOnIntent = (event: Event) => {
      if ((event.target as Element | null)?.closest?.('a[href="/settings"]')) {
        warmSettingsChunk();
      }
    };
    document.addEventListener("pointerover", warmOnIntent);
    document.addEventListener("focusin", warmOnIntent);
    return () => {
      window.clearTimeout(warmTimer);
      document.removeEventListener("pointerover", warmOnIntent);
      document.removeEventListener("focusin", warmOnIntent);
    };
  }, []);

  if (path === "/newsletters/new") {
    return routePage(
      <NewsletterCreate sourceDiscovery={Boolean(capabilities.sourceDiscovery)} />,
    );
  }

  const welcomeMatch = /^\/welcome\/([a-z0-9_-]+)$/.exec(path);
  if (welcomeMatch) {
    return routePage(<FirstLessonWelcome newsletterId={welcomeMatch[1]} />);
  }

  const detailMatch = /^\/newsletters\/([a-z0-9_-]+)$/.exec(path);
  if (detailMatch) {
    return routePage(<NewsletterDetail newsletterId={detailMatch[1]} />);
  }

  const issueMatch = /^\/issues\/([a-z0-9_-]+)$/.exec(path);
  if (issueMatch) {
    return routePage(<IssueDetail issueId={issueMatch[1]} />);
  }

  if (path === "/review") return routePage(<ReviewPage />);
  if (path === "/publishing") {
    return routePage(<PublishingPage site={site} onSiteUpdate={onSiteUpdate} />);
  }
  if (path === "/settings") {
    return routePage(
      <SettingsPage
        initialNotifications={initialNotifications}
        onNotificationsUpdate={onNotificationsUpdate}
      />,
    );
  }
  // Also the old /streams and /library addresses.
  return routePage(<ReadingPage />);
}

function routePage(page: ReactNode) {
  return (
    <Suspense fallback={<CalmLoader label="Opening…" />}>
      {page}
    </Suspense>
  );
}
