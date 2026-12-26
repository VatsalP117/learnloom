import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const { apiJSONMock } = vi.hoisted(() => ({ apiJSONMock: vi.fn() }));

vi.mock("./api", () => ({ apiJSON: apiJSONMock }));

import SettingsPage, { notificationUpdate } from "./SettingsPage";
import type { NotificationPreferences } from "./types";

const saved: NotificationPreferences = {
  configured: true, weeklyRecap: true, reentryReminder: false, timeZone: "America/New_York",
};

describe("settings", () => {
  it("shows saved choices at once, without asking the server again", () => {
    const markup = renderToStaticMarkup(<SettingsPage initialNotifications={saved} />);
    expect(markup).toContain('aria-label="Time zone for the weekly email" value="America/New_York"');
    // Weekly summary, and skill emails, which are on unless turned off.
    expect(markup.match(/checked=""/g)).toHaveLength(2);
    expect(apiJSONMock).not.toHaveBeenCalled();
  });

  it("starts from the local time zone when nothing was chosen", () => {
    const local = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    const markup = renderToStaticMarkup(<SettingsPage initialNotifications={{ ...saved, configured: false }} />);
    expect(markup).toContain(`value="${local}"`);
  });

  it("states the free limits and shows no prices", () => {
    const markup = renderToStaticMarkup(<SettingsPage />);
    expect(markup).toContain("3 subjects and 60 lessons in 30 days");
    expect(markup).toContain('href="/publishing"');
    expect(markup).not.toMatch(/\$|upgrade|billing/i);
  });
});

it("sends back only the fields the API accepts after a save", () => {
  expect(notificationUpdate({
    configured: true, updatedAt: "2026-12-26T00:00:00Z",
    weeklyRecap: true, reentryReminder: true, practiceReminder: false, timeZone: "UTC",
  })).toEqual({ weeklyRecap: true, reentryReminder: true, practiceReminder: false, timeZone: "UTC" });
});
