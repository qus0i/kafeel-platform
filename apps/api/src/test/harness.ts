import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe } from "vitest";
import { createApp } from "../app";
import { createDb } from "../db/client";
import { subscriptions, users } from "../db/schema";
import { createScreenRelay, type ScreenRelay } from "../lib/livekit";
import type { Email } from "../lib/mailer";
import { sandboxGateway } from "../lib/payments";
import type { Translator } from "../lib/translator";
import { createAuth } from "../modules/auth/auth";
import { watchLinkEnds } from "../modules/screen/service";

const url = process.env.TEST_DATABASE_URL;

/** `describe` that runs only when a test database is configured. */
export const describeDb = url ? describe : describe.skip;

export const TEST_ORIGIN = "http://localhost:8081";
export const TEST_FILES = { baseUrl: "http://files.test", secret: "f".repeat(32) };
export const TEST_BILLING_SECRET = "b".repeat(32);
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
  const translation: { calls: number; fail: boolean; during?: () => Promise<void> } = {
    calls: 0,
    fail: false,
  };
  const translator: Translator = {
    async translate(texts, _from, to) {
      translation.calls++;
      await translation.during?.();
      if (translation.fail) throw new Error("translator down");
      return { texts: texts.map((t) => `[${to}] ${t}`), provider: "azure" };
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
  const app = createApp(
    { CORS_ORIGINS: [TEST_ORIGIN], APP_VERSION: "test", NODE_ENV: "test" },
    {
      db,
      auth,
      files: TEST_FILES,
      translator,
      screen,
      billing: {
        gateway: sandboxGateway("http://localhost:3000", TEST_BILLING_SECRET),
        secret: TEST_BILLING_SECRET,
      },
    },
  );

  beforeEach(async () => {
    sentEmails.length = 0;
    translation.calls = 0;
    translation.fail = false;
    translation.during = undefined;
    closedRooms.length = 0;
    openedRooms.length = 0;
    await pool.query(
      "truncate users, sessions, accounts, verifications, invitations, sponsor_worker_links, plans, subscriptions, payments, consents, location_points, salary_records, receipt_uploads, push_tokens, chat_messages, chat_translations, screen_sessions cascade",
    );
  });
  afterAll(async () => {
    offLinkEnds();
    await pool.end();
  });

  async function call(
    method: string,
    path: string,
    opts: { cookie?: string; body?: unknown } = {},
  ) {
    const headers: Record<string, string> = { origin: TEST_ORIGIN };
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
    closedRooms,
    openedRooms,
    screen,
  };
}

export function cookieFrom(headers: Headers): string {
  return headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
}
