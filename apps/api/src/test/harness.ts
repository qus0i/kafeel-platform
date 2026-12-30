import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe } from "vitest";
import { createApp } from "../app";
import { createDb } from "../db/client";
import { subscriptions, users } from "../db/schema";
import { createScreenRelay, type ScreenRelay } from "../lib/livekit";
import type { Email } from "../lib/mailer";
import { sandboxGateway } from "../lib/payments";
import type { Speaker } from "../lib/speaker";
import { InvalidStorePurchase, type StoreBilling, type StorePurchase } from "../lib/stores";
import type { Translator } from "../lib/translator";
import { createAuth } from "../modules/auth/auth";
import { watchLinkEnds } from "../modules/screen/service";

const url = process.env.TEST_DATABASE_URL;

/** `describe` that runs only when a test database is configured. */
export const describeDb = url ? describe : describe.skip;

export const TEST_ORIGIN = "http://localhost:8081";
export const TEST_FILES = { baseUrl: "http://files.test", secret: "f".repeat(32) };
export const TEST_BILLING_SECRET = "b".repeat(32);
export const TEST_RELEASE_TOKEN = "r".repeat(32);
export const TEST_LIVEKIT = { key: "devkey", secret: "l".repeat(32) };

/** A real app on the test database, truncated before each test. */
export function useTestApp() {
  /** Emails the auth module sent (codes), newest last. Cleared before each test. */
  const sentEmails: Email[] = [];
  const { db, pool } = createDb(url ?? "postgres://unused@localhost/unused");
  const auth = createAuth(
    db,
    {
      BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-123",
      BETTER_AUTH_URL: "http://localhost:3000",
      AUTH_TRUSTED_ORIGINS: [],
      CORS_ORIGINS: [TEST_ORIGIN],
      NODE_ENV: "test",
      GOOGLE_CLIENT_ID: "google-client.test",
      GOOGLE_CLIENT_SECRET: "google-secret",
    },
    async (email) => {
      sentEmails.push(email);
    },
  );
  /** Fake translator: "[to] text". Set `translation.fail` to make it throw. */
  const translation: {
    calls: number;
    fail: boolean;
    /** Answers with empty texts. */
    empty: boolean;
    /** What language detection answers. */
    detected: string | null;
    during?: () => Promise<void>;
  } = { calls: 0, fail: false, empty: false, detected: null };
  const translator: Translator = {
    async translate(texts, _from, to) {
      translation.calls++;
      await translation.during?.();
      if (translation.fail) throw new Error("translator down");
      return {
        texts: texts.map((t) => (translation.empty ? "" : `[${to}] ${t}`)),
        provider: "azure",
      };
    },
    detect: async () => translation.detected,
  };
  /** Fake voice: "recording" is the text itself in base64. No Oromo, as in the real one. */
  const speech: { calls: number; fail: boolean; during?: () => Promise<void> } = {
    calls: 0,
    fail: false,
  };
  const speaker: Speaker = {
    speaks: (lang) => lang !== "om",
    async speak(text) {
      speech.calls++;
      await speech.during?.();
      if (speech.fail) throw new Error("voice down");
      return { audio: Buffer.from(text).toString("base64"), mime: "audio/wav" };
    },
  };
  /** Real LiveKit tokens; rooms closed are recorded instead of calling a server. */
  const closedRooms: string[] = [];
  const openedRooms: string[] = [];
  const real = createScreenRelay({
    LIVEKIT_URL: "wss://rtc.test",
    LIVEKIT_API_KEY: TEST_LIVEKIT.key,
    LIVEKIT_API_SECRET: TEST_LIVEKIT.secret,
  }) as ScreenRelay;
  const screen: ScreenRelay = {
    ...real,
    async openRoom(room) {
      openedRooms.push(room);
    },
    async closeRoom(room) {
      closedRooms.push(room);
    },
  };
  const offLinkEnds = watchLinkEnds(screen);
  // Fake stores: tests put what Apple/Google would say for a token in these maps.
  const storeFake = {
    apple: new Map<string, StorePurchase>(),
    google: new Map<string, StorePurchase & { acknowledged: boolean }>(),
    acknowledged: [] as string[],
  };
  const stores: StoreBilling = {
    productId: "kafeel_sponsor_monthly",
    apple: {
      async verifyTransaction(jws) {
        const p = storeFake.apple.get(jws);
        if (!p) throw new InvalidStorePurchase("unknown");
        return p;
      },
      async verifyNotification(payload) {
        const p = storeFake.apple.get(payload);
        if (!p) throw new InvalidStorePurchase("unknown");
        return p;
      },
    },
    google: {
      notificationToken: "test-rtdn-token-0123456789abcdef",
      async getSubscription(token) {
        const p = storeFake.google.get(token);
        if (!p) throw new InvalidStorePurchase("unknown");
        return p;
      },
      async acknowledge(_productId, token) {
        storeFake.acknowledged.push(token);
      },
    },
  };
  /** Pushes sent by announcing an update; other pushes need startNotifications. */
  const announced: { to: string; title: string; data?: unknown }[] = [];
  const pushFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    const batch = JSON.parse(String(init?.body));
    announced.push(...batch);
    return Response.json({ data: batch.map(() => ({ status: "ok" })) });
  }) as typeof fetch;
  const app = createApp(
    { CORS_ORIGINS: [TEST_ORIGIN], APP_VERSION: "test", NODE_ENV: "test" },
    {
      db,
      auth,
      files: TEST_FILES,
      translator,
      speaker,
      screen,
      billing: {
        gateway: sandboxGateway("http://localhost:3000", TEST_BILLING_SECRET),
        secret: TEST_BILLING_SECRET,
      },
      stores,
      releases: { token: TEST_RELEASE_TOKEN, push: { fetchFn: pushFetch } },
    },
  );

  beforeEach(async () => {
    sentEmails.length = 0;
    translation.calls = 0;
    translation.fail = false;
    translation.empty = false;
    translation.detected = null;
    translation.during = undefined;
    speech.calls = 0;
    speech.fail = false;
    speech.during = undefined;
    closedRooms.length = 0;
    storeFake.apple.clear();
    storeFake.google.clear();
    storeFake.acknowledged.length = 0;
    openedRooms.length = 0;
    announced.length = 0;
    await pool.query(
      "truncate users, sessions, accounts, verifications, invitations, sponsor_worker_links, plans, subscriptions, payments, consents, location_points, salary_records, receipt_uploads, push_tokens, chat_messages, chat_translations, screen_sessions, app_releases cascade",
    );
  });
  afterAll(async () => {
    offLinkEnds();
    await pool.end();
  });

  async function call(
    method: string,
    path: string,
    opts: { cookie?: string; body?: unknown; headers?: Record<string, string> } = {},
  ) {
    const headers: Record<string, string> = { origin: TEST_ORIGIN, ...opts.headers };
    if (opts.cookie) headers.cookie = opts.cookie;
    if (opts.body !== undefined) headers["content-type"] = "application/json";
    const res = await app.request(path, {
      method,
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
    const text = await res.text();
    const json = res.headers.get("content-type")?.includes("json");
    return {
      status: res.status,
      body: text && json ? JSON.parse(text) : text || null,
      headers: res.headers,
    };
  }

  /**
   * Signs up through Better Auth and returns the session cookie and user id.
   * A sponsor (no invite code) gets 30 paid days unless `paid: false`, since
   * almost every sponsor feature needs an active subscription.
   */
  async function signUp(
    name: string,
    extra: Record<string, unknown> = {},
    { paid = true }: { paid?: boolean } = {},
  ) {
    const email = `${name.toLowerCase().replace(/\s+/g, ".")}@example.test`;
    const res = await call("POST", "/api/auth/sign-up/email", {
      body: { name, email, password: "correct-horse-battery", ...extra },
    });
    if (res.status !== 200)
      throw new Error(`sign-up failed ${res.status}: ${JSON.stringify(res.body)}`);
    const id = res.body.user.id as string;
    if (paid && !extra.inviteCode) await subscribe(id);
    return { cookie: cookieFrom(res.headers), id, email };
  }

  /** Gives the sponsor paid time from now (negative days = already expired). */
  async function subscribe(sponsorId: string, days = 30) {
    const endsAt = Date.now() + days * 86_400_000;
    await db.insert(subscriptions).values({
      sponsorId,
      startsAt: new Date(endsAt - 30 * 86_400_000),
      endsAt: new Date(endsAt),
    });
  }

  async function signIn(email: string) {
    return call("POST", "/api/auth/sign-in/email", {
      body: { email, password: "correct-horse-battery" },
    });
  }

  async function makeAdmin(name = "Admin") {
    const u = await signUp(name, {}, { paid: false });
    await db.update(users).set({ role: "admin" }).where(eq(users.id, u.id));
    return u;
  }

  return {
    app,
    db,
    auth,
    call,
    signUp,
    signIn,
    subscribe,
    makeAdmin,
    sentEmails,
    translation,
    speech,
    closedRooms,
    openedRooms,
    screen,
    storeFake,
    announced,
  };
}

export function cookieFrom(headers: Headers): string {
  return headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
}
