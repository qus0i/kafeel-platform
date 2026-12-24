import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { createApp } from "../../app";
import { sessions, users } from "../../db/schema";
import { cookieFrom, describeDb, TEST_RELEASE_TOKEN, useTestApp } from "../../test/harness";

const auth = { authorization: `Bearer ${TEST_RELEASE_TOKEN}` };
const apk = (v: number) => `https://files.example.com/apk/worker/${v}.apk`;
const token = (n: string) => `ExponentPushToken[device-${n}-xxxxxxxx]`;

describeDb("releases", () => {
  const t = useTestApp();

  const publish = (nativeVersion: number, extra: object = {}) =>
    t.call("POST", "/v1/releases", {
      headers: auth,
      body: {
        app: "worker",
        platform: "android",
        nativeVersion,
        url: apk(nativeVersion),
        ...extra,
      },
    });
  const latest = async (app = "worker", platform = "android") =>
    (await t.call("GET", `/v1/releases/latest?app=${app}&platform=${platform}`)).body.release;

  it("phones see the newest build, per app and platform, without signing in", async () => {
    expect(await latest()).toBeNull();
    expect((await publish(2)).status).toBe(201);
    await publish(1);
    expect(await latest()).toEqual({
      app: "worker",
      platform: "android",
      nativeVersion: 2,
      url: apk(2),
    });
    expect(await latest("sponsor")).toBeNull();
    expect(await latest("worker", "ios")).toBeNull();
    // Publishing the same version again only replaces the link.
    await publish(2, { url: apk(9) });
    expect((await latest()).url).toBe(apk(9));
  });

  it("a withdrawn build stops being asked for; the one before counts again", async () => {
    await publish(1);
    await publish(2);
    const del = () => t.call("DELETE", "/v1/releases/worker/android/2", { headers: auth });
    expect((await del()).status).toBe(204);
    expect((await latest()).nativeVersion).toBe(1);
    expect((await del()).status).toBe(404);
  });

  it("/download/:app always leads to the newest Android build", async () => {
    expect((await t.call("GET", "/download/worker")).status).toBe(404);
    await publish(1);
    await publish(2);
    const res = await t.call("GET", "/download/worker");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(apk(2));
    expect((await t.call("GET", "/download/admin")).status).toBe(400);
  });

  it("only the holder of the release token can publish, withdraw or announce", async () => {
    await publish(1);
    const admin = await t.makeAdmin();
    const others: Record<string, string>[] = [
      {},
      { authorization: "Bearer wrong" },
      { cookie: admin.cookie },
    ];
    for (const headers of others) {
      const body = { app: "worker", platform: "android", nativeVersion: 5, url: apk(5) };
      expect((await t.call("POST", "/v1/releases", { headers, body })).status).toBe(401);
      const announce = await t.call("POST", "/v1/releases/announce", {
        headers,
        body: { app: "worker" },
      });
      expect(announce.status).toBe(401);
      expect((await t.call("DELETE", "/v1/releases/worker/android/1", { headers })).status).toBe(
        401,
      );
    }
    expect((await latest()).nativeVersion).toBe(1);
    expect(t.announced).toHaveLength(0);
  });

  it("refuses links that are not https", async () => {
    expect((await publish(3, { url: "http://files.example.com/3.apk" })).status).toBe(400);
  });

  it("without a token on the server nobody can publish, but phones still get an answer", async () => {
    const app = createApp(
      { CORS_ORIGINS: [], APP_VERSION: "test", NODE_ENV: "test" },
      { db: t.db, auth: t.auth },
    );
    const res = await app.request("/v1/releases/announce", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " },
      body: JSON.stringify({ app: "worker" }),
    });
    expect(res.status).toBe(503);
    const ok = await app.request("/v1/releases/latest?app=worker&platform=android");
    expect(await ok.json()).toEqual({ release: null });
  });

  it("announcing reaches every signed-in device of that app, each in its language", async () => {
    const sponsor = await t.signUp("Sponsor");
    const register = (cookie: string, name: string, platform: string) =>
      t.call("PUT", "/v1/notify/tokens", { cookie, body: { token: token(name), platform } });
    await register(sponsor.cookie, "s-iphone", "ios");
    const second = await t.signIn(sponsor.email);
    await register(cookieFrom(second.headers), "s-android", "android");
    const inv = await t.call("POST", "/v1/links/invitations", { cookie: sponsor.cookie });
    const worker = await t.signUp("Worker", { inviteCode: inv.body.invitation.code });
    await t.db.update(users).set({ locale: "en" }).where(eq(users.id, worker.id));
    await register(worker.cookie, "w", "android");

    const announce = (body: object) =>
      t.call("POST", "/v1/releases/announce", { headers: auth, body });
    const sentTo = () => t.announced.splice(0).map((p) => p.to);

    expect((await announce({ app: "sponsor" })).body).toEqual({ devices: 2 });
    expect(sentTo().sort()).toEqual([token("s-android"), token("s-iphone")]);
    await announce({ app: "sponsor", platform: "android" });
    expect(sentTo()).toEqual([token("s-android")]);

    await announce({ app: "worker" });
    expect(t.announced).toEqual([
      expect.objectContaining({
        to: token("w"),
        title: "New update",
        data: { type: "update" },
      }),
    ]);
    // A device whose session is over is left alone.
    t.announced.length = 0;
    await t.db
      .update(sessions)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(sessions.userId, worker.id));
    expect((await announce({ app: "worker" })).body).toEqual({ devices: 0 });
  });
});
