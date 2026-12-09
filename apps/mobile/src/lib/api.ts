import { type HealthResponse, healthResponseSchema } from "@kafeel/shared";
import { router } from "expo-router";
import { Platform } from "react-native";
import type { z } from "zod";
import { authClient } from "./auth";
import { API_URL } from "./config";
import { showMessage } from "./dialog";
import { t } from "./i18n";

export { API_URL };

const web = Platform.OS === "web";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(`API ${status}: ${code}`);
  }
}

/**
 * Calls the API with the session cookie and validates the reply with the shared
 * schema, so app and API cannot drift apart silently.
 */
export async function api<T extends z.ZodType>(
  path: string,
  schema: T,
  init: { method?: string; body?: unknown } = {},
): Promise<z.infer<T>> {
  const res = await send(path, init);
  return schema.parse(await res.json());
}

/** Same as `api` for calls that return no body (204). */
export async function apiVoid(path: string, init: { method?: string; body?: unknown } = {}) {
  await send(path, init);
}

async function send(path: string, init: { method?: string; body?: unknown }) {
  // Native: the session cookie is kept in SecureStore and sent by hand.
  // Web (local testing only): the browser holds the cookie itself.
  const headers: Record<string, string> = web ? {} : { cookie: await authClient.getCookie() };
  if (init.body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${API_URL}${path}`, {
    method: init.method ?? "GET",
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    credentials: web ? "include" : "omit",
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (res.status === 401) await authClient.signOut().catch(() => undefined);
    if (res.status === 402) subscriptionRequired();
    throw new ApiError(res.status, body.error ?? "unknown");
  }
  return res;
}

let lastLockNotice = 0;

/**
 * A sponsor without an active subscription can only pay: any locked feature
 * sends them back home, where the subscription card is all that is shown.
 */
function subscriptionRequired() {
  const now = Date.now();
  if (now - lastLockNotice < 5_000) return;
  lastLockNotice = now;
  showMessage(t.billing.required);
  router.replace("/sponsor");
}

export async function fetchHealth(): Promise<HealthResponse> {
  const res = await fetch(`${API_URL}/health`);
  if (!res.ok) throw new Error(`API responded ${res.status}`);
  return healthResponseSchema.parse(await res.json());
}
