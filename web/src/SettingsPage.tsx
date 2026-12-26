import { useEffect, useState } from "react";
import LearningShell, { AtelierError, AtelierLoading, SignOutButton } from "./LearningShell";
import { apiJSON } from "./api";
import { apexOrigin } from "./config";
import type {
  NotificationPreferences,
  Profile,
} from "./types";

const defaultPreferences: NotificationPreferences = {
  weeklyRecap: false,
  reentryReminder: true,
  practiceReminder: true,
  timeZone: "UTC",
};

const toggles = [
  { key: "practiceReminder", title: "When a skill is due", text: "One new question, at most once a day." },
  { key: "weeklyRecap", title: "Weekly summary of your reading", text: "What you read, how it connects, and one question." },
  { key: "reentryReminder", title: "A note after a long break", text: "One small thing to come back to, not a backlog." },
] as const;

function seededPreferences(initial?: NotificationPreferences): NotificationPreferences {
  return initial?.configured
    ? initial
    : {
        ...defaultPreferences,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
      };
}

/** The API rejects unknown fields, so leave out the ones only it sets. */
export function notificationUpdate(preferences: NotificationPreferences) {
  const { weeklyRecap, reentryReminder, practiceReminder = true, timeZone } = preferences;
  return { weeklyRecap, reentryReminder, practiceReminder, timeZone };
}

export default function SettingsPage({
  initialNotifications,
  onNotificationsUpdate,
}: {
  initialNotifications?: NotificationPreferences;
  onNotificationsUpdate?: (notifications: NotificationPreferences) => void;
}) {
  const [preferences, setPreferences] = useState(() => seededPreferences(initialNotifications));
  // The onboarding gate already fetched /api/me, so preferences render
  // immediately from the seeded profile values. Only callers that render
  // Settings without a profile fall back to the legacy /api/me fetch.
  const [loading, setLoading] = useState(() => !initialNotifications);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (initialNotifications) return;
    const controller = new AbortController();
    apiJSON<Profile>("/api/me", { signal: controller.signal })
      .then((profile) => {
        setPreferences(seededPreferences(profile.notifications));
      })
      .catch((requestError) => {
        if (requestError.name !== "AbortError") setError(requestError.message);
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [initialNotifications]);

  async function save() {
    setBusy(true);
    setSaved(false);
    setError("");
    try {
      const response = await apiJSON<{ notifications: NotificationPreferences }>(
        "/api/me/notifications",
        { method: "POST", body: notificationUpdate(preferences) },
      );
      setPreferences(response.notifications);
      onNotificationsUpdate?.(response.notifications);
      setSaved(true);
    } catch (requestError) {
      setError(requestError instanceof Error
        ? requestError.message
        : "Notification preferences could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <LearningShell active="Settings">
      <section className="loom-page loom-settings">
        <h1>Settings</h1>
        {loading ? <AtelierLoading /> : null}
        {error ? <AtelierError message={error} /> : null}
        {!loading ? (
          <form className="loom-emails" onSubmit={(event) => { event.preventDefault(); void save(); }}>
            <h2>Emails</h2>
            {toggles.map(({ key, title, text }) => (
              <label className="loom-toggle" key={key}>
                <input
                  type="checkbox"
                  checked={preferences[key] ?? true}
                  onChange={(event) => { setSaved(false); setPreferences({ ...preferences, [key]: event.target.checked }); }}
                />
                <span><b>{title}</b><small>{text}</small></span>
              </label>
            ))}
            <label className="loom-field">
              <b>Time zone for the weekly email</b>
              <input
                aria-label="Time zone for the weekly email"
                value={preferences.timeZone}
                onChange={(event) => { setSaved(false); setPreferences({ ...preferences, timeZone: event.target.value }); }}
              />
            </label>
            <div className="loom-actions">
              <button className="loom-button" type="submit" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
              {saved ? <span role="status">Saved</span> : null}
            </div>
          </form>
        ) : null}
        <section>
          <h2>Free beta</h2>
          <p className="loom-quiet">Practice is free. So is reading, with up to 3 subjects and 60 lessons in 30 days.</p>
        </section>
        <section>
          <h2>Public site</h2>
          <p className="loom-quiet">You can publish chosen lessons at your own address. Your practice answers never appear there.</p>
          <p><a className="loom-link" href="/publishing">Set up or change your public site</a></p>
        </section>
        <section>
          <h2>Account</h2>
          <p className="loom-quiet">Your answers are private. <a href={`${apexOrigin}/privacy`}>How we handle them</a>. For help, or to delete your account, write to <a href="mailto:support@learnloom.blog">support@learnloom.blog</a>.</p>
          <SignOutButton />
        </section>
      </section>
    </LearningShell>
  );
}
