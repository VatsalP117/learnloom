import {
  AuthenticateWithRedirectCallback,
  ClerkFailed,
  ClerkLoaded,
  ClerkLoading,
  RedirectToSignIn,
  Show,
  useAuth,
  useClerk,
} from "@clerk/react";
import { lazy, Suspense, useEffect, useState } from "react";
import AuthPage from "./AuthPage";
import CalmLoader from "./CalmLoader";
import { SessionActionsProvider } from "./LearningShell";
import { apiJSON, configureAPI, setCSRFToken } from "./api";
import {
  pendingSourceDossierReturnURL,
  rememberSourceDossierIntent,
} from "./startingPath";
import { claimTrial, rememberTrial } from "./practice/claim";
import { isPracticePath } from "./practice/path";
import type { Profile } from "./types";
import { preloadWorkspace } from "./useWorkspace";

// The authenticated app graph stays out of the signed-out /sign-in and
// /sign-up critical path; it loads only once a session is confirmed.
const App = lazy(() => import("./App"));

// Before anything redirects, because the redirect would drop it.
if (typeof window !== "undefined") rememberTrial();

export default function HostedApp() {
  const path = window.location.pathname;
  if (path === "/sso-callback") {
    return <SSOCallbackRoute />;
  }
  if (path.startsWith("/sign-in")) {
    return <AuthRoute mode="sign-in" />;
  }
  if (path.startsWith("/sign-up")) {
    return <AuthRoute mode="sign-up" />;
  }
  return (
    <>
      <ClerkLoading><CalmLoader label="Opening Learnloom…" /></ClerkLoading>
      <ClerkFailed><AuthPage status="Authentication could not be loaded." /></ClerkFailed>
      <Show when="signed-out"><RedirectToSignIn /></Show>
      <Show when="signed-in"><OnboardingGate /></Show>
    </>
  );
}

function SSOCallbackRoute() {
  return (
    <>
      <AuthPage
        status="Finishing your secure sign-in…"
        statusDetail="This only takes a moment."
      />
      <AuthenticateWithRedirectCallback
        signInUrl="/sign-in"
        signUpUrl="/sign-up"
        signInFallbackRedirectUrl="/"
        signUpFallbackRedirectUrl="/"
      />
    </>
  );
}

function AuthRoute({ mode }: { mode: "sign-in" | "sign-up" }) {
  return (
    <>
      <ClerkLoading><AuthPage status="Loading secure authentication…" /></ClerkLoading>
      <ClerkFailed>
        <AuthPage
          status="Authentication could not be loaded."
          statusDetail="Refresh the page to try again."
          statusKind="error"
        />
      </ClerkFailed>
      <ClerkLoaded>
        <Show when="signed-out"><AuthPage mode={mode} /></Show>
        <Show when="signed-in"><AuthenticatedRedirect /></Show>
      </ClerkLoaded>
    </>
  );
}

function AuthenticatedRedirect() {
  useEffect(() => {
    // An already signed-in account reaching the auth pages returns to the
    // seeded create page when a valid "Start a path like this" hint exists.
    rememberSourceDossierIntent(window.location.search);
    window.location.replace(pendingSourceDossierReturnURL() ?? "/");
  }, []);

  return (
    <AuthPage
      status="You’re already signed in."
      statusDetail="Opening Learnloom…"
    />
  );
}

function OnboardingGate() {
  const { getToken } = useAuth();
  const clerk = useClerk();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    configureAPI(getToken);
    const controller = new AbortController();
    // Start the authenticated app chunks in parallel with the profile fetch;
    // lazy() reuses the same module promises, so no duplicate network request.
    void import("./App");
    if (isPracticePath(window.location.pathname)) {
      void import("./practice/PracticeApp");
    } else {
      void import("./AppGraph");
      preloadWorkspace().catch(() => {
        // useWorkspace owns the learner-facing retry and error state.
      });
    }
    apiJSON<Profile>("/api/me", { signal: controller.signal })
      .then(async (body) => {
        setCSRFToken(body.csrfToken);
        if (window.location.pathname === "/") {
          const session = await claimTrial();
          if (session) window.history.replaceState(null, "", `/practice/${session.id}`);
        }
        setProfile(body);
        import("./performance")
          .then(({ startWebVitals }) => startWebVitals())
          .catch(() => {});
      })
      .catch((requestError) => {
        if (requestError.name !== "AbortError") setError(requestError.message);
      });
    return () => controller.abort();
  }, [getToken]);

  if (error) return <AuthPage status={error} />;
  if (!profile) {
    return (
      <CalmLoader
        label="Opening Learnloom…"
      />
    );
  }
  return (
    <SessionActionsProvider onSignOut={() => clerk.signOut({ redirectUrl: "/sign-in" })}>
      <Suspense fallback={<CalmLoader label="Opening Learnloom…" />}>
        <App
          capabilities={profile.capabilities ?? {}}
          site={profile.site}
          onSiteUpdate={(site) => setProfile({ ...profile, site })}
          initialNotifications={profile.notifications}
          onNotificationsUpdate={(notifications) =>
            setProfile((current) => (current ? { ...current, notifications } : current))
          }
        />
      </Suspense>
    </SessionActionsProvider>
  );
}
