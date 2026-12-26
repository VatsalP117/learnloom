import { useEffect, useState } from "react";
import LearningShell, { AtelierError, AtelierLoading } from "./LearningShell";
import { apiJSON } from "./api";
import { personalSiteHost } from "./config";
import { useWorkspace } from "./useWorkspace";
import type {
  SiteMutationResponse,
  PublicGrowthAnalytics,
  PublicGrowthAnalyticsResponse,
  UsernameAvailabilityResponse,
} from "./types";

export default function PublishingPage({ site, onSiteUpdate }) {
  const workspace = useWorkspace();
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState(site?.displayName ?? "");
  const [description, setDescription] = useState(site?.description ?? "");
  const [availability, setAvailability] = useState(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [analytics, setAnalytics] = useState<PublicGrowthAnalytics | null>(null);
  const [analyticsPeriod, setAnalyticsPeriod] = useState(30);
  const [analyticsError, setAnalyticsError] = useState("");

  useEffect(() => {
    setDisplayName(site?.displayName ?? "");
    setDescription(site?.description ?? "");
  }, [site?.displayName, site?.description]);

  useEffect(() => {
    if (!site) return undefined;
    const controller = new AbortController();
    setAnalyticsError("");
    apiJSON<PublicGrowthAnalyticsResponse>(
      `/api/me/public-analytics?days=${analyticsPeriod}`,
      { signal: controller.signal },
    )
      .then((body) => setAnalytics(body.analytics))
      .catch((requestError) => {
        if (requestError.name !== "AbortError") {
          setAnalyticsError("We could not load the numbers.");
        }
      });
    return () => controller.abort();
  }, [site, analyticsPeriod]);

  useEffect(() => {
    if (site) return undefined;
    const normalized = username.trim().toLowerCase();
    if (normalized.length < 3) {
      setAvailability(null);
      return undefined;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      apiJSON<UsernameAvailabilityResponse>(
        `/api/usernames/${encodeURIComponent(normalized)}`,
        {
          signal: controller.signal,
        },
      )
        .then((body) => setAvailability(Boolean(body.available)))
        .catch(() => setAvailability(null));
    }, 300);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [site, username]);

  async function claim(event) {
    event.preventDefault();
    setBusy("claim");
    setError("");
    try {
      const body = await apiJSON<SiteMutationResponse>("/api/me/site/claim", {
        method: "POST",
        body: { username, displayName },
      });
      onSiteUpdate?.(body.site);
      setNotice("Your address is ready. It stays private until you publish it.");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy("");
    }
  }

  async function saveIdentity(event) {
    event.preventDefault();
    setBusy("identity");
    setError("");
    try {
      const body = await apiJSON<SiteMutationResponse>("/api/me/site/settings", {
        method: "POST",
        body: {
          visibility: site.visibility,
          displayName,
          description,
        },
      });
      onSiteUpdate?.(body.site);
      setNotice("Saved.");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy("");
    }
  }

  async function toggleVisibility() {
    setBusy("visibility");
    setError("");
    const visibility = site.visibility === "public" ? "private" : "public";
    try {
      const body = await apiJSON<SiteMutationResponse>("/api/me/site/settings", {
        method: "POST",
        body: { visibility },
      });
      onSiteUpdate?.(body.site);
      setNotice(
        visibility === "public"
          ? "Your site is public. Only subjects and lessons you publish appear."
          : "Your site is now private.",
      );
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy("");
    }
  }

  async function toggleSearchIndexing() {
    setBusy("search-indexing");
    setError("");
    const searchIndexing = !site.searchIndexing;
    try {
      const body = await apiJSON<SiteMutationResponse>("/api/me/site/settings", {
        method: "POST",
        body: { visibility: site.visibility, searchIndexing },
      });
      onSiteUpdate?.(body.site);
      setNotice(
        searchIndexing
          ? "Search engines may now list your published pages."
          : "Your links still work, and your pages ask search engines not to list them.",
      );
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy("");
    }
  }

  const eligibleStreamCount = workspace.newsletters.filter(
    (item) => item.siteVisible,
  ).length;

  return (
    <LearningShell active="Settings">
      <section className="loom-page publishing-page">
        <header className="loom-heading-page">
          <a className="loom-back" href="/settings">Back to settings</a>
          <h1>Public site</h1>
          <p>Share lessons at an address of your own. Your practice answers never appear there.</p>
        </header>

        {notice ? (
          <div className="loom-notice" role="status">

            <span>{notice}</span>
            <button type="button" onClick={() => setNotice("")}>Dismiss</button>
          </div>
        ) : null}
        {error ? <AtelierError message={error} /> : null}

        {!site ? (
          <section className="publishing-claim">
            <div>
              <h2>Choose an address.</h2>
              <p>
                This does not publish anything. Your site starts private.
              </p>
            </div>
            <form onSubmit={claim}>
              <label>
                <span>Address</span>
                <input
                  required
                  minLength={3}
                  maxLength={30}
                  pattern="[a-zA-Z][a-zA-Z0-9-]{1,28}[a-zA-Z0-9]"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  placeholder="yourname"
                />
                <small>
                  {personalSiteHost(username.trim().toLowerCase() || "yourname")}
                  {availability === true ? " is free" : availability === false ? " is taken" : ""}
                </small>
              </label>
              <label>
                <span>Display name</span>
                <input
                  required
                  maxLength={80}
                  value={displayName}
                  onChange={(event) => setDisplayName(event.target.value)}
                  placeholder="Your name"
                />
              </label>
              <button
                className="loom-button"
                type="submit"
                disabled={busy === "claim" || availability === false}
              >
                {busy === "claim" ? "Creating…" : "Create private site"}

              </button>
            </form>
          </section>
        ) : (
          <>
            <div className="publishing-status" aria-label="Current publishing state">
              <span className={site.visibility === "public" ? "is-live" : ""}>

                {site.visibility === "public" ? "Site public" : "Site private"}
              </span>
              <span className={site.searchIndexing ? "is-live" : ""}>

                {site.searchIndexing ? "Search engines allowed" : "Not listed in search"}
              </span>
              <span>

                {workspace.loading
                  ? "Checking subjects…"
                  : eligibleStreamCount === 0
                    ? "No subjects shared"
                    : `${eligibleStreamCount} subject${eligibleStreamCount === 1 ? "" : "s"} shared`}
              </span>
            </div>

            <div className="publishing-layout">
              <div className="publishing-main">
                <form className="publishing-identity" onSubmit={saveIdentity}>
                  <div className="publishing-card-heading">
                    <div>
                      <h2>What readers see</h2>
                    </div>
                  </div>
                  <label>
                    <span>Display name</span>
                    <input
                      required
                      maxLength={80}
                      value={displayName}
                      onChange={(event) => setDisplayName(event.target.value)}
                    />
                  </label>
                  <label>
                    <span>About</span>
                    <textarea
                      maxLength={400}
                      rows={6}
                      value={description}
                      onChange={(event) => setDescription(event.target.value)}
                    />
                    <small>{description.length}/400</small>
                  </label>
                  <button className="loom-button" type="submit" disabled={busy === "identity"}>
                    {busy === "identity" ? "Saving…" : "Save"}
                  </button>
                </form>

                <article className="publishing-analytics">
                  <div className="publishing-analytics-heading">
                    <div>
                      <div>
                        <h2>Readers</h2>
                      </div>
                    </div>
                    <select
                      aria-label="Analytics period"
                      value={analyticsPeriod}
                      onChange={(event) => setAnalyticsPeriod(Number(event.target.value))}
                    >
                      <option value="7">7 days</option>
                      <option value="30">30 days</option>
                      <option value="90">90 days</option>
                    </select>
                  </div>
                  {analyticsError ? (
                    <p role="alert">{analyticsError}</p>
                  ) : analytics ? (
                    <>
                      <div className="publishing-analytics-grid">
                        <div><strong>{analytics.views}</strong><span>Lesson views</span></div>
                        <div><strong>{analytics.uniqueViewers}</strong><span>Readers</span></div>
                        <div><strong>{analytics.shares}</strong><span>Shares</span></div>
                        <div><strong>{analytics.follows}</strong><span>Followers</span></div>
                        <div><strong>{analytics.ctaClicks}</strong><span>Started the subject</span></div>
                        <div><strong>{analytics.attributedSignups}</strong><span>Signed up</span></div>
                        <div><strong>{analytics.attributedActivations}</strong><span>Began learning</span></div>
                      </div>
                      <small>
                        These are totals only. We count each reader once a day per lesson and never show who they are.
                      </small>
                    </>
                  ) : <AtelierLoading label="Loading…" />}
                </article>
              </div>

              <div className="publishing-side">
                <article className="site-preview">
                  <div className="site-preview-heading">
                    <div>
                      <strong>{personalSiteHost(site.username)}</strong>
                    </div>
                    {site.visibility === "public" && site.url ? (
                      <a href={site.url} target="_blank" rel="noreferrer">
                        View site
                      </a>
                    ) : null}
                  </div>
                  <div className="site-preview-paper">
                    <div className="site-preview-paper-top">
                      <span className={`site-preview-state${site.visibility === "public" ? " is-live" : ""}`}>

                        {site.visibility === "public" ? "Public" : "Private"}
                      </span>
                    </div>
                    <h2>{displayName || site.displayName}</h2>
                    <p>{description || "No description yet."}</p>
                    <div className="site-preview-topics">
                      {workspace.newsletters.filter((item) => item.siteVisible).slice(0, 2).map((item) => (
                        <span key={item.id}>{item.name}</span>
                      ))}
                    </div>
                  </div>
                </article>

                <article className="visibility-card">
                  <div>
                    <h2>Who can see what</h2>
                  </div>
                  <div className="visibility-level is-site">
                    <div>
                      <strong>Site</strong>
                      <p>
                        {site.visibility === "public"
                          ? "Public. Anyone can read what you publish."
                          : "Private. Nobody else can see anything."}
                      </p>
                    </div>
                    <button type="button" onClick={toggleVisibility} disabled={busy === "visibility"}>
                      {site.visibility === "public" ? "Make private" : "Publish site"}
                    </button>
                  </div>
                  <div className="visibility-level">
                    <div>
                      <strong>Search engines</strong>
                      <p>
                        {site.searchIndexing
                          ? "Allowed. Published pages may appear in search results."
                          : "Asked not to list your pages. Links still work."}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={toggleSearchIndexing}
                      disabled={
                        site.visibility !== "public" ||
                        busy === "search-indexing"
                      }
                    >
                      {site.searchIndexing ? "Do not allow" : "Allow"}
                    </button>
                  </div>
                  <div className="visibility-streams">
                    <span>Subjects</span>
                    {workspace.loading ? <AtelierLoading label="Checking…" /> : null}
                    {workspace.newsletters.map((newsletter) => (
                      <a href={`/newsletters/${encodeURIComponent(newsletter.id)}`} key={newsletter.id}>
                        <span>{newsletter.name}</span>
                        <strong className={newsletter.siteVisible ? "is-eligible" : ""}>
                          {newsletter.siteVisible ? "Shared" : "Private"}
                        </strong>

                      </a>
                    ))}
                  </div>
                  <p className="visibility-help">
                    A lesson is public only when your site is public, its subject is shared and the lesson is published.
                  </p>
                </article>
              </div>
            </div>
          </>
        )}
      </section>
    </LearningShell>
  );
}
