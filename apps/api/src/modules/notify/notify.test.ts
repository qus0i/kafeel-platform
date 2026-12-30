import { CONSENT_TEXT_VERSION } from "@kafeel/shared";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { pushTokens, users } from "../../db/schema";
import { describeDb, useTestApp } from "../../test/harness";
import { startNotifications } from "./service";

type Push = { to: string; title: string; body: string };

describeDb("notifications", () => {
  const t = useTestApp();
  let sent: Push[] = [];
  let reply: (batch: Push[]) => unknown = (batch) => ({
    data: batch.map(() => ({ status: "ok" })),
  });
  const fetchFn = (async (_url: string | URL | Request, init?: RequestInit) => {
    const batch = JSON.parse(String(init?.body)) as Push[];
    sent.push(...batch);
    return Response.json(reply(batch));
  }) as typeof fetch;
  let stop: () => void;
  beforeAll(() => {
    stop = startNotifications(t.db, { fetchFn });
  });
  afterAll(() => stop());

  const token = (n: string) => `ExponentPushToken[device-${n}-xxxxxxxx]`;

  async function linkedPair() {
    const sponsor = await t.signUp("Sponsor");
    await t.call("PUT", "/v1/notify/tokens", {
      cookie: sponsor.cookie,
      body: { token: token("s"), platform: "ios" },
    });
    const inv = await t.call("POST", "/v1/links/invitations", { cookie: sponsor.cookie });
    const worker = await t.signUp("Worker", { inviteCode: inv.body.invitation.code });
    await t.db.update(users).set({ locale: "en" }).where(eq(users.id, worker.id));
    await t.call("PUT", "/v1/notify/tokens", {
      cookie: worker.cookie,
      body: { token: token("w"), platform: "android" },
    });
    return { sponsor, worker };
  }

  it("sponsor hears when the worker joins, agrees and stops sharing; in their language", async () => {
    sent = [];
    const { worker } = await linkedPair();
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ to: token("s"), title: "انضمت عاملة" });

    const state = await t.call("GET", "/v1/consent/location", { cookie: worker.cookie });
    const body = { linkId: state.body.linkId, textVersion: CONSENT_TEXT_VERSION, locale: "en" };
    await t.call("POST", "/v1/consent/location", {
      cookie: worker.cookie,
      body: { ...body, granted: true },
    });
    await t.call("POST", "/v1/consent/location", {
      cookie: worker.cookie,
      body: { ...body, granted: false },
    });
    await vi.waitFor(() => expect(sent).toHaveLength(3));
    expect(sent[1]?.body).toBe("وافقت Worker على مشاركة موقعها");
    expect(sent[2]?.body).toBe("أوقفت Worker مشاركة موقعها");
  });

  it("worker hears about a salary in English; the other side hears when a link ends", async () => {
    const { sponsor, worker } = await linkedPair();
    await vi.waitFor(() => expect(sent.length).toBeGreaterThan(0));
    sent = [];
    await t.call("POST", `/v1/salary/workers/${worker.id}`, {
      cookie: sponsor.cookie,
      body: { month: "2026-11", paidOn: "2026-12-01", amountMinor: 250_000, currency: "JOD" },
    });
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual(
      expect.objectContaining({
        to: token("w"),
        title: "Salary recorded",
        body: "Sponsor recorded the salary for 2026-11: 250.000 JOD",
      }),
    );

    sent = [];
    const links = await t.call("GET", "/v1/links", { cookie: worker.cookie });
    await t.call("POST", `/v1/links/${links.body.links[0].id}/end`, { cookie: worker.cookie });
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ to: token("s"), body: "أنهى Worker الارتباط بينكم" });
  });

  it("names the worker who deleted her account, although the name is gone by then", async () => {
    const { worker } = await linkedPair();
    await vi.waitFor(() => expect(sent.length).toBeGreaterThan(0));
    sent = [];
    const res = await t.call("DELETE", "/v1/account", {
      cookie: worker.cookie,
      body: { confirm: true },
    });
    expect(res.status).toBe(204);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ to: token("s"), body: "أنهى Worker الارتباط بينكم" });
  });

  it("tokens: owner-only removal, move on re-login, dropped when Expo says unregistered", async () => {
    const { sponsor, worker } = await linkedPair();
    // Someone else cannot remove the sponsor's token.
    await t.call("DELETE", "/v1/notify/tokens", {
      cookie: worker.cookie,
      body: { token: token("s") },
    });
    expect(await t.db.select().from(pushTokens)).toHaveLength(2);
    // Bad tokens are refused.
    const bad = await t.call("PUT", "/v1/notify/tokens", {
      cookie: sponsor.cookie,
      body: { token: "not-a-token", platform: "ios" },
    });
    expect(bad.status).toBe(400);

    reply = (batch) => ({
      data: batch.map(() => ({ status: "error", details: { error: "DeviceNotRegistered" } })),
    });
    await t.call("POST", `/v1/salary/workers/${worker.id}`, {
      cookie: sponsor.cookie,
      body: { month: "2026-11", paidOn: "2026-12-01", amountMinor: 1000, currency: "JOD" },
    });
    await vi.waitFor(async () =>
      expect((await t.db.select().from(pushTokens)).map((r) => r.token)).toEqual([token("s")]),
    );
    reply = (batch) => ({ data: batch.map(() => ({ status: "ok" })) });

    await t.call("DELETE", "/v1/notify/tokens", {
      cookie: sponsor.cookie,
      body: { token: token("s") },
    });
    expect(await t.db.select().from(pushTokens)).toHaveLength(0);
  });

  it("logs why Expo refused a push, without the token, and keeps the device", async () => {
    sent = [];
    const { sponsor, worker } = await linkedPair();
    // The "worker joined" push must be out before Expo starts refusing.
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    reply = (batch) => ({
      data: batch.map((push) => ({
        status: "error",
        message: `refused ${push.to}`,
        details: { error: "InvalidCredentials" },
      })),
    });
    await t.call("POST", `/v1/salary/workers/${worker.id}`, {
      cookie: sponsor.cookie,
      body: { month: "2026-11", paidOn: "2026-12-01", amountMinor: 1000, currency: "JOD" },
    });
    await vi.waitFor(() =>
      expect(log.mock.calls).toEqual([["[notify] Expo refused 1 pushes: InvalidCredentials"]]),
    );
    log.mockRestore();
    reply = (batch) => ({ data: batch.map(() => ({ status: "ok" })) });
    expect(await t.db.select().from(pushTokens)).toHaveLength(2);
  });

  it("signing out removes the device's token on the server, even if the phone never sent DELETE", async () => {
    const { sponsor } = await linkedPair();
    expect(await t.db.select().from(pushTokens)).toHaveLength(2);
    const out = await t.call("POST", "/api/auth/sign-out", { cookie: sponsor.cookie, body: {} });
    expect(out.status).toBe(200);
    const left = await t.db.select().from(pushTokens);
    expect(left.map((r) => r.token)).toEqual([token("w")]);
  });
});
