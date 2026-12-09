import { adminSponsorDetailSchema, adminSponsorListSchema, adminStatsSchema } from "@kafeel/shared";
import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { payments, plans, subscriptions } from "../../db/schema";
import { describeDb, useTestApp } from "../../test/harness";

const DAY = 24 * 60 * 60 * 1000;

describeDb("admin", () => {
  const t = useTestApp();

  async function seed() {
    const admin = await t.makeAdmin();
    const active = await t.signUp("Active Sponsor", {}, { paid: false });
    const expired = await t.signUp("Expired Sponsor", {}, { paid: false });
    const none = await t.signUp("New Sponsor", {}, { paid: false });
    await t.db.insert(subscriptions).values([
      {
        sponsorId: active.id,
        startsAt: new Date(Date.now() - DAY),
        endsAt: new Date(Date.now() + 29 * DAY),
      },
      {
        sponsorId: expired.id,
        startsAt: new Date(Date.now() - 40 * DAY),
        endsAt: new Date(Date.now() - 10 * DAY),
      },
    ]);
    await t.db.insert(payments).values({
      sponsorId: active.id,
      amountMinor: 5000,
      currency: "JOD",
      status: "succeeded",
      gateway: "test",
      paidAt: new Date(),
    });
    const invite = await t.call("POST", "/v1/links/invitations", { cookie: active.cookie });
    const worker = await t.signUp("Worker", { inviteCode: invite.body.invitation.code });
    await t.signUp("Unlinked Sponsor Two", {}, { paid: false });
    return { admin, active, expired, none, worker };
  }

  it("acceptance test 9: dashboard counts match the database", async () => {
    const { admin } = await seed();
    const res = await t.call("GET", "/v1/admin/stats", { cookie: admin.cookie });
    expect(res.status).toBe(200);
    expect(adminStatsSchema.parse(res.body)).toEqual({
      sponsors: { total: 4, active: 1, expired: 1, none: 2, suspended: 0 },
      workers: { total: 1, linked: 1 },
    });
  });

  it("lists sponsors with status filter and search", async () => {
    const { admin, active } = await seed();
    const all = adminSponsorListSchema.parse(
      (await t.call("GET", "/v1/admin/sponsors", { cookie: admin.cookie })).body,
    );
    expect(all.total).toBe(4);
    expect(all.items.map((s) => s.name)).not.toContain("Admin");

    const activeOnly = (
      await t.call("GET", "/v1/admin/sponsors?status=active", { cookie: admin.cookie })
    ).body;
    expect(activeOnly.total).toBe(1);
    expect(activeOnly.items[0]).toMatchObject({
      id: active.id,
      workerCount: 1,
      subscription: { status: "active" },
    });

    const search = (await t.call("GET", "/v1/admin/sponsors?q=expired", { cookie: admin.cookie }))
      .body;
    expect(search.items.map((s: { name: string }) => s.name)).toEqual(["Expired Sponsor"]);
  });

  it("shows a sponsor's payments and workers", async () => {
    const { admin, active } = await seed();
    const res = await t.call("GET", `/v1/admin/sponsors/${active.id}`, { cookie: admin.cookie });
    const detail = adminSponsorDetailSchema.parse(res.body.sponsor);
    expect(detail.payments).toHaveLength(1);
    expect(detail.payments[0]?.amountMinor).toBe(5000);
    expect(detail.workers.map((w) => w.name)).toEqual(["Worker"]);
  });

  it("suspending signs the user out and blocks sign-in; activating restores it", async () => {
    const { admin, active } = await seed();
    expect(
      (await t.call("POST", `/v1/admin/users/${active.id}/suspend`, { cookie: admin.cookie }))
        .status,
    ).toBe(204);

    expect((await t.call("GET", "/v1/links", { cookie: active.cookie })).status).toBe(401);
    const blocked = await t.signIn(active.email);
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe("ACCOUNT_SUSPENDED");

    const stats = (await t.call("GET", "/v1/admin/stats", { cookie: admin.cookie })).body;
    expect(stats.sponsors.suspended).toBe(1);

    expect(
      (await t.call("POST", `/v1/admin/users/${active.id}/activate`, { cookie: admin.cookie }))
        .status,
    ).toBe(204);
    expect((await t.signIn(active.email)).status).toBe(200);
  });

  it("admins cannot be suspended", async () => {
    const { admin } = await seed();
    const res = await t.call("POST", `/v1/admin/users/${admin.id}/suspend`, {
      cookie: admin.cookie,
    });
    expect(res.status).toBe(403);
  });

  it("sets the subscription price and duration", async () => {
    const { admin } = await seed();
    expect((await t.call("GET", "/v1/admin/plan", { cookie: admin.cookie })).body).toEqual({
      plan: null,
    });

    const plan = { priceMinor: 5000, currency: "jod", durationDays: 30 };
    const put = await t.call("PUT", "/v1/admin/plan", { cookie: admin.cookie, body: plan });
    expect(put.status).toBe(200);
    await t.call("PUT", "/v1/admin/plan", {
      cookie: admin.cookie,
      body: { ...plan, priceMinor: 6000 },
    });

    const got = await t.call("GET", "/v1/admin/plan", { cookie: admin.cookie });
    expect(got.body.plan).toEqual({ priceMinor: 6000, currency: "JOD", durationDays: 30 });

    const bad = await t.call("PUT", "/v1/admin/plan", {
      cookie: admin.cookie,
      body: { ...plan, durationDays: 0 },
    });
    expect(bad.status).toBe(400);
  });

  it("concurrent plan edits leave exactly one active plan", async () => {
    const { admin } = await seed();
    const results = await Promise.all(
      [1000, 2000, 3000, 4000].map((priceMinor) =>
        t.call("PUT", "/v1/admin/plan", {
          cookie: admin.cookie,
          body: { priceMinor, currency: "JOD", durationDays: 30 },
        }),
      ),
    );
    expect(results.every((r) => r.status === 200)).toBe(true);
    const active = await t.db.select().from(plans).where(eq(plans.active, true));
    expect(active).toHaveLength(1);
  });

  it("only admins reach admin endpoints", async () => {
    const { active, worker } = await seed();
    expect((await t.call("GET", "/v1/admin/stats", { cookie: active.cookie })).status).toBe(403);
    expect((await t.call("GET", "/v1/admin/stats", { cookie: worker.cookie })).status).toBe(403);
    expect((await t.call("GET", "/v1/admin/stats")).status).toBe(401);
  });
});
