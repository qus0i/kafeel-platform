import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { chatMessages, salaryRecords, sponsorWorkerLinks, users } from "../../db/schema";
import { describeDb, useTestApp } from "../../test/harness";

describeDb("account deletion", () => {
  const t = useTestApp();

  async function linkedPair() {
    const sponsor = await t.signUp("Sponsor Del");
    const inv = await t.call("POST", "/v1/links/invitations", { cookie: sponsor.cookie });
    const worker = await t.signUp("Worker Del", { inviteCode: inv.body.invitation.code });
    const [link] = await t.db
      .select()
      .from(sponsorWorkerLinks)
      .where(eq(sponsorWorkerLinks.workerId, worker.id));
    if (!link) throw new Error("no link");
    return { sponsor, worker, link };
  }

  it("needs an explicit confirmation", async () => {
    const s = await t.signUp("Someone");
    const res = await t.call("DELETE", "/v1/account", { cookie: s.cookie, body: {} });
    expect(res.status).toBe(400);
    expect((await t.call("GET", "/v1/links", { cookie: s.cookie })).status).toBe(200);
  });

  it("worker deletes their account: link ends, chat goes, salary records stay, sign-in stops", async () => {
    const { sponsor, worker, link } = await linkedPair();
    await t.db.insert(chatMessages).values({
      linkId: link.id,
      senderId: worker.id,
      body: "hello",
      sourceLang: "en",
    });
    await t.db.insert(salaryRecords).values({
      linkId: link.id,
      month: "2026-11",
      paidOn: "2026-12-01",
      amountMinor: 20000,
      currency: "JOD",
    });

    const res = await t.call("DELETE", "/v1/account", {
      cookie: worker.cookie,
      body: { confirm: true },
    });
    expect(res.status).toBe(204);

    const [row] = await t.db.select().from(users).where(eq(users.id, worker.id));
    expect(row?.deletedAt).not.toBeNull();
    expect(row?.name).toBe("");
    expect(row?.email).not.toContain("example.test");

    const [ended] = await t.db
      .select()
      .from(sponsorWorkerLinks)
      .where(eq(sponsorWorkerLinks.id, link.id));
    expect(ended?.status).toBe("ended");
    expect(
      await t.db.select().from(chatMessages).where(eq(chatMessages.linkId, link.id)),
    ).toHaveLength(0);
    expect(
      await t.db.select().from(salaryRecords).where(eq(salaryRecords.linkId, link.id)),
    ).toHaveLength(1);

    // The old session is gone and the password no longer works.
    expect((await t.call("GET", "/v1/links", { cookie: worker.cookie })).status).toBe(401);
    expect((await t.signIn(worker.email)).status).toBe(401);

    // The sponsor no longer sees the worker.
    const links = await t.call("GET", "/v1/links", { cookie: sponsor.cookie });
    expect(links.body.links).toHaveLength(0);
  });

  it("sponsor deletes their account: hidden from admin, email can sign up again", async () => {
    const { sponsor, worker } = await linkedPair();
    const admin = await t.makeAdmin();

    const res = await t.call("DELETE", "/v1/account", {
      cookie: sponsor.cookie,
      body: { confirm: true },
    });
    expect(res.status).toBe(204);

    const list = await t.call("GET", "/v1/admin/sponsors", { cookie: admin.cookie });
    expect(list.body.items.map((s: { id: string }) => s.id)).not.toContain(sponsor.id);
    expect(
      (await t.call("GET", `/v1/admin/sponsors/${sponsor.id}`, { cookie: admin.cookie })).status,
    ).toBe(404);

    const workerLinks = await t.call("GET", "/v1/links", { cookie: worker.cookie });
    expect(workerLinks.body.links).toHaveLength(0);

    const again = await t.signUp("Sponsor Del");
    expect(again.id).not.toBe(sponsor.id);
  });

  it("admins cannot delete themselves through the app endpoint", async () => {
    const admin = await t.makeAdmin();
    const res = await t.call("DELETE", "/v1/account", {
      cookie: admin.cookie,
      body: { confirm: true },
    });
    expect(res.status).toBe(403);
  });
});
