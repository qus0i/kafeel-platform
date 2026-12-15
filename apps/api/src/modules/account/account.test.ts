import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import {
  chatMessages,
  invitations,
  salaryRecords,
  sponsorWorkerLinks,
  users,
  verifications,
} from "../../db/schema";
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

  it("deletes only this user's codes, not those of an address ending the same way", async () => {
    const ann = await t.signUp("Ann");
    const joann = await t.signUp("JoAnn");
    const expiresAt = new Date(Date.now() + 600_000);
    await t.db.insert(verifications).values([
      { identifier: `forget-password-otp-${ann.email}`, value: "x", expiresAt },
      { identifier: `forget-password-otp-${joann.email}`, value: "y", expiresAt },
    ]);
    await t.call("DELETE", "/v1/account", { cookie: ann.cookie, body: { confirm: true } });
    const left = await t.db.select({ id: verifications.identifier }).from(verifications);
    expect(left.map((r) => r.id)).toContain(`forget-password-otp-${joann.email}`);
    expect(left.map((r) => r.id)).not.toContain(`forget-password-otp-${ann.email}`);
  });

  it("a deleted sponsor's invitation can no longer be used or created", async () => {
    const sponsor = await t.signUp("Sponsor Inv");
    const inv = await t.call("POST", "/v1/links/invitations", { cookie: sponsor.cookie });
    const code = inv.body.invitation.code as string;
    await t.call("DELETE", "/v1/account", { cookie: sponsor.cookie, body: { confirm: true } });
    // Even if a pending row survived, it is not usable.
    await t.db.update(invitations).set({ status: "pending" });
    expect((await t.call("GET", `/v1/links/invitations/${code}/preview`)).status).toBe(404);
    const worker = await t.signUp("Late Worker", {}, { paid: false });
    await t.db.update(users).set({ role: "worker" }).where(eq(users.id, worker.id));
    const accept = await t.call("POST", "/v1/links/accept", {
      cookie: worker.cookie,
      body: { code },
    });
    expect(accept.status).toBe(410);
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
