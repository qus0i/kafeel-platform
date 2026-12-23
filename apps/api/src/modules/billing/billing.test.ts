import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { createApp } from "../../app";
import { payments, subscriptions } from "../../db/schema";
import { on } from "../../lib/events";
import { describeDb, useTestApp } from "../../test/harness";

const DAY = 24 * 60 * 60 * 1000;

describeDb("billing", () => {
  const t = useTestApp();

  async function setup(durationDays = 30) {
    const admin = await t.makeAdmin();
    await t.call("PUT", "/v1/admin/plan", {
      cookie: admin.cookie,
      body: { priceMinor: 5000, currency: "JOD", durationDays },
    });
    return t.signUp("Payer", {}, { paid: false });
  }

  /** Follows the checkout link like a browser and presses a button on the sandbox page. */
  async function finish(url: string, outcome: "pay" | "fail") {
    const u = new URL(url);
    const page = await t.app.request(u.pathname + u.search);
    expect(page.status).toBe(200);
    const paymentId = u.pathname.split("/").at(-1) as string;
    const form = new URLSearchParams({ paymentId, sig: u.searchParams.get("sig") ?? "", outcome });
    return t.app.request(u.pathname, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    });
  }

  it("activates on a successful payment and extends from the current end", async () => {
    const sponsor = await setup();
    const before = await t.call("GET", "/v1/billing/me", { cookie: sponsor.cookie });
    expect(before.body).toMatchObject({ status: "none", endsAt: null, canPay: true });
    expect(before.body.plan).toMatchObject({ priceMinor: 5000, durationDays: 30 });

    const activated: unknown[] = [];
    const off = on("subscriptionActivated", async (e) => {
      activated.push(e);
    });
    const first = await t.call("POST", "/v1/billing/checkout", { cookie: sponsor.cookie });
    expect(first.status).toBe(201);
    expect((await finish(first.body.url, "pay")).status).toBe(200);
    const after = await t.call("GET", "/v1/billing/me", { cookie: sponsor.cookie });
    expect(after.body.status).toBe("active");
    const end1 = new Date(after.body.endsAt).getTime();
    expect(Math.abs(end1 - (Date.now() + 30 * DAY))).toBeLessThan(60_000);

    // Paying again early adds 30 days after the current end, not from today.
    const second = await t.call("POST", "/v1/billing/checkout", { cookie: sponsor.cookie });
    await finish(second.body.url, "pay");
    const later = await t.call("GET", "/v1/billing/me", { cookie: sponsor.cookie });
    expect(new Date(later.body.endsAt).getTime() - end1).toBe(30 * DAY);
    off();
    expect(activated).toHaveLength(2);

    const rows = await t.db.select().from(payments).where(eq(payments.sponsorId, sponsor.id));
    expect(rows.map((r) => r.status).sort()).toEqual(["succeeded", "succeeded"]);
  });

  it("a failed or replayed or forged webhook changes nothing", async () => {
    const sponsor = await setup();
    const co = await t.call("POST", "/v1/billing/checkout", { cookie: sponsor.cookie });
    await finish(co.body.url, "fail");
    expect((await t.call("GET", "/v1/billing/me", { cookie: sponsor.cookie })).body.status).toBe(
      "none",
    );
    // The same payment cannot succeed after it failed (gateways retry webhooks).
    await finish(co.body.url, "pay");
    expect(await t.db.select().from(subscriptions)).toHaveLength(0);

    const other = await t.call("POST", "/v1/billing/checkout", { cookie: sponsor.cookie });
    const forged = await t.app.request("/v1/billing/webhook/sandbox", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        paymentId: other.body.paymentId,
        sig: "forged",
        outcome: "pay",
      }).toString(),
    });
    expect(forged.status).toBe(401);
    expect(await t.db.select().from(subscriptions)).toHaveLength(0);
  });

  it("access ends by itself when the paid time runs out", async () => {
    const sponsor = await setup();
    await t.db.insert(subscriptions).values({
      sponsorId: sponsor.id,
      startsAt: new Date(Date.now() - 31 * DAY),
      endsAt: new Date(Date.now() - DAY),
    });
    const me = await t.call("GET", "/v1/billing/me", { cookie: sponsor.cookie });
    expect(me.body.status).toBe("expired");
  });

  it("only sponsors reach billing; no plan means no checkout", async () => {
    const sponsor = await t.signUp("No Plan", {}, { paid: false });
    const res = await t.call("POST", "/v1/billing/checkout", { cookie: sponsor.cookie });
    expect(res.status).toBe(409);
    expect((await t.call("GET", "/v1/billing/me", { cookie: sponsor.cookie })).body.canPay).toBe(
      false,
    );
    const admin = await t.makeAdmin();
    expect((await t.call("GET", "/v1/billing/me", { cookie: admin.cookie })).status).toBe(403);
  });

  it("without paid time a sponsor can only pay and see or end links", async () => {
    const sponsor = await t.signUp("Locked", {}, { paid: false });
    await t.subscribe(sponsor.id);
    const inv = await t.call("POST", "/v1/links/invitations", { cookie: sponsor.cookie });
    const worker = await t.signUp("Locked Worker", { inviteCode: inv.body.invitation.code });
    await t.db.delete(subscriptions).where(eq(subscriptions.sponsorId, sponsor.id));
    await t.subscribe(sponsor.id, -1); // expired yesterday

    const as = { cookie: sponsor.cookie };
    const w = worker.id;
    const locked = [
      await t.call("POST", "/v1/links/invitations", as),
      await t.call("GET", `/v1/links/workers/${w}`, as),
      await t.call("GET", `/v1/location/workers/${w}/latest`, as),
      await t.call("GET", `/v1/salary/workers/${w}`, as),
      await t.call("POST", "/v1/salary/receipts", { ...as, body: { contentType: "image/jpeg" } }),
      await t.call("GET", `/v1/chat/workers/${w}/messages`, as),
      await t.call("POST", `/v1/chat/workers/${w}/messages`, { ...as, body: { body: "hi" } }),
      await t.call("POST", `/v1/screen/workers/${w}/sessions`, as),
    ];
    for (const res of locked) {
      expect(res.status).toBe(402);
      expect(res.body).toEqual({ error: "subscription_required" });
    }

    expect((await t.call("GET", "/v1/billing/me", as)).body.status).toBe("expired");
    expect((await t.call("GET", "/v1/links/invitations", as)).status).toBe(200);
    const links = await t.call("GET", "/v1/links", as);
    expect(links.status).toBe(200);

    // The worker side is never locked by the sponsor's billing.
    const sent = await t.call("POST", "/v1/chat/mine/messages", {
      cookie: worker.cookie,
      body: { body: "hello" },
    });
    expect(sent.status).toBe(201);

    // Paying unlocks at once.
    await t.subscribe(sponsor.id);
    expect((await t.call("GET", `/v1/chat/workers/${w}/messages`, as)).status).toBe(200);

    expect((await t.call("POST", `/v1/links/${links.body.links[0].id}/end`, as)).status).toBe(204);
  });

  it("subscribes a sponsor without paying on a free-access server only", async () => {
    const sponsor = await setup();
    const as = { cookie: sponsor.cookie };
    expect((await t.call("GET", "/v1/billing/me", as)).body.status).toBe("none");
    expect((await t.call("POST", "/v1/links/invitations", as)).status).toBe(402);

    const free = createApp(
      { CORS_ORIGINS: [], APP_VERSION: "test", NODE_ENV: "test" },
      { db: t.db, auth: t.auth, billing: { gateway: null, secret: "", freeAccess: true } },
    );
    const me = () => free.request("/v1/billing/me", { headers: { cookie: sponsor.cookie } });
    const [first] = await Promise.all([me(), me()]);
    expect(await first.json()).toMatchObject({ status: "active", canPay: false, store: null });

    const rows = await t.db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.sponsorId, sponsor.id));
    expect(rows).toHaveLength(1);
    expect((await t.call("POST", "/v1/links/invitations", as)).status).toBe(201);
  });
});
