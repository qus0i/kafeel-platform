import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { getRequestListener } from "@hono/node-server";
import { eq } from "drizzle-orm";
import { io as connect, type Socket } from "socket.io-client";
import { afterAll, beforeAll, expect, it } from "vitest";
import { sessions, subscriptions } from "../db/schema";
import { describeDb, useTestApp } from "../test/harness";
import { attachRealtime } from "./socket";

describeDb("realtime", () => {
  const t = useTestApp();
  const server = createServer(getRequestListener(t.app.fetch));
  let url = "";
  let io: ReturnType<typeof attachRealtime>;
  const sockets: Socket[] = [];

  beforeAll(async () => {
    io = attachRealtime(server, ["http://localhost:8081"], t.auth, t.db);
    await new Promise<void>((r) => server.listen(0, r));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    for (const s of sockets) s.close();
    await new Promise<void>((r) => io.close(() => r()));
  });

  function open(cookie?: string) {
    const s = connect(url, {
      path: "/realtime",
      transports: ["websocket"],
      auth: cookie ? { cookie } : {},
      reconnection: false,
    });
    sockets.push(s);
    return s;
  }

  it("refuses connections without a session", async () => {
    const s = open();
    const err = await new Promise<Error>((r) => s.on("connect_error", r));
    expect(err.message).toBe("unauthorized");
  });

  it("delivers a new message to the recipient, in their language", async () => {
    const sponsor = await t.signUp("Rt Sponsor", { locale: "ar" });
    const inv = await t.call("POST", "/v1/links/invitations", { cookie: sponsor.cookie });
    const worker = await t.signUp("Rt Worker", {
      inviteCode: inv.body.invitation.code,
      locale: "en",
    });
    const s = open(worker.cookie);
    await new Promise<void>((r) => s.on("connect", () => r()));
    const got = new Promise<{ body: string; translated: string | null }>((r) =>
      s.on("chat:message", r),
    );
    await t.call("POST", `/v1/chat/workers/${worker.id}/messages`, {
      cookie: sponsor.cookie,
      body: { body: "أهلا" },
    });
    expect(await got).toMatchObject({ body: "أهلا", translated: "[en] أهلا" });
  });

  it("drops a socket whose session was revoked instead of sending to it", async () => {
    const sponsor = await t.signUp("Rv Sponsor");
    const inv = await t.call("POST", "/v1/links/invitations", { cookie: sponsor.cookie });
    const worker = await t.signUp("Rv Worker", { inviteCode: inv.body.invitation.code });
    const s = open(worker.cookie);
    await new Promise<void>((r) => s.on("connect", () => r()));
    let received = false;
    s.on("chat:message", () => {
      received = true;
    });
    const dropped = new Promise<void>((r) => s.on("disconnect", () => r()));
    // Suspension deletes the user's sessions; signing out does the same for one.
    await t.db.delete(sessions).where(eq(sessions.userId, worker.id));
    await t.call("POST", `/v1/chat/workers/${worker.id}/messages`, {
      cookie: sponsor.cookie,
      body: { body: "private" },
    });
    await dropped;
    expect(received).toBe(false);
  });

  it("tells both sides when their link ends", async () => {
    const sponsor = await t.signUp("Le Sponsor");
    const inv = await t.call("POST", "/v1/links/invitations", { cookie: sponsor.cookie });
    const worker = await t.signUp("Le Worker", { inviteCode: inv.body.invitation.code });
    const s = open(sponsor.cookie);
    await new Promise<void>((r) => s.on("connect", () => r()));
    const got = new Promise<{ linkId: string }>((r) => s.on("link:ended", r));
    const links = await t.call("GET", "/v1/links", { cookie: worker.cookie });
    await t.call("POST", `/v1/links/${links.body.links[0].id}/end`, { cookie: worker.cookie });
    expect((await got).linkId).toBe(links.body.links[0].id);
  });

  it("tells both open chats when a moderator removes a message", async () => {
    const sponsor = await t.signUp("Mr Sponsor");
    const inv = await t.call("POST", "/v1/links/invitations", { cookie: sponsor.cookie });
    const worker = await t.signUp("Mr Worker", { inviteCode: inv.body.invitation.code });
    const sent = await t.call("POST", "/v1/chat/mine/messages", {
      cookie: worker.cookie,
      body: { body: "abuse" },
    });
    await t.call("POST", `/v1/chat/workers/${worker.id}/messages/${sent.body.message.id}/report`, {
      cookie: sponsor.cookie,
      body: {},
    });
    const admin = await t.makeAdmin();
    const list = await t.call("GET", "/v1/admin/reports", { cookie: admin.cookie });
    const report = list.body.reports.find(
      (r: { reporter: { id: string } }) => r.reporter.id === sponsor.id,
    );
    const both = [open(sponsor.cookie), open(worker.cookie)];
    const heard = both.map(
      (s) => new Promise<{ linkId: string; messageId: string }>((r) => s.on("chat:removed", r)),
    );
    await Promise.all(both.map((s) => new Promise<void>((r) => s.on("connect", () => r()))));
    const removed = await t.call("POST", `/v1/admin/reports/${report.id}/remove-message`, {
      cookie: admin.cookie,
    });
    expect(removed.status).toBe(204);
    for (const got of await Promise.all(heard)) {
      expect(got).toEqual({ linkId: sent.body.message.linkId, messageId: sent.body.message.id });
    }
  });

  it("keeps chat messages from a sponsor without a subscription", async () => {
    const sponsor = await t.signUp("Np Sponsor");
    const inv = await t.call("POST", "/v1/links/invitations", { cookie: sponsor.cookie });
    const worker = await t.signUp("Np Worker", { inviteCode: inv.body.invitation.code });
    await t.db.delete(subscriptions).where(eq(subscriptions.sponsorId, sponsor.id));
    const s = open(sponsor.cookie);
    await new Promise<void>((r) => s.on("connect", () => r()));
    let received = false;
    s.on("chat:message", () => {
      received = true;
    });
    // The worker's own socket still gets their copy, so delivery has happened.
    const w = open(worker.cookie);
    await new Promise<void>((r) => w.on("connect", () => r()));
    const own = new Promise<void>((r) => w.on("chat:message", () => r()));
    await t.call("POST", "/v1/chat/mine/messages", {
      cookie: worker.cookie,
      body: { body: "hello" },
    });
    await own;
    await new Promise((r) => setTimeout(r, 100));
    expect(received).toBe(false);
  });
});
