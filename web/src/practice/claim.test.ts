import { afterEach, beforeEach, expect, it, vi } from "vitest";

const { apiJSONMock } = vi.hoisted(() => ({ apiJSONMock: vi.fn() }));
vi.mock("../api", async (original) => ({ ...await original<object>(), apiJSON: apiJSONMock }));

import { APIError } from "../api";
import { claimTrial, pendingTrial, rememberTrial } from "./claim";

const token = "ab".repeat(32);
const replaceState = vi.fn();

function arrive(hash: string) {
  rememberTrial({ hash, pathname: "/sign-up", search: "" } as Location);
}

beforeEach(() => {
  const saved = new Map<string, string>();
  vi.stubGlobal("window", {
    history: { state: null, replaceState },
    localStorage: {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => saved.set(key, value),
      removeItem: (key: string) => saved.delete(key),
    },
  });
  apiJSONMock.mockReset();
  replaceState.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

it("keeps the secret from the link and takes it out of the address bar", () => {
  arrive(`#try=${token}`);
  expect(pendingTrial()).toBe(token);
  expect(replaceState).toHaveBeenCalledWith(null, "", "/sign-up");
});

it("ignores anything that is not a secret, and old ones", () => {
  arrive("#try=<script>");
  expect(pendingTrial()).toBe("");
  arrive(`#try=${token}`);
  expect(pendingTrial(Date.now() + 8 * 86_400_000)).toBe("");
});

it("moves the answer once", async () => {
  arrive(`#try=${token}`);
  apiJSONMock.mockResolvedValue({ id: "s" });
  expect(await claimTrial()).toEqual({ id: "s" });
  expect(await claimTrial()).toBeNull();
  expect(apiJSONMock).toHaveBeenCalledTimes(1);
});

it("tries again later when the server could not be reached, but not when it said no", async () => {
  arrive(`#try=${token}`);
  apiJSONMock.mockRejectedValueOnce(new Error("offline"));
  expect(await claimTrial()).toBeNull();
  expect(pendingTrial()).toBe(token);
  apiJSONMock.mockRejectedValueOnce(new APIError("Gone", 404, "not_found"));
  expect(await claimTrial()).toBeNull();
  expect(pendingTrial()).toBe("");
});
