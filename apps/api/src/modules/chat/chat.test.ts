import { CHAT_PAGE_SIZE } from "@kafeel/shared";
import { eq, sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { chatMessages, users } from "../../db/schema";
import { on } from "../../lib/events";
import { describeDb, useTestApp } from "../../test/harness";

describeDb("chat", () => {
  const t = useTestApp();

  async function pair(name = "Sponsor") {
    const sponsor = await t.signUp(name, { locale: "ar" });
    const inv = await t.call("POST", "/v1/links/invitations", { cookie: sponsor.cookie });
    const worker = await t.signUp(`${name} Worker`, {
      inviteCode: inv.body.invitation.code,
      locale: "am",
    });
    return { sponsor, worker };
  }

  it("each side reads the other's messages in their own language, with the original", async () => {
    const { sponsor, worker } = await pair();
    const sent = await t.call("POST", `/v1/chat/workers/${worker.id}/messages`, {
      cookie: sponsor.cookie,
      body: { body: "  صباح الخير  " },
    });
    expect(sent.status).toBe(201);
    expect(sent.body.message).toMatchObject({
      body: "صباح الخير",
      sourceLang: "ar",
      translated: null,
    });

    await t.call("POST", "/v1/chat/mine/messages", {
      cookie: worker.cookie,
      body: { body: "እንደምን አደሩ" },
    });

    const forWorker = await t.call("GET", "/v1/chat/mine/messages", { cookie: worker.cookie });
    expect(forWorker.body.messages.map((m: { translated: string | null }) => m.translated)).toEqual(
      [null, "[am] صباح الخير"],
    );
    const forSponsor = await t.call("GET", `/v1/chat/workers/${worker.id}/messages`, {
      cookie: sponsor.cookie,
    });
    expect(forSponsor.body.messages[0]).toMatchObject({
      body: "እንደምን አደሩ",
      translated: "[ar] እንደምን አደሩ",
    });

    // Stored translations are reused, not requested again.
    const calls = t.translation.calls;
    await t.call("GET", "/v1/chat/mine/messages", { cookie: worker.cookie });
    await t.call("GET", `/v1/chat/workers/${worker.id}/messages`, { cookie: sponsor.cookie });
    expect(t.translation.calls).toBe(calls);
  });

  it("a failed translation shows the original and is retried on the next read", async () => {
    const { sponsor, worker } = await pair();
    t.translation.fail = true;
    const sent = await t.call("POST", `/v1/chat/workers/${worker.id}/messages`, {
      cookie: sponsor.cookie,
      body: { body: "مرحبا" },
    });
    expect(sent.status).toBe(201);
    const first = await t.call("GET", "/v1/chat/mine/messages", { cookie: worker.cookie });
    expect(first.body.messages[0]).toMatchObject({ body: "مرحبا", translated: null });
    t.translation.fail = false;
    const again = await t.call("GET", "/v1/chat/mine/messages", { cookie: worker.cookie });
    expect(again.body.messages[0].translated).toBe("[am] مرحبا");
  });

  it("nobody else can read or write; admins have no chat access", async () => {
    const { worker } = await pair();
    const other = await t.signUp("Other Sponsor");
    const read = await t.call("GET", `/v1/chat/workers/${worker.id}/messages`, {
      cookie: other.cookie,
    });
    expect(read.status).toBe(404);
    const write = await t.call("POST", `/v1/chat/workers/${worker.id}/messages`, {
      cookie: other.cookie,
      body: { body: "hi" },
    });
    expect(write.status).toBe(404);
    const admin = await t.makeAdmin();
    const adminRead = await t.call("GET", `/v1/chat/workers/${worker.id}/messages`, {
      cookie: admin.cookie,
    });
    expect(adminRead.status).toBe(403);
    const empty = await t.call("POST", "/v1/chat/mine/messages", {
      cookie: worker.cookie,
      body: { body: "   " },
    });
    expect(empty.status).toBe(400);
  });

  it("ending the link deletes the conversation", async () => {
    const { sponsor, worker } = await pair();
    await t.call("POST", `/v1/chat/workers/${worker.id}/messages`, {
      cookie: sponsor.cookie,
      body: { body: "مرحبا" },
    });
    const links = await t.call("GET", "/v1/links", { cookie: sponsor.cookie });
    await t.call("POST", `/v1/links/${links.body.links[0].id}/end`, { cookie: sponsor.cookie });
    expect(await t.db.select().from(chatMessages)).toHaveLength(0);
    const after = await t.call("GET", "/v1/chat/mine/messages", { cookie: worker.cookie });
    expect(after.status).toBe(404);
  });

  it("pages from newest to oldest", async () => {
    const { sponsor, worker } = await pair();
    await t.db.update(users).set({ locale: "ar" }).where(eq(users.id, worker.id));
    const total = CHAT_PAGE_SIZE + 3;
    const links = await t.call("GET", "/v1/links", { cookie: sponsor.cookie });
    const linkId = links.body.links[0].id as string;
    const start = Date.now() - total * 1000;
    await t.db.insert(chatMessages).values(
      Array.from({ length: total }, (_, i) => ({
        linkId,
        senderId: worker.id,
        body: `m${i}`,
        sourceLang: "ar",
        createdAt: new Date(start + i * 1000),
      })),
    );
    const first = await t.call("GET", `/v1/chat/workers/${worker.id}/messages`, {
      cookie: sponsor.cookie,
    });
    expect(first.body.messages).toHaveLength(CHAT_PAGE_SIZE);
    expect(first.body.messages[0].body).toBe(`m${total - 1}`);
    const second = await t.call(
      "GET",
      `/v1/chat/workers/${worker.id}/messages?before=${encodeURIComponent(first.body.nextBefore)}`,
      { cookie: sponsor.cookie },
    );
    expect(second.body.messages.map((m: { body: string }) => m.body)).toEqual(["m2", "m1", "m0"]);
    expect(second.body.nextBefore).toBeNull();
  });

  it("does not skip messages written within the same millisecond across pages", async () => {
    const { sponsor, worker } = await pair();
    const links = await t.call("GET", "/v1/links", { cookie: sponsor.cookie });
    const linkId = links.body.links[0].id as string;
    // All messages in one millisecond, apart only in microseconds.
    await t.db.execute(sql`
      insert into chat_messages (link_id, sender_id, body, source_lang, created_at)
      select ${linkId}, ${worker.id}, 'u' || g, 'ar',
             timestamptz '2026-12-01 10:00:00.123000+00' + make_interval(secs => g / 1000000.0)
      from generate_series(1, ${CHAT_PAGE_SIZE + 5}) g`);
    const seen = new Set<string>();
    let before: string | null = null;
    do {
      const q: string = before ? `?before=${encodeURIComponent(before)}` : "";
      const page = await t.call("GET", `/v1/chat/workers/${worker.id}/messages${q}`, {
        cookie: sponsor.cookie,
      });
      for (const m of page.body.messages) seen.add(m.body);
      before = page.body.nextBefore;
    } while (before);
    expect(seen.size).toBe(CHAT_PAGE_SIZE + 5);
  });

  it("a message whose link ends during translation is neither delivered nor pushed", async () => {
    const { sponsor, worker } = await pair();
    const delivered: unknown[] = [];
    const off = on("chatMessage", async (e) => {
      delivered.push(e);
    });
    const links = await t.call("GET", "/v1/links", { cookie: worker.cookie });
    t.translation.during = async () => {
      t.translation.during = undefined;
      await t.call("POST", `/v1/links/${links.body.links[0].id}/end`, { cookie: worker.cookie });
    };
    const sent = await t.call("POST", `/v1/chat/workers/${worker.id}/messages`, {
      cookie: sponsor.cookie,
      body: { body: "late" },
    });
    off();
    expect(sent.status).toBe(404);
    expect(delivered).toHaveLength(0);
    expect(await t.db.select().from(chatMessages)).toHaveLength(0);
  });

  it("history read while the link ends is refused, not returned", async () => {
    const { sponsor, worker } = await pair();
    t.translation.fail = true;
    await t.call("POST", `/v1/chat/workers/${worker.id}/messages`, {
      cookie: sponsor.cookie,
      body: { body: "hello" },
    });
    t.translation.fail = false;
    const links = await t.call("GET", "/v1/links", { cookie: worker.cookie });
    t.translation.during = async () => {
      t.translation.during = undefined;
      await t.call("POST", `/v1/links/${links.body.links[0].id}/end`, { cookie: sponsor.cookie });
    };
    const read = await t.call("GET", "/v1/chat/mine/messages", { cookie: worker.cookie });
    expect(read.status).toBe(404);
  });

  it("either side reports the other's message; the admin sees and resolves it, even after the link ends", async () => {
    const { sponsor, worker } = await pair("Reporter");
    const sent = await t.call("POST", `/v1/chat/workers/${worker.id}/messages`, {
      cookie: sponsor.cookie,
      body: { body: "رسالة مسيئة" },
    });
    const id = sent.body.message.id;

    // Own message: refused. Someone else's chat: not found.
    const own = await t.call("POST", `/v1/chat/workers/${worker.id}/messages/${id}/report`, {
      cookie: sponsor.cookie,
      body: {},
    });
    expect(own.status).toBe(400);
    const stranger = await t.signUp("Stranger Sponsor");
    const other = await t.call("POST", `/v1/chat/workers/${worker.id}/messages/${id}/report`, {
      cookie: stranger.cookie,
      body: {},
    });
    expect(other.status).toBe(404);

    for (let i = 0; i < 2; i++) {
      const res = await t.call("POST", `/v1/chat/mine/messages/${id}/report`, {
        cookie: worker.cookie,
        body: { reason: "insult" },
      });
      expect(res.status).toBe(204);
    }

    // Users cannot read reports.
    const denied = await t.call("GET", "/v1/admin/reports", { cookie: worker.cookie });
    expect(denied.status).toBe(403);

    // Ending the link deletes the chat, the report keeps the text.
    const links = await t.call("GET", "/v1/links", { cookie: worker.cookie });
    await t.call("POST", `/v1/links/${links.body.links[0].id}/end`, { cookie: worker.cookie });

    const admin = await t.makeAdmin();
    const list = await t.call("GET", "/v1/admin/reports", { cookie: admin.cookie });
    const mine = list.body.reports.filter(
      (r: { reporter: { id: string } }) => r.reporter.id === worker.id,
    );
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({
      body: "رسالة مسيئة",
      reason: "insult",
      inChat: false,
      status: "open",
      reported: { id: sponsor.id, role: "sponsor", suspended: false },
    });
    const done = await t.call("POST", `/v1/admin/reports/${mine[0].id}/resolve`, {
      cookie: admin.cookie,
    });
    expect(done.status).toBe(204);
    const after = await t.call("GET", "/v1/admin/reports", { cookie: admin.cookie });
    expect(after.body.reports.find((r: { id: string }) => r.id === mine[0].id).status).toBe(
      "resolved",
    );
  });

  it("the admin removes a reported message from the chat for both sides", async () => {
    const { sponsor, worker } = await pair("Remover");
    const bad = await t.call("POST", "/v1/chat/mine/messages", {
      cookie: worker.cookie,
      body: { body: "كلام مسيء" },
    });
    await t.call("POST", `/v1/chat/workers/${worker.id}/messages`, {
      cookie: sponsor.cookie,
      body: { body: "رسالة عادية" },
    });
    const reported = await t.call(
      "POST",
      `/v1/chat/workers/${worker.id}/messages/${bad.body.message.id}/report`,
      { cookie: sponsor.cookie, body: {} },
    );
    expect(reported.status).toBe(204);

    const admin = await t.makeAdmin();
    const list = await t.call("GET", "/v1/admin/reports", { cookie: admin.cookie });
    const report = list.body.reports.find(
      (r: { reporter: { id: string } }) => r.reporter.id === sponsor.id,
    );
    expect(report).toMatchObject({ inChat: true, status: "open" });

    // Only admins.
    const denied = await t.call("POST", `/v1/admin/reports/${report.id}/remove-message`, {
      cookie: sponsor.cookie,
    });
    expect(denied.status).toBe(403);

    const removed = await t.call("POST", `/v1/admin/reports/${report.id}/remove-message`, {
      cookie: admin.cookie,
    });
    expect(removed.status).toBe(204);
    // Again: nothing left to remove, still fine.
    const again = await t.call("POST", `/v1/admin/reports/${report.id}/remove-message`, {
      cookie: admin.cookie,
    });
    expect(again.status).toBe(204);

    for (const cookie of [sponsor.cookie, worker.cookie]) {
      const path =
        cookie === sponsor.cookie
          ? `/v1/chat/workers/${worker.id}/messages`
          : "/v1/chat/mine/messages";
      const read = await t.call("GET", path, { cookie });
      expect(read.body.messages.map((m: { body: string }) => m.body)).toEqual(["رسالة عادية"]);
    }
    const after = await t.call("GET", "/v1/admin/reports", { cookie: admin.cookie });
    expect(after.body.reports.find((r: { id: string }) => r.id === report.id)).toMatchObject({
      body: "كلام مسيء",
      inChat: false,
      status: "resolved",
    });
  });
});
