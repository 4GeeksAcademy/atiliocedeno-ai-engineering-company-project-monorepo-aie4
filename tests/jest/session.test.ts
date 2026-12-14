import { afterEach, describe, expect, jest, test } from "@jest/globals";
import {
  accountDestination,
  apiRequest,
  ApiError,
  authRequest,
  clearAccessToken,
  getAccessToken,
  hasStatus,
  isUnauthorized,
  saveAccessToken,
} from "../../uis/talent-pipeline-tracker/app/auth/session";

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
const originalDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
const originalFetch = globalThis.fetch;

type FetchMock = jest.Mock<(input: RequestInfo | URL, init?: RequestInit) => Promise<any>>;
function mockFetch(): FetchMock {
  return jest.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<any>>();
}

function browser(protocol = "http:", lang = "es", initialToken: string | null = null) {
  const storage = new Map<string, string>();
  if (initialToken) storage.set("healthcore_access_token", initialToken);
  const localStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  };
  const doc: { documentElement: { lang: string }; cookie: string } = { documentElement: { lang }, cookie: "" };
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage, location: { protocol } } });
  Object.defineProperty(globalThis, "document", { configurable: true, value: doc });
  return { storage, doc };
}

afterEach(() => {
  jest.restoreAllMocks();
  globalThis.fetch = originalFetch;
  if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
  else Reflect.deleteProperty(globalThis, "window");
  if (originalDocument) Object.defineProperty(globalThis, "document", originalDocument);
  else Reflect.deleteProperty(globalThis, "document");
});

describe("session storage and destinations", () => {
  test("is safe during SSR and rejects absent profile redirects", () => {
    Reflect.deleteProperty(globalThis, "window");
    Reflect.deleteProperty(globalThis, "document");
    expect(getAccessToken()).toBeNull();
    expect(accountDestination({ email: "user@example.test", role: "user", profile: null }, "/backoffice")).toBe("/account/profile");
  });
  test("saves and reads an encoded token, marks HTTPS cookies secure, and clears it", () => {
    const { doc, storage } = browser("https:");
    saveAccessToken("a token/with?chars");
    expect(storage.get("healthcore_access_token")).toBe("a token/with?chars");
    expect(doc.cookie).toBe("healthcore_access_token=a%20token%2Fwith%3Fchars; Path=/; SameSite=Lax; Secure");
    expect(getAccessToken()).toBe("a token/with?chars");
    clearAccessToken();
    expect(storage.has("healthcore_access_token")).toBe(false);
    expect(doc.cookie).toContain("Max-Age=0");
  });
  test("reads no token and omits Secure on HTTP", () => {
    const { doc } = browser("http:");
    expect(getAccessToken()).toBeNull();
    saveAccessToken("plain");
    expect(doc.cookie).toBe("healthcore_access_token=plain; Path=/; SameSite=Lax");
  });
  test("allows only internal allowlisted return destinations", () => {
    const account = { email: "user@example.test", role: "user", profile: { id: 1, user_id: 1, name: null, phone: null, address: null } };
    expect(accountDestination(account, "/backoffice/incidents?q=1#latest")).toBe("/backoffice/incidents?q=1#latest");
    for (const unsafe of ["//evil.example/path", "/\\evil", "https://evil.example", "/care-request", "\\\\evil"]) {
      expect(accountDestination(account, unsafe)).toBe("/dashboard");
    }
  });
});

describe("API request behavior", () => {
  test("sends method, JSON, bearer token and signal, and handles an empty response body", async () => {
    const { storage } = browser("http:", "en", "old-token");
    const controller = new AbortController();
    const fetchMock = mockFetch().mockResolvedValue({ ok: true, status: 204, json: async () => { throw new Error("no body"); } });
    globalThis.fetch = fetchMock as typeof fetch;
    await expect(apiRequest("/thing", { method: "POST", body: { value: 1 }, signal: controller.signal })).resolves.toEqual({});
    expect(fetchMock).toHaveBeenCalledWith("/api/healthcore/thing", expect.objectContaining({
      method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer old-token" },
      body: JSON.stringify({ value: 1 }), signal: controller.signal,
    }));
    expect(storage.get("healthcore_access_token")).toBe("old-token");
  });
  test("explicit empty token suppresses inherited token; authRequest sends POST JSON", async () => {
    browser("http:", "en", "inherited");
    const fetchMock = mockFetch().mockResolvedValue({ ok: true, status: 200, json: async () => ({ ok: true }) });
    globalThis.fetch = fetchMock as typeof fetch;
    await authRequest("/auth/login", { email: "a@b.test" }, "");
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: "POST", headers: { "Content-Type": "application/json" }, body: "{\"email\":\"a@b.test\"}" });
    expect((fetchMock.mock.calls[0][1] as RequestInit).headers).not.toHaveProperty("Authorization");
  });
  test("uses the API error detail and preserves status predicates", async () => {
    browser("http:", "en");
    globalThis.fetch = mockFetch().mockResolvedValue({ ok: false, status: 401, json: async () => ({ detail: "Your session has expired." }) }) as unknown as typeof fetch;
    let caught: unknown;
    try { await apiRequest("/auth/login"); } catch (error) { caught = error; }
    expect(caught).toBeInstanceOf(ApiError);
    expect(caught).toMatchObject({ status: 401, code: "unauthorized", message: "Your session has expired." });
    expect(isUnauthorized(caught)).toBe(true);
    expect(hasStatus(caught, 401)).toBe(true);
    expect(isUnauthorized(new Error("other"))).toBe(false);
  });
  test("shows backend messages for validation, forbidden and server errors", async () => {
    browser("http:", "es");
    for (const [status, code] of [[422, "request"], [403, "forbidden"], [503, "server"]] as const) {
      globalThis.fetch = mockFetch().mockResolvedValue({ ok: false, status, json: async () => ({ detail: "Acceso denegado por la política del servicio." }) }) as unknown as typeof fetch;
      await expect(apiRequest("/private")).rejects.toMatchObject({
        status,
        code,
        message: "Acceso denegado por la política del servicio.",
      });
    }
  });
  test("extracts readable messages from validation error arrays", async () => {
    browser("http:", "es");
    globalThis.fetch = mockFetch().mockResolvedValue({
      ok: false,
      status: 422,
      json: async () => ({ detail: [{ loc: ["body", "quantity"], msg: "Input should be greater than 0" }] }),
    }) as unknown as typeof fetch;
    await expect(apiRequest("/inventory/orders/outbound")).rejects.toMatchObject({
      status: 422,
      message: "Input should be greater than 0",
    });
  });
  test("maps network failures, preserves abort errors, and tolerates invalid success JSON", async () => {
    browser("http:", "en");
    globalThis.fetch = mockFetch().mockRejectedValue(new Error("socket")) as unknown as typeof fetch;
    await expect(apiRequest("/thing")).rejects.toMatchObject({ status: 0, code: "network" });
    const controller = new AbortController();
    controller.abort();
    const abortError = new Error("aborted");
    globalThis.fetch = mockFetch().mockRejectedValue(abortError) as unknown as typeof fetch;
    await expect(apiRequest("/thing", { signal: controller.signal })).rejects.toBe(abortError);
    globalThis.fetch = mockFetch().mockResolvedValue({ ok: true, status: 200, json: async () => { throw new Error("invalid json"); } }) as unknown as typeof fetch;
    await expect(apiRequest("/thing")).resolves.toEqual({});
  });
});