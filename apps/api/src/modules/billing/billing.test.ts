import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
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
    return t.signUp("Payer");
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
    const sponsor = await t.signUp("No Plan");
    const res = await t.call("POST", "/v1/billing/checkout", { cookie: sponsor.cookie });
    expect(res.status).toBe(409);
    expect((await t.call("GET", "/v1/billing/me", { cookie: sponsor.cookie })).body.canPay).toBe(
      false,
    );
    const admin = await t.makeAdmin();
    expect((await t.call("GET", "/v1/billing/me", { cookie: admin.cookie })).status).toBe(403);
  });
});
