import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { sessions, twoFactors, users } from "../../db/schema";
import { cookieFrom, describeDb, useTestApp } from "../../test/harness";
import { resetAdminTwoFactor } from "./two-factor";

const PASSWORD = "correct-horse-battery";

describeDb("admin two-factor sign-in", () => {
  const t = useTestApp();

  /** The 6-digit code an authenticator app would show now for this otpauth:// URI. */
  async function codeFor(totpURI: string) {
    const secret = new URL(totpURI).searchParams.get("secret") ?? "";
    const { base32 } = await import("@better-auth/utils/base32");
    const raw = new TextDecoder().decode(base32.decode(secret));
    const { code } = await t.auth.api.generateTOTP({ body: { secret: raw } });
    return code;
  }

  /** A wrong 6-digit code. */
  function shifted(code: string) {
    return String((Number(code) + 500_000) % 1_000_000).padStart(6, "0");
  }

  /** An admin who set up the authenticator app; returns the URI and backup codes too. */
  async function adminWithApp(name: string) {
    const admin = await t.makeAdmin(name, { twoFactor: false });
    const enabled = await t.call("POST", "/api/auth/two-factor/enable", {
      cookie: admin.cookie,
      body: { password: PASSWORD },
    });
    expect(enabled.status).toBe(200);
    const { totpURI, backupCodes } = enabled.body as { totpURI: string; backupCodes: string[] };
    const verified = await t.call("POST", "/api/auth/two-factor/verify-totp", {
      cookie: admin.cookie,
      body: { code: await codeFor(totpURI) },
    });
    expect(verified.status).toBe(200);
    // Setting it up replaces the session.
    return { ...admin, cookie: cookieFrom(verified.headers), totpURI, backupCodes };
  }

  it("only admins can turn it on", async () => {
    const sponsor = await t.signUp("Tf Sponsor");
    const res = await t.call("POST", "/api/auth/two-factor/enable", {
      cookie: sponsor.cookie,
      body: { password: PASSWORD },
    });
    expect(res.status).toBe(403);
    const [row] = await t.db.select().from(twoFactors).where(eq(twoFactors.userId, sponsor.id));
    expect(row).toBeUndefined();
  });

  it("admin endpoints wait until the app is set up with a first code", async () => {
    const admin = await t.makeAdmin("Tf Admin", { twoFactor: false });
    const before = await t.call("GET", "/v1/admin/stats", { cookie: admin.cookie });
    expect(before).toMatchObject({ status: 403, body: { error: "two_factor_required" } });

    const wrongPassword = await t.call("POST", "/api/auth/two-factor/enable", {
      cookie: admin.cookie,
      body: { password: "not-the-password" },
    });
    expect(wrongPassword.status).toBe(400);

    const enabled = await t.call("POST", "/api/auth/two-factor/enable", {
      cookie: admin.cookie,
      body: { password: PASSWORD },
    });
    expect(enabled.status).toBe(200);
    expect(enabled.body.totpURI).toMatch(/^otpauth:\/\/totp\/Kafeel:/);
    expect(enabled.body.backupCodes).toHaveLength(8);
    // Not on until a code from the app comes back.
    const half = await t.call("GET", "/v1/admin/stats", { cookie: admin.cookie });
    expect(half.status).toBe(403);

    const wrongCode = await t.call("POST", "/api/auth/two-factor/verify-totp", {
      cookie: admin.cookie,
      body: { code: shifted(await codeFor(enabled.body.totpURI)) },
    });
    expect(wrongCode.status).toBe(401);

    const verified = await t.call("POST", "/api/auth/two-factor/verify-totp", {
      cookie: admin.cookie,
      body: { code: await codeFor(enabled.body.totpURI) },
    });
    expect(verified.status).toBe(200);
    const after = await t.call("GET", "/v1/admin/stats", { cookie: cookieFrom(verified.headers) });
    expect(after.status).toBe(200);
  });

  it("setting it up signs out the sessions opened with the password alone", async () => {
    const admin = await t.makeAdmin("Tf Other", { twoFactor: false });
    // Another phone, or someone who knew the password.
    const other = cookieFrom((await t.signIn(admin.email)).headers);
    const enabled = await t.call("POST", "/api/auth/two-factor/enable", {
      cookie: admin.cookie,
      body: { password: PASSWORD },
    });
    const verified = await t.call("POST", "/api/auth/two-factor/verify-totp", {
      cookie: admin.cookie,
      body: { code: await codeFor(enabled.body.totpURI) },
    });
    expect(verified.status).toBe(200);

    const rows = await t.db.select().from(sessions).where(eq(sessions.userId, admin.id));
    expect(rows).toHaveLength(1);
    const kept = await t.call("GET", "/v1/admin/stats", { cookie: cookieFrom(verified.headers) });
    expect(kept.status).toBe(200);
    const gone = await t.call("GET", "/v1/admin/stats", { cookie: other });
    expect(gone.status).toBe(401);
  });

  it("then every sign-in asks for a code from the app", async () => {
    const admin = await adminWithApp("Tf Signin");

    const first = await t.signIn(admin.email);
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ twoFactorRedirect: true, twoFactorMethods: ["totp"] });
    const pending = cookieFrom(first.headers);
    // The password alone opens nothing.
    const early = await t.call("GET", "/v1/admin/stats", { cookie: pending });
    expect(early.status).toBe(401);

    const wrong = await t.call("POST", "/api/auth/two-factor/verify-totp", {
      cookie: pending,
      body: { code: shifted(await codeFor(admin.totpURI)) },
    });
    expect(wrong.status).toBe(401);

    const ok = await t.call("POST", "/api/auth/two-factor/verify-totp", {
      cookie: pending,
      body: { code: await codeFor(admin.totpURI) },
    });
    expect(ok.status).toBe(200);
    const stats = await t.call("GET", "/v1/admin/stats", { cookie: cookieFrom(ok.headers) });
    expect(stats.status).toBe(200);

    // Sponsors and workers sign in as before.
    const sponsor = await t.signUp("Tf Plain");
    const plain = await t.signIn(sponsor.email);
    expect(plain.body.user.id).toBe(sponsor.id);
  });

  it("a backup code works once instead of the app", async () => {
    const admin = await adminWithApp("Tf Backup");
    const code = admin.backupCodes[0] as string;

    const first = cookieFrom((await t.signIn(admin.email)).headers);
    const used = await t.call("POST", "/api/auth/two-factor/verify-backup-code", {
      cookie: first,
      body: { code },
    });
    expect(used.status).toBe(200);
    const stats = await t.call("GET", "/v1/admin/stats", { cookie: cookieFrom(used.headers) });
    expect(stats.status).toBe(200);

    const second = cookieFrom((await t.signIn(admin.email)).headers);
    const again = await t.call("POST", "/api/auth/two-factor/verify-backup-code", {
      cookie: second,
      body: { code },
    });
    expect(again.status).toBe(401);
  });

  it("an admin cannot turn it off", async () => {
    const admin = await adminWithApp("Tf Keep");
    const off = await t.call("POST", "/api/auth/two-factor/disable", {
      cookie: admin.cookie,
      body: { password: PASSWORD },
    });
    expect(off).toMatchObject({ status: 403, body: { code: "TWO_FACTOR_REQUIRED" } });
    const [u] = await t.db.select().from(users).where(eq(users.id, admin.id));
    expect(u?.twoFactorEnabled).toBe(true);
    const stats = await t.call("GET", "/v1/admin/stats", { cookie: admin.cookie });
    expect(stats.status).toBe(200);
  });

  it("the server reset removes the app and signs the admin out, for a new setup", async () => {
    const admin = await adminWithApp("Tf Reset");
    const sponsor = await t.signUp("Tf Not Admin");

    expect(await resetAdminTwoFactor(t.db, sponsor.email)).toBe("not_admin");
    expect(await resetAdminTwoFactor(t.db, "nobody@example.test")).toBe("not_admin");
    expect(await resetAdminTwoFactor(t.db, admin.email.toUpperCase())).toBe("reset");

    const gone = await t.call("GET", "/v1/admin/stats", { cookie: admin.cookie });
    expect(gone.status).toBe(401);
    const [u] = await t.db.select().from(users).where(eq(users.id, admin.id));
    expect(u?.twoFactorEnabled).toBe(false);
    // The password opens a session again, which must set up the app before admin work.
    const signedIn = await t.signIn(admin.email);
    expect(signedIn.body.user.id).toBe(admin.id);
    const blocked = await t.call("GET", "/v1/admin/stats", {
      cookie: cookieFrom(signedIn.headers),
    });
    expect(blocked.status).toBe(403);
  });
});
