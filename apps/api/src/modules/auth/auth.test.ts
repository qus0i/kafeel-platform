import { eq } from "drizzle-orm";
import { afterEach, expect, it, vi } from "vitest";
import { users } from "../../db/schema";
import { cookieFrom, describeDb, TEST_ORIGIN, useTestApp } from "../../test/harness";

const PASSWORD = "correct-horse-battery";

describeDb("auth", () => {
  const t = useTestApp();

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function codeFrom(text: string) {
    const m = /\b(\d{6})\b/.exec(text);
    if (!m) throw new Error(`no code in: ${text}`);
    return m[1] as string;
  }

  it("signs in with the username or the email", async () => {
    const u = await t.signUp("Sara", { username: "Sara_K" });
    const byName = await t.call("POST", "/api/auth/sign-in/username", {
      body: { username: "sara_k", password: PASSWORD },
    });
    expect(byName.status).toBe(200);
    expect(byName.body.user.id).toBe(u.id);

    const byEmail = await t.signIn(u.email);
    expect(byEmail.status).toBe(200);

    const wrong = await t.call("POST", "/api/auth/sign-in/username", {
      body: { username: "sara_k", password: "wrong-password" },
    });
    expect(wrong.status).toBe(401);

    const taken = await t.call("POST", "/api/auth/sign-up/email", {
      body: { name: "Other", email: "other@example.test", password: PASSWORD, username: "SARA_K" },
    });
    expect(taken.status).toBe(400);
    expect(taken.body.code).toBe("USERNAME_IS_ALREADY_TAKEN");
  });

  it("sends a code on sign-up that confirms the email, in the user's language", async () => {
    const u = await t.signUp("Lina", { locale: "en" });
    expect(t.sentEmails).toHaveLength(1);
    const mail = t.sentEmails[0];
    expect(mail?.to).toBe(u.email);
    expect(mail?.text).toContain("email confirmation code");

    const bad = await t.call("POST", "/api/auth/email-otp/verify-email", {
      body: { email: u.email, otp: "000000" },
    });
    expect(bad.status).toBe(400);

    const ok = await t.call("POST", "/api/auth/email-otp/verify-email", {
      body: { email: u.email, otp: codeFrom(mail?.text ?? "") },
    });
    expect(ok.status).toBe(200);
    const [row] = await t.db.select().from(users).where(eq(users.id, u.id));
    expect(row?.emailVerified).toBe(true);
  });

  it("resets a forgotten password with an emailed code and signs out old sessions", async () => {
    const u = await t.signUp("Huda");
    t.sentEmails.length = 0;

    const unknown = await t.call("POST", "/api/auth/email-otp/request-password-reset", {
      body: { email: "nobody@example.test" },
    });
    expect(unknown.status).toBe(200);
    expect(t.sentEmails).toHaveLength(0);

    const req = await t.call("POST", "/api/auth/email-otp/request-password-reset", {
      body: { email: u.email.toUpperCase() },
    });
    expect(req.status).toBe(200);
    expect(t.sentEmails).toHaveLength(1);
    expect(t.sentEmails[0]?.text).toContain("رمز تغيير كلمة السر");
    const code = codeFrom(t.sentEmails[0]?.text ?? "");

    const wrong = await t.call("POST", "/api/auth/email-otp/reset-password", {
      body: {
        email: u.email,
        otp: code === "111111" ? "222222" : "111111",
        password: "new-password-1",
      },
    });
    expect(wrong.status).toBe(400);

    const ok = await t.call("POST", "/api/auth/email-otp/reset-password", {
      body: { email: u.email, otp: code, password: "new-password-1" },
    });
    expect(ok.status).toBe(200);

    const old = await t.call("GET", "/api/auth/get-session", { cookie: u.cookie });
    expect(old.body).toBeNull();
    expect((await t.signIn(u.email)).status).toBe(401);
    const fresh = await t.call("POST", "/api/auth/sign-in/email", {
      body: { email: u.email, password: "new-password-1" },
    });
    expect(fresh.status).toBe(200);

    const reused = await t.call("POST", "/api/auth/email-otp/reset-password", {
      body: { email: u.email, otp: code, password: "new-password-2" },
    });
    expect(reused.status).toBe(400);
  });

  it("has no passwordless sign-in by code", async () => {
    const res = await t.call("POST", "/api/auth/sign-in/email-otp", {
      body: { email: "a@example.test", otp: "123456" },
    });
    expect(res.status).toBe(404);
  });

  /** Runs Google's redirect flow with Google's token endpoint faked. */
  async function googleFlow(body: Record<string, unknown>, profile: Record<string, unknown>) {
    const start = await t.call("POST", "/api/auth/sign-in/social", {
      body: {
        provider: "google",
        callbackURL: `${TEST_ORIGIN}/done`,
        disableRedirect: true,
        ...body,
      },
    });
    expect(start.status).toBe(200);
    const url = new URL(start.body.url);
    expect(url.host).toBe("accounts.google.com");
    const state = url.searchParams.get("state") ?? "";

    const idToken = [
      Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url"),
      Buffer.from(
        JSON.stringify({
          iss: "https://accounts.google.com",
          aud: "google-client.test",
          email_verified: true,
          ...profile,
        }),
      ).toString("base64url"),
      "",
    ].join(".");
    const realFetch = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
      const target =
        typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (target.startsWith("https://oauth2.googleapis.com/token")) {
        return Response.json({ access_token: "at", id_token: idToken, expires_in: 3600 });
      }
      return realFetch(input, init);
    });

    const res = await t.app.request(`/api/auth/callback/google?code=c&state=${state}`, {
      headers: { cookie: cookieFrom(start.headers), origin: TEST_ORIGIN },
    });
    vi.unstubAllGlobals();
    return {
      status: res.status,
      location: res.headers.get("location") ?? "",
      cookie: cookieFrom(res.headers),
    };
  }

  it("Google never creates an account from the sign-in screen", async () => {
    const res = await googleFlow({}, { sub: "g-1", email: "new@gmail.test", name: "New" });
    expect(res.location).toContain("error=signup_disabled");
    expect(await t.db.select().from(users)).toHaveLength(0);
  });

  it("Google sign-up with an invitation code creates a linked worker", async () => {
    const sponsor = await t.signUp("Sponsor G");
    const inv = await t.call("POST", "/v1/links/invitations", { cookie: sponsor.cookie });
    const code = inv.body.invitation.code as string;

    const res = await googleFlow(
      { requestSignUp: true, additionalData: { inviteCode: code, locale: "am" } },
      { sub: "g-2", email: "worker@gmail.test", name: "Worker G" },
    );
    expect(res.location).toBe(`${TEST_ORIGIN}/done`);
    const session = await t.call("GET", "/api/auth/get-session", { cookie: res.cookie });
    expect(session.body.user).toMatchObject({ role: "worker", locale: "am", emailVerified: true });
    const links = await t.call("GET", "/v1/links", { cookie: sponsor.cookie });
    expect(links.body.links[0].other.name).toBe("Worker G");

    // Next time the same Google account just signs in.
    const again = await googleFlow(
      {},
      { sub: "g-2", email: "worker@gmail.test", name: "Worker G" },
    );
    expect(again.location).toBe(`${TEST_ORIGIN}/done`);
  });

  it("Google sign-up with a bad invitation code creates nothing", async () => {
    const res = await googleFlow(
      { requestSignUp: true, additionalData: { inviteCode: "ZZZZ9999" } },
      { sub: "g-3", email: "x@gmail.test", name: "X" },
    );
    expect(res.location).toContain("error=");
    expect(await t.db.select().from(users)).toHaveLength(0);
  });

  it("never attaches Google to an admin account", async () => {
    const admin = await t.makeAdmin();
    await t.db.update(users).set({ emailVerified: true }).where(eq(users.id, admin.id));
    const res = await googleFlow({}, { sub: "g-4", email: admin.email, name: "Admin" });
    expect(res.location).toContain("error=");
    expect(res.cookie).not.toContain("session_token");
  });
});
