// Route browser API calls through Next.js so Codespaces port authentication and
// browser CORS restrictions do not block the frontend from reaching FastAPI.
const API_URL = (process.env.NEXT_PUBLIC_HEALTHCORE_API_URL ?? "/api/healthcore").replace(/\/+$/, "");
const TOKEN_KEY = "healthcore_access_token";

export type ApiRequestOptions = {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  body?: unknown;
  token?: string;
  signal?: AbortSignal;
  baseUrl?: string;
};

export function getAccessToken(): string | null {
  if (typeof window === "undefined") return null;
  const token = window.localStorage.getItem(TOKEN_KEY);
  if (token) {
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${TOKEN_KEY}=${encodeURIComponent(token)}; Path=/; SameSite=Lax${secure}`;
  }
  return token;
}

export function saveAccessToken(token: string): void {
  window.localStorage.setItem(TOKEN_KEY, token);
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${TOKEN_KEY}=${encodeURIComponent(token)}; Path=/; SameSite=Lax${secure}`;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fields: Readonly<Record<string, string>> = {},
  ) {
    super(message);
    this.name = "ApiError";
  }
}
export function isUnauthorized(error: unknown): boolean { return error instanceof ApiError && error.status === 401; }
export function hasStatus(error: unknown, status: number): boolean { return error instanceof ApiError && error.status === status; }
function language(): "en" | "es" { return typeof document !== "undefined" && document.documentElement.lang === "en" ? "en" : "es"; }
function readableError(value: unknown): string | undefined {
  if (typeof value === "string") return value.trim() || undefined;
  if (Array.isArray(value)) {
    return value.map(readableError).filter(Boolean).join(" ") || undefined;
  }
  if (!value || typeof value !== "object") return undefined;

  const record = value as { message?: unknown; msg?: unknown };
  return [record.message, record.msg]
    .find((message): message is string => typeof message === "string" && !!message.trim())?.trim();
}

function errorFields(data: unknown): Record<string, string> {
  const detail = (data as { detail?: unknown } | null)?.detail;
  const fields: Record<string, string> = Object.create(null);
  if (!Array.isArray(detail)) return fields;
  for (const item of detail) {
    const loc = item?.loc;
    const message = readableError(item);
    if (Array.isArray(loc) && loc[0] === "body" && typeof loc[1] === "string" && message) {
      fields[loc[1]] ??= message;
    }
  }
  return fields;
}
function errorMessage(status: number, path: string, data: unknown): { code: string; message: string } {
  const en = language() === "en";
  const body = data as { detail?: unknown; message?: unknown } | null;
  const detail = body?.detail;
  if (Array.isArray(detail) && detail.some(item => Array.isArray(item?.loc) && item.loc.includes("phone"))) return {code:"phone",message:en ? "Enter a valid US or UK phone number." : "Introduce un teléfono válido de EE. UU. o Reino Unido."};

  // Prefer the API's explicit, user-actionable message; retain localized fallbacks
  // for non-JSON responses or bodies without a recognized message field.
  const apiMessage = readableError(detail) ?? readableError(body?.message);
  if (status === 401 && path === "/auth/login" && apiMessage === "Incorrect email or password") {
    return { code: "unauthorized", message: en ? "Incorrect email or password." : "Correo electrónico o contraseña incorrectos." };
  }
  if (apiMessage) {
    const code = status === 401 ? "unauthorized"
      : status === 403 ? "forbidden"
        : status >= 500 ? "server"
          : status === 409 ? "conflict"
            : status === 400 && path === "/auth/change-password" ? "password" : "request";
    return { code, message: apiMessage };
  }
  if (status === 401) return {code:"unauthorized",message:path === "/auth/login" ? (en ? "Incorrect email or password." : "Correo electrónico o contraseña incorrectos.") : (en ? "Your session expired. Please sign in again." : "Tu sesión venció. Inicia sesión nuevamente.")};
  if (status === 403) return {code:"forbidden",message:en ? "You do not have permission for this action." : "No tienes permiso para realizar esta acción."};
  if (status >= 500) return {code:"server",message:en ? "The service is temporarily unavailable. Try again." : "El servicio no está disponible temporalmente. Inténtalo de nuevo."};
  if (status === 400 && path === "/auth/change-password") return {code:"password",message:en ? "The current password is incorrect." : "La contraseña actual es incorrecta."};
  if (status === 409) return {code:"conflict",message:en ? "The operation could not be completed. Check your details." : "No se pudo completar la operación. Revisa tus datos."};
  return {code:"request",message:en ? "The request could not be completed. Check your details and try again." : "No se pudo completar la solicitud. Revisa tus datos e inténtalo de nuevo."};
}
export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const { method = "GET", body, signal } = options;
  const token = options.token === "" ? undefined : options.token ?? getAccessToken() ?? undefined;
  let response: Response;
  try {
    response = await fetch(`${options.baseUrl ?? API_URL}${path}`, {
      method, headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}), signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError(0, "network", language() === "en" ? "Unable to connect. Check your connection and try again." : "No se pudo conectar. Revisa tu conexión e inténtalo de nuevo.");
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) { const safe = errorMessage(response.status, path, data); throw new ApiError(response.status, safe.code, safe.message, errorFields(data)); }
  return data as T;
}

export type AccountProfile = { id: number; user_id: number; name: string | null; phone: string | null; address: string | null };
export type Account = { email: string; role: string; profile: AccountProfile | null };
// All existing profile fields are optional. A persisted profile completes setup.
export function accountDestination(account: Account, returnTo?: string | null): string {
  if (!account.profile) return "/account/profile";
  if (returnTo?.startsWith("/") && !returnTo.startsWith("//") && !returnTo.includes("\\")) {
    const origin = "https://healthcore.invalid";
    const url = new URL(returnTo, origin);
    if (url.origin === origin && /^\/(dashboard|account|admin|talents|backoffice|domain-lab)(\/|$)/.test(url.pathname)) {
      return url.pathname + url.search + url.hash;
    }
  }
  return "/dashboard";
}

export function authRequest<T>(path: string, body: unknown, token?: string): Promise<T> {
  return apiRequest<T>(path, { method: "POST", body, token });
}

export function clearAccessToken(): void {
  if (typeof window !== "undefined") {
    window.localStorage.removeItem(TOKEN_KEY);
    document.cookie = `${TOKEN_KEY}=; Path=/; Max-Age=0; SameSite=Lax`;
  }
}
