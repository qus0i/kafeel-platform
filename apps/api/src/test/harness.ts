import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe } from "vitest";
import { createApp } from "../app";
import { createDb } from "../db/client";
import { users } from "../db/schema";
import type { Email } from "../lib/mailer";
import { createAuth } from "../modules/auth/auth";

const url = process.env.TEST_DATABASE_URL;

/** `describe` that runs only when a test database is configured. */
export const describeDb = url ? describe : describe.skip;

export const TEST_ORIGIN = "http://localhost:8081";
export const TEST_FILES = { baseUrl: "http://files.test", secret: "f".repeat(32) };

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
  const app = createApp(
    { CORS_ORIGINS: [TEST_ORIGIN], APP_VERSION: "test", NODE_ENV: "test" },
    { db, auth, files: TEST_FILES },
  );

  beforeEach(async () => {
    sentEmails.length = 0;
    await pool.query(
      "truncate users, sessions, accounts, verifications, invitations, sponsor_worker_links, plans, subscriptions, payments, consents, location_points, salary_records, receipt_uploads, push_tokens cascade",
    );
  });
  afterAll(async () => {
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

  /** Signs up through Better Auth and returns the session cookie and user id. */
  async function signUp(name: string, extra: Record<string, unknown> = {}) {
    const email = `${name.toLowerCase().replace(/\s+/g, ".")}@example.test`;
    const res = await call("POST", "/api/auth/sign-up/email", {
      body: { name, email, password: "correct-horse-battery", ...extra },
    });
    if (res.status !== 200)
      throw new Error(`sign-up failed ${res.status}: ${JSON.stringify(res.body)}`);
    return { cookie: cookieFrom(res.headers), id: res.body.user.id as string, email };
  }

  async function signIn(email: string) {
    return call("POST", "/api/auth/sign-in/email", {
      body: { email, password: "correct-horse-battery" },
    });
  }

  async function makeAdmin(name = "Admin") {
    const u = await signUp(name);
    await db.update(users).set({ role: "admin" }).where(eq(users.id, u.id));
    return u;
  }

  return { app, db, auth, call, signUp, signIn, makeAdmin, sentEmails };
}

export function cookieFrom(headers: Headers): string {
  return headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
}
