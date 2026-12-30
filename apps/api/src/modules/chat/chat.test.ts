import { CHAT_PAGE_SIZE } from "@kafeel/shared";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { chatMessages, subscriptions, users } from "../../db/schema";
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
      translatedBy: "azure",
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

  it("a message typed in another language than the app's is still translated for the reader", async () => {
    const { sponsor, worker } = await pair();
    await t.db.update(users).set({ locale: "ar" }).where(eq(users.id, worker.id));
    // Both apps are in Arabic and the sponsor types English.
    const sent = await t.call("POST", `/v1/chat/workers/${worker.id}/messages`, {
      cookie: sponsor.cookie,
      body: { body: "How are you" },
    });
    expect(sent.body.message).toMatchObject({
      body: "How are you",
      sourceLang: "en",
      translated: null,
    });
    const page = await t.call("GET", "/v1/chat/mine/messages", { cookie: worker.cookie });
    expect(page.body.messages[0]).toMatchObject({
      sourceLang: "en",
      translated: "[ar] How are you",
    });
    // An English reader gets it as written.
    await t.db.update(users).set({ locale: "en" }).where(eq(users.id, worker.id));
    const english = await t.call("GET", "/v1/chat/mine/messages", { cookie: worker.cookie });
    expect(english.body.messages[0]).toMatchObject({ body: "How are you", translated: null });
  });

  it("uses the detected language for a message in another of our languages", async () => {
    const { sponsor, worker } = await pair();
    await t.db.update(users).set({ locale: "en" }).where(eq(users.id, worker.id));
    await t.db.update(users).set({ locale: "en" }).where(eq(users.id, sponsor.id));
    // Both apps are in English and the worker types Luganda.
    t.translation.detected = "lg";
    const sent = await t.call("POST", "/v1/chat/mine/messages", {
      cookie: worker.cookie,
      body: { body: "Ndi mulwadde leero" },
    });
    expect(sent.body.message).toMatchObject({ sourceLang: "lg", translated: null });
    const page = await t.call("GET", `/v1/chat/workers/${worker.id}/messages`, {
      cookie: sponsor.cookie,
    });
    expect(page.body.messages[0]).toMatchObject({ translated: "[en] Ndi mulwadde leero" });
  });

  it("an empty translation counts as failed, since the reader sees nothing else", async () => {
    const { sponsor, worker } = await pair();
    t.translation.empty = true;
    await t.call("POST", `/v1/chat/workers/${worker.id}/messages`, {
      cookie: sponsor.cookie,
      body: { body: "مرحبا" },
    });
    const first = await t.call("GET", "/v1/chat/mine/messages", { cookie: worker.cookie });
    expect(first.body.messages[0]).toMatchObject({ translated: null, translatedBy: null });
    t.translation.empty = false;
    const again = await t.call("GET", "/v1/chat/mine/messages", { cookie: worker.cookie });
    expect(again.body.messages[0].translated).toBe("[am] مرحبا");
  });

  describe("listening", () => {
    const heard = (body: { audio: string }) => Buffer.from(body.audio, "base64").toString();

    it("each side hears the other's message in their own language", async () => {
      const { sponsor, worker } = await pair();
      const toWorker = await t.call("POST", `/v1/chat/workers/${worker.id}/messages`, {
        cookie: sponsor.cookie,
        body: { body: "صباح الخير" },
      });
      const toSponsor = await t.call("POST", "/v1/chat/mine/messages", {
        cookie: worker.cookie,
        body: { body: "እንደምን አደሩ" },
      });
      const page = await t.call("GET", "/v1/chat/mine/messages", { cookie: worker.cookie });
      expect(page.body.listen).toBe(true);
      // The app needs it: the phone may show another language than the account's.
      expect(page.body.lang).toBe("am");

      const byWorker = await t.call(
        "POST",
        `/v1/chat/mine/messages/${toWorker.body.message.id}/speech`,
        { cookie: worker.cookie, body: {} },
      );
      expect(byWorker.status).toBe(200);
      expect(byWorker.body.mime).toBe("audio/wav");
      expect(heard(byWorker.body)).toBe("[am] صباح الخير");
      const bySponsor = await t.call(
        "POST",
        `/v1/chat/workers/${worker.id}/messages/${toSponsor.body.message.id}/speech`,
        { cookie: sponsor.cookie, body: {} },
      );
      expect(heard(bySponsor.body)).toBe("[ar] እንደምን አደሩ");
    });

    it("a message already in the reader's language is read as written", async () => {
      const { sponsor, worker } = await pair();
      await t.db.update(users).set({ locale: "ar" }).where(eq(users.id, worker.id));
      const sent = await t.call("POST", `/v1/chat/workers/${worker.id}/messages`, {
        cookie: sponsor.cookie,
        body: { body: "مرحبا" },
      });
      const res = await t.call("POST", `/v1/chat/mine/messages/${sent.body.message.id}/speech`, {
        cookie: worker.cookie,
        body: {},
      });
      expect(heard(res.body)).toBe("مرحبا");
    });

    it("is not offered in a language without a voice", async () => {
      const { sponsor, worker } = await pair();
      await t.db.update(users).set({ locale: "om" }).where(eq(users.id, worker.id));
      const sent = await t.call("POST", `/v1/chat/workers/${worker.id}/messages`, {
        cookie: sponsor.cookie,
        body: { body: "مرحبا" },
      });
      const page = await t.call("GET", "/v1/chat/mine/messages", { cookie: worker.cookie });
      expect(page.body.listen).toBe(false);
      const res = await t.call("POST", `/v1/chat/mine/messages/${sent.body.message.id}/speech`, {
        cookie: worker.cookie,
        body: {},
      });
      expect(res.status).toBe(503);
      expect(t.speech.calls).toBe(0);
    });

    it("never pays for a message that is not translated, one's own or someone else's", async () => {
      const { sponsor, worker } = await pair();
      t.translation.fail = true;
      const sent = await t.call("POST", `/v1/chat/workers/${worker.id}/messages`, {
        cookie: sponsor.cookie,
        body: { body: "مرحبا" },
      });
      const id = sent.body.message.id;
      const untranslated = await t.call("POST", `/v1/chat/mine/messages/${id}/speech`, {
        cookie: worker.cookie,
        body: {},
      });
      expect(untranslated.status).toBe(503);
      expect(untranslated.body.error).toBe("translation_unavailable");
      t.translation.fail = false;

      const own = await t.call("POST", `/v1/chat/workers/${worker.id}/messages/${id}/speech`, {
        cookie: sponsor.cookie,
        body: {},
      });
      expect(own.status).toBe(400);
      const other = await pair("Other");
      const stranger = await t.call("POST", `/v1/chat/mine/messages/${id}/speech`, {
        cookie: other.worker.cookie,
        body: {},
      });
      expect(stranger.status).toBe(404);
      const foreignChat = await t.call(
        "POST",
        `/v1/chat/workers/${worker.id}/messages/${id}/speech`,
        { cookie: other.sponsor.cookie, body: {} },
      );
      expect(foreignChat.status).toBe(404);
      expect(t.speech.calls).toBe(0);
    });

    it("needs the sponsor's subscription, and answers 503 when the voice fails", async () => {
      const { sponsor, worker } = await pair();
      const sent = await t.call("POST", "/v1/chat/mine/messages", {
        cookie: worker.cookie,
        body: { body: "ሰላም" },
      });
      const path = `/v1/chat/workers/${worker.id}/messages/${sent.body.message.id}/speech`;
      t.speech.fail = true;
      const failed = await t.call("POST", path, { cookie: sponsor.cookie, body: {} });
      expect(failed.status).toBe(503);
      expect(failed.body.error).toBe("speech_failed");
      t.speech.fail = false;
      await t.db
        .update(subscriptions)
        .set({ endsAt: new Date(Date.now() - 1000) })
        .where(eq(subscriptions.sponsorId, sponsor.id));
      const unpaid = await t.call("POST", path, { cookie: sponsor.cookie, body: {} });
      expect(unpaid.status).toBe(402);
    });

    it("a recording made while the link ends is not returned", async () => {
      const { sponsor, worker } = await pair();
      const sent = await t.call("POST", `/v1/chat/workers/${worker.id}/messages`, {
        cookie: sponsor.cookie,
        body: { body: "مرحبا" },
      });
      const links = await t.call("GET", "/v1/links", { cookie: worker.cookie });
      t.speech.during = async () => {
        await t.call("POST", `/v1/links/${links.body.links[0].id}/end`, { cookie: sponsor.cookie });
      };
      const res = await t.call("POST", `/v1/chat/mine/messages/${sent.body.message.id}/speech`, {
        cookie: worker.cookie,
        body: {},
      });
      expect(res.status).toBe(404);
    });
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
